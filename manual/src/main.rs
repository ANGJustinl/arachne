mod handoff;
mod paired;
mod study;
mod teaching;
use pulldown_cmark::{html, Event, Options, Parser};
use serde_json::{json, Value};
use std::{fs, path::Path};

const CHAPTERS: &[(&str, &str, &str, &str)] = &[
    ("index", "book", "手册首页", "Overview"),
    ("install", "download", "安装与首次启动", "Installation"),
    ("workspace", "layout", "工作区与导航", "Workspaces"),
    ("model", "cube", "建模与场景", "Modeling"),
    ("uv", "uv", "UV 编辑", "UV editing"),
    ("materials", "layers", "材质与图层", "Materials"),
    ("drawing", "pen", "二维绘制", "Drawing"),
    ("render", "camera", "相机、渲染与导出", "Rendering"),
    ("m01", "bot", "M-01 逐野号", "M-01 rover"),
    ("r17", "box", "R17 潮位站", "R17 tide station"),
    ("cli", "terminal", "AI 协作与 CLI", "Agents and CLI"),
    ("teaching", "terminal", "AI 教学模式", "AI teaching mode"),
    ("benchmark", "list", "CLI 与 MCP 实验", "CLI vs MCP"),
    ("handoff", "file", "涂装交接实验", "Livery handoff"),
    ("shortcuts", "keys", "快捷键速查", "Shortcuts"),
    ("help", "help", "常见问题", "Troubleshooting"),
];
const GROUPS: &[(usize, &str, &str)] = &[
    (0, "开始使用", "Get started"),
    (3, "工作流程", "Workflow"),
    (8, "实战教程", "Tutorials"),
    (10, "参考资料", "Reference"),
];
fn icon(id: &str) -> String {
    format!(r##"<svg aria-hidden="true" class="icon"><use href="assets/icons.svg#{id}"/></svg>"##)
}
fn md(s: &str) -> String {
    let mut out = String::new();
    html::push_html(&mut out, Parser::new_ext(s, Options::ENABLE_TABLES));
    out.replace("<table>", "<div class=table><table>")
        .replace("</table>", "</table></div>")
}
fn plain(s: &str) -> String {
    Parser::new_ext(s, Options::ENABLE_TABLES)
        .filter_map(|e| match e {
            Event::Text(x) | Event::Code(x) => Some(x.to_string()),
            _ => None,
        })
        .collect::<Vec<_>>()
        .join(" ")
}
fn write(path: &Path, s: &str) {
    fs::write(path, s).unwrap()
}
fn main() {
    let out = Path::new("public");
    if out.exists() {
        assert!(
            out.join(".nojekyll").is_file(),
            "Expected a generated manual/public directory"
        );
        fs::remove_dir_all(out).unwrap();
    }
    let assets = out.join("assets");
    fs::create_dir_all(&assets).unwrap();
    write(&out.join(".nojekyll"), "");
    for folder in ["static", "screens"] {
        for entry in fs::read_dir(folder).unwrap() {
            let file = entry.unwrap();
            if matches!(
                file.path().extension().and_then(|s| s.to_str()),
                Some("js" | "css" | "jpg" | "svg")
            ) {
                fs::copy(file.path(), assets.join(file.file_name())).unwrap();
            }
        }
    }
    for file in [
        "study-20261204.json",
        "q4-20261213.json",
        "handoff-v1.json",
        "handoff-freeze-v1.json",
        "paired-v5.json",
        "paired-receipts.json",
        "paired-lettering.json",
        "uv-lettering.json",
    ] {
        fs::copy(file, assets.join(file)).unwrap();
    }
    handoff::write_sheets(&assets);
    handoff::copy_gallery(&assets);
    for path in [
        "workbench/console/public/arachne-menubar.svg",
        "workbench/console/public/welcome-m01.jpg",
        "examples/m01/M-01.arcd",
        "examples/m01/M-01.png",
        "examples/tide-station-r17.zip",
        "docs/images/r17-tide-station.webp",
        "docs/images/r17-edit-zh-CN.webp",
        "docs/images/r17-edit-en.webp",
    ] {
        let src = Path::new("..").join(path);
        fs::copy(&src, assets.join(src.file_name().unwrap())).unwrap();
    }
    for next in [false, true] {
        for en in [false, true] {
            build(out, next, en);
        }
    }
}
// Keep a returning reader's chart controls and layout in sync with the page.
fn asset_version(bytes: &[u8]) -> String {
    use std::hash::{DefaultHasher, Hasher};
    let mut h = DefaultHasher::new();
    h.write(bytes);
    format!("{:016x}", h.finish())
}
fn build(out: &Path, next: bool, en: bool) {
    let style_version = asset_version(include_bytes!("../static/style.css"));
    let script_version = asset_version(include_bytes!("../static/site.js"));
    let t = |zh: &'static str, eng: &'static str| if en { eng } else { zh };
    let lang = t("zh", "en");
    let version = if next {
        t("0.2.0 开发版", "0.2.0 Development")
    } else {
        "0.1.0"
    };
    let prefix = if next { "next/" } else { "" };
    let path = format!("{}{}", prefix, t("", "en/"));
    let root = "../".repeat(path.matches('/').count());
    let dir = out.join(&path);
    fs::create_dir_all(&dir).unwrap();
    let mut operations: Value = serde_json::from_str(include_str!("../operations.json")).unwrap();
    if !next {
        operations["operations"]
            .as_array_mut()
            .unwrap()
            .retain(|op| op["development"] != true);
    }
    operations["version"] = json!(if next { "main" } else { "0.1.0" });
    write(
        &dir.join("operations.json"),
        &serde_json::to_string_pretty(&operations).unwrap(),
    );
    let mut key_md = String::new();
    let keys: Value = serde_json::from_str(include_str!("../shortcuts.json")).unwrap();
    for k in keys.as_array().unwrap() {
        key_md += &format!(
            "\n## {}\n\n| {} | {} |\n|---|---|\n",
            k[en as usize].as_str().unwrap(),
            t("操作", "Action"),
            t("快捷键", "Shortcut")
        );
        for item in k[2].as_array().unwrap() {
            if !next && item[4] == true {
                continue;
            }
            let key = if en && item[3].is_string() {
                &item[3]
            } else {
                &item[0]
            };
            key_md += &format!(
                "| {} | `{}` |\n",
                item[1 + en as usize].as_str().unwrap(),
                key.as_str().unwrap()
            );
        }
    }
    let name = |i: usize| if en { CHAPTERS[i].3 } else { CHAPTERS[i].2 };
    let mut index = Vec::new();
    let mut llms = format!("# Arachne {version}\n\n[CLI operations](operations.json)\n\n");
    if next {
        let guide = teaching::guide(lang).expect("AI teaching guide");
        write(&dir.join("teaching.json"), &guide.to_string());
        write(&dir.join("demo.json"), &guide["example"].to_string());
        llms += "[AI teaching guide and runnable example](teaching.json)\n\n";
    }
    for (i, &(slug, _, _, _)) in CHAPTERS.iter().enumerate() {
        let mut nav = String::new();
        let mut group = "";
        for (j, &(id, img, _, _)) in CHAPTERS.iter().enumerate() {
            if let Some(&(_, z, e)) = GROUPS.iter().find(|g| g.0 == j) {
                let label = t(z, e);
                if j <= i {
                    group = label;
                }
                nav += &format!("<h3>{label}</h3>");
            }
            nav += &format!(
                r#"<a href="{id}.html" {}>{}{}</a>"#,
                if i == j { "aria-current=page" } else { "" },
                icon(img),
                name(j)
            );
        }
        let mut text = fs::read_to_string(format!("{lang}/{slug}.md")).unwrap();
        let figures = (slug == "benchmark").then(|| study::figures(en));
        if let Some(items) = &figures {
            for f in items {
                text = text.replace(&format!("{{{{{}}}}}", f.tag), &f.table);
            }
        }
        if let Some((stable, development)) = text.split_once("{{development}}") {
            text = if next {
                format!("{stable}{development}")
            } else {
                stable.to_owned()
            };
        }
        for op in operations["operations"].as_array().unwrap() {
            text = text.replace(
                &format!("{{{{{}}}}}", op["id"].as_str().unwrap()),
                &format!("```sh\n{}\n```", op["command"].as_str().unwrap()),
            );
        }
        let deletion = if next {
            t("在建模视口或大纲选中一个或多个可编辑网格，按 `X` 打开删除菜单，或按 `Delete` / `Backspace` 直接删除。也可右击选择删除。编辑模式下按 `1`、`2`、`3` 选择顶点、边、面，删除顶点或边会连带移除相邻面。删空后可重新添加网格。按 `Ctrl / ⌘ + Z` 撤销。","Select editable meshes in the viewport or outliner. Press `X` for a menu, right-click or use `Delete` / `Backspace` directly. In Edit mode use `1`, `2` or `3` for vertices, edges or faces. Deleting vertices or edges removes incident faces. Add a new mesh to an empty scene or undo with `Ctrl / ⌘ + Z`.")
        } else {
            t("0.1.0 尚不支持直接删除网格物体或顶点、边、面。刚添加的物体可用 `Ctrl / ⌘ + Z` 撤销。仅需暂时隐藏时，在大纲点击眼睛图标。","0.1.0 does not support direct deletion of mesh objects, vertices, edges or faces. Undo a recent addition with `Ctrl / ⌘ + Z`. Use the outliner eye for temporary visibility.")
        };
        let note = if next {
            t("这里介绍 main 分支的 0.2.0 开发版。已发布的桌面安装包仍为 0.1.0。","This manual covers the 0.2.0 source on main. The current desktop downloads are still 0.1.0.")
        } else {
            t("本手册对应桌面版 0.1.0。使用仓库 main 分支时，可在顶部切换到开发版查看新功能。","This manual covers desktop 0.1.0. Switch to the development manual for changes on main.")
        };
        let uv_scope = if next {
            t("选中部分 UV 后，预览会按完整岛计数。勾选「只处理选中的 … 个岛」可固定其余岛。清空选区或取消勾选可处理整个纹理集。",
              "With a partial selection, the preview counts whole islands. Leave 只处理选中的 … 个岛 on to keep the rest fixed. Deselect all or clear the option to process the full texture set.")
        } else {
            t("两种操作都作用于当前纹理集的全部 UV。即使只选了一个岛，其他岛也会一起调整。",
              "Both operations affect every UV in the current texture set, even when only one island is selected.")
        };
        text = text
            .replace("{{uvScope}}", uv_scope)
            .replace("{{deletion}}", deletion)
            .replace("{{version}}", note)
            .replace("{{keys}}", &key_md);
        let stub = |tag: &str| format!("{{{{{tag}}}}}");
        let mut raw = text.clone();
        for (tag,zh,eng) in [
     ("downloads","[下载 0.1.0](https://github.com/AvroraCL/arachne/releases/tag/v0.1.0)","[Download 0.1.0](https://github.com/AvroraCL/arachne/releases/tag/v0.1.0)"),
     ("start","[安装](install.md) · [工作区](workspace.md) · [快捷键](shortcuts.md)","[Install](install.md) · [Workspace](workspace.md) · [Shortcuts](shortcuts.md)"),
     ("projects","[逐野号](m01.md) · [潮位站](r17.md)","[M-01](m01.md) · [R17](r17.md)"),
     ("tour","[搜索](assets/search.jpg) · [机位](assets/cameras.jpg) · [丝印](assets/top.jpg) · [材质](assets/material.jpg)","[Search](assets/search.jpg) · [Cameras](assets/cameras.jpg) · [Lettering](assets/top.jpg) · [Material](assets/material.jpg)"),
     ("stretch","[校正前](assets/stretch-before.jpg) · [打包预览](assets/stretch-packing.jpg) · [校正后](assets/stretch-after.jpg)","[Before](assets/stretch-before.jpg) · [Packing preview](assets/stretch-packing.jpg) · [After](assets/stretch-after.jpg)"),
     ("marks","[正视](assets/manual-mark.jpg) · [UV 贴图](assets/manual-uv.jpg)","[Surface proportions](assets/manual-mark.jpg) · [UV proportions](assets/manual-uv.jpg)"),
     ("compare","[改色前](assets/r-before.jpg) · [改色后](assets/r-after.jpg)","[Before](assets/r-before.jpg) · [After](assets/r-after.jpg)") ]{
      raw=raw.replace(&stub(tag),t(zh,eng));
   }
        raw = raw
            .replace(".html", ".md")
            .replace("](assets/", &format!("]({root}assets/"));
        if slug == "handoff" {
            let link = t("打开交互图集", "Open the interactive gallery");
            raw = raw.replacen(
                "\n## ",
                &format!("\n[{link}](handoff.html#gallery)\n\n## "),
                1,
            );
        }
        assert!(!raw.contains("{{"));
        write(&dir.join(format!("{slug}.md")), &raw);
        llms += &format!("- [{}]({slug}.md)\n", name(i));
        let mut sections = text.trim_start_matches("# ").split("\n## ");
        let (title, lead) = sections.next().unwrap().split_once('\n').unwrap();
        let mut body = String::new();
        let mut toc = String::new();
        let mut record = |anchor: &str, heading: &str, content: &str| {
            index.push(json!({"url":format!("{slug}.html{anchor}"),"title":title,"section":heading,"text":plain(content)}));
        };
        record("", "", lead);
        // Results have stable links of their own. Preserve #s1–#s5 for the protocol.
        let mut numbered = 0;
        for (k, part) in sections.enumerate() {
            let (heading, content) = part.split_once('\n').unwrap();
            let (id, html) = match (slug, k) {
                ("handoff", 0) => ("gallery".to_owned(), handoff::gallery(en) + &md(content)),
                ("handoff", 1) => {
                    let (summary, method) = content.trim().split_once("\n\n").unwrap();
                    (
                        "paired".to_owned(),
                        md(summary) + &paired::chart(en) + &md(method) + &paired::lettering(en),
                    )
                }
                ("handoff", 2) => (
                    "uv-fix".to_owned(),
                    md(content) + &paired::uv_comparison(en),
                ),
                ("handoff", 3) => ("usage".to_owned(), md(content) + &handoff::draft_chart(en)),
                ("handoff", 4) => (
                    "retest".to_owned(),
                    md(content) + &handoff::retest_chart(en),
                ),
                _ => {
                    numbered += 1;
                    (format!("s{numbered}"), md(content))
                }
            };
            toc += &format!(r##"<a href="#{id}">{heading}</a>"##);
            record(&format!("#{id}"), heading, content);
            body += &format!(
                r##"<section id="{id}"><h2><a href="#{id}">{heading}</a></h2>{html}</section>"##
            );
        }
        if let Some(items) = figures {
            for f in items {
                let table = md(&f.table);
                assert!(body.contains(&table));
                let label = t("查看数据表", "View data table");
                let chart = f.chart;
                let details = format!(
                    r#"<details class="numbers"><summary>{label}</summary>{table}</details>"#
                );
                body = body.replace(&table, &format!("{chart}{details}"));
            }
        }
        for (tag, html) in widgets(en) {
            body = body.replace(&format!("<p>{}</p>", stub(tag)), &html);
        }
        let mut pager = String::new();
        for (other, label, ic) in [
            (i.checked_sub(1), t("上一篇", "Previous"), "left"),
            (Some(i + 1), t("下一篇", "Next"), "right"),
        ] {
            if let Some(j) = other.filter(|&j| j < CHAPTERS.len()) {
                pager += &format!(
                    r#"<a href="{}.html" class="{ic}">{}<span><small>{label}</small>{}</span></a>"#,
                    CHAPTERS[j].0,
                    icon(ic),
                    name(j)
                );
            }
        }
        let header = if i == 0 {
            format!(
                r#"<div class="hero"><h1>{title}</h1>{}<a href="install.html" class="primary">{}{}</a></div>"#,
                md(lead),
                t("开始使用", "Get started"),
                icon("arrow")
            )
        } else {
            format!(
                r#"<div class="crumb"><a href="index.html">{}</a> {} {group}</div><h1>{title}</h1>{}"#,
                t("使用手册", "Manual"),
                icon("right"),
                md(lead)
            )
        };
        let search_label = t("搜索手册", "Search manual");
        let mut page = include_str!("page.html").to_string();
        for (key, value) in [
            ("title", title),
            ("slug", slug),
            ("style_version", &style_version),
            ("script_version", &script_version),
            ("header", &header),
            ("body", &body),
            ("toc", &toc),
            ("nav", &nav),
            ("pager", &pager),
            ("lang", t("zh-CN", "en")),
            ("version", version),
            ("manual", t("使用手册", "Manual")),
            ("other", t("English", "简体中文")),
            (
                "switch",
                &format!("{root}{prefix}{}{slug}.html", t("en/", "")),
            ),
            ("stable", &format!("{root}{}{slug}.html", t("", "en/"))),
            ("next", &format!("{root}next/{}{slug}.html", t("", "en/"))),
            ("dev", t("开发版", "Development")),
            ("search", search_label),
            ("onpage", t("本页目录", "On this page")),
            ("top", t("回到顶部", "Back to top")),
            ("source", t("阅读 Markdown", "View Markdown")),
            ("close", t("关闭", "Close")),
            ("menu", t("导航", "Navigation")),
            ("repo", t("项目仓库", "Repository")),
            ("filter", t("按操作或按键筛选", "Filter actions or keys")),
            ("feedback", t("反馈问题", "Report an issue")),
            ("notice", if next { note } else { "" }),
            ("root", &root),
        ] {
            page = page.replace(&stub(key), value);
        }
        assert!(!page.contains("{{"), "{slug}: missing template value");
        write(
            &dir.join(format!("{slug}.html")),
            &page.replace("assets/", &format!("{root}assets/")),
        );
    }
    write(&dir.join("llms.txt"), &llms);
    write(
        &dir.join("search.json"),
        &serde_json::to_string(&index).unwrap(),
    );
}

mod widgets;
use widgets::widgets;
