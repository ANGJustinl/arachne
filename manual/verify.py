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
print(f"Verified {len(pages)} pages, {len(links)} HTML links, M-01 reference and handoff sheets")
