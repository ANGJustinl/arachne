//! Pre-opened M-01 sessions. The earlier pilot and CLI-only reruns stay separate.
use serde_json::Value;
use std::{collections::BTreeMap, fmt::Write};

const MODELS: [&str; 2] = ["H06", "H07"];
const SIDES: [&str; 2] = ["A", "B"];

#[derive(Clone, Copy, Debug)]
struct Receipt {
    // Missing receipts must never be counted as zero-cost drafts.
    net: Option<u64>,
    gross: Option<u64>,
    millis: u64,
    returned: bool,
}
impl Receipt {
    fn read(row: &Value) -> Self {
        let u = &row["usage"];
        let (net, gross) = if u.is_null() {
            (None, None)
        } else {
            let input = u["input"].as_u64().unwrap();
            let cached = u["cached"].as_u64().unwrap();
            let output = u["output"].as_u64().unwrap();
            assert!(cached <= input && u["reasoning"].as_u64().unwrap() <= output);
            (Some(input - cached + output), Some(input + output))
        };
        Self {
            net,
            gross,
            millis: row["elapsed_ms"].as_u64().unwrap(),
            returned: row["returned"].as_bool().unwrap(),
        }
    }
}
type Runs = BTreeMap<(String, u64, String), Receipt>;
fn runs() -> Runs {
    let plan: Value = serde_json::from_str(include_str!("../paired-v5.json")).unwrap();
    let data: Value = serde_json::from_str(include_str!("../paired-receipts.json")).unwrap();
    assert_eq!(plan["id"], data["id"]);
    let mut rows = Runs::new();
    for row in data["rows"].as_array().unwrap() {
        let k = row["pair"].as_str().unwrap();
        let r = row["round"].as_u64().unwrap();
        let side = row["side"].as_str().unwrap();
        assert!(MODELS.contains(&k) && (1..=3).contains(&r) && SIDES.contains(&side));
        assert!(rows
            .insert((k.into(), r, side.into()), Receipt::read(row))
            .is_none());
    }
    assert_eq!(rows.len(), 12);
    rows
}
fn pair(rows: &Runs, k: &str, r: u64) -> [Receipt; 2] {
    SIDES.map(|s| rows[&(k.to_owned(), r, s.to_owned())])
}
fn median(values: [Option<u64>; 3]) -> Option<u64> {
    let [a, b, c] = values;
    let mut v = [a?, b?, c?];
    v.sort_unstable();
    Some(v[1])
}
fn relative([a, b]: [Option<u64>; 2]) -> String {
    match (a, b) {
        (Some(a), Some(b)) if b > 0 => format!("{:+.1}%", (a as f64 / b as f64 - 1.) * 100.),
        _ => "—".to_owned(),
    }
}
// A missing project still costs tokens. For the secondary comparison remove
// both members of an incomplete pair, never only the missing side.
fn totals(
    rounds: &[[Receipt; 2]],
    complete_only: bool,
    metric: impl Fn(Receipt) -> Option<u64>,
) -> (usize, [Option<u64>; 2]) {
    let mut totals = [Some(0_u64); 2];
    let mut count = 0;
    for round in rounds {
        if complete_only && round.iter().any(|v| !v.returned) {
            continue;
        }
        count += 1;
        for (sum, &v) in totals.iter_mut().zip(round) {
            *sum = sum.zip(metric(v)).map(|(a, b)| a + b);
        }
    }
    (count, if count == 0 { [None, None] } else { totals })
}
fn number(n: u64) -> String {
    let s = n.to_string();
    let mut out = String::new();
    for (i, c) in s.chars().enumerate() {
        if i > 0 && (s.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    out
}
pub fn images() -> Vec<String> {
    let rows = runs();
    let mut names = vec![];
    for k in MODELS {
        for r in 1..=3 {
            for stage in UV_STAGES {
                for view in UV_SIDES {
                    names.push(format!("uv-{stage}-{k}-A-{r}-{view}.png"));
                }
            }
            let both = pair(&rows, k, r);
            if both.iter().any(|v| v.returned) {
                names.push(format!("{k}-{r}-thumb.jpg"));
                for (s, receipt) in SIDES.into_iter().zip(both) {
                    if !receipt.returned {
                        continue;
                    }
                    for view in super::handoff::VIEWS {
                        names.push(format!("{k}-{s}-{r}-{view}.jpg"));
                    }
                }
            }
        }
    }
    names
}
pub fn thumbs(en: bool) -> String {
    let rows = runs();
    let mut html = String::new();
    for k in MODELS {
        for r in 1..=3 {
            let both = pair(&rows, k, r);
            if !both.iter().any(|v| v.returned) {
                continue;
            }
            let usage =
                serde_json::to_string(&both.map(|v| (v.net, (v.millis + 500) / 1000, v.returned)))
                    .unwrap();
            let title = if en {
                format!("{k} · Round {r} · N-08")
            } else {
                format!("{k} · 第 {r} 轮 · N-08")
            };
            write!(html,r#"<button data-round="{k}-{r}" data-title="{title}" data-tone="night" data-usage="{usage}" aria-pressed="false" aria-label="{title}" title="{title}"><img width="216" height="162" src="assets/handoff/{k}-{r}-thumb.jpg" alt="">{k} · {r}</button>"#).unwrap();
        }
    }
    html
}

pub fn chart(en: bool) -> String {
    let rows = runs();
    let t = |zh, eng| if en { eng } else { zh };
    let modes = [
        ("net", t("扣除缓存", "Uncached")),
        ("gross", t("含缓存", "Total")),
        ("time", t("制作耗时", "Time")),
    ];
    let mut html = String::from(r#"<figure class="study-chart paired">"#);
    for (index, (key, _)) in modes.iter().enumerate() {
        let checked = if index == 0 { " checked" } else { "" };
        write!(
            html,
            r#"<input type="radio" class="sr-only" name="paired" id="paired-{key}"{checked}>"#
        )
        .unwrap();
    }
    html.push_str(r#"<div class="chart-switch">"#);
    for (key, label) in modes {
        write!(html, r#"<label for="paired-{key}">{label}</label>"#).unwrap();
    }
    html.push_str("</div>");
    let rounds: Vec<_> = MODELS
        .iter()
        .flat_map(|k| (1..=3).map(|r| pair(&rows, k, r)))
        .collect();
    for (key, _) in modes {
        let metric = |v: Receipt| match key {
            "net" => v.net,
            "gross" => v.gross,
            _ => Some(v.millis),
        };
        let display = |v: Option<u64>| match v {
            Some(x) if key == "time" => format!("{} s", (x + 500) / 1000),
            Some(x) => number(x),
            None => "—".to_owned(),
        };
        let max = rows
            .values()
            .copied()
            .filter_map(metric)
            .max()
            .unwrap_or(1)
            .max(1);
        let medians = MODELS
            .map(|k| [0, 1].map(|col| median([1, 2, 3].map(|r| metric(pair(&rows, k, r)[col])))));
        let total = [0, 1].map(|col| medians[0][col].zip(medians[1][col]).map(|(a, b)| a + b));
        let diff = relative(total);
        write!(html,r#"<div class="paired-plot plot-{key}"><div class="plot"><div class="legend"><span>Arachne CLI</span><span>Blender MCP</span></div><div class="paired-total"><strong>{}</strong><span><span class="cli">{}</span> / <span class="mcp">{}</span></span><b>{diff}</b></div>"#,
            t("中位数之和","Sum of medians"),display(total[0]),display(total[1])).unwrap();
        for (idx, k) in MODELS.iter().enumerate() {
            for r in 0..=3 {
                let vals = if r == 0 {
                    medians[idx]
                } else {
                    pair(&rows, k, r).map(metric)
                };
                let label = if r == 0 {
                    format!("{k} · {}", t("中位数", "Median"))
                } else if en {
                    format!("{k} · Round {r}")
                } else {
                    format!("{k} · 第 {r} 轮")
                };
                let class = if r == 0 { " median" } else { "" };
                write!(html, r#"<div class="plot-row{class}"><div class="qname">"#).unwrap();
                let delivered = (r != 0).then(|| pair(&rows, k, r).map(|v| v.returned));
                if delivered.is_some_and(|s| s[0] || s[1]) {
                    write!(
                        html,
                        r##"<a href="#gallery" data-show-run="{k}-{r}">{label} ↗</a>"##
                    )
                    .unwrap();
                } else {
                    html.push_str(&label);
                }
                let note = match delivered {
                    Some([true, false]) => t(" · MCP 未交付", " · No MCP file"),
                    Some([false, true]) => t(" · CLI 未交付", " · No CLI file"),
                    Some([false, false]) => t(" · 均未交付", " · No files"),
                    _ => "",
                };
                write!(
                    html,
                    r#"<em>{}{note}</em></div><div class="series">"#,
                    relative(vals)
                )
                .unwrap();
                for (v, name) in vals.into_iter().zip(["Arachne CLI", "Blender MCP"]) {
                    let width = 100. * v.unwrap_or_default() as f64 / max as f64;
                    write!(html,r#"<div class="bar-line"><span class="sr-only">{name}</span><div class="track"><i style="width:{width:.3}%"></i></div><b>{}</b></div>"#,display(v)).unwrap();
                }
                html.push_str("</div></div>");
            }
        }
        write!(
            html,
            r#"<details class="numbers"><summary>{}</summary>"#,
            t("查看逐轮相加的用量", "View sums across rounds")
        )
        .unwrap();
        for complete in [false, true] {
            let (count, values) = totals(&rounds, complete, metric);
            if complete && count == rounds.len() {
                continue;
            }
            let label = match (complete, en) {
                (true, false) => format!("两边都交付的 {count} 轮"),
                (false, false) => format!("全部 {count} 轮"),
                (true, true) => format!("Both delivered ({count} rounds)"),
                (false, true) => format!("All {count} rounds"),
            };
            write!(html,r#"<div class="paired-sum"><span>{label}</span><span><span class="cli">{}</span> / <span class="mcp">{}</span></span><b>{}</b></div>"#,display(values[0]),display(values[1]),relative(values)).unwrap();
        }
        html.push_str("</details></div></div>");
    }
    html.push_str("</figure>");
    html
}

// Supplementary measurements are kept outside the frozen session receipts.
// Both crops use the full gallery images at the same scale, without refitting the type.
pub fn lettering(en: bool) -> String {
    let t = |zh, eng| if en { eng } else { zh };
    let data: Value = serde_json::from_str(include_str!("../paired-lettering.json")).unwrap();
    let rows = runs();
    let mut html = format!(
        r#"<details id="lettering" class="numbers"><summary>{}</summary><div class="id-grid">"#,
        t(
            "对照 11 份首稿的左右编号",
            "Compare left and right IDs on all 11 drafts"
        )
    );
    let mut samples = data["rows"].as_array().unwrap().iter();
    for k in MODELS {
        for r in 1..=3 {
            for (side, v) in SIDES.into_iter().zip(pair(&rows, k, r)) {
                if !v.returned {
                    continue;
                }
                let key = format!("{k}-{side}-{r}");
                let app = if side == "A" {
                    "Arachne CLI"
                } else {
                    "Blender MCP"
                };
                let round = if en {
                    format!("{k} · Round {r}")
                } else {
                    format!("{k} · 第 {r} 轮")
                };
                write!(
                    html,
                    r#"<div class="id-sample"><span>{round}<b>{app}</b></span>"#
                )
                .unwrap();
                for (view, name) in [("left", t("左侧", "Left")), ("right", t("右侧", "Right"))]
                {
                    let row = samples.next().unwrap();
                    assert_eq!(row[0], key);
                    assert_eq!(row[1], view);
                    let px = row[2].as_u64().unwrap();
                    let file = format!("assets/handoff/{key}-{view}.jpg");
                    write!(html,r#"<a href="{file}" target="_blank" rel="noopener"><span><img loading="lazy" alt="{round} · {app} · {name}" src="{file}"></span>{name} · {px} px</a>"#).unwrap();
                }
                html.push_str("</div>");
            }
        }
    }
    assert!(samples.next().is_none());
    write!(
        html,
        r#"</div><a href="assets/paired-lettering.json">{}</a></details>"#,
        t("测量方法与原图校验值", "Method and PNG checksums")
    )
    .unwrap();
    html
}

const UV_STAGES: [&str; 3] = ["before", "refit", "matched"];
const UV_SIDES: [&str; 2] = ["left", "right"];

// These are follow-up renders of CLI copies only. Keep selection independent
// of the submitted works gallery, including the missing H07 Blender draft.
pub fn uv_comparison(en: bool) -> String {
    let t = |zh, eng| if en { eng } else { zh };
    let data: Value = serde_json::from_str(include_str!("../uv-lettering.json")).unwrap();
    let captions = [
        t("修复前", "Before"),
        t("修复后 · 原字距", "Fixed · Original spacing"),
        t("修复后 · 统一排版", "Fixed · Matched layout"),
    ];
    let mut html = format!(
        r#"<div class="uv-comparison id-grid" role="group" aria-label="{}">"#,
        t("选择编号对比轮次", "Choose a lettering comparison round")
    );
    for model in MODELS {
        for round in 1..=3 {
            let key = format!("{model}-A-{round}");
            let label = if en {
                format!("{model} · Round {round}")
            } else {
                format!("{model} · 第 {round} 轮")
            };
            let checked = if model == MODELS[0] && round == 1 {
                " checked"
            } else {
                ""
            };
            write!(html, r#"<input type="radio" class="sr-only" name="uv-round" id="uv-{key}"{checked}><label for="uv-{key}">{label}</label><div class="uv-round">"#).unwrap();
            for (stage, caption) in UV_STAGES.into_iter().zip(captions) {
                let sizes = UV_SIDES.map(|side| {
                    let entry = &data["runs"][&key][stage][side];
                    [0, 1].map(|axis| entry[axis].as_u64().unwrap())
                });
                let [w, h] = [0, 1].map(|axis| sizes[0][axis].abs_diff(sizes[1][axis]));
                let delta = if en {
                    format!("ΔW {w} · ΔH {h} px")
                } else {
                    format!("宽差 {w} · 高差 {h} px")
                };
                write!(
                    html,
                    r#"<div class="id-sample"><span><b>{caption}</b><small>{delta}</small></span>"#
                )
                .unwrap();
                for ((side, name), [width, height]) in UV_SIDES
                    .into_iter()
                    .zip([t("左侧", "Left"), t("右侧", "Right")])
                    .zip(sizes)
                {
                    let file = format!("assets/handoff/uv-{stage}-{key}-{side}.png");
                    write!(html,r#"<a href="{file}" target="_blank" rel="noopener"><span><img loading="lazy" width="1024" height="768" alt="{label} · {caption} · {name}" src="{file}"></span>{name} · {width} × {height} px</a>"#).unwrap();
                }
                html.push_str("</div>");
            }
            html.push_str("</div>");
        }
    }
    html.push_str("</div>");
    html
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn median_is_not_a_mean_or_best_attempt() {
        assert_eq!(median([Some(70), Some(1000), Some(30)]), Some(70));
        assert_eq!(median([None, Some(12), Some(45)]), None);
    }
    #[test]
    fn difference_uses_the_blender_baseline() {
        assert_eq!(relative([Some(60), Some(80)]), "-25.0%");
        assert_eq!(relative([Some(80), Some(60)]), "+33.3%");
        assert_eq!(relative([None, Some(60)]), "—");
        assert_eq!(relative([Some(60), Some(0)]), "—");
    }
    #[test]
    fn failed_submissions_count_and_sensitivity_drops_whole_pairs() {
        let row = |net, returned| Receipt {
            net,
            gross: None,
            millis: 0,
            returned,
        };
        let rounds = [
            [row(Some(1), true), row(Some(10), false)],
            [row(Some(3), true), row(Some(2), true)],
        ];
        assert_eq!(totals(&rounds, false, |r| r.net), (2, [Some(4), Some(12)]));
        assert_eq!(totals(&rounds, true, |r| r.net), (1, [Some(3), Some(2)]));
        assert_eq!(totals(&rounds[..1], true, |r| r.net), (0, [None, None]));
        assert_eq!(totals(&rounds, false, |r| r.gross), (2, [None, None]));
    }
    #[test]
    fn charge_the_uncached_input_and_all_output_once() {
        let x = Receipt::read(&serde_json::json!({"elapsed_ms":400,"returned":false,
            "usage":{"input":1200,"cached":1000,"output":120,"reasoning":80}}));
        assert_eq!((x.net, x.gross), (Some(320), Some(1320)));
    }
}
