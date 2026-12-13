# AI 协作与命令行

让智能体先读工程，再明确允许修改的图层和通道。下面的例子只修改 R17 面漆的颜色，粗糙度、磨损和丝印都要保留。

## 安装 CLI

- Mac 将应用移入「应用程序」，在解压后的发布包目录运行 `sh install-cli.sh`。
- Windows 在安装目录打开 PowerShell，运行 `.\Install-CLI.ps1`，再重新打开终端。

执行 `arachne --help` 确认终端能找到工具。打开 [R17 副本](r17.html)，保存当前工程。在「文件 → 工程详情」找到工程 ID。以下命令中的 `PROJECT_ID` 与 `REVISION` 都需要替换为实际值。

## 查询后写入

先查询目标图层。核对回执中的 `project`、`revision` 和 `slots`。只有 `editability.color.editable` 为真、没有写入阻碍时，才继续操作。

{{inspect}}

把下一条命令中的 `REVISION` 换成刚读到的修订号。`--if-revision` 可以拦截已经过期的修改。

{{set}}

## 验证与撤销

检查 `before`、`after` 和 `changes`，再次运行查询。确认只有 `values.color` 改变，颜色回读为 `#824c32`。如果已经是目标颜色，无需再次写入。

收到 `conflict` 时停止，重新读取并核对其他人的修改。`driven_channel` 表示参数受其他输入驱动。要恢复上一步，先检查历史，确认最后一步属于本次任务，再用当前修订号撤销。

{{history}}

{{undo}}

撤销与重做会更新工作副本。回到工作台检查后，按 `Ctrl / ⌘ + S` 保存。

## 给智能体的资料

[结构化操作说明](operations.json) 提供参数、前置条件、命令、验证字段和失败处理。[纯文本目录](llms.txt) 指向当前版本的 Markdown 原文。更多示例见[建模 CLI 参考](https://github.com/AvroraCL/arachne/blob/main/docs/cli-modeling.md)。

[查看 Arachne CLI 与 Blender MCP 的效率实验](benchmark.html)

{{development}}
## 离线绘制与检查

以下命令适用于 main 开发版。打开一份 M-01 副本，将下文的 `PROJECT_ID` 换成副本 ID。用 `--brief` 获取精简回执，用 `--json` 查看完整信息。

{{summary}}

将下列内容存成 `shapes.json`。坐标以贴图左上角为原点，向右、向下递增。框的顺序为左、上、右、下，范围为 0 到 1。`region` 会把图形坐标映射到局部框内，条带宽度按框的短边计算。

```json
[
  {"name":"Base","rect":[0.64,0.25,0.75,0.38],"color":"#19202b","roughness":0.8},
  {"name":"Band","region":[0.64,0.25,0.75,0.38],"stripe":[[0.1,0.5],[0.9,0.5]],"width":0.05,"color":"#60D9C5"}
]
```

{{uvDraw}}

若交付尺寸为 2048 像素，可给每项指定 `region`，再加 `--region-grid 2048` 将区域向内对齐完整像素，减少缩图串色。

每项生成一个独立填充层和 UV 蒙版。整批可一次撤销，每个材质槽最多 64 层，已有图层也计入。未指定的通道保持原样。多边形和折线示例见 `draw --help`。

用 `--fit` 把可编辑文字等比放入指定框。文字位于主材质槽。

{{fitText}}

下面两条命令分别截取 4K 贴图的一部分、输出左侧和右侧及斜前视图。请使用新的文件名。模型预览采用固定光照和 512 像素颜色贴图，未绘制的材质槽显示为中性灰。最终光照与反射请在工作台检查。

{{crop}}

{{proof}}
