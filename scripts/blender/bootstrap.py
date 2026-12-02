import bpy
import addon_utils
import traceback
import os

BUILD = r"D:\scare_game\scripts\blender\lin_suqiu_build.py"
LOG = r"D:\scare_game\build\blender_console.log"


def log(msg):
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(str(msg) + "\n")


def start_server():
    try:
        addon_utils.enable("blender_mcp", default_set=True)
    except Exception:
        log("enable failed:\n" + traceback.format_exc())
    try:
        bpy.ops.blendermcp.start_server()
        log("MCP server start requested")
    except Exception:
        log("start failed:\n" + traceback.format_exc())
    return None


def run_build():
    try:
        src = open(BUILD, encoding="utf-8").read()
        exec(compile(src, BUILD, "exec"), {"__name__": "__main__"})
        log("BUILD OK")
    except Exception:
        log("BUILD FAILED:\n" + traceback.format_exc())
    return None


bpy.app.timers.register(start_server, first_interval=1.0)
bpy.app.timers.register(run_build, first_interval=2.0)
