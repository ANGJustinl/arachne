# 工作台操作编排 v1

## 先试一次

打开 M-01 **副本**，选择「窗口 → 操作编排」，导入 [m01.json](../examples/ui/m01.json)，点击「回放」。打开「教学」会显示指针、反馈、数字渐变和字幕。关闭「教学」可快速执行同一份脚本。Esc 可中止后续步骤。脚本通过当前工作台实际修改工程，停止不会回滚已完成的操作。

也可以点「录制」，切换到材质工作区，展开 UDIM，改动画笔直径，再点「停止录制 → 存脚本」。录制器记录已登记控件的语义操作、视口姿态和撤销快捷键，合并连续搜索输入及视角调整。录制时请留意停止后的警告。画布笔触、拾取、任意拖拽、组合键选择和未登记控件无法完整录制。重复创建图层等操作会产生新 ID。重放含对象或图层 ID 的脚本需要相同的初始工程和对应 ID。

支持共享窗口和 VP8 编码的浏览器可用「录视频」，选择工作台标签或窗口。会重新执行一次教学并下载无声 WebM。请避免录入隐私信息。共享期间保持工作台在前台，保持窗口尺寸不变。若无该按钮，可使用下方隔离运行器。

## 从 CLI 驱动当前工作台

在面板上点「连接 CLI」。每个工程只允许一个页面接管。用 query 返回的工程修订号替换 N，用实际工程 ID 替换 ID。开发环境可追加 --data-dir 指定运行中服务的数据目录。

```sh
arachne ui query --project ID --prefix workspace. --json
arachne ui record --project ID --json
arachne ui stop --project ID --output my-flow.json --json
arachne ui run --project ID --from my-flow.json --if-revision N --teach --speed 1.25 --json
arachne ui cancel --project ID --json
arachne ui resume --project ID --json
```

不加 --teach 时默认快速执行。速度范围 0.1 到 8，只影响教学动作与字幕。关闭面板、切换工程或断开页面会断开连接。信任边界是本机用户，连接期间本机程序可向此工程提交操作。脚本不接受任意 JavaScript、选择器、文件路径或屏幕坐标。导入只做解析，请先检查来源与内容。

## 脚本

```json
{
  "version": 1,
  "steps": [
    {"op":"reveal","target":"texture.diameter","caption":"定位画笔直径"},
    {"op":"set","target":"texture.diameter","value":48},
    {"op":"assert","target":"texture.diameter","path":"value","equals":48},
    {"op":"checkpoint","name":"brush"}
  ]
}
```

脚本文件上限 1 MB、1–1000 步。每步可带 caption 和 timeout（毫秒，通常默认 15000，最大 120000）。本机通道的单次请求上限 10 分钟。检查点必须使用不重复的名称，允许字母、数字、下划线和连字符。

| 操作 | 行为 |
| --- | --- |
| reveal | 定位、滚动到目标。按需切工作区、打开编辑器，展开 UDIM 或图层搜索。多个可见目标同名会中止，可先最大化目标区域。 |
| click / set | 点击按钮或设置输入值。下拉项使用选项值，数值输入用 JSON 数字。可用 writes 为 0 或 1 来核对操作后的修订增量。它是事后检查，不能防止写入。 |
| view | value 可选 fit、selection、front、back、left、right、top、bottom、oblique 或录制的完整相机姿态。需要唯一可用视口，锁定相机时请先解锁。 |
| assert / wait | 按 path 与 equals 严格比较，分别为立即检查和等待条件成立。带 target 时检查控件的 visible、enabled、value、expanded、pressed 等属性。无 target 时可读 workspace、project、revision、viewportReady、camera.projection、layers、layer、slot、selection.0 和 paint 下的字段。对 paint 的 assert 还会回读服务端核对修订与值。 |
| checkpoint | 记录步骤、工程修订、工作区与视角。等待可见材质预览与重绘。隔离测试驱动另存截图。路径追踪收敛不在等待范围。 |
| pause | 按 ms 停留，最长 60000 毫秒。依赖状态时请用 wait。 |

query 只列当前可见的已登记控件。常用前缀有 workspace.、texture.、material.、image.、scene.、viewport.、timeline.、motion. 和 history.。例如 workspace.material、texture.size、material.opacity.图层ID、scene.object.物体ID、viewport.overlays、timeline.frame。动态面板需要先打开再查询。history.undo 和 history.redo 会自动打开菜单。

脚本按顺序执行，每次重新定位目标并等待工作台的写入队列。返回 trace、checkpoints 和首个失败步骤，断言失败附带 observed。执行失败时 CLI 返回非零。若 canResume 为真，排除原因后可以点「继续」或执行 resume。仅同一会话、同一工程修订及工作区可从失败步骤继续。已发出但结果不确定的操作、中止和断线不会自动重试。检查点是观察记录，不能恢复工程文件。需要可重复的初始状态时，每次从同一个归档恢复副本。

## 测试、录制和故障现场

在 workbench/console 下使用 Node 24、npm ci、已构建的原生工作台工具及 Playwright Chromium。可通过 ARACHNE_BROWSER 指定浏览器路径。默认使用仓库内 M-01 归档和示例，不连接正在编辑的工程。

```sh
node scripts/build-paint-kernel.mjs
npx --no-install playwright-core install --only-shell chromium
npm run verify:ui
npm run ui:run -- --out test-data/baseline
npm run ui:run -- --baseline test-data/baseline --out test-data/check --limit 0.002
npm run ui:run -- --from ../../examples/ui/m01.json --archive ../../examples/m01/M-01.arcd --video --speed 1.15 --out test-data/lesson
npm run ui:run -- --native --verify --out test-data/native
```

- 默认驱动在 Chromium 中点击、填写、选择真实控件，颜色输入由工作台派发输入事件。--native 用工作台内置派发方式，保留状态检查点，不做截图对比。--verify 另测 M-01 的录制、回放、修订保护、失败恢复与取消。
- --video 采集隔离页面，复用工作台视频编码和 WebM 封装，导出 lesson.webm 并解码抽帧。实际帧率受主机性能影响。
- 对比使用同环境下审核过的 1600 × 960 基准图。任一 RGBA 通道相差超过 12 的像素计入差异，默认超过 0.2% 失败。隐藏保存时间、动态资源统计和悬浮提示，保留保存状态、控件、模型和时间轴。超限时另存粉色差异图。不同系统、字体、渲染器请分别建基准。
- 默认输出 test-data/ui-report。report.json 记录轨迹、状态和对比结果。失败时尽可能保存 failure.png、failure.txt（无障碍树）、failure-project.json 和 script.json。分享前请检查工程内容和路径。Windows CI 在原生构建后的 npm test 中执行 --verify，诊断随 windows-workbench-screenshots 保留 7 天。像素基准需另行指定。

## 维护与扩展

Rust 的 ui 子命令复用现有工程锁和本地服务客户端。ui-channel.mjs 用每个工程独立的 SSE 会话、随机令牌和请求 ID 匹配回执。它不写工程，也不在重连后重发指令。普通工作台不加载录制器和演示层，录制监听只存活于录制期间。

ui-flow.mjs 负责脚本校验、顺序执行、等待和错误回执。ui-controls.mjs 按语义定位控件，沿用原有编辑器、命令、撤销与渲染链。ui-presentation.mjs 只读控件边界来绘制提示，数值补间只在演示层显示，最终值提交一次。ui-video.mjs 复用动画导出的 WebM 封装。浏览器测试驱动只在隔离运行器中注入，以一次性标记绑定当前控件实例。

扩展 SET 时先在对应编辑器登记稳定的 data-flow 名称和作用域，用持久 ID 区分对象。增加状态读取或独立类型的操作时，同步更新校验、录制、执行和验收用例。新语义不兼容时升级脚本版本，旧执行器会拒绝未知版本或步骤。
