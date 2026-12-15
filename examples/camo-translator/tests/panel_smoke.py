"""Headless smoke test against a patched Arachne source tree. Requires Playwright and Chromium."""

import argparse
import json
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from bridge import Bridge
from example import COLORS, example

HTML = """<!doctype html><meta charset="utf-8"><title>Camo Translator</title>
<script type=importmap>{"imports":{"three":"/three.js","three/addons/libs/fflate.module.js":"/fflate.js"}}</script>
<style>body{background:#1e222a;color:#fff;font:14px system-ui;padding:32px}button,select,input{padding:5px;margin:3px} .texture-pages{width:370px}</style>
<div id="panel"></div><script type=module>
import {texturePanel} from './texture-panel.mjs';
const colors=COLORS_JSON;
const tiles=[0,1].map(i=>({number:1001+i,color:colors.color[i],maps:Object.fromEntries(
   ['metallic','roughness','normal'].map(c=>[c,{color:colors[c][i]}]))}));
window.sampleDoc={id:'mock-swatches',revision:7,source:{material:'Swatch',format:'glb'},
 paint:{textureSets:{},textureLayout:{Swatch:{size:512,tiles}}}};
const panel=texturePanel(document.querySelector('#panel'),{document:sampleDoc},{busy:()=>false});
panel.sync('Swatch');
</script>""".replace("COLORS_JSON", json.dumps(COLORS))


def run(console, fflate):
    public = console / "public"

    class Handler(BaseHTTPRequestHandler):
        rev = 7

        def log_message(self, *a):
            pass

        def do_GET(self):
            kind = "text/javascript"
            if self.path == "/":
                data = HTML.encode()
                kind = "text/html"
            elif self.path == "/api/projects/mock-swatches?fields=revision":
                data = json.dumps({"revision": Handler.rev}).encode()
                kind = "application/json"
            elif self.path == "/three.js":
                # Only used by the inactive 3D brush. The test exercises the actual panel and tile exporter.
                data = b"export const Matrix4=0,Vector3=0,Vector4=0,DoubleSide=0,BackSide=0;"
            elif self.path == "/fflate.js":
                data = fflate.read_bytes()
            elif (
                self.path.count("/") == 1
                and self.path.endswith(".mjs")
                and (public / self.path[1:]).is_file()
            ):
                data = (public / self.path[1:]).read_bytes()
            else:
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header("Content-Type", kind + "; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    with (
        tempfile.TemporaryDirectory() as tmp,
        ThreadingHTTPServer(("127.0.0.1", 0), Handler) as http,
    ):
        root = Path(tmp)
        bridge = Bridge(example(root))
        thread = threading.Thread(target=http.serve_forever, daemon=True)
        thread.start()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(headless=True)
                page = browser.new_page(viewport={"width": 1000, "height": 660})
                page.set_default_timeout(5500)
                page.on("pageerror", lambda e: print("JS ERROR:", e))
                page.goto(f"http://127.0.0.1:{http.server_port}/")
                page.locator('[data-flow="texture.expand"]').click()
                page.get_by_role("button", name="Camo Translator", exact=True).click()
                page.locator("dialog input[type=file]").set_input_files(
                    root / "projects/Swatches/prepare-report.json"
                )
                page.locator("dialog [data-full]").check()
                page.wait_for_selector("dialog [data-build]:enabled")
                Handler.rev = 8
                page.locator("dialog [data-build]").click()
                page.wait_for_function(
                    "document.querySelector('dialog [role=status]').textContent.includes('无法确认')"
                )
                Handler.rev = 7
                with page.expect_download() as pending:
                    page.locator("dialog [data-build]").click()
                pending.value.save_as(root / "inbox" / "browser.zip")
                page.locator("dialog [data-cancel]").click()
                page.evaluate("delete window.sampleDoc.paint.textureLayout.Swatch.tiles[1].color")
                page.get_by_role("button", name="Camo Translator", exact=True).click()
                page.locator("dialog input[type=file]").set_input_files(
                    root / "projects/Swatches/prepare-report.json"
                )
                page.wait_for_selector("dialog [data-accept]:visible")
                assert page.locator("dialog [data-build]").is_disabled()
                browser.close()
            info = bridge.check("Swatches", ["browser.zip"])
            assert info["revision"] == 7 and info["png_count"] == 8
            result = bridge.publish("Swatches", ["browser.zip"], info["check_id"], png_only=True)
            for tile, rgb in [(1001, (239, 68, 68)), (1002, (13, 148, 136))]:
                with Image.open(Path(result["png"]) / f"Painter_Swatch_BaseColor.{tile}.png") as im:
                    assert im.getpixel((4, 4))[:3] == rgb
            with Image.open(Path(result["png"]) / "Painter_Swatch_Normal.1001.png") as im:
                assert im.getpixel((4, 4))[:3] == (128, 191, 237)
            print(
                "PASS actual panel + tilePng + fflate, revision abort, shared color guard, 2 tiles x 4 channels, pixel checks"
            )
        finally:
            http.shutdown()
            thread.join()


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("source", type=Path)
    p.add_argument("--fflate", type=Path)
    args = p.parse_args()
    console = args.source.resolve() / "workbench/console"
    run(console, args.fflate or console / "node_modules/three/examples/jsm/libs/fflate.module.js")
