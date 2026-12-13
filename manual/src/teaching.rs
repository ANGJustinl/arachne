// The offline CLI and the published JSON use the example shown in the manual.
// A broken snippet must fail the manual build instead of reaching an agent.
use serde_json::{json, Value};

pub fn guide(lang: &str) -> Result<Value, &'static str> {
    let source = match lang {
        "en" => include_str!("../en/teaching.md"),
        "zh" => include_str!("../zh/teaching.md"),
        _ => return Err("Unsupported guide language"),
    };
    let guide = source.replace("\r\n", "\n").replace("{{development}}", "");
    let (sample, _) = guide
        .split_once("```json\n")
        .and_then(|(_, s)| s.split_once("\n```"))
        .ok_or("Missing teaching example")?;
    let example: Value = serde_json::from_str(sample).map_err(|_| "Invalid teaching example")?;
    Ok(json!({"passed": true, "lang": lang, "guide": guide, "example": example}))
}
