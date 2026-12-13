# Arachne CLI vs Blender MCP

**Which workflow used fewer tokens to get the job right?** In the December 4, 2026 study the CLI used fewer tokens to locate a layer, edit one material and model to specification. It failed all four lens revisions. The evidence supports savings on specific tasks only.

This page preserves the six pre-release tasks. The subsequent M-01 livery study uses a separate brief and scoring method.

[Lens rework retest](#s5) · Direct edits passed on all four full project copies.

[Compare M-01 designs](handoff.html) · [Three paired rounds of H06 and H07](handoff.html#paired)

## Six tasks

Four attempts per side. Relative to Blender MCP, bars to the right show CLI savings. Bars to the left show extra tokens used by the CLI.

{{paired}}

- **Q1 and Q2** located the latch layer in Twin Panels and checked roughness and mask status. The edit started on a fresh copy and changed roughness from 0.81 to 0.37 while preserving the mask, housing and other channels. The first Q2 MCP session accessed the CLI. Both runs count toward passes and costs. The pair is excluded from savings.
- **Q3** started with six screws sharing one material. Change metallic from 0.20 to 0.70 for four top screws and preserve the two side screws. The CLI used fewer output tokens twice and more twice.
- **Q4** moved a lens and inner ring 2 mm along the optical axis. The CLI got the displacement right but lost the camera and light on reopen. A position check alone would have missed the damage.
- **Q5 and Q6** built editable inspection drone models from scratch. Q5 checked dimensions, connections and separate parts. Q6 allowed artistic discretion. Both blinded AI reviews scored material readability at an average of 4/5 for A and 5/5 for B. Q6 savings apply to checklist completion only. Visual parity remains unproven.

## Time and failed attempts

All attempts count, including failures and the crossover. Median seconds run from task delivery to final response, including client startup and tool discovery. Blender was ready in advance. Evaluation renders and grading ran separately. Output per pass divides all output tokens by passes on that side. Zero passes leave the ratio undefined.

{{costs}}

## Audit the results

The same Mac and model (logged as `gpt-6.2-sol`, medium) ran all trials with Blender 5.2.3 LTS and MCP 2.4.1 on side B. Each side went first twice per task. Fresh sessions had 600 seconds each and could inspect help, batch actions and verify results. Both modeling tasks restarted after a screenshot directory fix. Two completed attempts and one interrupted attempt from the earlier batch are outside these 48 runs.

[Download 48 runs and 458 request records](assets/study-20261204.json) · [Inspect the Rust calculations](https://github.com/AvroraCL/arachne/blob/main/manual/src/study.rs)

1. Match IDs by task and repetition. For example, `Q1-1-A` pairs with `Q1-1-B`. Both runs must pass and respect the assigned interface. This leaves 19 pairs.
2. Read each request using `request_columns`. Total tokens equal input plus output, including repeated context. Cached tokens are part of input and reasoning tokens are part of output. Count each once. Sessions may share cached prefixes. Token counts alone do not establish monetary savings.
3. A denotes Arachne CLI and B denotes Blender MCP. For totals and outputs separately, calculate `(1 − A ÷ B) × 100%` within each pair, then take the median per task. At most four pairs per task support descriptive results only. Comparing different hosts with one model cannot isolate protocol effects.

## M-01 livery handoff

**One agent designs a livery. A fresh agent revises it using only the project.** Compare the finished work, continued editability and tokens per accepted delivery.

[See both briefs, handoff rules and blind scoring](handoff.html) · [Download the pilot plan](assets/handoff-v1.json)

The M-01 pilot ended early on 13 December 2026 with 16 drafts and two revisions submitted. Incomplete checks and the absence of blind review prevent a comparison of tokens per accepted commission. The earlier measurements and fixed-command retest remain separate.

## Lens rework retest · December 13, 2026

**The full project preserved the camera and light.** We rebuilt the CLI from [main commit 7da77ac](https://github.com/AvroraCL/arachne/commit/7da77ac32cc585e4b037f46ab12f3f71b5d27a9c) and reused the December 4 Q4 fixture, scene reader and grader. Each saved project reopened in a separate data directory. Blender 5.2.3 LTS then read the restored model.

{{retest}}

All five full projects yielded byte-identical model files. The lens and ring each moved about 2.00004 mm inward. Lateral deviation stayed below 0.00005 mm against a tolerance of 0.05 mm. The other 51 objects stayed unchanged. Checks covered camera position, orientation, focal length and clipping planes, light position, color and intensity, the fixed mount, materials and side marker UVs.

**Use the full project for revisions.** This modeling source omits the camera and light. Rebuilding from that source alone produced a GLB identical byte for byte to the historical failure. The example uses the mount’s local negative Y axis. Check the axis before applying it to another model.

```sh
arachne part transform --archive scene.zip --output revised.zip --name Lens --name "Lens rim" --relative-to "Lens mount" --translate=0,-0.002,0 --json
```

[Inspect individual checks and file hashes](assets/q4-20261213.json). Fixed commands tested project integrity. This check did not measure agent tool choice or token use. It leaves the original results intact and falls outside the livery handoff pilot.
