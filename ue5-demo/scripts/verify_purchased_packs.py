#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Headless UE 5.9 verification & catalog probe for newly integrated purchased packs:
  1. /Game/HorrorMechanics (UE 5.3 -> UE 5.9 Blueprint load/compile compatibility)
  2. /Game/PalmetroCity (Future City VOL.4 Street Trash StaticMesh catalog & bounds)
Outputs JSON report to ue5-demo/Saved/purchased_packs_report.json.
"""
from __future__ import annotations

import json
import os
from pathlib import Path

import unreal

PROJECT_DIR = Path(unreal.Paths.project_dir()).resolve()
REPORT_PATH = PROJECT_DIR / "Saved" / "purchased_packs_report.json"

eal = unreal.EditorAssetLibrary
bel = getattr(unreal, "BlueprintEditorLibrary", None)


def check_horror_mechanics() -> dict:
    sample_paths = [
        "/Game/HorrorMechanics/Blueprint/Doors/BP_DoorAbstractClass",
        "/Game/HorrorMechanics/Blueprint/Furniture/BP_Furniture",
        "/Game/HorrorMechanics/Blueprint/Examinable/BP_AbstractExaminableObject",
        "/Game/HorrorMechanics/Blueprint/Components/BP_ScreenEffectsComponent",
        "/Game/HorrorMechanics/Blueprint/Components/BP_Grabable",
        "/Game/HorrorMechanics/Blueprint/Documents/BP_NoteData",
        "/Game/HorrorMechanics/Blueprint/Keys/BP_Key_ItemData",
        "/Game/HorrorMechanics/Blueprint/Inventory/BP_Inventory",
        "/Game/HorrorMechanics/Blueprint/Game/BP_HorrorGameMode",
        "/Game/HorrorMechanics/Blueprint/Game/BP_HorrorGameInstance",
        "/Game/HorrorMechanics/Extras/AI/BP_AICharacter",
        "/Game/HorrorMechanics/Extras/AI/BP_AIController",
        "/Game/HorrorMechanics/Blueprint/ScreenEffects/BP_BlurredScreen_CM",
        "/Game/HorrorMechanics/Blueprint/ScreenEffects/BP_DizzyScreen_CM",
        "/Game/HorrorMechanics/Blueprint/ScreenEffects/BP_HurtScreen_CM",
    ]
    results = []
    ok_cnt = 0
    for p in sample_paths:
        item = {"path": p, "exists": bool(eal.does_asset_exist(p)), "loaded": False, "class": "", "compile": "skip"}
        if item["exists"]:
            try:
                obj = eal.load_asset(p)
                if obj is not None:
                    item["loaded"] = True
                    item["class"] = obj.get_class().get_name()
                    if isinstance(obj, unreal.Blueprint) and bel is not None:
                        try:
                            bel.compile_blueprint(obj)
                            item["compile"] = "compiled"
                        except Exception as ce:
                            item["compile"] = f"err:{ce}"
                    ok_cnt += 1
            except Exception as exc:
                item["error"] = str(exc)
        results.append(item)

    all_hm = eal.list_assets("/Game/HorrorMechanics", recursive=True, include_folder=False) or []
    return {
        "total_assets": len(all_hm),
        "probed": len(sample_paths),
        "loaded_ok": ok_cnt,
        "samples": results,
    }


def catalog_palmetro_trash() -> dict:
    all_assets = eal.list_assets("/Game/PalmetroCity", recursive=True, include_folder=False) or []
    meshes = []
    # Pick diverse LP (low-poly game-ready) meshes across all prefixes to avoid building 100+ unused NN Nanite caches!
    lp_paths = sorted({p.split(".")[0] for p in all_assets if "/Meshes/LP/" in p})
    picked = []
    seen_pref = {}
    for clean in lp_paths:
        nm = clean.rsplit("/", 1)[-1]
        pref = "_".join(nm.split("_")[:3])
        if seen_pref.get(pref, 0) < 2:
            picked.append(clean)
            seen_pref[pref] = seen_pref.get(pref, 0) + 1
    for clean in picked[:36]:
        try:
            obj = eal.load_asset(clean)
            if not isinstance(obj, unreal.StaticMesh):
                continue
            b = obj.get_bounding_box()
            sz = (
                round(float(b.max.x - b.min.x), 1),
                round(float(b.max.y - b.min.y), 1),
                round(float(b.max.z - b.min.z), 1),
            )
            min_z = round(float(b.min.z), 1)
            tris = 0
            try:
                tris = int(obj.get_num_triangles(0))
            except Exception:
                pass
            meshes.append({
                "path": clean,
                "name": clean.rsplit("/", 1)[-1],
                "size_cm": sz,
                "min_z": min_z,
                "tris": tris,
            })
        except Exception as exc:
            meshes.append({"path": clean, "error": str(exc)})
    meshes.sort(key=lambda m: (m.get("name", ""), m.get("path", "")))
    return {
        "total_assets": len(all_assets),
        "lp_total": len(lp_paths),
        "static_mesh_count": len(meshes),
        "meshes": meshes,
    }


def main() -> None:
    unreal.log("[VerifyPacks] Probing /Game/HorrorMechanics & /Game/PalmetroCity in UE 5.9...")
    report = {
        "horror_mechanics": check_horror_mechanics(),
        "palmetro_trash": catalog_palmetro_trash(),
    }
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    unreal.log(
        f"[VerifyPacks] DONE: HorrorMechanics {report['horror_mechanics']['loaded_ok']}/{report['horror_mechanics']['probed']} "
        f"(total {report['horror_mechanics']['total_assets']}); "
        f"PalmetroCity {report['palmetro_trash']['static_mesh_count']} meshes (total {report['palmetro_trash']['total_assets']})"
    )


if __name__ == "__main__":
    main()
