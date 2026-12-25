#!/usr/bin/env python3
"""
Fast direct multi-connection ModelScope downloader (bypasses local proxy) for:
  Stage 1: ModelsLab/RealVisXL_V5.0_Lightning (FP16 diffusers subset ONLY, ~6.46 GB)
  Stage 2: AI-ModelScope/IP-Adapter (SDXL Plus-Face ViT-H subset ONLY, ~3.2 GB)

All weights are saved strictly outside git under F:\\dev-cache\\modelscope\\.
Supports clean resume if interrupted.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import threading
import time
from pathlib import Path

import requests

REALVIS_FILES = [
    "model_index.json",
    "scheduler/scheduler_config.json",
    "tokenizer/merges.txt",
    "tokenizer/special_tokens_map.json",
    "tokenizer/tokenizer_config.json",
    "tokenizer/vocab.json",
    "tokenizer_2/merges.txt",
    "tokenizer_2/special_tokens_map.json",
    "tokenizer_2/tokenizer_config.json",
    "tokenizer_2/vocab.json",
    "text_encoder/config.json",
    "text_encoder/model.fp16.safetensors",
    "text_encoder_2/config.json",
    "text_encoder_2/model.fp16.safetensors",
    "vae/config.json",
    "vae/diffusion_pytorch_model.fp16.safetensors",
    "unet/config.json",
    "unet/diffusion_pytorch_model.fp16.safetensors",
]

IP_ADAPTER_FILES = [
    "models/image_encoder/config.json",
    "models/image_encoder/model.safetensors",
    "sdxl_models/ip-adapter-plus-face_sdxl_vit-h.safetensors",
]


def make_session() -> requests.Session:
    s = requests.Session()
    s.trust_env = False  # Direct domestic ModelScope CDN (10-30 MB/s)
    s.headers.update({"User-Agent": "Mozilla/5.0 ModelScopeFastDL/1.2"})
    return s


def download_small(url: str, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_suffix(dst.suffix + ".part")
    s = make_session()
    with s.get(url, stream=True, timeout=(10, 60)) as r:
        r.raise_for_status()
        with tmp.open("wb") as f:
            for chunk in r.iter_content(chunk_size=262144):
                if chunk:
                    f.write(chunk)
    tmp.replace(dst)


def download_parallel_range(url: str, dst: Path, workers: int = 12) -> float:
    dst.parent.mkdir(parents=True, exist_ok=True)
    s = make_session()
    r0 = s.get(url, headers={"Range": "bytes=0-0"}, stream=True, timeout=(10, 20))
    r0.raise_for_status()
    cr = r0.headers.get("Content-Range", "")
    r0.close()
    if "/" not in cr:
        download_small(url, dst)
        return dst.stat().st_size / 1024 / 1024

    total = int(cr.split("/")[-1])
    if dst.exists() and dst.stat().st_size == total:
        print(f"  [CACHED] {dst.parent.name}/{dst.name} ({total/1024/1024:.1f} MB)", flush=True)
        return total / 1024 / 1024

    tmp = dst.with_suffix(dst.suffix + ".part")
    with tmp.open("wb") as f:
        f.truncate(total)

    # 32 MB chunks for high throughput & fine progress tracking
    chunk_size = max(16 * 1024 * 1024, min(64 * 1024 * 1024, (total + workers * 3 - 1) // (workers * 3)))
    ranges = []
    start = 0
    while start < total:
        end = min(total - 1, start + chunk_size - 1)
        ranges.append((start, end))
        start = end + 1

    t0 = time.perf_counter()
    lock = threading.Lock()
    done_bytes = [0]
    last_log = [t0]

    def fetch_part(seg: tuple[int, int]) -> int:
        a, b = seg
        expected = b - a + 1
        for attempt in range(5):
            try:
                sess = make_session()
                with sess.get(url, headers={"Range": f"bytes={a}-{b}"}, stream=True, timeout=(10, 45)) as resp:
                    resp.raise_for_status()
                    pos = a
                    with tmp.open("r+b") as wf:
                        wf.seek(pos)
                        for blk in resp.iter_content(chunk_size=512 * 1024):
                            if blk:
                                wf.write(blk)
                                pos += len(blk)
                    if pos - a == expected:
                        with lock:
                            done_bytes[0] += expected
                            now = time.perf_counter()
                            if now - last_log[0] >= 12.0:
                                dt = max(now - t0, 1e-3)
                                pct = 100.0 * done_bytes[0] / total
                                mbps = (done_bytes[0] / 1024 / 1024) / dt
                                print(
                                    f"    ... {dst.parent.name}/{dst.name}: {pct:5.1f}% "
                                    f"({done_bytes[0]/1024/1024:.0f}/{total/1024/1024:.0f} MB, {mbps:.1f} MB/s)",
                                    flush=True,
                                )
                                last_log[0] = now
                        return expected
            except Exception as exc:
                if attempt == 4:
                    raise RuntimeError(f"Failed range {a}-{b} on {dst.name}: {exc}") from exc
                time.sleep(1.5 * (attempt + 1))
        return 0

    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as ex:
        list(ex.map(fetch_part, ranges))

    if tmp.stat().st_size != total:
        raise RuntimeError(f"Size mismatch for {dst.name}: got {tmp.stat().st_size} != {total}")
    tmp.replace(dst)
    dt = max(time.perf_counter() - t0, 1e-3)
    mb = total / 1024 / 1024
    print(f"  [OK] {dst.parent.name}/{dst.name:40s} {mb:7.1f} MB in {dt:5.1f}s ({mb/dt:5.1f} MB/s)", flush=True)
    return mb


def fetch_repo_files(model_id: str, rel_files: list[str], out_dir: Path, workers: int) -> None:
    print(f"\n=== Fetching {model_id} -> {out_dir} ===", flush=True)
    base = f"https://modelscope.cn/models/{model_id}/resolve/master/"
    for rel in rel_files:
        url = base + rel
        dst = out_dir / rel
        if rel.endswith(".safetensors") or rel.endswith(".bin"):
            download_parallel_range(url, dst, workers=workers)
        else:
            if not dst.exists() or dst.stat().st_size == 0:
                download_small(url, dst)
                print(f"  [cfg] {rel}", flush=True)


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--cache-dir", default=r"F:\dev-cache\modelscope")
    p.add_argument("--workers", type=int, default=12)
    p.add_argument("--stage", choices=["realvis", "ip_adapter", "both"], default="realvis")
    args = p.parse_args()

    cache = Path(args.cache_dir)
    if args.stage in ("realvis", "both"):
        fetch_repo_files(
            "ModelsLab/RealVisXL_V5.0_Lightning",
            REALVIS_FILES,
            cache / "RealVisXL_V5.0_Lightning",
            workers=args.workers,
        )
    if args.stage in ("ip_adapter", "both"):
        fetch_repo_files(
            "AI-ModelScope/IP-Adapter",
            IP_ADAPTER_FILES,
            cache / "IP-Adapter",
            workers=args.workers,
        )
    print(f"\nSTAGE '{args.stage}' COMPLETE!", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
