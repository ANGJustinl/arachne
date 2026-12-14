"""Check the static site under a non-root URL before publishing it."""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit
import csv
from hashlib import sha256
import json
import re

root = Path("public").resolve()
pages = {}
links = []


def check_link(base, url):
    target = urlsplit(url)
    if target.scheme == "https":
        return
    assert not target.scheme and not url.startswith("/"), (base, url)
    path = (base.parent / target.path).resolve() if target.path else base
    assert root in path.parents and path.is_file(), (base, url)
    if target.fragment and path.suffix == ".html":
        assert target.fragment in pages[path], (base, url)


class Page(HTMLParser):
    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key in ("href", "src", "data-frame"):
                links.append((page, value))
            if key == "id":
                assert value not in pages[page], (page, value)
                pages[page].add(value)


for page in root.rglob("*.html"):
    pages[page] = set()
    Page().feed(page.read_text())
for base, href in links:
    check_link(base, href)
for folder in [root, root/"en", root/"next", root/"next/en"]:
    for file in [*folder.glob("*.md"), folder/"llms.txt"]:
        for url in re.findall(r"\]\(([^)]+)\)", file.read_text()):
            check_link(file, url)
    index = json.loads((folder/"search.json").read_text())
    for row in index:
        check_link(folder/"index.html", row["url"])
    commands = json.loads((folder/"operations.json").read_text())["operations"]
    for item in commands:
        assert item["command"] in (folder/"cli.md").read_text()
    version = "main" if "next" in folder.relative_to(root).parts else "0.2.0"
    assert json.loads((folder/"operations.json").read_text())["version"] == version
    downloads = (folder/"install.html").read_text()
    for suffix in ("macos-arm64.zip", "windows-x64-setup.exe", "windows-x64.zip"):
        assert "/releases/download/v0.2.0/Arachne-0.2.0-" + suffix in downloads
    guide = json.loads((folder/"teaching.json").read_text())
    assert guide["lang"] == ("en" if folder.name == "en" else "zh")
    assert guide["guide"] == (folder/"teaching.md").read_text()
    assert guide["example"] == json.loads((folder/"demo.json").read_text())
    assert "(teaching.json)" in (folder/"llms.txt").read_text()
    assert {p.stem for p in folder.glob("*.html")} == {p.stem for p in Path("zh").glob("*.md")}

# Verify the published protocol against its pre-run commitment. Native files
# and individual receipts stay with the coordinator during blind review.
assets = root / 'assets'
plan = json.loads((assets / 'handoff-v1.json').read_text())
freeze = json.loads((assets / 'handoff-freeze-v1.json').read_text())
assert freeze['protocol'] == plan['id']
assert set(freeze['models']) == set(plan['model_slots'])
assert freeze['hashes']['handoff-v1.json'] == sha256((assets / 'handoff-v1.json').read_bytes()).hexdigest()
for key in ['scene.arcd', 'scene.blend', 'regions.json', 'regions.png', 'grade.py', 'check.json']:
    assert re.fullmatch('[0-9a-f]{64}', freeze['hashes'][key])
assert re.fullmatch('[0-9a-f]{64}', freeze['review_commitment'])
ref = plan['reference']
assert sha256((assets / Path(ref['archive']).name).read_bytes()).hexdigest() == ref['sha256']
with (assets / 'handoff-runs.csv').open() as f:
    runs = list(csv.DictReader(f))
assert len(runs) == 32
assert {(r['pair'], r['interface'], r['stage']) for r in runs} == {
    (p['id'], side, stage) for p in plan['pairs']
    for side in ('A', 'B') for stage in ('draft', 'revision')
}
with (assets / 'handoff-review.csv').open() as f:
    reviews = list(csv.DictReader(f))
assert len(reviews) == 32 and all(not any(r.values()) for r in reviews)
assert not {'pair', 'interface', 'model'} & set(reviews[0])
paired = json.loads((assets / "paired-v5.json").read_text())
results = json.loads((assets / "paired-receipts.json").read_text())
assert results["settings_sha256"] == sha256((assets / "paired-v5.json").read_bytes()).hexdigest()
assert results["id"] == paired["id"]
expected = [(k, r, s) for k, r, sides in paired["order"] for s in sides]
assert len(set(expected)) == len(expected) == 12
assert [(v["pair"], v["round"], v["side"]) for v in results["rows"]] == expected
assert results["models"] == freeze["models"]
assert set(results["input_sha256"]) == {"scene.arcd", "scene.blend", "regions.json", "regions.png"}
assert all(freeze["hashes"][k] == v for k, v in results["input_sha256"].items())
assert re.fullmatch("[0-9a-f]{64}", results["cli_sha256"])
assert not re.search(r'/Users/|/private/|session_id|thread_id', (assets / "paired-receipts.json").read_text())
for key, rnd, _ in paired["order"]:
    both = [v for v in results["rows"] if (v["pair"], v["round"]) == (key, rnd)]
    thumb = assets / "handoff" / f"{key}-{rnd}-thumb.jpg"
    assert thumb.is_file() == any(v["returned"] for v in both)

for v in results["rows"]:
    assert v["returned"] == bool(v["sha256"])
    assert v["elapsed_ms"] >= 0 and v["setup_ms"] >= 0
    if v["usage"] is not None:
        u = v["usage"]
        assert 0 <= u["cached"] <= u["input"] and 0 <= u["reasoning"] <= u["output"]
    technical = v["technical"]
    assert technical["reopened"] == v["returned"]
    assert technical["views"] == (4 if v["returned"] else 0)
    if not v["returned"]:
        assert technical["reason"]
    if v["returned"]:
        assert re.fullmatch("[a-f0-9]{64}", v["sha256"])
    for view in ["hero", "left", "right", "detail"]:
        path = assets/"handoff"/f"{v['pair']}-{v['side']}-{v['round']}-{view}.jpg"
        assert path.is_file() == v["returned"], path
lettering = json.loads((assets / "paired-lettering.json").read_text())
assert lettering["id"] == paired["id"]
expected_ids = {(f"{v['pair']}-{v['side']}-{v['round']}", side)
                for v in results["rows"] if v["returned"] for side in ("left", "right")}
for name, side, height, width_n, height_n, dim, bright, sha in lettering["rows"]:
    expected_ids.remove((name, side))
    assert 0 < height_n <= height <= 51 and 0 < width_n <= 190
    assert 0 < bright <= height <= dim <= 51
    assert re.fullmatch("[a-f0-9]{64}", sha)
assert not expected_ids
# Published copies omit Blender metadata. Bind each crop to its own input
# and verify the original submissions against the earlier measurements.
uv = json.loads((assets / "uv-lettering.json").read_text())
assert uv["id"] == paired["id"]
assert set(uv["runs"]) == {f"{k}-A-{r}" for k, r, side in expected if side == "A"}
drafts = {(r[0], r[1]): (r[2], r[-1]) for r in lettering["rows"]}
for key, stages in uv["runs"].items():
    assert set(stages) == {"before", "refit", "matched"}
    for stage, views in stages.items():
        assert set(views) == {"left", "right"}
        for side, (width, height, original, published) in views.items():
            assert 0 < width <= 190 and 0 < height <= 51
            png = (assets / "handoff" / f"uv-{stage}-{key}-{side}.png").read_bytes()
            assert sha256(png).hexdigest() == published
            assert png[:8] == b"\x89PNG\r\n\x1a\n" and png[16:24] == bytes.fromhex("0000040000000300")
            assert b"/private/" not in png and b"/Users/" not in png
            if stage == "before":
                assert drafts[key, side] == (height, original)
        dw, dh = (abs(views["left"][i] - views["right"][i]) for i in (0, 1))
        assert (5 <= dh <= 10 if stage == "before" else dh <= 1)
        if stage == "matched":
            assert dw <= 1
print(f"Verified {len(pages)} pages, {len(links)} HTML links, M-01 reference and handoff sheets")
