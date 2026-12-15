"""Create synthetic two-tile swatches in an EMPTY folder. No game files needed."""

import argparse
import hashlib
import io
import json
import zipfile
from pathlib import Path

from PIL import Image

COLORS = {
    "color": ["#ef4444", "#0d9488"],
    "metallic": ["#141414", "#303030"],
    "roughness": ["#727272", "#afafaf"],
    "normal": ["#8040ed", "#80bfed"],
}


def example(root):
    root = Path(root).resolve()
    root.mkdir(exist_ok=True, parents=True)
    if any(root.iterdir()):
        raise ValueError("请选择空目录，示例不会覆盖现有文件")
    folder = root / "projects" / "Swatches"
    folder.mkdir(parents=True)
    for name in ("sources", "inbox", "out"):
        (root / name).mkdir()

    def save(name, obj):
        (folder / name).write_bytes(json.dumps(obj, indent=2).encode())

    obj = {"path": ["Panel"], "point_count": 8, "polygon_count": 4}
    slot = {
        "name": "Swatch",
        "tiles": [1001, 1002],
        "triangles": 4,
        "game_texture": "swatch_c",
        "matched_uv2": 0,
        "reused_triangles": 0,
    }
    binding = {"color": "swatch_c", "normal": "swatch_n", "overlay": False, "camouflage": None}
    faces = []
    lines = ["mtllib Painter.mtl", "o Panel", "usemtl Swatch"]
    for i in range(2):
        points = [[i * 1.1 + u - 1.05, v - 0.5, 0] for u, v in [(0, 0), (1, 0), (1, 1), (0, 1)]]
        uv = [[0.05, 0.05], [0.95, 0.05], [0.95, 0.95], [0.05, 0.95]]
        lines.extend("v " + " ".join(map(str, p)) for p in points)
        lines.extend(f"vt {i + u} {v}" for u, v in uv)
        for indices in ([0, 1, 2], [0, 2, 3]):
            ids = [4 * i + j for j in indices]
            lines.append("f " + " ".join(f"{j + 1}/{j + 1}" for j in ids))
            faces.append(
                {
                    "slot": 0,
                    "object": 0,
                    "vertices": ids,
                    "polygon": len(faces),
                    "corners": [0, 1, 2],
                    "tile": 1001 + i,
                    "positions": [points[j] for j in indices],
                    "paint": [uv[j] for j in indices],
                    "original": [[(uv[j][0] + i) / 2, uv[j][1]] for j in indices],
                }
            )
    (folder / "Painter.obj").write_text("\n".join(lines) + "\n", encoding="ascii")
    (folder / "Painter.mtl").write_text("newmtl Swatch\nKd 0.65 0.65 0.65\n", encoding="ascii")
    save(
        "project.json",
        {
            "version": 1,
            "name": "Swatches",
            "model": "swatch_demo",
            "skin": {
                "unit": "swatch_demo",
                "name": "Swatches",
                "slots": {"Swatch": binding},
                "candidates": [binding],
            },
            "scene": {"slots": ["Swatch"], "objects": [obj], "faces": faces},
        },
    )
    save(
        "prepare-report.json",
        {
            "vehicle": "swatch_demo",
            "project": "Swatches",
            "vehicle_name": "Swatches",
            "model": "swatch_demo",
            "slots": [slot],
            "objects": [obj],
            "texture_candidates": [binding],
            "uv2_overlaps": {
                "scale_percent": 130,
                "overlaps": [],
                "scanned_triangles": 0,
                "reused_without_uv2": 0,
            },
        },
    )
    sha = hashlib.sha256((folder / "prepare-report.json").read_bytes()).hexdigest()
    m = {
        "format": "camo-arachne/1",
        "project": "mock-swatches",
        "revision": 7,
        "vehicle": "swatch_demo",
        "channels": list(COLORS),
        "reportSha256": sha,
        "shared": [],
        "rows": [
            {"index": 0, "slot": "Swatch", "source": "Swatch", "size": 512, "tiles": [1001, 1002]}
        ],
    }
    with zipfile.ZipFile(root / "inbox" / "swatches.zip", "x") as z:
        z.writestr("manifest.json", json.dumps(m))
        for channel, colors in COLORS.items():
            for i, color in enumerate(colors):
                buffer = io.BytesIO()
                Image.new("RGBA", (512, 512), color).save(buffer, format="PNG")
                z.writestr(f"s0/{channel}.{1001 + i}.png", buffer.getvalue())
    cfg = root / "demo.json"
    cfg.write_text(json.dumps({"workspace": str(root)}, indent=2), encoding="utf-8")
    return cfg


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("empty_folder", type=Path)
    config = example(p.parse_args().empty_folder)
    print(config)
