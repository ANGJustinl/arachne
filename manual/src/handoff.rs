// The coordinator holds the pair map. Reviewers receive only a blank sheet and
// anonymized renders. No future revision instructions go into the draft prompt.
use serde_json::Value;
use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

fn header(plan: &Value, key: &str) -> Vec<String> {
    plan[key]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s.as_str().unwrap().to_owned())
        .collect()
}

fn sheets(plan: &Value) -> (String, String) {
    let mut row = header(plan, "run_columns");
    assert_eq!(&row[..3], ["pair", "interface", "stage"]);
    let mut runs = format!("{}\n", row.join(","));
    row.fill(String::new());
    let mut ids = BTreeSet::new();
    let mut conditions = BTreeSet::new();
    let mut order = BTreeSet::new();
    for p in plan["pairs"].as_array().unwrap() {
        let key = |k: &str| p[k].as_str().unwrap();
        let (id, m, b, c, first) = (
            key("id"),
            key("model"),
            key("brief"),
            key("change"),
            key("first"),
        );
        assert!(ids.insert(id) && conditions.insert((m, b, c)) && order.insert((m, b, first)));
        assert!(plan["model_slots"]
            .as_array()
            .unwrap()
            .contains(&p["model"]));
        assert!(plan["briefs"][b].is_object() && plan["changes"][c].is_object());
        assert!(matches!(first, "A" | "B"));
        row[0] = id.into();
        for side in [first, if first == "A" { "B" } else { "A" }] {
            row[1] = side.into();
            for stage in ["draft", "revision"] {
                row[2] = stage.into();
                runs.push_str(&row.join(","));
                runs.push('\n');
            }
        }
    }
    assert_eq!(ids.len(), 8);
    let review = header(plan, "review_columns");
    let blank = format!("{}\n", ",".repeat(review.len() - 1));
    // One sheet per reviewer, one anonymous row per artifact.
    (
        runs,
        format!("{}\n{}", review.join(","), blank.repeat(ids.len() * 4)),
    )
}

pub fn write_sheets(assets: &Path) {
    let plan: Value = serde_json::from_str(include_str!("../handoff-v1.json")).unwrap();
    let (runs, review) = sheets(&plan);
    super::write(&assets.join("handoff-runs.csv"), &runs);
    super::write(&assets.join("handoff-review.csv"), &review);
}

// Draft-only receipts. The interrupted pair is represented by its replacement.
const DRAFTS: [(&str, [(u32, u32); 2]); 8] = [
    ("H01", [(1189378, 307), (2037027, 368)]),
    ("H02", [(819807, 261), (769290, 334)]),
    ("H03", [(1715583, 379), (1431003, 309)]),
    ("H04", [(945695, 261), (1065833, 456)]),
    ("H05", [(807003, 278), (793993, 291)]),
    ("H06", [(1853276, 391), (1069816, 275)]),
    ("H07", [(1158527, 343), (704508, 339)]),
    ("H08", [(1752664, 396), (1654197, 325)]),
];
pub fn draft_chart(en: bool) -> String {
    use std::fmt::Write;
    let plan: Value = serde_json::from_str(include_str!("../handoff-v1.json")).unwrap();
    let (tokens, time) = if en {
        ("Draft tokens", "Time")
    } else {
        ("首稿 Token", "制作耗时")
    };
    let mut html = format!(
        r#"<figure class="study-chart">
        <input type="radio" class="sr-only" name="drafts" id="draft-tokens" checked><input type="radio" class="sr-only" name="drafts" id="draft-time">
        <div class="chart-switch"><label for="draft-tokens">{tokens}</label><label for="draft-time">{time}</label></div>"#
    );
    for seconds in [false, true] {
        let max = if seconds { 480 } else { 2_400_000 };
        html.push_str(r#"<div class="plot duration"><div class="legend"><span>Arachne CLI</span><span>Blender MCP</span></div><div class="axis" aria-hidden="true"><div>"#);
        let label = |n: u32| {
            if seconds {
                format!("{}:{:02}", n / 60, n % 60)
            } else if n == 0 {
                "0".to_owned()
            } else if en {
                format!("{:.2}M", n as f64 / 1e6)
            } else {
                format!("{:.1} 万", n as f64 / 1e4)
            }
        };
        for i in 0..=4 {
            write!(html, "<span>{}</span>", label(max * i / 4)).unwrap();
        }
        html.push_str("</div></div>");
        for ((id, pair), p) in DRAFTS.iter().zip(plan["pairs"].as_array().unwrap()) {
            assert_eq!(*id, p["id"]);
            let name = match (p["brief"].as_str().unwrap(), en) {
                ("ice", true) => "Polar",
                ("ice", false) => "极地科考",
                ("night", true) => "Night patrol",
                ("night", false) => "夜间巡检",
                _ => unreachable!(),
            };
            write!(html,r#"<div class="plot-row"><div class="qname"><small>{id}</small> {name}</div><div class="series">"#).unwrap();
            for ((tokens, elapsed), tool) in pair.iter().zip(["Arachne CLI", "Blender MCP"]) {
                let n = if seconds { *elapsed } else { *tokens };
                assert!(n <= max);
                let width = 100.0 * n as f64 / max as f64;
                let exact = if seconds {
                    format!("{n} s")
                } else {
                    format!("{n} Token")
                };
                write!(html,r#"<div class="bar-line" title="{tool} · {exact}"><span class="sr-only">{tool}</span><div class="track"><i style="width:{width:.3}%"></i></div><b>{}</b></div>"#,label(n)).unwrap();
            }
            html.push_str("</div></div>");
        }
        html.push_str("</div>");
    }
    html.push_str("</figure>");
    html
}

#[test]
fn draft_receipts() {
    assert_eq!(DRAFTS.iter().map(|r| r.1[0].0).sum::<u32>(), 10_241_933);
    assert_eq!(DRAFTS.iter().map(|r| r.1[1].0).sum::<u32>(), 9_525_667);
    for en in [true, false] {
        assert_eq!(draft_chart(en).matches("class=\"bar-line\"").count(), 32);
        assert_eq!(retest_chart(en).matches("class=\"bar-line\"").count(), 6);
    }
}

// Separate follow-up. Only the CLI was rerun. Keep DRAFTS and the frozen pilot unchanged.
const RETESTS: [(&str, (u32, u32)); 2] = [("H06", (1_480_790, 259)), ("H07", (630_538, 153))];

pub fn retest_chart(en: bool) -> String {
    use std::fmt::Write;
    let labels = if en {
        ["Original CLI", "CLI retest", "Original MCP"]
    } else {
        ["原 CLI", "CLI 复测", "原 MCP"]
    };
    let mut html = String::from(r#"<figure class="study-chart"><div class="plot retest">"#);
    let limit = RETESTS
        .iter()
        .map(|(_, (n, _))| *n)
        .max()
        .unwrap()
        .max(2_000_000);
    for (id, new) in RETESTS {
        let (_, [a, b]) = *DRAFTS.iter().find(|(key, _)| *key == id).unwrap();
        write!(
            html,
            r#"<div class="plot-row"><div class="qname">{id}</div><div class="series">"#
        )
        .unwrap();
        for (label, (tokens, seconds)) in labels.into_iter().zip([a, new, b]) {
            let width = 100.0 * tokens as f64 / limit as f64;
            let time = if en {
                format!("{seconds} s")
            } else {
                format!("{seconds} 秒")
            };
            write!(html, r#"<div class="bar-line"><span>{label}</span><div class="track"><i style="width:{width:.3}%"></i></div><b>{tokens} <small>· {time}</small></b></div>"#).unwrap();
        }
        html.push_str("</div></div>");
    }
    html.push_str("</div></figure>");
    html
}

pub(super) const VIEWS: [&str; 4] = ["hero", "right", "left", "detail"];
const REVISION: (&str, [(u32, u32); 2]) = ("H01-R", [(573423, 118), (481379, 116)]);

pub fn copy_gallery(assets: &Path) {
    let dest = assets.join("handoff");
    fs::create_dir_all(&dest).unwrap();
    // Never publish the working directory, which also contains private logs.
    let copy = |name: String| {
        fs::copy(Path::new("screens/handoff").join(&name), dest.join(&name))
            .unwrap_or_else(|e| panic!("Gallery asset {name}: {e}"));
    };
    for name in super::paired::images() {
        copy(name);
    }
    for (id, _) in RETESTS {
        for view in VIEWS {
            copy(format!("{id}-A-retest-{view}.jpg"));
        }
    }
    for (id, _) in DRAFTS.iter().chain([&REVISION]) {
        copy(format!("{id}-thumb.jpg"));
        let (pair, suffix) = id.strip_suffix("-R").map_or((*id, ""), |p| (p, "-R"));
        for side in ["A", "B"] {
            for view in VIEWS {
                copy(format!("{pair}-{side}{suffix}-{view}.jpg"));
            }
        }
    }
}

pub fn gallery(en: bool) -> String {
    use std::fmt::Write;
    let t = |zh, eng| if en { eng } else { zh };
    let plan: Value = serde_json::from_str(include_str!("../handoff-v1.json")).unwrap();
    let mut thumbs = String::new();
    let rounds = super::paired::thumbs(en);
    let mut first = String::new();
    for (idx, (id, [a, b])) in DRAFTS.iter().chain([&REVISION]).enumerate() {
        let (label, title, tone) = if *id == REVISION.0 {
            (
                t("改稿", "Rev."),
                t("H01 交接改稿 · K-26", "H01 Revision · K-26"),
                "ice",
            )
        } else if plan["pairs"][idx]["brief"] == "night" {
            (*id, t("夜间巡检 · N-08", "Night patrol · N-08"), "night")
        } else {
            (*id, t("极地科考 · P-17", "Polar survey · P-17"), "ice")
        };
        let title = if *id == REVISION.0 {
            title.to_string()
        } else {
            format!("{id}　{title}")
        };
        if idx == 0 {
            first = title.clone();
        }
        let retest = RETESTS
            .iter()
            .find(|(key, _)| key == id)
            .map(|(_, (tokens, seconds))| format!(r#" data-retest="[{tokens},{seconds}]""#))
            .unwrap_or_default();
        write!(thumbs,r#"<button data-pair="{id}"{retest} data-title="{title}" data-tone="{tone}" data-usage="[[{},{}],[{},{}]]" aria-pressed="{}" aria-label="{title}" title="{title}"><img width="216" height="162" src="assets/handoff/{id}-thumb.jpg" alt="">{label}</button>"#,a.0,a.1,b.0,b.1,idx==0).unwrap();
    }
    let mut views = String::new();
    for (view, label) in VIEWS.into_iter().zip(if en {
        ["Front ¾", "Right", "Left", "Detail"]
    } else {
        ["斜前", "右侧", "左侧", "局部"]
    }) {
        write!(
            views,
            r#"<button data-view="{view}" aria-pressed="{}">{label}</button>"#,
            view == "hero"
        )
        .unwrap();
    }
    let mut plates = String::new();
    for (side, app) in [("A", "Arachne CLI"), ("B", "Blender MCP")] {
        let src = format!("assets/handoff/H01-{side}-hero.jpg");
        write!(plates,r#"<figure><figcaption><strong>{app}</strong><a download href="{src}">{} ↗</a></figcaption><button class="expand"><img width="1024" height="768" src="{src}" alt="H01 · {app}"></button><div class="no-file" hidden>{}</div><small></small></figure>"#,t("下载","Download"),t("未收到工程，无法生成对比图","No project returned. No image available.")).unwrap();
    }
    format!(
        r#"<div class="livery" data-tone="ice">
    <div class="switches batches" role="group" aria-label="{}">
      <button data-batch="pilot" aria-pressed="true">{}</button>
      <button data-batch="paired" aria-pressed="false">{}</button>
    </div>
    <div class="livery-head"><strong aria-live="polite">{first}</strong>
    <div><button data-step="-1" aria-label="{}">‹</button><span>1 / 9</span><button data-step="1" aria-label="{}">›</button></div></div>
    <div class="livery-tools">
    <div class="switches" role="group" aria-label="{}">{views}</div>
    <div class="switches modes" role="group" aria-label="{}">
      <button data-mode="both" aria-pressed="true">{}</button>
      <button data-mode="A" aria-pressed="false">{}</button>
      <button data-mode="B" aria-pressed="false">{}</button>
      <button data-mode="retest" aria-pressed="false" hidden>{}</button>
      <button data-mode="compare" aria-pressed="false" hidden>{}</button>
    </div></div>
    <div class="plates">{plates}</div><div class="pairs">{thumbs}</div>
    <div class="pairs rounds" hidden>{rounds}</div></div>"#,
        t("实验批次", "Study"),
        t("原实验与改稿", "Pilot and edits"),
        t("双端三轮复测", "Three paired rounds"),
        t("上一组", "Previous pair"),
        t("下一组", "Next pair"),
        t("视角", "View"),
        t("对照方式", "Comparison"),
        t("两端对照", "Side by side"),
        t("CLI 改稿前后", "CLI edits"),
        t("MCP 改稿前后", "MCP edits"),
        t("CLI 复测前后", "CLI retest"),
        t("复测与 MCP", "Retest vs MCP")
    )
}
