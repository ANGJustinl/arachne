"""Tests use synthetic flat swatches, never a game installation."""

import asyncio
import io
import json
import os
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
from panel import receive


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

    def test_panel_rejects_truncated_data_and_wrong_revision_without_leaving_zip(self):
        data = self.input.read_bytes()
        for revision, length in [(7, len(data) + 1), (7, len(data) - 1), (8, len(data))]:
            with self.assertRaises(ValueError):
                receive(self.b, "Swatches", "flip-green", ("mock-swatches", revision),
                        io.BytesIO(data), length)
            self.assertEqual(self.b.inventory()["inbox"], ["swatches.zip"])
        checked = receive(self.b, "Swatches", "flip-green", ("mock-swatches", 7),
                          io.BytesIO(data), len(data))
        self.assertEqual(checked["png_count"], 8)
        with self.assertRaisesRegex(ValueError, "当前工程"):
            self.b.publish("Swatches", [checked["package"]], checked["check_id"],
                           source=("different-project", 7))
        self.assertFalse(list((self.root / "out").iterdir()))

    def test_render_normal_direction(self):
        for mode, green in [("keep", 191), ("flip-green", 64)]:
            output = self.root / "out" / mode
            output.mkdir()
            self.b.check(*self.args, normal=mode, stage=output, for_blender=True)
            with Image.open(output / "Painter_Swatch_Normal.1001.png") as image:
                self.assertEqual(image.getpixel((4, 4))[:3], (128, green, 237))

    def test_reject_old_cli(self):
        with patch.object(self.b, "run", return_value="camo-translator 0.2.2"):
            with self.assertRaisesRegex(ValueError, "0.6"):
                self.b.cli_version()

    def test_cannot_publish_incomplete_material(self):
        def simulate(*args):
            self.assertIn("--remove-vehicle-decals", args)
            self.assertEqual(args[args.index("--color-adjustment") + 1], "full-v2")
            self.assertEqual(args[args.index("--camo-size") + 1], 1024)
            path = Path(args[args.index("--out") + 1])
            path.mkdir()
            (path / "swatch.blk").write_bytes(b"test")
            (path / "swatch_c.dds").write_bytes(b"test")
            report = {"skin_config": "swatch.blk",
                      "slots": [{"file": "swatch_c.dds", "material_file": "missing_n.dds"}]}
            (path / "export-report.json").write_text(json.dumps(report))

        with patch.object(self.b, "run", side_effect=simulate):
            with self.assertRaisesRegex(ValueError, "DDS"):
                self.b.publish(*self.args, self.b.check(*self.args)["check_id"], camo_size=1024,
                               color_adjustment="full-v2", remove_vehicle_decals=True)
        self.assertFalse(list((self.root / "out").iterdir()))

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
                self.assertEqual({t.name for t in (await client.list_tools()).tools}, {
                    "camo_status", "camo_list", "camo_vehicles", "camo_extract", "camo_prepare",
                    "camo_inspect", "camo_check", "camo_export", "camo_render", "camo_import",
                    "arachne_projects",
                })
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

    @unittest.skipUnless(os.getenv("ARACHNE_CAMO_CLI"), "Requires Camo 0.6 CLI")
    def test_real_mcp_cli(self):
        blender = os.getenv("ARACHNE_CAMO_BLENDER")
        self.cfg.write_text(json.dumps({"workspace": str(self.root), "cli": os.environ["ARACHNE_CAMO_CLI"],
                                        "blender": blender}), encoding="utf-8")

        async def real():
            params = StdioServerParameters(
                command=sys.executable,
                args=[str(ROOT / "camo_mcp.py"), "--settings", str(self.cfg)],
            )
            async with (
                stdio_client(params) as (reader, writer),
                ClientSession(reader, writer) as client,
            ):
                await client.initialize()

                async def call(name, args):
                    result = await client.call_tool(name, args)
                    self.assertFalse(result.isError, result.content)
                    return result.structuredContent

                self.assertIn("0.6.", (await call("camo_status", {}))["version"])
                payload = {"project": "Swatches", "packages": ["swatches.zip"]}
                payload["check_id"] = (await call("camo_check", payload))["check_id"]
                result = await call("camo_export", {**payload, "size": 512, "camo_size": 1024,
                                                    "color_adjustment": "a3-shadows"})
                self.assertEqual(result["base_size"], 512)
                self.assertEqual(result["camo_size"], 1024)
                self.assertEqual(result["color_adjustment"], "a3-shadows")
                self.assertEqual(result["files"], ["swatch_c.dds", "swatch_demo.blk", "swatch_n.dds"])
                if blender:
                    render = await call("camo_render", payload)
                    self.assertEqual((render["links"], render["slots"], render["missing"]), (8, 2, []))
                    self.assertTrue(Path(render["blend"]).is_file() and Path(render["fbx"]).is_file())

        asyncio.run(real())


if __name__ == "__main__":
    unittest.main()
