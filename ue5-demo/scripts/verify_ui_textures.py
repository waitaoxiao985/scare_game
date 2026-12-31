"""Windows offline smoke check. Run python ue5-demo/scripts/verify_ui_textures.py."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import numpy as np
from PIL import Image

import hud_1f_textures as hud
import loading_textures as loading
import menu_textures as menu
import patrol_hud
import ui_layout as layout
import runtime_quality

ROOT = Path(__file__).resolve().parents[1]


class InterfaceTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temp = TemporaryDirectory()
        cls.addClassCleanup(temp.cleanup)
        cls.dest = Path(temp.name)
        story = json.loads((ROOT/"Data/story_floors.json").read_text(encoding="utf8"))
        menu.title_screen(cls.dest)
        menu.subpages(cls.dest)
        hud.generate(cls.dest, story)
        loading.transition(cls.dest)
        loading.tape_overlays(cls.dest, [(f"{n:02}", "巡楼", "幸福里") for n in range(8)])

    def test_settings_hit_targets(self):
        self.assertEqual(layout.SET_ROW_COUNT, 10)
        self.assertEqual(layout.SET_SAVE_ROW_IDX, 9)
        for i in range(layout.SET_ROW_COUNT):
            top = (layout.SET_ROW_Y0+i*layout.SET_ROW_STEP-layout.SET_PANEL_Y0)*720
            self.assertAlmostEqual(top, layout.SET_FIRST+i*layout.SET_STEP)
            self.assertLess(top+layout.SET_HEIGHT_PX, layout.SET_HEIGHT)
        self.assertLess(layout.SET_VALUE_H, layout.SET_HEIGHT_PX)
        self.assertAlmostEqual(layout.SET_MID_X*1280, layout.SET_PANEL_X0*1280
                               + layout.SET_VALUE_X+layout.SET_VALUE_W/2)

    def test_quality_presets_and_window_values(self):
        keys = None
        for index in range(4):
            self.assertTrue((self.dest/f"T_Tag_Qual_{index}.png").is_file())
            values = dict(pair.split() for pair in runtime_quality.commands(index))
            if keys is not None:
                self.assertEqual(keys, values.keys())
            keys = values.keys()
            self.assertEqual(values["r.Lumen.DiffuseIndirect.Allow"], str(int(index == 3)))
            self.assertEqual(values["r.AntiAliasingMethod"], "1")
        low_vals = dict(pair.split() for pair in runtime_quality.commands(0))
        ultra_vals = dict(pair.split() for pair in runtime_quality.commands(3))
        self.assertLessEqual(int(low_vals["r.Streaming.PoolSize"]), 1024)
        self.assertEqual(int(ultra_vals["r.Streaming.PoolSize"]), 2400)
        self.assertLessEqual(int(low_vals["r.ScreenPercentage"]), 55)
        self.assertEqual(int(low_vals["r.AmbientOcclusionLevels"]), 0)
        self.assertLessEqual(int(low_vals["r.Shadow.Virtual.MaxPhysicalPages"]), 768)
        self.assertGreaterEqual(float(low_vals["r.Nanite.MaxPixelsPerEdge"]), 2.5)
        for index in range(3):
            self.assertTrue((self.dest/f"T_Tag_Win_{index}.png").is_file())

    def test_complete_texture_sets(self):
        files = list(self.dest.glob("*.png"))
        # +1 BatteryStatus, +3 GhostWarn/Danger/Sniff banners, +2 safe-clear toasts (30, 31)
        self.assertEqual(len(files), 58 + 100 + 17 + 16 + 8)
        for p in files:
            with self.subTest(file=p.name), Image.open(p) as img:
                self.assertEqual(img.mode, "RGBA")
                self.assertIsNotNone(img.getbbox())
                self.assertLessEqual(max(img.size), 2560)
        actual = {int(p.stem.split("_")[-1]) for p in self.dest.glob("T_HUD_Toast_*.png")}
        self.assertEqual(actual, set(layout.TOAST_IDS))
        self.assertTrue(actual.isdisjoint({5, 6, 12, 13, 14, 17, 18, 19}))
        for idx in layout.TOAST_IDS:
            p = self.dest/f"T_HUD_Toast_{idx}.png"
            self.assertTrue(p.is_file(), f"Missing {p.name}")
            with Image.open(p) as img:
                self.assertEqual(img.size, (1280, 116))
        for extra_tex in (
            "T_HUD_BatteryStatus.png",
            "T_HUD_Banner_GhostWarn.png",
            "T_HUD_Banner_GhostDanger.png",
            "T_HUD_Banner_GhostSniff.png",
            "T_Loading_Stage1.png",
            "T_Loading_Stage2.png",
            "T_OC_EnteringMenu.png",
        ):
            self.assertTrue((self.dest / extra_tex).is_file(), f"Missing {extra_tex}")
        for idx in range(10):
            self.assertTrue((self.dest/f"T_Tag_Clear_{idx}.png").is_file())

    def test_toast_27_29_and_tutorial_alignment(self):
        # Alert toasts 28 & 29 must contain strong red ink; neutral toast 27 must stay warm white.
        def red_pixels(name):
            arr = np.asarray(Image.open(self.dest / name), dtype=np.int16)
            mask = (arr[:, :, 3] > 180) & (arr[:, :, 0] > 190) & ((arr[:, :, 0] - arr[:, :, 1]) > 75)
            return int(mask.sum())

        self.assertLess(red_pixels("T_HUD_Toast_27.png"), 20)
        self.assertLess(red_pixels("T_HUD_Toast_30.png"), 20)
        self.assertLess(red_pixels("T_HUD_Toast_31.png"), 20)
        self.assertGreater(red_pixels("T_HUD_Toast_28.png"), 500)
        self.assertGreater(red_pixels("T_HUD_Toast_29.png"), 900)
        # Warning banner stays warm ochre while Danger/Sniff banners carry clear red accent.
        self.assertLess(red_pixels("T_HUD_Banner_GhostWarn.png"), 80)
        self.assertGreater(red_pixels("T_HUD_Banner_GhostDanger.png"), 600)
        self.assertGreater(red_pixels("T_HUD_Banner_GhostSniff.png"), 600)
        self.assertGreaterEqual(layout.PROGRESS_HOLD_SECONDS, 4.0)
        self.assertGreaterEqual(layout.BATTERY_EARLY_WARN_PCT, 30.0)
        hud_src = (ROOT / "scripts/hud_1f_textures.py").read_text(encoding="utf8")
        self.assertIn("顺箭头慢转可签", hud_src)
        self.assertIn("低头避让", hud_src)
        for caption in ("听见戏腔", "门里有人", "呼吸声远了", "红灯亮了", "走廊深处", "去 104", "去 601"):
            self.assertNotIn(caption, hud_src)

    def test_inspection_faces_and_controls(self):
        import hm_inspection as rig
        physical = {p.stem[5:] for p in self.dest.glob("T_XR_*.png")}
        self.assertEqual(physical, set(rig.FACES))
        for front, back, size in (("Tag", "TagBack", (768, 372)),
                                  ("Page_1F", "Reverse_1F", (1680, 1114)),
                                  ("Page_6F", "Reverse_6F", (1680, 1114))):
            with Image.open(self.dest/f"T_XR_{front}.png") as a, Image.open(self.dest/f"T_XR_{back}.png") as b:
                self.assertEqual(a.size, size)
                self.assertEqual(b.size, size)
                self.assertNotEqual(a.tobytes(), b.tobytes())
        for face in ("Page", "Reverse"):
            self.assertNotEqual((self.dest/f"T_XR_{face}_1F.png").read_bytes(),
                                (self.dest/f"T_XR_{face}_6F.png").read_bytes())
        with Image.open(self.dest/"T_HUD_ExamineRead.png") as im:
            self.assertEqual(im.size, (784, 96))
        for obj in ("Key", "Page"):
            with Image.open(self.dest/f"T_HUD_Examine{obj}.png") as im:
                self.assertEqual(im.size, (1920, 112))

    def test_story_evidence_and_no_sensory_captions(self):
        story = json.loads((ROOT/"Data/story_floors.json").read_text(encoding="utf8"))
        self.assertEqual(len(story["introActs"]["acts"]), 4)
        self.assertEqual(story["trueEndingRequiredNotes"], 6)
        for n, note in enumerate(story["storyNotes"]):
            floor_note = story["floors"][n]["storyNote"]
            for key in ("id", "title", "paragraphs", "marginNote"):
                self.assertEqual(floor_note[key], note[key])
        # Let the scene carry these cues even if an older event fires again.
        for event in story["horrorTriggers"]["events"] + story["hallucinations"]["effects"]:
            self.assertEqual(event["caption"], "", event["id"])
        doors = story["fakeDoorReactions"]
        for event in doors["reactions"] + list(doors["specialKnocks"].values()):
            self.assertEqual(event["messageTemplate"], "", event["kind"])

    def test_meter_evidence_agrees_with_verdict(self):
        story = json.loads((ROOT/"Data/story_floors.json").read_text(encoding="utf8"))
        self.assertEqual(len(story["storyNotes"]), 6)
        self.assertEqual(set(story["endings"]), {"normal", "true", "hidden"})
        self.assertEqual(story["masterMeterId"], "meter-7f-master")
        self.assertNotEqual(story["prologue"]["dutySlip"]["paragraphs"], story["storyNotes"][5]["paragraphs"])
        for floor, prefix, signer in ((1, "", "陈默"), (6, "6F_", "老周")):
            meters = story["floors"][floor-1]["meters"]
            self.assertEqual(len(meters), 4)
            for i, meter in enumerate(meters):
                spec = meter["manifest"]
                item = spec["inspection"]
                self.assertEqual(item["reading"]+" kWh", meter["readingText"])
                for field in ("reading", "previous"):
                    self.assertRegex(item[field], r"^\d{4}\.\d$")
                self.assertEqual(spec["isAnomalous"], i in (1, 3))
                self.assertEqual(spec["isAnomalous"], spec["mode"] in ("reverse_ash", "fast_spark"))
                reverse = spec["mode"] == "reverse_ash"
                self.assertEqual(item["signer"], signer if reverse else "")
                self.assertEqual(float(item["reading"]) < float(item["previous"]), reverse)
                self.assertEqual(any(v["sparking"] for v in spec["dials"]), spec["mode"] == "fast_spark")
                self.assertEqual(any(v["discSpeed"] < 0 for v in spec["dials"]), reverse)
                with Image.open(self.dest/f"T_HUD_Meter_{prefix}{i}.png") as img:
                    self.assertEqual(img.size, tuple(2*x for x in layout.METER_BOX[2:]))
                    x, y, w, h = layout.DISC_SLOT
                    slot = np.asarray(img)[2*y:2*(y+h), 2*x:2*(x+w), :3]
                    self.assertGreater(float(slot.mean()), 150)
            self.assertCountEqual([x["manifest"]["mode"] for x in meters],
                                  ["normal", "normal", "fast_spark", "reverse_ash"])

    def test_radio_reply_ids(self):
        calls = [name for name, _, choices in hud.walkie_calls if "6F" not in name]
        self.assertEqual(len(calls), 4)
        self.assertEqual([i for i, _ in hud.walkie_replies], list(range(1, len(calls)*3+1)))
        for name, _, choices in hud.walkie_calls:
            self.assertEqual(len(choices), 3)
            self.assertTrue((self.dest/name).is_file())

    def test_wardrobe_and_dark_field_readability(self):
        with Image.open(self.dest / "T_HUD_WardrobeSlits.png") as img:
            self.assertEqual(img.size, (1280, 720))
            arr = np.asarray(img, dtype=np.uint8)
        # Louver slits remain transparent for world view.
        self.assertEqual(int(arr[190, 500, 3]), 0)
        # Breath and battery troughs stay strictly below louver slits (y > 572) and have luminous framed edges.
        for name, (gx, gy, gw, gh) in (
            ("breath", layout.WARDROBE_BREATH_BOX),
            ("battery", layout.WARDROBE_BATTERY_BOX),
        ):
            self.assertGreater(gy, 572, f"{name} gauge overlaps wardrobe slits")
            self.assertLess(gy + gh, 700, f"{name} gauge clips bottom")
            border_row = arr[gy - 1, gx : gx + gw, :3]
            self.assertGreater(float(border_row.mean()), 120.0, f"{name} trough border too dim in dark wardrobe")
        for alert_tex in ("T_HUD_LowBattery.png", "T_HUD_LowStamina.png"):
            arr = np.asarray(Image.open(self.dest / alert_tex), dtype=np.int16)
            red_accent = (arr[:, :, 3] > 180) & (arr[:, :, 0] > 180) & ((arr[:, :, 0] - arr[:, :, 1]) > 75)
            self.assertGreater(int(red_accent.sum()), 900, f"{alert_tex} needs clear dark-field alert contrast")
        # Clipboard bottom bar must include a luminous battery gauge border aligned with CLIPBOARD_BATTERY_BOX.
        with Image.open(self.dest / "T_HUD_Clipboard_1F.png") as cb_img:
            cb_arr = np.asarray(cb_img, dtype=np.uint8)
        cx, cy, cw, ch = layout.CLIPBOARD_BATTERY_BOX
        lx, ly = (cx - 128) * 2, (cy - 29) * 2
        cb_border = cb_arr[ly - 2, lx : lx + cw * 2, :3]
        self.assertGreater(float(cb_border.mean()), 100.0, "Clipboard battery trough border too dim")

    def test_prologue_overrides_and_clipping(self):
        for category, total, key in (("Meter", 4, "MeterTex"), ("Progress", 5, "ProgTex")):
            for i in range(total):
                self.assertIn(f"{key}_{i}", patrol_hud.PROLOGUE)
                a, b = [self.dest/f"T_HUD_{category}_{prefix}{i}.png" for prefix in ("", "6F_")]
                self.assertNotEqual(a.read_bytes(), b.read_bytes())
        for label in ("WalkieCallTex_1", "CompleteCardTex", "NoteTex", "ReverseTex", "BannerBlackoutTex"):
            self.assertIn(label, patrol_hud.PROLOGUE)
        for p in self.dest.glob("T_HUD_Walkie_Call*.png"):
            with Image.open(p) as img:
                self.assertEqual(img.width*layout.CALL_BOX[3], img.height*layout.CALL_BOX[2])
        boxes = [layout.PROMPT_BOX, layout.KNOCK_BOX, layout.CALL_BOX]
        for (_, y, _, h), limit in zip(boxes, [b[1] for b in boxes[1:]] + [720]):
            self.assertLess(y+h, limit)

    def test_story_text_not_silently_truncated(self):
        story = json.loads((ROOT/"Data/story_floors.json").read_text(encoding="utf8"))
        story["rules"][1]["body"] *= 30
        with self.assertRaisesRegex(ValueError, "Clipboard copy"):
            hud.clipboard(self.dest, story["rules"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
