# AI agents and the CLI

Ask an agent to read the project and state which layer and channel it may change. This example edits the R17 paint color while preserving roughness, wear and lettering.

## Install the CLI

- On Mac, move the app to Applications and run `sh install-cli.sh` from the extracted package directory.
- On Windows, run `.\Install-CLI.ps1` in PowerShell from the installation folder. Reopen your terminal.

Run `arachne --help` to check the installation. Open an [R17 copy](r17.html), save it and find its ID under 文件 → 工程详情. Replace `PROJECT_ID` and `REVISION` below with actual values. Keep the layer name in Chinese.

## Inspect before writing

Read the target layer. Match `project`, `revision` and `slots` in the response. Continue only if `editability.color.editable` is true and no write blocker is present.

{{inspect}}

Replace `REVISION` in the next command with the revision just read. The `--if-revision` flag prevents stale writes.

{{set}}

## Verify and undo

Inspect `before`, `after` and `changes`. Repeat the query. Only `values.color` should have changed, with `#824c32` as the new color. Skip the write if the current value already matches.

On `conflict`, stop, reread and inspect intervening work. A `driven_channel` is controlled by another input. To revert, check history, confirm that the latest operation belongs to this task and use the current revision to undo it.

{{history}}

{{undo}}

Undo and redo update the working copy. Review the result in the app before saving with `Ctrl / ⌘ + S`.

## Agent resources

The [operation reference](operations.json) lists arguments, preconditions, commands, checks and failure handling. The [plain-text index](llms.txt) links to Markdown for the selected version. See the [modeling CLI reference](https://github.com/AvroraCL/arachne/blob/main/docs/cli-modeling.md) for more examples.

[Compare Arachne CLI and Blender MCP efficiency](benchmark.html)

{{development}}
## Offline drawing and inspection

These commands require the development CLI on main. Open a working copy of M-01 and replace `PROJECT_ID` with its ID. Use `--brief` for short receipts or `--json` for full results.

{{summary}}

Save the following as `shapes.json`. Coordinates run from 0 to 1, right and down from the top left. Boxes use left, top, right, bottom order. With `region`, coordinates are relative to that box and stripe width is a fraction of its shorter side.

```json
[
  {"name":"Base","rect":[0.64,0.25,0.75,0.38],"color":"#19202b","roughness":0.8},
  {"name":"Band","region":[0.64,0.25,0.75,0.38],"stripe":[[0.1,0.5],[0.9,0.5]],"width":0.05,"color":"#60D9C5"}
]
```

{{uvDraw}}

For a 2048 px delivery, specify `region` on every item and add `--region-grid 2048` to align each box inward to whole pixels before downsampling.

Each shape adds a separate fill layer with a UV mask. Undo the entire batch in one step. Each slot holds up to 64 layers, including existing layers. Omitted channels stay unchanged. See `draw --help` for polygon and path examples.

Use `--fit` to center editable text in a box on the primary slot while preserving its aspect ratio.

{{fitText}}

Crop a 4K texture and check the left, right and three-quarter views below. Use new output filenames. Model proofs use fixed lighting and 512-pixel color maps. Unpainted slots appear gray. Check final lighting and reflections in the workbench.

{{crop}}

{{proof}}
