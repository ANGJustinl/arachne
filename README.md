<div align="center">

<img src="docs/images/arachne-banner.jpg" alt="用阿拉克涅绘制的《织造》，丝线与代码碎片串起大理石胸像、瓷瓶和金马" width="100%">

# 阿拉克涅 Arachne

**免费开源的 3D 创作软件。** 直接在模型上画图案、调材质，做成海报或转台动画。

可以全程手动创作，也可以接入 AI 助手，指定它只改某一层。

**下载 0.2.0**　[Windows 安装版](https://github.com/AvroraCL/arachne/releases/download/v0.2.0/Arachne-0.2.0-windows-x64-setup.exe)　[Windows 便携版](https://github.com/AvroraCL/arachne/releases/download/v0.2.0/Arachne-0.2.0-windows-x64.zip)　[Mac 版](https://github.com/AvroraCL/arachne/releases/download/v0.2.0/Arachne-0.2.0-macos-arm64.zip)

[安装说明](#安装与更新)　[使用手册](https://avroracl.github.io/arachne/)　[English](README.en.md)

</div>

## 从海报里挑一个模型

下图是三张海报的局部。点击图下的链接，下载对应的 **3D 练习工程**，每个约 12 MB。

| ![《经纬》大理石胸像与蓝色网格](docs/images/poster-bust.jpg) | ![《釉彩》带有铜版画的描金瓷瓶](docs/images/poster-vase.jpg) | ![《驰骋》深蓝背景上的金马](docs/images/poster-horse.jpg) |
| :---: | :---: | :---: |
| [**经纬**　大理石胸像](examples/poster/bust.arcd?raw=true) | [**釉彩**　青花瓷瓶](examples/poster/vase.arcd?raw=true) | [**驰骋**　金马](examples/poster/horse.arcd?raw=true) |
| 按住 Shift 拖动右键，观察光影 | 分别开关版画、蓝线和金边 | 隐藏「鎏金」，露出白瓷 |

想改最上方的头图？下载 **分层海报工程**，在「绘制」里调整排版、丝线和故障效果。里面的模型已渲染成图片。

[宽幅头图（3∶1，35 MB）](examples/poster/Arachne-README.arcd?raw=true)　[社交分享图（2∶1，38 MB）](examples/poster/Arachne-Social.arcd?raw=true)　[图层说明与素材来源](examples/poster/)

## 只隐藏版画，保留金边

1. 下载上面的《釉彩》。启动阿拉克涅，点「打开工程文件」，选择 `vase.arcd`。
2. 切到「材质」，点右侧「阿拉克涅 铜版画」旁的眼睛。瓶身的版画消失，蓝线和金边保留。再点一次恢复。
3. 按住鼠标中键拖动，看看瓶身另一面。用滚轮放大，检查纹样细节。

![阿拉克涅 0.2.0 材质工作区，左侧是瓷瓶，右侧可分别开关描金、双弦纹和铜版画](docs/images/vase-workbench.jpg)

按 `Ctrl + S`（Mac 用 `⌘ + S`）保存到本机。打开工程文件会创建独立副本，原下载包保持不变。

## 接下来可以做什么

- **做自己的模型**　从立方体开始建模，或导入已有的 GLB、OBJ 模型。[建模入门](https://avroracl.github.io/arachne/model.html)
- **画一套涂装**　直接在模型上画，给不同部位加图案、划痕和磨损，再导出贴图。[材质绘制](https://avroracl.github.io/arachne/materials.html)
- **让作品转起来**　在「动画」里点「创建 360° 转台」，按空格预览，再导出视频。[动画与导出](https://avroracl.github.io/arachne/workspace.html#s6)
- **和 AI 一起改稿**　接入能运行命令的 AI 助手，让它只改指定图层。你可以在工作台里检查、接着画或撤销。[配置 AI 协作](https://avroracl.github.io/arachne/cli.html)

## 安装与更新

- **Windows 64 位**　运行安装程序。用便携版时先完整解压，再打开 `Arachne.exe`。两个版本均未签名。
- **Mac**　需要 Apple 芯片和 macOS 14 或更新版本。解压后将「阿拉克涅」拖进「应用程序」。此版本使用本地签名，未经 Apple 公证。

从 0.1.0 升级请手动安装一次 0.2.0。以后可在「设置 → 更新中心」管理更新和回滚。回滚软件会保留工程修改，切换版本前建议[导出工程备份](https://avroracl.github.io/arachne/install.html#s4)。

[发布说明](https://github.com/AvroraCL/arachne/releases/tag/v0.2.0)　[功能与快捷键](docs/features.zh-CN.md)　[反馈问题](https://github.com/AvroraCL/arachne/issues)

---

[从源码启动](docs/development.zh-CN.md)　[工作台详解](WORKBENCH.zh-CN.md)　[命令行](docs/cli-modeling.md)　[设计研究与实验](docs/research.zh-CN.md)　[GPL-3.0-only](LICENSE)　[第三方声明](THIRD_PARTY.md)
