#!/usr/bin/env python3
"""
Search, verify CC0 1.0 license page-by-page on Freesound, and download HQ real Foley
recordings needed for 《幸福里 404》 1999 Opening Cinema into the gitignored cache dir:
  art-source/opening_cinema/.cache/cc0_foley/

Every downloaded sound is strictly verified to contain the literal license URL:
  https://creativecommons.org/publicdomain/zero/1.0
in its Freesound HTML page. Uses strict timeouts + size cap (<= 5MB preview) so it never hangs.
"""

from __future__ import annotations

import html as htmllib
import json
import re
import time
import urllib.parse
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[3]
CACHE_DIR = ROOT / "art-source" / "opening_cinema" / ".cache" / "cc0_foley"
RAW_DIR = CACHE_DIR / "raw"
RAW_DIR.mkdir(parents=True, exist_ok=True)

SESSION = requests.Session()
SESSION.headers.update({"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) OpeningCinemaCC0Scout/1.1"})
TIMEOUT = (8, 12)
MAX_PREVIEW_BYTES = 5 * 1024 * 1024  # Cap at 5 MB (plenty for 20-120s HQ preview, avoids 1-hour ambience files)

QUERIES: dict[str, list[str]] = {
    "heavy_rainstorm": [
        "heavy rain storm thunder",
        "heavy rain pouring window",
    ],
    "tenement_fire_crackle": [
        "fire crackling burning wood",
        "fire crackle flames",
    ],
    "iron_door_pounding": [
        "banging metal door",
        "pounding metal door",
        "heavy metal door slam bang",
    ],
    "fountain_pen_writing": [
        "fountain pen writing paper",
        "pen writing paper scratch",
    ],
    "cardboard_box_thud": [
        "cardboard box drop thud",
        "cardboard box hit handling",
    ],
    "wooden_chair_scrape": [
        "wooden chair scrape floor",
        "wooden chair moves ground",
    ],
    "vintage_desk_lamp_click": [
        "desk lamp switch click",
        "table lamp flip switch",
    ],
}

SEED_URLS: dict[str, list[str]] = {
    "fountain_pen_writing": [
        "https://freesound.org/people/black_trillium/sounds/393165/",
        "https://freesound.org/people/851189/sounds/452331/",
        "https://freesound.org/people/Coonick/sounds/235669/",
    ],
}


def search_freesound_cc0(query: str, max_hits: int = 6) -> list[dict]:
    url = (
        "https://freesound.org/search/?q="
        + urllib.parse.quote(query)
        + "&f=license%3A%22Creative+Commons+0%22"
    )
    r = SESSION.get(url, timeout=TIMEOUT)
    r.raise_for_status()
    doc = r.text
    matches = re.findall(
        r'<a[^>]+href="(/people/([^/]+)/sounds/(\d+)/)"[^>]*>(.*?)</a>',
        doc,
        re.S,
    )
    items: list[dict] = []
    seen: set[str] = set()
    for href, author, sid, inner in matches:
        txt = htmllib.unescape(re.sub(r"<[^>]+>", "", inner)).strip()
        if txt and sid not in seen:
            seen.add(sid)
            items.append({
                "id": sid,
                "author": author,
                "title": txt,
                "url": "https://freesound.org" + href,
            })
            if len(items) >= max_hits:
                break
    return items


def verify_and_download(cat: str, url: str) -> dict | None:
    m_id = re.search(r"/people/([^/]+)/sounds/(\d+)/", url)
    if not m_id:
        return None
    author, sid = m_id.group(1), m_id.group(2)
    r = SESSION.get(url, timeout=TIMEOUT)
    r.raise_for_status()
    page = r.text
    if "creativecommons.org/publicdomain/zero/1.0" not in page:
        print(f"  [SKIP NOT CC0] {cat} #{sid}", flush=True)
        return None

    t_m = re.search(r"<title>(.*?)</title>", page, re.S)
    raw_title = htmllib.unescape(t_m.group(1).strip()) if t_m else sid
    title = re.sub(r"^Freesound\s*-\s*", "", raw_title)
    title = re.sub(r"\s+by\s+" + re.escape(author) + r"$", "", title).strip()

    dur_m = re.search(r'data-duration="([^"]+)"', page)
    dur = float(dur_m.group(1)) if dur_m else 0.0
    if dur > 240.0:
        print(f"  [SKIP TOO LONG] {cat} #{sid} ({dur:.0f}s) {title[:36]}", flush=True)
        return None

    hq_ogg = re.findall(r"https://cdn\.freesound\.org/previews/[^\"'\s<>]+-hq\.ogg", page)
    hq_mp3 = re.findall(r"https://cdn\.freesound\.org/previews/[^\"'\s<>]+-hq\.mp3", page)
    dl_url = hq_ogg[0] if hq_ogg else (hq_mp3[0] if hq_mp3 else None)
    if not dl_url:
        print(f"  [NO PREVIEW] {cat} #{sid}", flush=True)
        return None

    ext = ".ogg" if dl_url.endswith(".ogg") else ".mp3"
    out_file = RAW_DIR / f"{cat}_{sid}{ext}"
    if not out_file.exists() or out_file.stat().st_size == 0:
        with SESSION.get(dl_url, stream=True, timeout=TIMEOUT) as resp:
            resp.raise_for_status()
            buf = bytearray()
            for chunk in resp.iter_content(chunk_size=65536):
                buf.extend(chunk)
                if len(buf) > MAX_PREVIEW_BYTES:
                    print(f"  [SKIP >5MB] {cat} #{sid}", flush=True)
                    return None
            out_file.write_bytes(bytes(buf))

    return {
        "id": sid,
        "category": cat,
        "author": author,
        "title": title,
        "url": url,
        "license": "CC0 1.0",
        "license_proof": "https://creativecommons.org/publicdomain/zero/1.0/",
        "duration_sec": round(dur, 2),
        "preview_url": dl_url,
        "file": str(out_file),
        "bytes": out_file.stat().st_size,
    }


def main() -> int:
    manifest: dict[str, list[dict]] = {}
    for cat, qlist in QUERIES.items():
        print(f"\n=== Category: {cat} ===", flush=True)
        cand_urls: list[str] = list(SEED_URLS.get(cat, []))
        seen_ids: set[str] = set()
        for u in cand_urls:
            m = re.search(r"/sounds/(\d+)/", u)
            if m:
                seen_ids.add(m.group(1))

        for q in qlist:
            time.sleep(0.6)
            try:
                hits = search_freesound_cc0(q, max_hits=6)
                for h in hits:
                    if h["id"] not in seen_ids:
                        seen_ids.add(h["id"])
                        cand_urls.append(h["url"])
            except Exception as exc:
                print(f"  [SEARCH ERR] {q}: {exc}", flush=True)

        verified_list: list[dict] = []
        for u in cand_urls[:7]:
            if len(verified_list) >= 3:
                break
            time.sleep(0.6)
            try:
                info = verify_and_download(cat, u)
                if info:
                    verified_list.append(info)
                    print(
                        f"  [OK CC0] #{info['id']} ({info['duration_sec']:5.1f}s, {info['bytes']//1024:4d}KB) "
                        f"{info['title'][:45]} — {info['author']}",
                        flush=True,
                    )
            except Exception as exc:
                print(f"  [DL ERR] {u}: {exc}", flush=True)

        manifest[cat] = verified_list

    out_json = CACHE_DIR / "verified_cc0_manifest.json"
    out_json.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    total = sum(len(v) for v in manifest.values())
    print(f"\nDONE: {total} verified CC0 1.0 recordings across {len(manifest)} categories -> {out_json}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
