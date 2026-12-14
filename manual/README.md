# 阿拉克涅在线手册

[正式版](https://avroracl.github.io/arachne/) · [开发版](https://avroracl.github.io/arachne/next/) · [English](https://avroracl.github.io/arachne/en/)

在此目录使用稳定版 Rust、Python 3.9+。构建时仅复制指定的公开工程和图像。生成目录 `public/` 由构建器维护，请将源文件放在该目录之外。

```sh
cargo run --locked
python3 verify.py
python3 -m http.server 8784 --bind 127.0.0.1 --directory public
```

在浏览器打开 http://127.0.0.1:8784/ 。可选的 `node test.mjs` 使用工作台已有的 Playwright 与 Chromium 测试搜索、移动导航、版本切换与教程。可用 `ARACHNE_BROWSER` 指定 Chromium 可执行文件。

- 在 `zh/` 和 `en/` 同步编辑 Markdown。每篇从一个一级标题开始，接简介和二级标题。章节顺序决定锚点编号。新增章节时同步更新 `src/main.rs` 中的导航与分组。
- 已发布内容与开发版共用正文。尚未发布的变更用版本条件处理，用 `{{development}}` 标出仅开发版可见的后续章节。快捷键表第五项为 true 的条目仅用于开发版。
- `operations.json` 是 CLI 示例的唯一来源。用副本检查命令和回执后再更新。每版生成全文索引、Markdown、`llms.txt` 与操作描述。
- `zh/teaching.md` 与 `en/teaching.md` 供智能体直接阅读。两版的 `teaching.json` 和 `arachne ui guide --json` 由同一份 Rust 代码生成，首个 JSON 代码块会成为可下载的 `demo.json`。修改时请用 M-01 副本执行该示例，并重新构建 CLI。
- `screens/` 原图来自仓库示例 M-01 和 R17 的工作台截图。R17 两张图使用同一机位和不同面漆颜色。

## 自动发布

每次推送到 `main`，[Publish Arachne manual](https://github.com/AvroraCL/arachne/actions/workflows/manual.yml) 都会用 Rust 重新生成中英文手册，检查站内链接，并将 `manual/public/` 发布到 GitHub Pages。检查失败时保留上一次发布的站点。手册发布不修改软件版本，也不创建 GitHub Release。

修改功能时，请在同一次提交中更新对应章节。工作流只负责构建和发布，正文由维护者编写。

在 [revision.txt](https://avroracl.github.io/arachne/revision.txt) 可以查看当前网站对应的提交。需要重新发布时，在上述工作流页面选择 **Run workflow**，分支选 `main`。仓库的 Pages 来源应保持 **GitHub Actions**。旧的 `gh-pages` 分支仅保留历史静态文件。

## CLI 与 MCP 效率实验

[中文实验页](https://avroracl.github.io/arachne/benchmark.html) 和[英文实验页](https://avroracl.github.io/arachne/en/benchmark.html) 由同一份数据生成。运行 `cargo test --locked` 检查配对、失败与负节省率，再按上方步骤构建。

`study-20261204.json` 保存按冻结顺序排列的历史样本。每条记录的 `requests` 按文件开头的 `request_columns` 排列，构建时逐列相加核对。编号后缀 A 为 CLI，B 为 MCP。`pair_eligible` 记录入口合规性，独立于验收结果 `passed`。Q6 的 `material_scores` 按评审顺序记录两次材质辨识度评分。新批次应使用独立文件，保留原始失败记录。公开数据只包含实验配置、验收与用量，勿提交会话标识、个人路径或对话原文。

[H06、H07 复测](https://avroracl.github.io/arachne/handoff.html#paired) 使用 `paired-v5.json` 的顺序和 `paired-receipts.json` 的逐次用量。每端按模型取三次中位数，再相加。默认扣除缓存输入，输出中已经包含推理用量。图表的差异为相对 Blender MCP 的增减百分比，负值表示 CLI 较低。缺少回执时保留该轮，相关中位数和合计显示为破折号。原实验和早期仅复测 CLI 的记录单列。

首稿对照下方的字高来自 `paired-lettering.json`，以 1024 × 768 正交原图测量。两侧按同一比例裁切显示。该项属于事后检查，不改变原始回执、配对或用量统计。

[UV 拉伸修复前后](https://avroracl.github.io/arachne/handoff.html#uv-fix) 使用 `uv-lettering.json` 和 `screens/handoff/uv-*.png`。每轮包含修复前、按原字距修复、统一字距和相对文字框三组左右视图。发布图去掉渲染日志和本机路径，保留原图的压缩像素数据。核对时用 `source_sha256` 对应原始 PNG，用 `published_sha256` 对应公开文件。
