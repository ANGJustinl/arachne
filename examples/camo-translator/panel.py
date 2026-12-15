"""One local panel request on stdin. First line is JSON, followed only by ZIP bytes."""

import argparse
import json
import sys
import tempfile
from pathlib import Path

from bridge import SETTINGS, MIB, Bridge, digest, require


def receive(bridge, project, normal, source, stream, length):
    require(0 < length <= 512 * MIB, "交接包为空或超过 512 MiB")
    output = tempfile.NamedTemporaryFile(dir=bridge.dirs["inbox"], prefix="Camo-", suffix=".zip",
                                         delete=False)
    path = Path(output.name)
    try:
        with output:
            left = length
            while left:
                block = stream.read(min(MIB, left))
                require(block, "交接包传输中断")
                output.write(block)
                left -= len(block)
            require(not stream.read(1), "交接包长度不符")
        info = bridge.check(project, [path.name], normal)
        require(source == (info["arachne_project"], info["revision"]), "不是当前工程或修订")
        return {**info, "package": path.name}
    except Exception:
        path.unlink(missing_ok=True)
        raise


def handle(bridge, request, stream):
    action = request["action"]
    if action == "list":
        return {"enabled": True, "projects": bridge.inventory()["projects"]}
    project = request["project"]
    if action == "report":
        _, path, report = bridge.report(project)
        return {"hash": digest(path), "report": {
            "vehicle": report["vehicle"],
            "slots": report["slots"],
            "scale": (report.get("uv2_overlaps") or {}).get("scale_percent"),
        }}
    source = (request["source"], request["revision"])
    normal = request["normal"]
    if action == "check":
        return receive(bridge, project, normal, source, stream, request["length"])
    require(action == "export", "未知面板操作")
    return bridge.publish(project, [request["package"]], request["check_id"], normal,
                          request["size"], source=source)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--settings", type=Path, default=SETTINGS)
    try:
        b = Bridge(parser.parse_args().settings)
        message = json.loads(sys.stdin.buffer.readline(16384))
        print(json.dumps(handle(b, message, sys.stdin.buffer)))
    except Exception as error:
        print(json.dumps({"error": str(error)[:1200]}))
        sys.exit(1)
