"""Local stdio MCP server. No remotely configurable executables or shell commands."""

import argparse
import json
from pathlib import Path
from typing import Any, Literal

from bridge import SETTINGS, Bridge
from mcp.server.fastmcp import FastMCP
from mcp.types import ToolAnnotations

server = FastMCP("Camo Translator for Arachne")
read = ToolAnnotations(readOnlyHint=True, openWorldHint=False)
create = ToolAnnotations(
    readOnlyHint=False, destructiveHint=False, idempotentHint=False, openWorldHint=False
)
Normal = Literal["flip-green", "keep"]
b: Bridge


@server.tool(annotations=read)
def camo_status() -> dict[str, Any]:
    """核对本机的 Camo CLI 版本和可选集成配置。不会启动工作台或 Blender。"""
    return {
        "version": b.cli_version(),
        "workbench_port": b.port,
        "arachne_cli_configured": bool(b.arachne and Path(b.arachne).is_file()),
        "blender_configured": bool(b.blender and Path(b.blender).is_file()),
        "game_directory_configured": bool(b.game and Path(b.game).is_dir()),
    }


@server.tool(annotations=read)
def camo_list() -> dict[str, Any]:
    """列出可用 Camo 项目、sources 的 OBJ、inbox 中的面板 ZIP。只传文件名，不要路径。"""
    return b.inventory()


@server.tool(annotations=read)
def arachne_projects() -> dict[str, Any]:
    """通过可选的 Arachne CLI 查询本机已登记的工程。不会打开或写入工程。"""
    result = json.loads(b.run("project", "list", "--json", ara=True))
    return {"projects": result["projects"][:80], "count": len(result["projects"])}


@server.tool(annotations=read)
def camo_vehicles(query: str) -> dict[str, Any]:
    """按关键词查询游戏目录内的可用载具 ID、分类和名称。"""
    return b.vehicles(query)


@server.tool(annotations=create)
def camo_extract(vehicle: str) -> dict[str, Any]:
    """用 Camo CLI 提取选定美术资源到新的 ZIP。保留 UV1，尚未分离 Reused。"""
    return b.extract(vehicle)


@server.tool(annotations=create)
def camo_prepare(vehicle: str, source: str, project: str, scale: int = 200) -> dict[str, Any]:
    """以 sources 中已整理 Reused 的 OBJ 创建新项目。保留默认隐藏面，返回 Painter.obj 和报告路径。"""
    return b.prepare(vehicle, source, project, scale)


@server.tool(annotations=read)
def camo_inspect(project: str) -> dict[str, Any]:
    """读取准备报告，包括材质槽、UDIM、检查时的缩放、UV2 重叠数和缺失数。"""
    return b.inspect(project)


@server.tool(annotations=read)
def camo_check(project: str, packages: list[str], normal: Normal = "flip-green") -> dict[str, Any]:
    """验证同修订交接包。默认把 OpenGL 法线转成 DirectX。已是 DirectX 时选 keep。返回 check_id 和跳过的槽。"""
    return b.check(project, packages, normal)


@server.tool(annotations=create)
def camo_import(project: str, up: Literal["y", "z"] = "y") -> dict[str, Any]:
    """把项目的 Painter.obj 和 Painter.mtl 导入运行中的本机 Arachne。每次新建独立纹理工程，返回打开链接。"""
    return b.import_model(project, up)


@server.tool(annotations=create)
def camo_export(
    project: str,
    packages: list[str],
    check_id: str,
    normal: Normal = "flip-green",
    size: int = 4096,
    png_only: bool = False,
    camo_size: int | None = None,
    color_adjustment: Literal["full-v2", "a3-shadows"] | None = None,
    remove_vehicle_decals: bool = False,
) -> dict[str, Any]:
    """使用 camo_check 返回的 check_id 和完全相同的输入及顺序。在 out 新目录生成 PNG 和游戏涂装。
    png_only=true 时只生成对接的 PNG。size 和可选的 camo_size 可为 512、1024、2048、4096 或 8192。
    色彩补偿、去贴纸默认关闭，仅适用于 DDS。不会安装到游戏。"""
    return b.publish(project, packages, check_id, normal, size, png_only, camo_size=camo_size,
                     color_adjustment=color_adjustment, remove_vehicle_decals=remove_vehicle_decals)


@server.tool(annotations=create)
def camo_render(
    project: str, packages: list[str], check_id: str, normal: Normal = "flip-green"
) -> dict[str, Any]:
    """使用与 camo_check 相同的输入和 check_id，调用本机 Blender 创建按 UDIM 分材质的 .blend 和 FBX。
    只生成模型与关联的 OpenGL PNG，不渲染成片。请查看 missing 和 unused。"""
    return b.render(project, packages, check_id, normal)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--settings", type=Path, default=SETTINGS)
    b = Bridge(parser.parse_args().settings)
    server.run(transport="stdio")
