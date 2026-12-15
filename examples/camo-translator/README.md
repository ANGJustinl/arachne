# Arachne × Camo Translator

在「窗口 → 纹理集 → UDIM → Camo Translator」导出多瓦片贴图。用同一目录的 Python 程序，或在支持 stdio 的 AI 助手里，检查贴图并调用 [Camo Translator 0.6 CLI](https://github.com/MinatoJT/WarThunder-Camo-Translator/releases/tag/v0.6) 生成自定义涂装。

这是可选示例，适配 Arachne 0.2.5。工作台仍负责绘制。面板从用户选定的准备报告读取材质槽和 UDIM，复用工作台的 `tilePng`，生成本地 ZIP。它不启动子进程，不开放新端口，也不要求安装 Python。Python 桥接程序在工作台之外运行，既能单独使用，也能由 MCP 客户端启动。两个软件间需手动传递模型和 ZIP。

## 先看示例

从本仓库根目录进入 `examples/camo-translator`，在 Windows PowerShell 中运行。使用 Python 3.12，示例目录需为空。

```powershell
py -3.12 -m venv .venv
$py = (Resolve-Path .\.venv\Scripts\python.exe).Path
& $py -m pip install -r requirements.txt
& $py example.py demo
$check = & $py bridge.py --settings demo/demo.json check Swatches swatches.zip | ConvertFrom-Json
& $py bridge.py --settings demo/demo.json png Swatches swatches.zip --check-id $check.check_id
```

示例用两块合成色板，不依赖游戏或 Camo CLI。查看 `demo/out/r7-*/png`，1001 应为红色，1002 应为青绿色。每块各有底色、金属度、粗糙度、法线。若要试用面板，可以在当前分支的工作台中导入 `demo/projects/Swatches/Painter.obj` 和配套 MTL，给两个瓦片分别设置底色，使用同目录准备报告。将新 ZIP 放到 `demo/inbox`，把上述命令中的 swatches.zip 换成实际文件名。

## 接入本地项目

1. 将 `settings.example.json` 复制为 `settings.json`。修改工作区和可执行文件的绝对路径。请指定 `camo-translator-cli.exe`。仅模型提取、查询载具和准备模型需要 `game_root`，这些命令读取本地游戏资源。可选的 `arachne_cli` 仅用于查询工程。
2. 运行 `& $py bridge.py list` 初始化工作区。将**完整的** Camo 项目复制到 `projects/项目名` 下，保留 project.json、prepare-report.json 及绘制模型。也可以先整理 OBJ 的 Reused 对象，把 OBJ 放进 `sources`，通过 MCP 创建新项目。
3. 把该工程的 Painter.obj 和 Painter.mtl 导入 Arachne，保留 UV 和材质槽。不要重新展开。绘制后展开 UDIM，点击 Camo Translator，选择同一份 prepare-report.json。确认对应的纹理集。未初始化的副槽可先切换至对应纹理集进行编辑。未绑定游戏贴图的槽需先在 Camo 侧处理。
4. 默认只导出底色。可勾选四通道。没有独立覆盖的瓦片沿用 Arachne 的共享图层，面板对多瓦片的共享底色另行提示。单包上限 512 MiB，可分槽导出。多包必须来自同一工程、修订和通道组合，且不能重复选槽。保存或移动 ZIP 到工作区的 `inbox`。
5. 通过下列命令检查并导出。将 MyDesign 和 ZIP 名换成实际值。检查输出中的 skipped、shared_color 和 scale。需要合并多个包时，两条命令中按相同顺序列出包名。

```powershell
& $py bridge.py inspect MyDesign
$check = & $py bridge.py check MyDesign Camo-r7-s0.zip | ConvertFrom-Json
$check
& $py bridge.py export MyDesign Camo-r7-s0.zip --check-id $check.check_id --size 4096
```

每次输出至 `out` 下的新目录。png 保留转换后的贴图，skin 中是 DDS、BLK 和 export-report.json。receipt.json 记录输入、跳过的槽、缺失 UV2 和冲突像素数。不会改写原工程或游戏目录。需要只生成 PNG 时将 export 换成 png。

## 用作 MCP 服务

参考 `codex.example.toml`，用本机的虚拟环境 Python 和 camo_mcp.py 绝对路径配置客户端。默认读取脚本旁的 settings.json。可在 args 追加 --settings 和指定配置的绝对路径。请仅使用可信的本地项目和程序。

| 工具 | 用途 |
| --- | --- |
| camo_list、arachne_projects | 列出工作区文件或查询已登记的 Arachne 工程 |
| camo_vehicles、camo_extract | 按关键词查找载具或将原 UV1 美术模型提取到新 ZIP |
| camo_prepare、camo_inspect | 从已整理的 OBJ 新建项目或查看槽位、复用及 UV2 检查摘要 |
| camo_check、camo_export | 先校验，再传入同一组参数和 check_id 导出。png_only=true 可跳过 Camo CLI |

可以向助手发出这样的请求。

> 检查 Swatches 的 swatches.zip。列出共享底色和跳过的槽。如果没有问题，只生成 PNG 并给我输出路径。

## 数据约定和边界

- ZIP 包含 manifest.json 和 s{槽索引}/{通道}.{UDIM}.png。清单记录 Arachne 工程 ID、修订、报告 SHA-256、源纹理集和目标材质槽。校验和可以发现输入变化，无法证明用户选对了模型或 UV 从未调整。
- `color` 转为 `Painter_槽名_BaseColor.1001.png` 等。金属度和粗糙度原样传递，最终打包由 Camo CLI 完成。默认假定输入为 OpenGL 法线，转 DirectX 时反转 G。已按 DirectX 绘制的瓦片，检查和导出都应指定 `--normal keep`。请在实际项目中核对凹凸方向和透明边缘。
- 只接受标准 8 位 PNG。每次最多 32 个包、合计 2 GiB 解压数据。按准备报告中的比例回写。面板不为未绑定的槽猜测游戏贴图，不自动重排 UV，也不处理 FBX 或 C4D 的导入。
- 桥接程序只将参数列表传给本机配置的可执行文件。提取和准备模型需要自行安装游戏。不随本示例提供游戏数据或第三方二进制文件。

## 回归测试

在示例目录用 `python -m unittest discover -s tests -v` 运行 Python 测试。测试包括真实 stdio 握手、工具发现、校验和 PNG 输出。验证 DDS 调用参数时使用替代回执。

在 workbench/console 运行 `node --test tests/camo-bridge.test.mjs`。测试覆盖单通道与四通道、共享底色、额外瓦片、修订变化和取消操作，不要求游戏环境。

Windows desktop 工作流还会在 Chromium 中打开纹理集面板，用模拟工程验证修订冲突、ZIP 下载和 Python 贴图像素。本地复现需要先安装工作台依赖、构建绘制内核并安装 Playwright Chromium。在 workbench/console 中设置 `$env:ARACHNE_CAMO_SMOKE='1'` 和 `$env:PYTHON=$py` 后再运行同一条 Node 测试命令。
