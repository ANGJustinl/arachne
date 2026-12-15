"""Camo Translator 0.6 / Arachne 0.2.5. Local bridge, usable without MCP."""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import re
import subprocess
import tempfile
from contextlib import ExitStack
from pathlib import Path, PureWindowsPath
from zipfile import ZIP_DEFLATED, ZIP_STORED, BadZipFile, ZipFile

from PIL import Image

SETTINGS = Path(__file__).with_name("settings.json")
CHANNELS = {
    "color": "BaseColor",
    "metallic": "Metallic",
    "roughness": "Roughness",
    "normal": "Normal",
}
SCALES = [
    20,
    28,
    36,
    44,
    52,
    60,
    68,
    76,
    84,
    92,
    100,
    110,
    120,
    130,
    140,
    150,
    160,
    170,
    180,
    190,
    200,
]
SIZES = [512, 1024, 2048, 4096, 8192]
MIB = 1024**2


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def leaf(name):
    require(
        isinstance(name, str)
        and 0 < len(name) <= 195
        and not re.search(r'[<>:"/\\|?*\x00-\x1f]', name)
        and name[0] not in " -"
        and name[-1] not in ". "
        and not PureWindowsPath(name).is_reserved(),
        f"需要单个有效文件名或目录名 · {name!r}",
    )
    return name


def inside(root, name):
    path = root / leaf(name)
    require(
        not path.is_symlink() and path.resolve().parent == root.resolve(), "路径指向工作目录外部"
    )
    return path


def read_json(path, limit=64 * MIB):
    require(path.is_file() and path.stat().st_size <= limit, f"找不到文件或文件过大 · {path.name}")
    data = json.loads(path.read_bytes())
    require(isinstance(data, dict), f"JSON 格式不符 · {path.name}")
    return data


def digest(path):
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def convert_png(raw, size, flip, dest=None):
    require(raw[:8] == b"\x89PNG\r\n\x1a\n" and len(raw) > 25 and raw[24] == 8, "需要 8 位 PNG")
    with Image.open(io.BytesIO(raw), formats=["PNG"]) as im:
        require(
            im.size == (size, size)
            and im.mode in {"L", "RGB", "RGBA", "LA"}
            and not im.is_animated,
            "PNG 尺寸、模式或帧数与清单不符",
        )
        im.load()
        if flip:
            require(im.mode in ("RGB", "RGBA"), "法线必须有 RGB 通道")
        if dest is not None:
            if flip:
                ramp = list(range(256))
                lut = ramp + ramp[::-1] + ramp * (len(im.getbands()) - 2)
                with im.point(lut) as adjusted:
                    adjusted.save(dest, format="PNG", compress_level=2)
            else:
                dest.write_bytes(raw)


class Bridge:
    def __init__(self, settings=SETTINGS):
        cfg = read_json(Path(settings), MIB)
        self.root = Path(cfg["workspace"]).expanduser()
        require(self.root.is_absolute(), "workspace 必须是绝对路径")
        self.root = self.root.resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self.dirs = {}
        for name in ["projects", "sources", "inbox", "out"]:
            folder = inside(self.root, name)
            folder.mkdir(exist_ok=True)
            self.dirs[name] = folder
        self.cli = cfg.get("cli")
        self.game = cfg.get("game_root")
        self.arachne = cfg.get("arachne_cli")

    def run(self, *args, ara=False):
        executable = self.arachne if ara else self.cli
        key = "arachne_cli" if ara else "cli"
        require(
            executable and Path(executable).is_absolute() and Path(executable).is_file(),
            "请在 settings.json 中设置 " + key + " 的绝对路径",
        )
        require(
            Path(executable).suffix.lower() not in {".cmd", ".bat"}
            and (os.name != "nt" or Path(executable).suffix.lower() == ".exe"),
            "请直接指定可执行文件",
        )
        result = subprocess.run(
            [executable, *map(str, args)],
            stdin=subprocess.DEVNULL,
            capture_output=True,
            check=False,
            text=True,
            encoding="utf-8",
            errors="replace",
            shell=False,
            timeout=900,
            cwd=Path(executable).parent,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        if result.returncode:
            raise RuntimeError(
                f"{key} 退出码 {result.returncode} · " + (result.stderr or result.stdout)[-2000:]
            )
        return result.stdout.strip()

    def inventory(self):
        return {
            k: sorted(
                p.name
                for p in path.iterdir()
                if not p.is_symlink()
                and (
                    (k == "projects" and p.is_dir() and (p / "prepare-report.json").is_file())
                    or (k == "inbox" and p.is_file() and p.suffix.lower() == ".zip")
                    or (k == "sources" and p.is_file() and p.suffix.lower() == ".obj")
                )
            )[:200]
            for k, path in self.dirs.items()
            if k != "out"
        }

    def game_path(self):
        require(
            self.game and Path(self.game).is_absolute() and Path(self.game).is_dir(),
            "请先配置 game_root",
        )
        return self.game

    def vehicles(self, query):
        require(
            isinstance(query, str) and 0 < len(query.strip()) <= 100 and not query.startswith("-"),
            "请输入检索词",
        )
        results = self.run("vehicles", "--game-root", self.game_path(), query).splitlines()
        return {"matches": len(results), "rows": [line.split("\t", 2) for line in results[:50]]}

    def extract(self, vehicle):
        leaf(vehicle)
        folder = Path(tempfile.mkdtemp(prefix="extract-", dir=self.dirs["out"]))
        self.run("extract", "--game-root", self.game_path(), "--vehicle", vehicle, "--out", folder)
        zips = [str(p) for p in folder.glob("*.zip") if p.is_file()]
        require(zips, "CLI 未生成模型 ZIP")
        return {"archives": zips, "next": "手动整理 Reused 对象并把 OBJ 放到 sources。"}

    def prepare(self, vehicle, source, project, scale=200):
        leaf(vehicle)
        path = inside(self.dirs["sources"], source)
        require(path.is_file() and path.suffix.lower() == ".obj", "仅接受 sources 下的 OBJ")
        folder = inside(self.dirs["projects"], project)
        require(not folder.exists(), "项目已经存在，请指定新名称")
        require(scale in SCALES, "无效 Camo 比例")
        self.run(
            "prepare",
            "--name",
            project,
            "--scene",
            path,
            "--game-root",
            self.game_path(),
            "--vehicle",
            vehicle,
            "--out",
            folder,
            "--hidden-faces",
            "keep",
            "--camo-scale",
            scale,
        )
        require((folder / "Painter.obj").is_file(), "CLI 未生成 Painter.obj")
        return self.inspect(project)

    def report(self, project):
        folder = inside(self.dirs["projects"], project)
        require(inside(folder, "project.json").is_file(), "缺少 Camo Translator project.json")
        path = inside(folder, "prepare-report.json")
        r = read_json(path)
        require(
            isinstance(r.get("slots"), list) and r["slots"] and r.get("vehicle"), "无效的准备报告"
        )
        return folder, path, r

    def inspect(self, project):
        folder, path, r = self.report(project)
        uv = r.get("uv2_overlaps") or {}
        return {
            "vehicle": r["vehicle"],
            "report": str(path),
            "model": str(folder / "Painter.obj") if (folder / "Painter.obj").is_file() else None,
            "scale": uv.get("scale_percent"),
            "overlap_pairs": len(uv.get("overlaps", [])),
            "reused_without_uv2": uv.get("reused_without_uv2"),
            "slots": r["slots"][:120],
            "slot_count": len(r["slots"]),
        }

    def check(self, project, packages, normal="flip-green", stage=None):
        require(normal in ["flip-green", "keep"], "normal 只支持 flip-green 或 keep")
        folder, report_path, report = self.report(project)
        report_hash = digest(report_path)
        require(isinstance(packages, list) and 1 <= len(packages) <= 32, "需要 1 到 32 个交接包")
        token = hashlib.sha256()
        token.update((digest(folder / "project.json") + report_hash + normal).encode())
        selected, source_names, seen_names, shared, images = [], set(), set(), [], []
        ref = None
        total = 0
        with ExitStack() as stack:
            for package in packages:
                path = inside(self.dirs["inbox"], package)
                require(
                    path.suffix.lower() == ".zip"
                    and path.is_file()
                    and path.stat().st_size <= 512 * MIB,
                    "请使用 inbox 下的扩展 ZIP，每个文件最大 512 MiB",
                )
                token.update(digest(path).encode())
                z = stack.enter_context(ZipFile(path))
                items = z.infolist()
                require(
                    1 < len(items) <= 4097
                    and len({i.filename for i in items}) == len(items)
                    and all(
                        i.compress_type in (ZIP_STORED, ZIP_DEFLATED)
                        and not i.flag_bits & 1
                        and i.file_size <= 300 * MIB
                        for i in items
                    ),
                    "交接包有重复条目、加密或文件超限",
                )
                total += sum(i.file_size for i in items)
                require(
                    total <= 2 * 1024 * MIB and sum(i.file_size for i in items) <= 513 * MIB,
                    "交接包解压后过大",
                )
                require(
                    "manifest.json" in z.namelist() and z.getinfo("manifest.json").file_size <= MIB,
                    "缺少扩展清单。请从 Camo Translator 按钮导出",
                )
                m = json.loads(z.read("manifest.json"))
                require(
                    isinstance(m, dict)
                    and m.get("format") == "camo-arachne/1"
                    and m.get("reportSha256") == report_hash
                    and m.get("vehicle") == report["vehicle"],
                    "包与当前准备报告不匹配，请核对工程后重新导出",
                )
                require(
                    isinstance(m.get("project"), str)
                    and 0 < len(m["project"]) <= 150
                    and type(m.get("revision")) is int
                    and m["revision"] >= 0
                    and m.get("channels") in (["color"], list(CHANNELS)),
                    "来源工程、修订号或通道无效",
                )
                identity = (m["project"], m["revision"], m["channels"])
                if ref is None:
                    ref = identity
                require(ref == identity, "禁止混用不同工程、修订或通道组合的包")
                require(
                    isinstance(m.get("shared"), list)
                    and all(isinstance(v, str) for v in m["shared"]),
                    "共享图层记录无效",
                )
                shared.extend(m["shared"])
                expected = {"manifest.json"}
                require(isinstance(m.get("rows"), list) and m["rows"], "没有材质槽")
                for row in m["rows"]:
                    i = row["index"]
                    require(type(i) is int and 0 <= i < len(report["slots"]), "材质槽索引无效")
                    slot = report["slots"][i]
                    name = leaf(slot["name"])
                    require(
                        name == row["slot"]
                        and slot.get("game_texture")
                        and slot["tiles"]
                        and row["tiles"] == slot["tiles"]
                        and len(row["tiles"]) <= 100,
                        "槽名、游戏贴图绑定或瓦片与准备报告不符 · " + name,
                    )
                    source = row["source"]
                    require(
                        isinstance(source, str)
                        and source
                        and source not in source_names
                        and name.casefold() not in seen_names,
                        "重复映射 · " + name,
                    )
                    selected.append(name)
                    source_names.add(source)
                    seen_names.add(name.casefold())
                    side = row["size"]
                    require(type(side) is int and side in SIZES, "无效的源贴图尺寸")
                    for t in slot["tiles"]:
                        require(type(t) is int and 1001 <= t <= 1999, "无效 UDIM")
                        for ch in m["channels"]:
                            key = f"s{i}/{ch}.{t}.png"
                            expected.add(key)
                            filename = f"Painter_{name}_{CHANNELS[ch]}.{t}.png"
                            images.append(
                                (z, key, side, ch == "normal" and normal == "flip-green", filename)
                            )
                actual = set(z.namelist())
                require(
                    actual == expected,
                    "瓦片缺失或存在额外文件 · " + str(sorted(actual ^ expected)[:5]),
                )
            for archive, key, side, flip, filename in images:
                convert_png(
                    archive.read(key), side, flip, None if stage is None else stage / filename
                )
        scale = (report.get("uv2_overlaps") or {}).get("scale_percent")
        require(scale in SCALES, "报告没有可用的 Camo 缩放档位，请用 0.6 重新准备")
        missing = [s["name"] for s in report["slots"] if s["name"] not in selected]
        destinations = {s["game_texture"] for s in report["slots"] if s["name"] in selected}
        linked = [
            s["name"]
            for s in report["slots"]
            if s["name"] in missing and s["game_texture"] in destinations
        ]
        require(not linked, "请一并导出共用游戏贴图的槽 · " + ", ".join(linked))
        return {
            "project": project,
            "arachne_project": ref[0],
            "revision": ref[1],
            "channels": ref[2],
            "slots": selected,
            "skipped": missing,
            "shared_color": shared,
            "png_count": len(images),
            "normal": normal if "normal" in ref[2] else None,
            "scale": scale,
            "check_id": token.hexdigest(),
        }

    def publish(self, project, packages, check_id, normal="flip-green", size=4096, png_only=False):
        require(size in SIZES, "输出尺寸不受支持")
        require(
            isinstance(check_id, str) and len(check_id) == 64,
            "请先执行 check，使用本次返回的 check_id",
        )
        with tempfile.TemporaryDirectory(prefix="camo-", dir=self.dirs["out"]) as tmp:
            work = Path(tmp)
            png = work / "png"
            png.mkdir()
            info = self.check(project, packages, normal, png)
            require(info["check_id"] == check_id, "输入或法线选项有变化，请重新检查")
            if not png_only:
                out = work / "skin"
                args = [
                    "export",
                    "--project",
                    inside(self.dirs["projects"], project),
                    "--textures",
                    png,
                    "--out",
                    out,
                    "--size",
                    size,
                    "--camo-scale",
                    info["scale"],
                ]
                for slot in info["slots"]:
                    args.extend(["--slot", slot])
                if "normal" in info["channels"]:
                    args.append("--material")
                self.run(*args)
                receipt = read_json(out / "export-report.json")
                require(
                    (out / leaf(receipt["skin_config"])).is_file()
                    and all((out / leaf(s["file"])).is_file() for s in receipt["slots"])
                    and receipt["slots"],
                    "找不到报告中列出的 BLK 或 DDS",
                )
                info["conflict_pixels"] = receipt.get("camo_shared_color_conflicts")
                info["missing_uv2_pixels"] = sum(
                    s["reused_pixels_missing_uv2"] for s in receipt["slots"]
                )
                info["shared_uv_pixels"] = sum(
                    s["reused_pixels_sharing_unmarked_uv"] for s in receipt["slots"]
                )
            dest = Path(tempfile.mkdtemp(prefix=f"r{info['revision']}-", dir=self.dirs["out"]))
            png.rename(dest / "png")
            info["png"] = str(dest / "png")
            if not png_only:
                out.rename(dest / "skin")
                info["skin"] = str(dest / "skin")
            (dest / "receipt.json").write_text(
                json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8"
            )
            return info


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--settings", type=Path, default=SETTINGS)
    parser.add_argument("action", choices=["list", "inspect", "check", "png", "export"])
    parser.add_argument("project", nargs="?")
    parser.add_argument("packages", nargs="*")
    parser.add_argument("--normal", choices=["flip-green", "keep"], default="flip-green")
    parser.add_argument("--size", type=int, default=4096, choices=SIZES)
    parser.add_argument("--check-id")
    args = parser.parse_args()
    try:
        b = Bridge(args.settings)
        if args.action == "list":
            result = b.inventory()
        elif args.action == "inspect":
            result = b.inspect(args.project)
        elif args.action == "check":
            result = b.check(args.project, args.packages, args.normal)
        else:
            result = b.publish(
                args.project,
                args.packages,
                args.check_id,
                args.normal,
                args.size,
                args.action == "png",
            )
        print(json.dumps(result, ensure_ascii=False, indent=2))
    except (
        ValueError,
        OSError,
        KeyError,
        TypeError,
        RuntimeError,
        BadZipFile,
        subprocess.TimeoutExpired,
    ) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
