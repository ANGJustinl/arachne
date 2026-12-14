<div align="center">

<img src="docs/images/arachne-banner.jpg" alt="Made in Arachne. Threads and fragments of code connect a marble bust, a ceramic vase and a golden horse." width="100%">

# Arachne

**Free, open-source 3D software for your desktop.** Paint directly on models, change surface finishes and turn your work into posters or turntable animations.

Work by hand or connect an AI assistant and ask it to edit just one layer.

**Download 0.2.0**　[Windows installer](https://github.com/AvroraCL/arachne/releases/download/v0.2.0/Arachne-0.2.0-windows-x64-setup.exe)　[Windows portable](https://github.com/AvroraCL/arachne/releases/download/v0.2.0/Arachne-0.2.0-windows-x64.zip)　[Mac](https://github.com/AvroraCL/arachne/releases/download/v0.2.0/Arachne-0.2.0-macos-arm64.zip)

[Installation](#installation-and-updates)　[Manual](https://avroracl.github.io/arachne/en/)　[简体中文](README.md)

</div>

## Pick a model from the posters

These details come from three finished posters. Use the links below each image to download a **3D practice project** (about 12 MB each).

| ![Marble bust with blue wireframe strips](docs/images/poster-bust.jpg) | ![Gilt ceramic vase with a blue engraving](docs/images/poster-vase.jpg) | ![Golden horse against deep blue](docs/images/poster-horse.jpg) |
| :---: | :---: | :---: |
| [**Marble bust**](examples/poster/bust.arcd?raw=true) | [**Ceramic vase**](examples/poster/vase.arcd?raw=true) | [**Golden horse**](examples/poster/horse.arcd?raw=true) |
| Shift + right-drag to move the light | Toggle the print, bands and trim | Hide 鎏金 to reveal white porcelain |

To edit the banner at the top, open a **layered poster project** in Drawing (绘制). You can change the layout, threads and glitch effects. The models appear as rendered images in these files.

[Wide banner (3:1, 35 MB)](examples/poster/Arachne-README.arcd?raw=true)　[Social preview (2:1, 38 MB)](examples/poster/Arachne-Social.arcd?raw=true)　[Layers and credits](examples/poster/)

## Try hiding the print on the vase

1. Download the ceramic vase above. Start Arachne, choose Open Project File (打开工程文件) and select `vase.arcd`.
2. Switch to Material (材质). Click the eye next to **阿拉克涅 铜版画** on the right. The print disappears, leaving the blue bands and gold trim intact. Click again to restore it.
3. Drag with the middle mouse button to see the other side of the vase. Scroll to zoom in on the print.

![Arachne 0.2.0 showing the ceramic vase beside separate layers for the gold trim, blue bands and print](docs/images/vase-workbench.jpg)

Press `Ctrl + S` (`⌘ + S` on Mac) to save your local copy. Opening a project creates a separate copy and leaves the downloaded file intact.

## What to try next

- **Model an object.** Start with a cube or import an existing GLB or OBJ file. [Modeling basics](https://avroracl.github.io/arachne/en/model.html)
- **Paint a custom finish.** Add graphics, scratches and wear to individual parts, then export texture maps. [Material painting](https://avroracl.github.io/arachne/en/materials.html)
- **Show every angle.** In Animation (动画), choose 创建 360° 转台, press Space to preview the turntable and export a video. [Animation and export](https://avroracl.github.io/arachne/en/workspace.html#s6)
- **Work with AI.** Connect an assistant that can run commands. Ask it to change a specific layer, then review, refine or undo the edit in the workbench. [Set up an assistant](https://avroracl.github.io/arachne/en/cli.html)

## Installation and updates

- **Windows x64** — Run the installer or extract the entire portable ZIP and launch `Arachne.exe`. Both builds are unsigned.
- **Mac** — Requires Apple Silicon and macOS 14 or later. Extract the ZIP and drag 阿拉克涅 to Applications. The app is ad hoc signed and has not been notarized by Apple.

If you use 0.1.0, install 0.2.0 manually once. Manage future updates and rollbacks in Settings → Update Center. App rollbacks preserve project edits. [Export a backup](https://avroracl.github.io/arachne/en/install.html#s4) before switching versions.

[Release notes](https://github.com/AvroraCL/arachne/releases/tag/v0.2.0)　[Features and shortcuts](docs/features.en.md)　[Report an issue](https://github.com/AvroraCL/arachne/issues)

---

[Run from source](docs/development.en.md)　[Workbench guide (Chinese)](WORKBENCH.zh-CN.md)　[CLI (Chinese)](docs/cli-modeling.md)　[Research and experiments](docs/research.en.md)　[GPL-3.0-only](LICENSE)　[Third-party notices](THIRD_PARTY.md)
