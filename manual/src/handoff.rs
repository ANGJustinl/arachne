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
