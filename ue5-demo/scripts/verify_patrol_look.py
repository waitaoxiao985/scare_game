"""Reproducible first-person game shots. Quarantine saves, keep normal HUD and quality."""
from argparse import ArgumentParser
from pathlib import Path
from datetime import datetime
import os
import subprocess

ROOT = Path(__file__).resolve().parents[1]
SHOTS = {
    "L_2F_BeanMill": {
        "entry": None,
        "tailor": (15, 22, 160, -12, 0),
        "key": (220, 25, 160, -29, 0),
        "mill": (1276, -1368, 160, -10, 133),
        "stone": (1119, -1310, 160, -11, 104),
        "hall": (-1555, -555, 160, -4, 91),
        "tv": (-1080, -1190, 160, -9, 59),
        "kitchen": (1185, -620, 160, -10, 136),
        "handover": (-1520, 45, 160, -6, 168),
        "elec": (1060, 1180, 160, -8, -58),
    },
    "L_1F_PTDemo": {
        "foyer": None,
        "corridor": (-60, 455, 158, -4, -86),
        "parlor": (211, -634, 160, -6, -65),
        "rear": (940, 360, 160, -4, -85),
        "duty": (-420, -340, 160, -8, -142),
        "storage102": (-330, -1040, 160, -10, -145),
    },
    "L_6F_Prologue": {
        "start": None,
        "door": (565, -560, 160, -3, 73),
        "desk": (-415, -535, 160, -12, -50),
        "room603": (390, -660, 160, -10, -128),
    },
}


def capture(engine, project, level, dest):
    log = dest / (level + ".log")
    commands = []
    frame = 72
    for key, coords in SHOTS[level].items():
        if coords:
            commands.append(f"{frame}:BugItGo " + " ".join(map(str, coords)) + " 0")
            frame += 32
        commands.append(f"{frame}:shot -nosuffix filename={dest.as_posix()}/{key}.png")
        frame += 4
    if level == "L_2F_BeanMill":
        # The opening radio message has expired. Repeat key compositions with no debug HUD overrides.
        for key, point in (("landing", (-1600,0,160,0,0)), ("shop", SHOTS[level]["tailor"]),
                           ("workshop", SHOTS[level]["mill"])):
            commands.append(f"{frame}:BugItGo " + " ".join(map(str, point)) + " 0")
            frame += 32
            commands.append(f"{frame}:shot -nosuffix filename={dest.as_posix()}/{key}.png")
            frame += 4
    commands.append(f"{frame}:quit")
    args = [engine, project, "/Game/Maps/"+level, "-game", "-RenderOffscreen", "-nosound",
            "-NoScreenMessages", "-NoSplash", "-NoSteam", "-unattended", "-LocalDataCachePath=E:/UE_DDC",
            "-ResX=1600", "-ResY=900", "-ForceRes", "-Windowed", "-NoLoadingScreen", "-NoVSync", "-NoPause",
            "-UseFixedTimeStep", "-FPS=30", f"-csvCaptureFrames={frame+15}",
            f"-UserDir={dest.as_posix()}/{level}/", "-abslog="+log.as_posix()]
    cmd = subprocess.list2cmdline(args) + ' -csvExecCmds="' + ",".join(commands) + '"'
    subprocess.run(cmd, check=True, timeout=320, creationflags=subprocess.CREATE_NO_WINDOW)
    for key in SHOTS[level]:
        if not (dest / (key+".png")).is_file():
            raise RuntimeError(f"Missing {key} in {dest}")
    for line in log.read_text("utf8", errors="replace").splitlines():
        if any(m in line for m in ("Accessed None", "LogScript: Warning", "LogBlueprint: Error",
                                 "Fatal error", "LogStreaming: Error", "Failed to compile Material")):
            raise RuntimeError(line[:300])
    print(level, "OK", flush=True)


if __name__ == "__main__":
    parser = ArgumentParser()
    parser.add_argument("--project", type=Path, default=ROOT/"Xingfuli404Demo.uproject")
    parser.add_argument("--engine", type=Path, default=Path("E:/UE/UE_5.9/Engine/Binaries/Win64/UnrealEditor.exe"))
    parser.add_argument("--floors", default="216")
    args = parser.parse_args()
    dest = ROOT / "Saved" / "PatrolLook" / datetime.now().strftime("%y%m%d_%H%M%S")
    dest.mkdir(exist_ok=False, parents=True)
    print(dest, flush=True)
    os.environ["UE_SKIP_UBT_SDK_SETUP"] = "1"
    for level in SHOTS:
        if level[2] in args.floors:
            capture(args.engine, args.project.resolve(strict=True), level, dest)
