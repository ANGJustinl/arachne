# 从源码启动

[返回首页](../README.md)　[English](development.en.md)

浏览器版连接本机服务，桌面版支持 Apple Silicon Mac 和 Windows x64。[源码 ZIP](https://github.com/AvroraCL/arachne/archive/refs/heads/main.zip) · [Mac 打包说明](../WORKBENCH.zh-CN.md#构建-mac-应用) · [Windows 打包说明](../WORKBENCH.zh-CN.md#windows-x64-桌面版)

需要 Node.js 24+（含 npm）和稳定版 Rust（含 Cargo）。在仓库根目录执行对应平台的命令。

| 平台 | 编译工具 |
| --- | --- |
| Apple Silicon Mac（macOS 14+） | Xcode Command Line Tools |
| Windows x64 | Rust MSVC 工具链和 Visual Studio C++ 生成工具 |
| Linux x64（已在 Ubuntu 26.04 验证） | 在 Ubuntu 上运行 `sudo apt install build-essential xz-utils` |

**macOS / Linux**

```sh
npm --prefix workbench/console ci
cargo run --locked --quiet --manifest-path workbench/console/native-paint/build-tools/Cargo.toml -- native
npm start
```

**Windows PowerShell**

```powershell
npm.cmd run setup:win
npm.cmd run start:win
```

启动后打开[本机工作台](http://127.0.0.1:8766/)，选择「文件 → 打开工程文件」，载入示例 `.arcd` 或工程 ZIP。

## 渲染配置

建模和材质编辑可直接使用上面的启动命令。正式出图需要 Chromium 或 Chrome。

- **安装 Chromium**　保持服务运行，在仓库根目录新开终端，运行 `npm --prefix workbench/console exec -- playwright-core install --only-shell chromium`。
- **使用本机 Chrome**　仓库锁定的 Playwright 1.58.2 无法在 Ubuntu 26.04 上安装 Chromium Headless Shell。可在运行 `npm start` 前执行 `export ARACHNE_BROWSER=/usr/bin/google-chrome`，按需替换为本机可执行文件的绝对路径。若服务已经启动，先按 Ctrl+C 停止服务，设置变量后再启动。

如需 OIDN 降噪，运行 `npm --prefix workbench/console run install:oidn`，再在「渲染属性 → 渲染采样」中开启降噪。

## 验证 CLI

保持工作台运行，在仓库根目录另开终端。将 CLI 指向工作台的数据目录，再打开[瓷瓶示例](../examples/poster/vase.arcd)的独立副本。以下命令使用 sh。Windows PowerShell 用户请将第一行换为 `$env:ARACHNE_DATA_DIR = "$PWD/workbench/console/data"`。

```sh
export ARACHNE_DATA_DIR="$PWD/workbench/console/data"
./workbench/console/arachne project open examples/poster/vase.arcd --json
./workbench/console/arachne project list --json
```

确认 `dataDir` 与服务启动时打印的目录一致，工程列表中有「釉彩 青花瓷瓶」。新开终端时需重新设置 `ARACHNE_DATA_DIR`，也可以在单条命令中加 `--data-dir workbench/console/data`。

将下方两处 `PROJECT_ID` 替换为 `project open` 返回的 `project` 值。在同一终端导出一张 256 × 320 的测试图和一个带材质的 GLB。再次运行时请换用新的输出文件名。

```sh
./workbench/console/arachne render start --project PROJECT_ID --width 256 --height 320 --samples 4 --output vase.png --json
./workbench/console/arachne export glb --project PROJECT_ID --size 1024 --output vase.glb --json
```

**可选的自动化验证。** 使用本机 Chrome 时，请先在测试终端中设置 `ARACHNE_BROWSER`。运行 `npm --prefix workbench/console run verify:native-render`。测试会启动独立服务，在临时工程中检查视口、贴图烘焙和 CLI 下载的 PNG。

## 批量预览材质

打开 [M-01](../examples/m01/) 后，先查询工程列表，把第二条命令中的 `ID` 换成该副本的工程 ID。以下命令从仓库根目录运行。Windows 用户可将程序路径换为 `.\workbench\console\arachne.exe`。

```sh
./workbench/console/arachne --data-dir workbench/console/data project list --json
./workbench/console/arachne --data-dir workbench/console/data material preview --project ID --all-slots --channel all --size 256 --output m01-preview
```

命令会新建 `m01-preview`，按材质分目录保存 **8 套 × 8 通道，共 64 张 PNG**。`previews.json` 记录修订号、材质名和图片路径。只想对比机身和护套时，把 `--all-slots` 换成 `--slot Porcelain --slot Signal`。再次运行请换一个新目录，已有文件不会被覆盖。

**M-01 本机实测** · 在 Apple Silicon Mac 上用仓库中的工程包测试，每轮打开新副本，预热一次后测量 5 轮。离线导出全部 64 张 256 × 256 预览图的中位耗时为 **86 毫秒**，不含打开工程和核对图片的时间。各轮图片逐张校验一致。耗时会随硬件、模型和材质变化。

按[测速说明](cli-modeling.md#对比命令行耗时)运行 `project_bench`，使用参数 `--archive ../../../examples/m01/M-01.arcd --all-slots --runs 5`。

[更多命令与返工示例](cli-modeling.md) · [撤销、重做与保存](cli-modeling.md#撤销重做与保存)
