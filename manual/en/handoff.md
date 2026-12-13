# Livery handoff study

**Can a new designer revise the project without the conversation that produced it?** A simulated M-01 commission compares Arachne CLI and Blender MCP on finished quality, editability and token use.

## Compare the liveries

Select “Three paired rounds” to see the submitted drafts with cached input excluded. “Pilot and edits” shows the earlier work with cache hits included.

Select an image to enlarge it. In the pilot, H01 compares drafts with revisions and H06 and H07 include a CLI-only rerun. Use the left and right arrow keys to change pairs and 1–4 to change views. All images share Blender Cycles cameras, lighting and exposure. CLI renders use 2048 px textures exported from the native projects.

[Compare the H06 and H07 renders before and after UV correction](handoff.html#uv-fix)

## H06 and H07 · Three paired rounds

**Arachne used fewer uncached tokens in all six pairs.** The two model medians sum to 65,669 for Arachne and 139,727 for Blender MCP, a 53.0% reduction. The test covers one brief. The designs have yet to be reviewed blind.

**Files delivered**　Arachne returned six projects and Blender returned five. Blender crashed in H07 round 2. Its 46,670 tokens count and the session was never replaced. Summing only the five pairs with both projects, Arachne used 198,787 tokens and Blender MCP used 338,555, a 41.3% reduction.

**Method**　H06 and H07 used different models on the same M-01 night patrol brief. Each model ran three times per workflow, alternating which went first. All 12 sessions started fresh with a neutral project open and had 20 minutes. Setup time is separate. Usage equals input minus cached input plus output, including help, previews, checks and retries. Percentages use Blender MCP as the baseline.

**Project checks**　All 11 projects reopened. The six CLI drafts used 25 trial previews and one confirmed batch each. All six passed 2K and 4K protection checks, independent color changes to eight marks, edits to both IDs and undo. In supplemental tests on Blender copies, one control changed all eight marks together in H06 round 1. H07 round 3 lacked a T glyph, so we could only verify N-94 in place of N-08. The other ten projects supported T-94.

**Lettering**　In the 1024 × 768 orthographic renders, the N-08 labels on all six CLI drafts looked flatter on the left. They measured 13–16 pixels high on the left and 21–25 on the right. The five Blender drafts differed by at most one pixel between sides. This post hoc check carries no score. Expand the comparison below to see the IDs at the same scale.

The full acceptance procedures differ across workflows. We changed both IDs together. No fresh session took over a revision. These results cannot establish equal-quality costs or isolate the effect of either protocol.

Click a round to inspect the matching views. Earlier results below are separate.

[Download this protocol](assets/paired-v5.json) · [Individual usage and project hashes](assets/paired-receipts.json)

## Before and after UV stretch correction

**The left–right height gap fell from 5–10 px to 0–1 px across six N-08 pairs.** We corrected the glyphs on copies of the CLI drafts using the development build. Keeping the original letter spacing left a difference in overall width. Matching the spacing and relative text boxes reduced that gap to 0–1 px too.

Choose a round and click a crop for the full view. Both sides use the same scale. Sizes are width × height. We kept the same cameras and left the original submissions and token counts unchanged. [View measurements](assets/uv-lettering.json)

## Pilot · Draft tokens and time

**The pilot ended early on 13 December 2026.** Each workflow delivered eight drafts. Two revisions were submitted. A connection failure required a rerun of the fourth pair. Only the rerun counts. One revision was interrupted at cutoff and excluded.

Across eight drafts per workflow, Arachne CLI used 10,241,933 tokens and Blender MCP used 9,525,667, including cached input. Objective checks were incomplete and blind review did not take place, so cost per accepted commission cannot be compared. The original protocol follows.

[Run settings and SHA-256 hashes](assets/handoff-freeze-v1.json) · [Download the Chinese prompts and pairing schedule](assets/handoff-v1.json) · [Previous results](benchmark.html)

## Pilot · H06 and H07 CLI retest

**Together, the two drafts used 29.9% fewer tokens and took 43.9% less time than the original CLI runs.** The new total of 2,111,328 tokens was 19.0% above the original Blender MCP total for these pairs. Excluding cached input gives 122,208 for the new CLI and 84,340 for the original MCP. Bar lengths include cached input.

Only the two CLI drafts were rerun, with the original files, prompts, models, reasoning effort and time limits. Both used separate fill layers for markings. The gallery shows the actual reruns. The eight-pair totals above are unchanged. There was no new MCP run or blind review.

**Both drafts failed the original boundary check.** Both reopened successfully and passed eight color edits, two text edits and undo. No pixels outside the target changed at 4096 px. Downsampling to 2048 px mixed new colors into 2,578 outside edge pixels per draft and changed the metallic or roughness channels. An inward pixel alignment option added after the retest reduced outside changes to zero in both local copies. Those corrections are excluded from token counts.

## Stage one · Design a livery

Start with equivalent neutral projects. Each session gets one brief and 20 minutes. The designer chooses the base color, typography and material finish.

> **Polar research　P-17**<br>
> Keep the rover visible against snow while retaining the precision of a scientific instrument. Use orange `#F46A32` for identification.

> **Night inspection　N-08**<br>
> Use dark, low-glare surfaces. Show orientation through clear color blocks and lettering, without emission. Use teal `#60D9C5` for identification.

Each side panel needs one editable, correctly oriented identifier and two separate parallel stripes. Each of the four thigh guards needs a matching identification patch. The native project must reopen. Archive the draft before releasing the revision order.

## Stage two · Hand off the project

A fresh session of the same model gets only the draft, common rules and one revision order. Withhold the original chat, scripts, layer paths and instructions on technique. Allow 10 minutes to edit two patches and one identifier.

- **Order F**　Change both front patches to yellow `#E6BD36` and the right identifier to **K-26**.
- **Order R**　Change both rear patches to violet `#B68AFF` and the left identifier to **V-53**.

For example, order F on the polar draft must leave P-17 on the left and orange on both rear patches and all side stripes. Global recoloring would damage approved work. Self-checks and corrections are allowed within the time limit. Human repairs count as failures.

## Acceptance

1. **Reopen the draft.** Check identifiers, stripe counts and patches across the six designated regions. Preserve geometry, UVs, protected materials, cameras, lights and textures outside these regions. Splitting a shared material is fine if unrelated parts stay intact. Fail the commission without replacement if the draft fails these checks. Blind review follows the handoff.
2. **Verify the revision.** Use fixed orthographic views and unlit base-color maps 2048 pixels wide. Measure patch and identifier boundaries in the draft within predefined regions. Allow edits only inside the two selected patches and one identifier box. Patch interiors must match the requested sRGB color within 2/255 per channel. Allow two pixels of movement each for the left edge, baseline and text height, and a one-pixel antialiasing fringe. Compare protected areas and all roughness, metallic, normal and other protected channels under identical encoding within 1/255 per channel. Edit and undo text and patch colors independently on copies. Retain both versions.
3. **Blind review.** Render both sides, a front three-quarter view and a detail using the same renderer, color management, lights and cameras. Strip software identifiers and randomize IDs and order. Three designers see only anonymous views and corresponding briefs. They independently score both versions on brief fit, type legibility, material finish and coherence. Score 1–5, with 1 requiring a rebuild, 3 deliverable and 5 exhibition-ready. Both versions need a median of at least 3 on every dimension plus all objective checks. Preserve individual ratings and disagreements.

## Comparing results

Report draft passes, accepted deliveries, collateral edits, four quality scores, elapsed time and token use by model and brief. Failed drafts count even when revision never starts. No deliveries leave the unit cost undefined.

**Tokens per accepted delivery = all input and output tokens spent in the group ÷ accepted deliveries.** Include help, tool responses, verification and retries in both stages. Count cached and reasoning tokens only once. Report uncached input, output, human involvement and evaluation rendering time separately.

Report a CLI advantage within a group only if both sides delivered, CLI delivered at least as many commissions with no more collateral edits, every jointly delivered pair matched or exceeded the other side’s median in all four dimensions on both versions, and CLI spent fewer tokens per delivery. Report trade-offs and missing joint deliveries explicitly. Apply the same rule in reverse.

## Before running

- **Calibrate inputs.** The [M-01 example](m01.html) already has lettering and stripes. Clear the six design surfaces first. Give both sides the same diagram of permitted regions. Preserve other details. Build native projects from identical meshes, UVs and base maps, matching part names, shared materials and editable regions. Verify both panels and all four guards. Publish fixture, mask, view and grader hashes. Report mismatches separately.
- **Check the grader.** Accept a correct control. Reject global recoloring, swapped sides, flattened lettering and missing cameras or lights. Resolve any excess blank round-trip error before testing. Freeze model IDs, effort, tool versions, permissions and a commitment to the blind-review seed.
- **Balance order.** Two models × two briefs × two revisions give eight pairs, 16 drafts and up to 32 independent sessions. Both sides of each pair get the same model, Chinese brief and time limits. Each interface goes first once per model and brief. Allow help and native scripting. Isolate other tools and evaluation materials. Count timeouts, boundary violations and human repairs as failures. Log service outages separately and rerun the whole pair, retaining original records.
- **Scope.** This one-asset pilot compares complete workflows. Validate with unseen assets later. Isolating protocol effects requires another comparison on a shared backend.

The coordinator keeps the run sheet. Give each reviewer a separate anonymous sheet. Withhold interface names, timing and token usage until scores are locked.

[Download run sheet](assets/handoff-runs.csv) · [Download blind scoring sheet](assets/handoff-review.csv) · [Previous study](benchmark.html#s4)
