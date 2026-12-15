# Run from source

[Home](../README.en.md)　[中文](development.zh-CN.md)

The browser workbench connects to a local service. Desktop builds target Apple Silicon Macs and Windows x64. [Source ZIP](https://github.com/AvroraCL/arachne/archive/refs/heads/main.zip) · [Mac packaging guide (Chinese)](../WORKBENCH.zh-CN.md#构建-mac-应用) · [Windows packaging guide (Chinese)](../WORKBENCH.zh-CN.md#windows-x64-桌面版)

Install Node.js 24+ with npm and stable Rust with Cargo. Run the commands for your platform from the repository root.

| Platform | Build tools |
| --- | --- |
| Apple Silicon Mac (macOS 14+) | Xcode Command Line Tools |
| Windows x64 | Rust MSVC toolchain and Visual Studio C++ Build Tools |
| Linux x64 (tested on Ubuntu 26.04) | On Ubuntu, run `sudo apt install build-essential xz-utils` |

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

Open the [local workbench](http://127.0.0.1:8766/), choose **文件 → 打开工程文件** (File → Open Project File), and select a sample `.arcd` or project ZIP.

## Rendering setup

The startup commands above are enough for modeling and material editing. Final renders require Chromium or Chrome.

- **Install Chromium.** Leave the service running and run `npm --prefix workbench/console exec -- playwright-core install --only-shell chromium` in a second terminal at the repository root.
- **Use an installed copy of Chrome.** The pinned Playwright version (1.58.2) cannot install Chromium Headless Shell on Ubuntu 26.04. Run `export ARACHNE_BROWSER=/usr/bin/google-chrome` before `npm start`, adjusting the absolute path to your Chrome executable. If the service is already running, press Ctrl+C, set the variable and restart it.

For optional OIDN denoising, run `npm --prefix workbench/console run install:oidn` and enable denoising under Render Properties → Render Sampling.

## Verify the CLI

Leave the workbench running and open a second terminal at the repository root. Point the CLI at the workbench’s data directory and open a copy of the [vase sample](../examples/poster/vase.arcd). The commands below use sh. In Windows PowerShell, replace the first line with `$env:ARACHNE_DATA_DIR = "$PWD/workbench/console/data"`.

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

**Optional automated check.** If you use an installed copy of Chrome, set `ARACHNE_BROWSER` in the test terminal first. Run `npm --prefix workbench/console run verify:native-render`. The test starts a separate service and uses a temporary project to check the viewport, texture baking, and the PNG downloaded by the CLI.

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
