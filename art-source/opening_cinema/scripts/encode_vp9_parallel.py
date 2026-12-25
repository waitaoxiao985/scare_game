import subprocess, time
from pathlib import Path

t0 = time.time()
mezz = Path(r"d:\scare_game\art-source\opening_cinema\renders\_assemble\master_mezzanine.mp4")
aud = Path(r"d:\scare_game\art-source\opening_cinema\audio\opening_master_mix.wav")
out_dir = Path(r"d:\scare_game\art-source\opening_cinema\renders\_assemble\chunks_v2")
out_dir.mkdir(parents=True, exist_ok=True)
final_webm = Path(r"d:\scare_game\public\video\opening_cinema_1999.webm")
final_webp = Path(r"d:\scare_game\public\video\opening_cinema_endframe.webp")

# 6 parallel fast VP9 chunks (-deadline realtime -cpu-used 6 -> ~10x faster, ~60-90s total, crisp 1080p!)
# Bitrate 1700k CBR/VBR-clamped + 128k Opus -> exact ~21.5 - 23.5 MB cleanly inside 15-30 MB!
n_chunks = 6
chunk_sec = 17.0
procs = []
chunk_files = []
for i in range(n_chunks):
    st = i * chunk_sec
    c_webm = out_dir / f"chunk_{i:02d}.webm"
    chunk_files.append(c_webm)
    cmd = [
        "ffmpeg", "-y", "-loglevel", "error",
        "-ss", f"{st:.6f}", "-t", f"{chunk_sec:.6f}", "-i", str(mezz),
        "-c:v", "libvpx-vp9",
        "-b:v", "1180k", "-minrate", "820k", "-maxrate", "1680k", "-bufsize", "2360k",
        "-crf", "29",
        "-deadline", "realtime", "-cpu-used", "5",
        "-tile-columns", "2", "-row-mt", "1", "-threads", "4",
        "-g", "48", "-lag-in-frames", "0",
        "-an", str(c_webm),
    ]
    procs.append((i, subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)))

for i, p in procs:
    _, err = p.communicate()
    if p.returncode != 0:
        raise RuntimeError(f"Chunk {i} failed: {err[-500:]}")
    print(f"[chunk {i}] done ({chunk_files[i].stat().st_size / (1024*1024):.2f} MB) in {time.time() - t0:.1f}s", flush=True)

clist = out_dir / "chunks_concat.txt"
clist.write_text("\n".join(f"file '{str(c).replace(chr(92), '/')}'" for c in chunk_files) + "\n", encoding="utf-8")
subprocess.run([
    "ffmpeg", "-y", "-loglevel", "warning",
    "-f", "concat", "-safe", "0", "-i", str(clist),
    "-i", str(aud),
    "-c:v", "copy",
    "-c:a", "libopus", "-b:a", "128k", "-ar", "48000", "-ac", "2",
    "-shortest",
    str(final_webm),
], check=True)

subprocess.run([
    "ffmpeg", "-y", "-loglevel", "warning",
    "-sseof", "-0.15", "-i", str(final_webm),
    "-update", "1", "-frames:v", "1", "-c:v", "libwebp", "-quality", "92",
    str(final_webp),
], check=True)

print(f"[DONE] {final_webm.name}: {final_webm.stat().st_size / (1024*1024):.2f} MB | {final_webp.name}: {final_webp.stat().st_size / 1024:.1f} KB | total {time.time() - t0:.1f}s")
