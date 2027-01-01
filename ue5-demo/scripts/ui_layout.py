"""720p layout shared by desktop PNG generation and the headless UE blueprint builder."""
SET_WIDTH, SET_HEIGHT = 860, 640
SET_PANEL_X0, SET_PANEL_Y0 = (1280-SET_WIDTH)/2560, (720-SET_HEIGHT)/1440
SET_PANEL_W, SET_PANEL_H = SET_WIDTH/1280, SET_HEIGHT/720
SET_ROW_X0, SET_ROW_X1 = SET_PANEL_X0+42/1280, SET_PANEL_X0+(SET_WIDTH-42)/1280
SET_FIRST, SET_STEP, SET_HEIGHT_PX = 96, 48, 42
SET_ROW_Y0 = SET_PANEL_Y0 + SET_FIRST/720
SET_ROW_STEP, SET_ROW_H = SET_STEP/720, SET_HEIGHT_PX/720
SET_LEFT_X0, SET_MID_X = (210+500)/1280, (210+645)/1280
SET_ROW_LABELS = ("鼠标灵敏度", "水平视野", "反转纵向视角", "画面质量", "帧率上限",
                  "显示模式", "主音量", "显示帧率", "千禧 CCD 滤镜", "保存设置并返回")
SET_ROW_COUNT = len(SET_ROW_LABELS)
SET_SAVE_ROW_IDX = SET_ROW_COUNT-1
SET_VALUE_X, SET_VALUE_W, SET_VALUE_H = 540, 210, 34
ARCHIVE_ROW_Y = (160, 262, 364, 466)

PROMPT_BOX = (435, 385, 410, 48)
KNOCK_BOX = (435, 434, 410, 48)
CALL_BOX = (300, 505, 680, 182)
# Relative countdown bar inside CALL_BOX (1280x720 pixels): (dx, dy, w, h).
WALKIE_BAR_REL = (42, 168, 560, 4)

# Dark-field wardrobe instrument plate (bottom-center only; no 2D slit overlay!) & gauges.
WARDROBE_PLATE_BOX = (412, 582, 456, 118)
WARDROBE_BREATH_BOX = (464, 642, 351, 10)
WARDROBE_BATTERY_BOX = (464, 670, 262, 8)
CLIPBOARD_BATTERY_BOX = (794, 626, 120, 10)
PROGRESS_HOLD_SECONDS = 4.5
BATTERY_HOLD_SECONDS = 4.5
BATTERY_EARLY_WARN_PCT = 35.0
# Numeric IDs remain stable for existing Blueprint callers. Retired sensory captions have no texture.
TOAST_IDS = (1, 2, 3, 4, 7, 8, 9, 10, 11, 15, 16, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31)
METER_BOX = (22, 179, 490, 348)
DISC_SLOT = (68, 136, 354, 15)
