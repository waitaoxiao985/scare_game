#!/usr/bin/env python3
"""
Local RTX 4060 (8GB VRAM) Photorealistic 1999 Chinese Cinema Image Generator.

Uses locally cached RealVisXL V5.0 Lightning FP16 (`F:\\dev-cache\\modelscope\\RealVisXL_V5.0_Lightning`)
+ optional IP-Adapter-Plus-Face SDXL (`F:\\dev-cache\\modelscope\\IP-Adapter`) + optional img2img
(`--init-image --strength`) for rock-solid 1999 35mm film realism and actor face consistency.

Features:
  - 100% local offline on RTX 4060 8GB (`enable_model_cpu_offload()` + VAE slicing/tiling, ~5.5 GB VRAM).
  - Pure-PyTorch chunked long-prompt SDXL encoder (retains full 150-300 token art-direction prompts
    without silent 77-token CLIP truncation!).
  - Supports Text2Img, Img2Img (`--init-image` + `--strength`), IP-Adapter-Plus-Face (`--ref-image`),
    and direct batch execution of `image_prompts.json` (`--prompts-json ... --only shot_10,shot_11`).
  - Optional `--grade-1999` subtle Kodak Vision 500T film grain + tungsten shadow matching pass.

Examples:
  # Single shot (text2img):
  E:\\python3.11\\Scripts\\python.exe generate_1999_keyframes.py ^
      --prompt "..." --output out.png --seed 1999 --grade-1999

  # Character shot with IP-Adapter-Plus-Face lock (uses director_he_1999.png):
  E:\\python3.11\\Scripts\\python.exe generate_1999_keyframes.py ^
      --prompt "..." --ref-image art-source/opening_cinema/characters/director_he_1999.png ^
      --ip-scale 0.58 --output shot_13.png --grade-1999

  # Img2Img refinement from a prepared plate/crop:
  E:\\python3.11\\Scripts\\python.exe generate_1999_keyframes.py ^
      --prompt "..." --init-image plate.png --strength 0.55 --output shot_13.png

  # Batch shots from art-director's image_prompts.json:
  E:\\python3.11\\Scripts\\python.exe generate_1999_keyframes.py ^
      --prompts-json art-source/opening_cinema/image_prompts.json ^
      --phase phase2_keyframes --only shot_10,shot_11,shot_12,shot_13,shot_14,shot_15,shot_16,shot_17,shot_18 ^
      --grade-1999 --overwrite
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import cv2
import numpy as np
import torch
from diffusers import (
    DPMSolverMultistepScheduler,
    StableDiffusionXLImg2ImgPipeline,
    StableDiffusionXLPipeline,
)
from PIL import Image
from transformers import CLIPVisionModelWithProjection

DEFAULT_MODEL_DIR = Path(r"F:\dev-cache\modelscope\RealVisXL_V5.0_Lightning")
DEFAULT_IP_DIR = Path(r"F:\dev-cache\modelscope\IP-Adapter")
DEFAULT_NEGATIVE = (
    "3d render, cgi, blender, video game, cartoon, anime, illustration, painting, plastic skin, "
    "airbrushed, overly smooth skin, modern led, smartphone, neon cyberpunk, modern skyscraper, "
    "watermark, signature, logo, garbled text, blurry, deformed face, extra fingers, bad anatomy, "
    "oversaturated, studio beauty lighting"
)


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Local RealVisXL V5.0 Lightning (+ IP-Adapter-Face / img2img).")
    p.add_argument("--model-dir", default=str(DEFAULT_MODEL_DIR))
    p.add_argument("--ip-dir", default=str(DEFAULT_IP_DIR))
    p.add_argument("--prompt", default=None, help="Single prompt string.")
    p.add_argument("--negative", default=DEFAULT_NEGATIVE)
    p.add_argument("--output", default=None, help="Output PNG path (single mode).")
    p.add_argument("--ref-image", default=None, help="Character sheet image for IP-Adapter-Plus-Face.")
    p.add_argument("--ip-scale", type=float, default=0.58, help="IP-Adapter face lock strength (0.45-0.70).")
    p.add_argument("--init-image", default=None, help="Optional base plate for img2img mode.")
    p.add_argument("--strength", type=float, default=0.55, help="Img2Img denoise strength (0.35-0.75).")
    p.add_argument("--prompts-json", default=None, help="Batch mode: path to image_prompts.json.")
    p.add_argument(
        "--phase",
        default="phase2_keyframes",
        choices=["phase1_characters", "phase2_keyframes", "all"],
    )
    p.add_argument("--only", default=None, help="Comma-separated IDs/shotIds to generate in batch mode.")
    p.add_argument("--width", type=int, default=1344, help="Native SDXL 16:9 width (default: 1344).")
    p.add_argument("--height", type=int, default=768, help="Native SDXL 16:9 height (default: 768).")
    p.add_argument("--out-width", type=int, default=1920, help="Final Lanczos output width (0 to keep native).")
    p.add_argument("--out-height", type=int, default=1080, help="Final Lanczos output height (0 to keep native).")
    p.add_argument("--steps", type=int, default=7, help="Inference steps (6-8 optimal for RealVisXL V5.0 Lightning).")
    p.add_argument("--cfg", type=float, default=1.9, help="Guidance scale (1.6-2.3 optimal for Lightning).")
    p.add_argument("--seed", type=int, default=1999)
    p.add_argument("--grade-1999", action="store_true", help="Apply subtle Kodak Vision 500T grain & shadow balance.")
    p.add_argument("--overwrite", action="store_true")
    p.add_argument("--no-ip-adapter", action="store_true")
    return p.parse_args()


def crop_face_for_ip_adapter(ref_path: Path) -> Image.Image:
    """For 3-panel character sheets, cleanly crop the frontal portrait face for IP-Adapter-Plus-Face."""
    img = Image.open(ref_path).convert("RGB")
    w, h = img.size
    # If wide triptych reference sheet (aspect > 1.5), restrict detection to left frontal portrait panel first
    search_img = img.crop((0, 0, int(w * 0.42), h)) if (w > h * 1.45) else img
    sw, sh = search_img.size
    gray = cv2.cvtColor(np.array(search_img), cv2.COLOR_RGB2GRAY)
    cascade_path = Path(cv2.data.haarcascades) / "haarcascade_frontalface_default.xml"
    if cascade_path.exists():
        clf = cv2.CascadeClassifier(str(cascade_path))
        faces = clf.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=4, minSize=(48, 48))
        if len(faces) > 0:
            fx, fy, fw, fh = sorted(faces, key=lambda r: r[2] * r[3], reverse=True)[0]
            pad = int(max(fw, fh) * 0.42)
            x1, y1 = max(0, fx - pad), max(0, fy - pad)
            x2, y2 = min(sw, fx + fw + pad), min(sh, fy + fh + pad)
            return search_img.crop((x1, y1, x2, y2))
    side = min(sw, sh)
    return search_img.crop(((sw - side) // 2, 0, (sw + side) // 2, side))


def apply_1999_film_grade(img: Image.Image, seed: int) -> Image.Image:
    """Subtle 1999 Kodak Vision 500T film grain + gentle tungsten highlight halation + deep emerald-black toe."""
    arr = np.array(img, dtype=np.float32) / 255.0
    # Subtle warm-halation bloom on top 15% tungsten highlights
    hi = np.clip((arr - 0.78) / 0.22, 0.0, 1.0)
    blur = cv2.GaussianBlur(hi, (0, 0), sigmaX=14.0)
    halation = np.stack([blur[..., 0] * 1.15, blur[..., 1] * 0.85, blur[..., 2] * 0.55], axis=-1)
    arr = np.clip(arr + halation * 0.10, 0.0, 1.0)

    # Gentle 1999 celluloid shadow tint (slightly cool-green deep blacks, warm mid-highs)
    shadow_w = np.clip(1.0 - arr * 2.2, 0.0, 1.0)
    arr[..., 1] = np.clip(arr[..., 1] + shadow_w[..., 1] * 0.012, 0.0, 1.0)
    arr[..., 0] = np.clip(arr[..., 0] - shadow_w[..., 0] * 0.006, 0.0, 1.0)

    # Fine organic 35mm luminance grain (stronger in mids/shadows, softer in clipped highlights)
    rng = np.random.default_rng(seed)
    grain = rng.normal(0.0, 0.017, size=arr.shape[:2]).astype(np.float32)
    grain = cv2.GaussianBlur(grain, (3, 3), 0.55)[..., None]
    luma = 0.299 * arr[..., 0] + 0.587 * arr[..., 1] + 0.114 * arr[..., 2]
    g_mask = (1.0 - np.clip((luma - 0.75) / 0.25, 0.0, 0.75))[..., None]
    arr = np.clip(arr + grain * g_mask, 0.0, 1.0)

    return Image.fromarray((arr * 255.0).round().astype(np.uint8), mode="RGB")


def encode_long_prompt_sdxl(
    pipe,
    prompt: str,
    negative_prompt: str,
    device: torch.device,
) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
    """Chunked SDXL encoder so full 150-300 token cinema prompts never silently truncate at 77 tokens."""
    def _encode_single(text: str, tokenizer, text_encoder, max_chunks: int = 4):
        tokens = tokenizer(text, add_special_tokens=False).input_ids
        chunk_len = tokenizer.model_max_length - 2
        bos = tokenizer.bos_token_id
        eos = tokenizer.eos_token_id
        pad = tokenizer.pad_token_id if tokenizer.pad_token_id is not None else eos

        chunks = [tokens[i : i + chunk_len] for i in range(0, max(1, len(tokens)), chunk_len)][:max_chunks]
        embeds_list = []
        pooled_first = None
        for idx, ch in enumerate(chunks):
            ids = [bos] + ch + [eos]
            if len(ids) < tokenizer.model_max_length:
                ids += [pad] * (tokenizer.model_max_length - len(ids))
            inp = torch.tensor([ids], dtype=torch.long, device=device)
            out = text_encoder(inp, output_hidden_states=True)
            embeds_list.append(out.hidden_states[-2])
            if idx == 0:
                pooled_first = out[0]
        return embeds_list, pooled_first

    pipe.text_encoder.to(device)
    pipe.text_encoder_2.to(device)
    with torch.inference_mode():
        p1_list, _ = _encode_single(prompt, pipe.tokenizer, pipe.text_encoder)
        p2_list, p2_pool = _encode_single(prompt, pipe.tokenizer_2, pipe.text_encoder_2)
        n1_list, _ = _encode_single(negative_prompt, pipe.tokenizer, pipe.text_encoder)
        n2_list, n2_pool = _encode_single(negative_prompt, pipe.tokenizer_2, pipe.text_encoder_2)

        n_chunks = max(len(p1_list), len(p2_list), len(n1_list), len(n2_list))
        empty1, _ = _encode_single("", pipe.tokenizer, pipe.text_encoder, max_chunks=1)
        empty2, _ = _encode_single("", pipe.tokenizer_2, pipe.text_encoder_2, max_chunks=1)
        while len(p1_list) < n_chunks:
            p1_list.append(empty1[0])
        while len(p2_list) < n_chunks:
            p2_list.append(empty2[0])
        while len(n1_list) < n_chunks:
            n1_list.append(empty1[0])
        while len(n2_list) < n_chunks:
            n2_list.append(empty2[0])

        pos_embeds = torch.cat([torch.cat(p1_list, dim=1), torch.cat(p2_list, dim=1)], dim=-1)
        neg_embeds = torch.cat([torch.cat(n1_list, dim=1), torch.cat(n2_list, dim=1)], dim=-1)

    pipe.text_encoder.to("cpu")
    pipe.text_encoder_2.to("cpu")
    torch.cuda.empty_cache()
    return pos_embeds, neg_embeds, p2_pool, n2_pool


def build_pipeline(
    model_dir: Path,
    ip_dir: Path,
    enable_ip: bool,
    img2img: bool = False,
) -> tuple[StableDiffusionXLPipeline | StableDiffusionXLImg2ImgPipeline, bool]:
    t0 = time.perf_counter()
    cls = StableDiffusionXLImg2ImgPipeline if img2img else StableDiffusionXLPipeline
    print(f"[img1999] Loading RealVisXL V5.0 Lightning FP16 ({cls.__name__}) from {model_dir}...", flush=True)
    pipe = cls.from_pretrained(
        str(model_dir),
        torch_dtype=torch.float16,
        variant="fp16",
        use_safetensors=True,
        local_files_only=True,
    )
    pipe.scheduler = DPMSolverMultistepScheduler.from_config(
        pipe.scheduler.config,
        use_karras_sigmas=True,
        algorithm_type="sde-dpmsolver++",
    )

    ip_ready = False
    ip_weight = ip_dir / "sdxl_models" / "ip-adapter-plus-face_sdxl_vit-h.safetensors"
    img_enc_dir = ip_dir / "models" / "image_encoder"
    if enable_ip and ip_weight.exists() and (img_enc_dir / "model.safetensors").exists():
        print(f"[img1999] Loading IP-Adapter-Plus-Face SDXL from {ip_dir}...", flush=True)
        image_encoder = CLIPVisionModelWithProjection.from_pretrained(
            str(img_enc_dir),
            torch_dtype=torch.float16,
            local_files_only=True,
        )
        pipe.image_encoder = image_encoder
        pipe.load_ip_adapter(
            str(ip_dir),
            subfolder="sdxl_models",
            weight_name="ip-adapter-plus-face_sdxl_vit-h.safetensors",
            local_files_only=True,
        )
        pipe.set_ip_adapter_scale(0.0)
        ip_ready = True

    pipe.enable_vae_slicing()
    pipe.enable_vae_tiling()
    pipe.enable_model_cpu_offload()
    print(f"[img1999] Pipeline ready in {time.perf_counter() - t0:.1f}s (ip_adapter_face={ip_ready})", flush=True)
    return pipe, ip_ready


def render_one(
    pipe,
    ip_ready: bool,
    prompt: str,
    negative: str,
    out_path: Path,
    width: int,
    height: int,
    out_width: int,
    out_height: int,
    steps: int,
    cfg: float,
    seed: int,
    ref_image: Path | None,
    ip_scale: float,
    init_image: Path | None,
    strength: float,
    grade_1999: bool,
) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    pos_e, neg_e, pos_p, neg_p = encode_long_prompt_sdxl(pipe, prompt, negative, device)

    gen = torch.Generator(device="cuda" if torch.cuda.is_available() else "cpu").manual_seed(seed)
    kwargs: dict = dict(
        prompt_embeds=pos_e,
        negative_prompt_embeds=neg_e,
        pooled_prompt_embeds=pos_p,
        negative_pooled_prompt_embeds=neg_p,
        num_inference_steps=steps,
        guidance_scale=cfg,
        generator=gen,
    )
    if init_image is not None:
        base_img = Image.open(init_image).convert("RGB").resize((width, height), Image.Resampling.LANCZOS)
        kwargs["image"] = base_img
        kwargs["strength"] = strength
    else:
        kwargs["width"] = width
        kwargs["height"] = height

    use_ref = ip_ready and ref_image is not None and ref_image.exists()
    if ip_ready:
        if use_ref:
            pipe.set_ip_adapter_scale(ip_scale)
            kwargs["ip_adapter_image"] = crop_face_for_ip_adapter(ref_image)
        else:
            pipe.set_ip_adapter_scale(0.0)
            kwargs["ip_adapter_image"] = Image.new("RGB", (224, 224), (0, 0, 0))

    t0 = time.perf_counter()
    img: Image.Image = pipe(**kwargs).images[0]
    if out_width > 0 and out_height > 0 and (img.size != (out_width, out_height)):
        img = img.resize((out_width, out_height), Image.Resampling.LANCZOS)
    if grade_1999:
        img = apply_1999_film_grade(img, seed=seed)
    img.save(out_path, format="PNG")
    dt = time.perf_counter() - t0
    ref_tag = f"ip={ref_image.name}@{ip_scale}" if use_ref else "ip=off"
    mode_tag = f"i2i@{strength}" if init_image else "t2i"
    print(f"[img1999] OK {out_path.name} ({img.size[0]}x{img.size[1]}, {mode_tag}, steps={steps}, seed={seed}, {ref_tag}, {dt:.1f}s)", flush=True)


def main() -> int:
    args = parse_args()
    model_dir = Path(args.model_dir)
    ip_dir = Path(args.ip_dir)
    if not (model_dir / "model_index.json").exists():
        print(f"ERROR: RealVisXL V5.0 Lightning not found at {model_dir}. Run download_realvisxl_local.py first.", file=sys.stderr)
        return 1

    if args.prompts_json:
        data = json.loads(Path(args.prompts_json).read_text(encoding="utf-8"))
        jobs = []
        if args.phase in ("phase1_characters", "all"):
            jobs.extend(data.get("phase1_characters", []))
        if args.phase in ("phase2_keyframes", "all"):
            jobs.extend(data.get("phase2_keyframes", []))
        if args.only:
            allow = {x.strip() for x in args.only.split(",") if x.strip()}
            jobs = [j for j in jobs if (j.get("id") or j.get("shotId")) in allow]

        need_ip = (not args.no_ip_adapter) and any(
            any("characters" in r.replace("\\", "/") for r in (j.get("referenceImagePaths") or []))
            for j in jobs
        )
        pipe, ip_ready = build_pipeline(model_dir, ip_dir, enable_ip=need_ip, img2img=False)
        for idx, j in enumerate(jobs):
            out_p = Path(j["outputPath"])
            if out_p.exists() and not args.overwrite:
                print(f"[img1999] SKIP existing {out_p.name}", flush=True)
                continue
            refs = j.get("referenceImagePaths") or []
            face_ref = next((Path(r) for r in refs if "characters" in r.replace("\\", "/") and Path(r).exists()), None)
            render_one(
                pipe=pipe,
                ip_ready=ip_ready,
                prompt=j["prompt"],
                negative=args.negative,
                out_path=out_p,
                width=args.width,
                height=args.height,
                out_width=args.out_width,
                out_height=args.out_height,
                steps=args.steps,
                cfg=args.cfg,
                seed=args.seed + idx * 17,
                ref_image=face_ref,
                ip_scale=args.ip_scale,
                init_image=None,
                strength=args.strength,
                grade_1999=args.grade_1999,
            )
        return 0

    if not args.prompt or not args.output:
        print("ERROR: Provide either --prompts-json OR (--prompt and --output).", file=sys.stderr)
        return 1

    ref_p = Path(args.ref_image) if args.ref_image else None
    init_p = Path(args.init_image) if args.init_image else None
    pipe, ip_ready = build_pipeline(
        model_dir,
        ip_dir,
        enable_ip=(not args.no_ip_adapter and ref_p is not None),
        img2img=(init_p is not None),
    )
    render_one(
        pipe=pipe,
        ip_ready=ip_ready,
        prompt=args.prompt,
        negative=args.negative,
        out_path=Path(args.output),
        width=args.width,
        height=args.height,
        out_width=args.out_width,
        out_height=args.out_height,
        steps=args.steps,
        cfg=args.cfg,
        seed=args.seed,
        ref_image=ref_p,
        ip_scale=args.ip_scale,
        init_image=init_p,
        strength=args.strength,
        grade_1999=args.grade_1999,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
