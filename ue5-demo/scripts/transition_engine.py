"""One tick is not one unit. Units are completed loads, world, streaming and verified render passes."""
from __future__ import annotations

# These dependencies are shared by 1F and the 6F prologue, including their pawn and HUD.
# Soft paths avoid dragging game content into L_MainMenu. The GI keeps them resident across travel.
PRELOAD = tuple(f"/Game/Blueprints/{n}.{n}_C" for n in (
    "BP_Door_1F", "BP_KeyPickup_1F", "BP_MeterBox_1F", "BP_StoryNote_1F",
    "BP_Wardrobe_1F", "BP_LinSuqiuAI", "BP_TabooDirector_1F", "BP_TutorialDirector_1F",
    "BP_BatteryPickup_1F", "PC_PTGameController", "BP_PTHorrorHUD", "BP_PTPlayerPawn",
))
CASE02_PRELOAD = tuple(f"/Game/Blueprints/{n}.{n}_C" for n in (
    "BP_BeanCase02", "HUD_BeanCase02", "GM_BeanCase02", "BP_PTPlayerPawn", "PC_PTGameController",
)) + tuple(f"/Game/Meshes/{folder}/SM_{name}.SM_{name}" for folder,name in (
    ("BlenderProps_1F","Blender_Door_Iron_Leaf"), ("BlenderProps_1F","Blender_Door_Wood_Leaf"),
    ("BlenderProps_1F","Blender_MeterBox_90s"), ("BlenderProps_1F","Blender_Wardrobe_Body"),
    ("Props_90s_CN","CN90s_CabinetTVSet"), ("Props_90s_CN","CN90s_SewingMachine"),
    ("Props_90s_CN","CN90s_RetroFridge"),
))
assert len(set(CASE02_PRELOAD)) == len(PRELOAD)
BATCHES = 10
PRESENTS_PER_BATCH = 6
TOTAL = len(PRELOAD) + 2 + BATCHES
TOLERANCE = .025  # normalized LDR luminance, ignoring small flicker and quantization
assert TOTAL == 24


def percent(done):
    return min(TOTAL, max(0, done)) * 100. / TOTAL


def advance(samples, *, pso_jobs, draws, camera_valid, changed):
    """Reference for the generated graph. Neither wall time nor a timeout can unlock the level."""
    if pso_jobs:
        return 0
    if draws < PRESENTS_PER_BATCH:
        return samples
    if changed or not camera_valid:
        return 0
    return min(BATCHES, samples + 1)


if __name__ == "__main__":
    assert len(set(PRELOAD)) == len(PRELOAD)
    assert percent(0) == 0 and percent(TOTAL) == 100
    assert all(i <= percent(i) < 100 for i in range(TOTAL))
    s = 0
    def sample(pso=0, drawn=PRESENTS_PER_BATCH, ok=True, shifted=False):
        return advance(s, pso_jobs=pso, draws=drawn, camera_valid=ok, changed=shifted)
    for _ in range(500):
        assert sample(pso=1) == sample(drawn=0) == sample(ok=False) == 0
    for _ in range(BATCHES-1):
        s = sample()
    assert sample(drawn=PRESENTS_PER_BATCH-1) == BATCHES-1
    assert sample(pso=1) == sample(shifted=True) == sample(ok=False) == 0
    assert sample() == BATCHES and percent(len(PRELOAD)+2+sample()) == 100.
    print('24 units: 12 dependencies, world, streaming, 10 verified camera batches. OK')
