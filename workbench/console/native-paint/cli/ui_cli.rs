//! The live workbench owns control resolution, history and the v1 interpreter.
//! Keep failures structured so callers can inspect the checkpoint and step.
use super::registered_scene;
use serde_json::{json, Value};
use std::{fs, path::PathBuf};

#[derive(clap::Subcommand)]
pub enum Ui {
    /// 列出当前已连接的语义控件，可按前缀筛选
    Query {
        #[arg(long, default_value = "")]
        prefix: String,
    },
    /// 运行 JSON 脚本，默认快速模式。请先在「窗口 / 操作编排」开启 CLI
    Run {
        #[arg(long)]
        from: PathBuf,
        #[arg(long)]
        teach: bool,
        #[arg(long, default_value_t = 1.)]
        speed: f64,
        #[arg(long)]
        if_revision: Option<u64>,
    },
    /// 录制本工程的控件操作
    Record,
    /// 停止录制并输出可回放的 JSON
    Stop {
        #[arg(long)]
        output: Option<PathBuf>,
    },
    /// 从上次失败的安全步骤继续
    Resume,
    /// 请求停止正在进行的回放
    Cancel,
}

pub fn run(
    project: Option<&str>,
    configured: Option<PathBuf>,
    args: Ui,
) -> Result<Value, Box<dyn std::error::Error>> {
    let (workbench, id, _) = registered_scene::desktop_workbench(project, configured)?;
    let mut save = None;
    let message = match args {
        Ui::Query { prefix } => json!({"action":"query","prefix":prefix}),
        Ui::Record => json!({"action":"record"}),
        Ui::Stop { output } => {
            save = output;
            json!({"action":"stop"})
        }
        Ui::Resume => json!({"action":"resume"}),
        Ui::Cancel => json!({"action":"cancel"}),
        Ui::Run {
            from,
            teach,
            speed,
            if_revision,
        } => {
            if !(0.1..=8.).contains(&speed) || fs::metadata(&from)?.len() > 1_000_000 {
                return Err("速度需在 0.1–8 之间，脚本上限 1 MB".into());
            }
            let script: Value = serde_json::from_slice(&fs::read(from)?)?;
            json!({"action":"run","script":script,"teach":teach,"speed":speed,"revision":if_revision})
        }
    };
    let result = workbench.post(
        &format!("/api/projects/{id}/ui/run"),
        message.as_object().unwrap().clone(),
    )?;
    if let Some(path) = save.filter(|_| result["passed"] == true) {
        let script = &result["script"];
        // Keep the saved recording within the same limit as `ui run`.
        // Indentation alone can triple the size of pressure sample arrays.
        let mut bytes = serde_json::to_vec_pretty(script)?;
        if bytes.len() > 1_000_000 {
            bytes = serde_json::to_vec(script)?;
        }
        fs::write(&path, bytes)?;
        return Ok(
            json!({"passed":true,"file":path,"steps":script["steps"].as_array().map(Vec::len),"warnings":result["warnings"]}),
        );
    }
    Ok(result)
}
