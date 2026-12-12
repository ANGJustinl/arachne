// The coordinator holds the pair map. Reviewers receive only a blank sheet and
// anonymized renders. No future revision instructions go into the draft prompt.
use serde_json::Value;
use std::collections::BTreeSet;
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
    }
}
