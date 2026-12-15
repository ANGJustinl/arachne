"""Tests use synthetic flat swatches, never a game installation."""

import asyncio
import json
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from bridge import Bridge
from example import example


class BridgeTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.cfg = example(self.root)
        self.b = Bridge(self.cfg)
        self.args = ("Swatches", ["swatches.zip"])
        self.input = self.root / "inbox" / "swatches.zip"

    def altered(self, patch_manifest=None, remove=None, extra=None):
        folder = self.root / "inbox"
        with zipfile.ZipFile(self.input) as src, zipfile.ZipFile(folder / "other.zip", "w") as out:
            for path in src.namelist():
                if path == remove:
                    continue
                data = src.read(path)
                if path == "manifest.json" and patch_manifest:
                    data = json.dumps({**json.loads(data), **patch_manifest})
                out.writestr(path, data)
            if extra:
                out.writestr(extra, b"unexpected")

    def test_two_tiles_with_normal_conventions(self):
        for mode, g in [("keep", 64), ("flip-green", 191)]:
            checked = self.b.check(*self.args, normal=mode)
            result = self.b.publish(*self.args, checked["check_id"], normal=mode, png_only=True)
            png = Path(result["png"])
            self.assertEqual(len(list(png.glob("*.png"))), 8)
            for key, expected in [
                ("BaseColor.1001", (239, 68, 68)),
                ("BaseColor.1002", (13, 148, 136)),
                ("Normal.1001", (128, g, 237)),
                ("Roughness.1001", (114, 114, 114)),
            ]:
                with Image.open(png / f"Painter_Swatch_{key}.png") as im:
                    self.assertEqual(im.getpixel((4, 4))[:3], expected)

    def test_missing_tile(self):
        self.altered(remove="s0/color.1001.png")
        with self.assertRaisesRegex(ValueError, "瓦片缺失"):
            self.b.check("Swatches", ["other.zip"])

    def test_invalid_paths(self):
        self.altered(extra="../unsafe")
        for name in ["other.zip", "../../swatches.zip", r"..\unsafe.zip", "NUL.zip", "C:/test.zip"]:
            with self.assertRaises(ValueError):
                self.b.check("Swatches", [name])
        self.assertFalse((self.root / "unsafe").exists())

    def test_revision_mix(self):
        self.altered({"revision": 8})
        with self.assertRaisesRegex(ValueError, "修订"):
            self.b.check("Swatches", ["swatches.zip", "other.zip"])

    def test_report_mismatch(self):
        self.altered({"reportSha256": "0" * 64})
        with self.assertRaisesRegex(ValueError, "准备报告"):
            self.b.check("Swatches", ["other.zip"])

    def test_recheck_input_before_publish(self):
        token = self.b.check(*self.args)["check_id"]
        project = self.root / "projects" / "Swatches" / "project.json"
        project.write_bytes(project.read_bytes() + b"\n")
        with self.assertRaisesRegex(ValueError, "重新检查"):
            self.b.publish(*self.args, token, png_only=True)
        self.assertFalse(list((self.root / "out").iterdir()))

    def test_cli_arguments_and_receipt(self):
        def simulate(*args):
            self.assertEqual(args[0], "export")
            self.assertIn("--material", args)
            self.assertEqual(args[args.index("--slot") + 1], "Swatch")
            self.assertEqual(args[args.index("--camo-scale") + 1], 130)
            path = Path(args[args.index("--out") + 1])
            self.assertFalse(path.exists())
            path.mkdir()
            (path / "swatch.blk").write_bytes(b"test")
            (path / "swatch_c.dds").write_bytes(b"test")
            data = {
                "skin_config": "swatch.blk",
                "camo_shared_color_conflicts": 5,
                "slots": [
                    {
                        "file": "swatch_c.dds",
                        "reused_pixels_missing_uv2": 2,
                        "reused_pixels_sharing_unmarked_uv": 3,
                    }
                ],
            }
            (path / "export-report.json").write_text(json.dumps(data))

        with patch.object(self.b, "run", side_effect=simulate):
            r = self.b.publish(*self.args, self.b.check(*self.args)["check_id"])
        self.assertEqual(
            (r["conflict_pixels"], r["missing_uv2_pixels"], r["shared_uv_pixels"]), (5, 2, 3)
        )

    def test_mcp_stdio(self):
        async def smoke():
            params = StdioServerParameters(
                command=sys.executable,
                args=[str(ROOT / "camo_mcp.py"), "--settings", str(self.cfg)],
            )
            async with (
                stdio_client(params) as (reader, writer),
                ClientSession(reader, writer) as client,
            ):
                await client.initialize()
                self.assertEqual(len((await client.list_tools()).tools), 8)
                payload = {"project": "Swatches", "packages": ["swatches.zip"]}
                check = await client.call_tool("camo_check", payload)
                self.assertFalse(check.isError, check.content)
                result = await client.call_tool(
                    "camo_export",
                    {**payload, "check_id": check.structuredContent["check_id"], "png_only": True},
                )
                self.assertFalse(result.isError, result.content)
                self.assertEqual(result.structuredContent["png_count"], 8)

        asyncio.run(smoke())


if __name__ == "__main__":
    unittest.main()
