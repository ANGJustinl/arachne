# Run from source

[Home](../README.en.md)　[中文](development.zh-CN.md)

The browser workbench connects to a local service. Desktop builds target Apple Silicon Macs and Windows x64. [Source ZIP](https://github.com/AvroraCL/arachne/archive/refs/heads/main.zip) · [Mac packaging guide (Chinese)](../WORKBENCH.zh-CN.md#构建-mac-应用) · [Windows packaging guide (Chinese)](../WORKBENCH.zh-CN.md#windows-x64-桌面版)

Run the commands for your platform from the repository root. [Apple Silicon macOS](#apple-silicon-macos) · [Windows x64](#windows-x64) · [Linux](#linux)

### Apple Silicon macOS

Requires macOS 14+, Node.js 24+, current stable Rust (with Cargo), and Xcode Command Line Tools.

```sh
npm --prefix workbench/console ci
cargo run --locked --quiet --manifest-path workbench/console/native-paint/build-tools/Cargo.toml -- native
npm start
```

### Windows x64

Install Node.js 24+, the stable Rust MSVC toolchain, and Visual Studio C++ Build Tools, then run in PowerShell:

```powershell
npm.cmd run setup:win
npm.cmd run start:win
```

Open the [local workbench](http://127.0.0.1:8766/), choose **文件 → 打开工程文件** (File → Open Project File), and select a sample `.arcd` or project ZIP.

Open a second terminal and install Chromium for final renders. For optional OIDN denoising in final renders, also run the second command and enable denoising under Render Properties → Render Sampling.

```sh
npm --prefix workbench/console exec -- playwright-core install --only-shell chromium
npm --prefix workbench/console run install:oidn
```

### Linux

Tested on Ubuntu 26.04 x86_64. To run the browser workbench, install Node.js 24+ with npm, stable Rust with Cargo, and a web browser. On Ubuntu, `sudo apt install build-essential xz-utils` installs the build tools and the XZ decompressor.

**1. Build the native components and CLI from the repository root.**

```sh
npm --prefix workbench/console ci
cargo run --locked --quiet --manifest-path workbench/console/native-paint/build-tools/Cargo.toml -- native
```

**2. Start the workbench.** For modeling and material editing alone, just run `npm start`. The pinned Playwright version (1.58.2) cannot install Chromium Headless Shell on Ubuntu 26.04. To render the PNG below, set `ARACHNE_BROWSER` to the absolute path of your installed Chrome executable before starting the service.

```sh
export ARACHNE_BROWSER=/usr/bin/google-chrome
npm start
```

Open the [local workbench](http://127.0.0.1:8766/) and leave the service running. Press Ctrl+C in this terminal to stop it when you finish.

**3. Verify the CLI in a second terminal.** From the same repository root, point the CLI at the source workbench’s data directory and open a copy of the [vase sample](../examples/poster/vase.arcd).

```sh
export ARACHNE_DATA_DIR="$PWD/workbench/console/data"
./workbench/console/arachne project open examples/poster/vase.arcd --json
./workbench/console/arachne project list --json
```

Check that `dataDir` matches the directory printed at startup and the project list includes **釉彩 青花瓷瓶**. Set `ARACHNE_DATA_DIR` again in each new terminal, or pass `--data-dir workbench/console/data` to individual commands.

Replace both occurrences of `PROJECT_ID` with the `project` value returned by `project open`. In the same terminal, export a 256 × 320 test render and a GLB with materials. Use fresh output filenames for each run.

```sh
./workbench/console/arachne render start --project PROJECT_ID --width 256 --height 320 --samples 4 --output vase.png --json
./workbench/console/arachne export glb --project PROJECT_ID --size 1024 --output vase.glb --json
```

**Optional automated check.** Run `npm --prefix workbench/console run verify:native-render` in a terminal with `ARACHNE_BROWSER` set. The test starts a separate service and uses a temporary project to check the viewport, texture baking, and the PNG downloaded by the CLI.

## Batch material previews

After opening [M-01](../examples/m01/), list the projects and replace `ID` in the second command with the ID of your copy. Run both commands from the repository root. On Windows, use `.\workbench\console\arachne.exe` for the executable.

```sh
./workbench/console/arachne --data-dir workbench/console/data project list --json
./workbench/console/arachne --data-dir workbench/console/data material preview --project ID --all-slots --channel all --size 256 --output m01-preview
```

The new `m01-preview` directory contains **64 PNGs across 8 texture sets and 8 channels**, grouped by material. The `previews.json` manifest lists the revision, material names, and image paths. To compare just the shell and guards, replace `--all-slots` with `--slot Porcelain --slot Signal`. Choose a new directory for each run to preserve existing files.

**M-01 local benchmark** · On an Apple Silicon Mac, exporting all 64 previews at 256 × 256 offline took a median of **86 ms**. The benchmark opened a fresh copy of the bundled project for each run, discarded one warm-up, and timed five exports. Project opening and image verification were outside the timer. Every image matched across runs. Timings vary with hardware, geometry, and materials.

To reproduce the measurement, follow the [benchmark instructions](cli-modeling.md#对比命令行耗时) and run `project_bench` with `--archive ../../../examples/m01/M-01.arcd --all-slots --runs 5`.

[CLI examples](cli-modeling.md) · [Undo, redo, and save](cli-modeling.md#撤销重做与保存) (Chinese)
