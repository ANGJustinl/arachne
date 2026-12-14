use super::registered_scene;
use serde_json::{json, Value};
use std::{fs, path::PathBuf};

#[derive(clap::Args)]
pub struct Composition {
    /// 用 JSON 数组替换镜头轨，保留已有叠加层和配乐。源帧为动画帧，duration 为输出帧
    #[arg(long)]
    shots: Option<PathBuf>,
    /// 仅当工程修订号匹配时写入
    #[arg(long, requires = "shots")]
    if_revision: Option<u64>,
}

fn prepare(doc: &Value, mut shots: Vec<Value>) -> Result<Vec<Value>, String> {
    if !(1..=256).contains(&shots.len()) {
        return Err("请提供 1 到 256 个镜头".into());
    }
    let paint = &doc["paint"];
    let clip = &paint["animation"];
    let first = clip["start"].as_u64().unwrap_or(1);
    let last = clip["end"].as_u64().unwrap_or(120);
    let fps = clip["fps"].as_u64().unwrap_or(24);
    let mut total = 0;
    for (i, shot) in shots.iter_mut().enumerate() {
        let index = i + 1;
        let obj = shot
            .as_object_mut()
            .ok_or_else(|| format!("镜头 {index} 必须是对象"))?;
        let start = obj.entry("start").or_insert(json!(first)).as_u64();
        let end = obj.entry("end").or_insert(json!(last)).as_u64();
        let (Some(a), Some(b)) = (start, end) else {
            return Err(format!("镜头 {index} 需要整数帧"));
        };
        // The viewport holds the first/last pose outside the animated interval.
        if a > b || b > 100000 || fps == 0 {
            return Err(format!("镜头 {index} 的源帧超出动画范围"));
        }
        let natural = (((b - a + 1) * 60 + fps / 2) / fps).max(1);
        let length = obj
            .entry("duration")
            .or_insert(json!(natural))
            .as_u64()
            .unwrap_or(0);
        if length == 0 || length > 100000 - total {
            return Err("合成总长应为 1 到 100000 帧".into());
        }
        total += length;
        let id = obj
            .entry("bookmark")
            .or_insert(json!(""))
            .as_str()
            .ok_or("机位必须是字符串")?;
        let valid = match id {
            "" | "fit" => true,
            "main" => !paint["renderCamera"].is_null(),
            _ => paint["renderBookmarks"]
                .as_array()
                .is_some_and(|list| list.iter().any(|v| v["id"] == id)),
        };
        if !valid {
            return Err(format!("镜头 {index} 的机位不存在"));
        }
        obj.insert("scene".into(), json!(true));
        obj.entry("name").or_insert(json!(format!("场景 {index}")));
        obj.entry("keys").or_insert(json!([]));
    }
    Ok(shots)
}

pub fn run(
    project: Option<&str>,
    configured: Option<PathBuf>,
    args: Composition,
) -> Result<Value, Box<dyn std::error::Error>> {
    let (service, id, _) = registered_scene::desktop_workbench(project, configured)?;
    let root = format!("/api/projects/{id}");
    let mut doc = service.request(&root, None)?;
    if let Some(path) = args.shots {
        let revision = doc["revision"].as_u64().ok_or("缺少工程修订号")?;
        if args.if_revision.is_some_and(|r| r != revision) {
            return Err("工程已变化，请重新读取".into());
        }
        if fs::metadata(&path)?.len() > 2 * 1024 * 1024 {
            return Err("镜头文件超过 2 MiB".into());
        }
        let shots = prepare(&doc, serde_json::from_slice(&fs::read(path)?)?)?;
        doc = service.post(
            &format!("{root}/composition/shots?revision={revision}"),
            [("shots".into(), Value::Array(shots))]
                .into_iter()
                .collect(),
        )?;
    }
    let p = &doc["paint"];
    let clip = &p["animation"];
    let cameras: Vec<_> = p["renderBookmarks"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|b| json!({"id":b["id"],"name":b["name"]}))
        .collect();
    Ok(
        json!({"project":id,"revision":doc["revision"],"cameras":cameras,"mainCamera":!p["renderCamera"].is_null(),
        "source":{"start":clip["start"],"end":clip["end"],"fps":clip["fps"]},"composition":doc["composition"]}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cuts_use_source_fps_and_reject_missing_cameras() {
        let doc = json!({"paint":{"animation":{"start":1,"end":120,"fps":24}}});
        let shots = prepare(
            &doc,
            vec![
                json!({}),
                json!({"start":24,"end":47}),
                json!({"end":1,"duration":80}),
            ],
        )
        .unwrap();
        assert_eq!(shots[0]["duration"], 300);
        assert_eq!(shots[1]["duration"], 60);
        assert_eq!(shots[2]["duration"], 80);
        let held = prepare(&doc, vec![json!({"start":0,"end":150})]).unwrap();
        assert_eq!(held[0]["duration"], 378);
        assert_eq!(prepare(&doc, held.clone()).unwrap(), held);
        for bad in [
            json!({"bookmark":"gone"}),
            json!({"start":-1}),
            json!({"duration":0}),
            json!({"end":100001}),
        ] {
            assert!(prepare(&doc, vec![bad]).is_err());
        }
    }
}
