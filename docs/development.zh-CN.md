# 从源码启动

[返回首页](../README.md)　[English](development.en.md)

浏览器版连接本机服务，桌面版支持 Apple Silicon Mac 和 Windows x64。[源码 ZIP](https://github.com/AvroraCL/arachne/archive/refs/heads/main.zip) · [Mac 打包说明](../WORKBENCH.zh-CN.md#构建-mac-应用) · [Windows 打包说明](../WORKBENCH.zh-CN.md#windows-x64-桌面版)

在仓库根目录执行对应平台的命令。[Apple Silicon macOS](#apple-silicon-macos) · [Windows x64](#windows-x64) · [Linux](#linux)

### Apple Silicon macOS

需要 macOS 14+、Node.js 24+、当前稳定版 Rust（含 Cargo）和 Xcode Command Line Tools。

```sh
npm --prefix workbench/console ci
cargo run --locked --quiet --manifest-path workbench/console/native-paint/build-tools/Cargo.toml -- native
npm start
```

### Windows x64

安装 Node.js 24+、稳定版 Rust MSVC 工具链与 Visual Studio C++ 生成工具，在 PowerShell 中运行：

```powershell
npm.cmd run setup:win
npm.cmd run start:win
```

启动后打开[本机工作台](http://127.0.0.1:8766/)，选择「文件 → 打开工程文件」，载入示例 `.arcd` 或工程 ZIP。

在新终端中运行第一条命令，为正式出图安装 Chromium。要在正式出图时使用 OIDN，再运行第二条命令，并在「渲染属性 → 渲染采样」中单独开启降噪。

```sh
npm --prefix workbench/console exec -- playwright-core install --only-shell chromium
npm --prefix workbench/console run install:oidn
```

### Linux

以下步骤已在 Ubuntu 26.04 x86_64 上验证。准备 Node.js 24+（含 npm）、稳定版 Rust（含 Cargo）和浏览器。Ubuntu 用户可用 `sudo apt install build-essential xz-utils` 安装编译工具和 XZ 解压工具。

**1. 在仓库根目录构建原生组件和 CLI。**

```sh
npm --prefix workbench/console ci
cargo run --locked --quiet --manifest-path workbench/console/native-paint/build-tools/Cargo.toml -- native
```

**2. 启动浏览器工作台。** 只做建模和材质编辑时，直接运行 `npm start` 即可。在 Ubuntu 26.04 上，仓库锁定的 Playwright 1.58.2 无法安装 Chromium Headless Shell。要渲染下文的 PNG，请在启动服务前将 `ARACHNE_BROWSER` 设为本机 Chrome 可执行文件的绝对路径。

```sh
export ARACHNE_BROWSER=/usr/bin/google-chrome
npm start
```

打开[本机工作台](http://127.0.0.1:8766/)，保持服务运行。结束时在此终端按 Ctrl+C。

**3. 在另一个终端验证 CLI。** 回到同一仓库根目录，将 CLI 指向源码工作台的数据目录，再打开[瓷瓶示例](../examples/poster/vase.arcd)的独立副本。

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

**可选的自动化验证。** 在设置了 `ARACHNE_BROWSER` 的终端中运行 `npm --prefix workbench/console run verify:native-render`。测试会启动独立服务，在临时工程中检查视口、贴图烘焙和 CLI 下载的 PNG。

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
