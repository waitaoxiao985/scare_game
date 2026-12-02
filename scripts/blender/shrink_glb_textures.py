"""Repack the Lin Suqiu GLB with a smaller embedded texture payload.

The 3d66 source ships six 2048px maps. All six are JPEG already, so the win is resolution and
quality, not format:

  * 2048 -> 1024, quality 85 for colour/albedo-ish maps
  * 1024, quality 88 for normal maps (kept at higher fidelity; JPEG ringing on tangents reads
    as faceted skin under the flashlight)

Usage: python scripts/blender/shrink_glb_textures.py [--dry]
"""
import io
import json
import struct
import sys

from PIL import Image

GLB = r"D:\scare_game\public\models\lin_suqiu.glb"
TARGET_SIZE = 1024


def load_glb(path):
    with open(path, 'rb') as f:
        data = f.read()
    magic, _version, total = struct.unpack('<III', data[:12])
    if magic != 0x46546C67:
        raise SystemExit("not a GLB")
    pos = 12
    js = None
    bin_chunk = None
    while pos < total:
        clen, ctype = struct.unpack('<II', data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + clen]
        if ctype == 0x4E4F534A:
            js = json.loads(body.decode('utf-8'))
        elif ctype == 0x004E4942:
            bin_chunk = body
        pos += 8 + clen + ((4 - clen % 4) % 4)
    if js is None or bin_chunk is None:
        raise SystemExit("missing JSON or BIN chunk")
    return js, bin_chunk


def save_glb(path, js, bin_chunk):
    js_bytes = json.dumps(js, separators=(',', ':')).encode('utf-8')
    js_bytes += b' ' * ((4 - len(js_bytes) % 4) % 4)
    if len(bin_chunk) % 4:
        bin_chunk = bin_chunk + b'\x00' * (4 - len(bin_chunk) % 4)
    glb = bytearray()
    glb += struct.pack('<III', 0x46546C67, 2, 0)
    glb += struct.pack('<II', len(js_bytes), 0x4E4F534A) + js_bytes
    glb += struct.pack('<II', len(bin_chunk), 0x004E4942) + bytes(bin_chunk)
    struct.pack_into('<I', glb, 8, len(glb))
    with open(path, 'wb') as f:
        f.write(glb)
    return len(glb)


def shrink(blob, is_normal):
    """Return a recompressed JPEG, or None to keep the original."""
    try:
        with Image.open(io.BytesIO(blob)) as im:
            width, height = im.size
            if width <= TARGET_SIZE and height <= TARGET_SIZE:
                return None
            # A normal map is mostly blue; detect it so it keeps a higher quality.
            small = im.convert('RGB').resize((16, 16))
            px = list(small.getdata())
            blue_dominance = sum(1 for r, g, b in px if b > r and b > g) / len(px)
            normal = is_normal or blue_dominance > 0.75
            quality = 88 if normal else 82
            out = io.BytesIO()
            im.convert('RGB').resize((TARGET_SIZE, TARGET_SIZE), Image.LANCZOS).save(
                out, format='JPEG', quality=quality, optimize=True, progressive=False)
            return out.getvalue(), normal
    except Exception:
        return None


def main():
    js, bin_chunk = load_glb(GLB)
    before = len(bin_chunk)
    view_to_image = {img['bufferView']: i for i, img in enumerate(js.get('images', []))}

    # A map used as a normalTexture must stay high quality.
    normal_views = set()
    for mat in js.get('materials', []):
        nt = mat.get('normalTexture')
        if nt and 'index' in nt:
            tex = js['textures'][nt['index']]
            normal_views.add(tex.get('source'))

    new_bin = bytearray()
    saved = 0
    for index, bv in enumerate(js['bufferViews']):
        start = bv.get('byteOffset', 0)
        blob = bytes(bin_chunk[start:start + bv['byteLength']])
        if index in view_to_image:
            img_index = view_to_image[index]
            img = js['images'][img_index]
            result = shrink(blob, img_index in normal_views)
            if result is not None:
                new_blob, is_normal = result
                saved += len(blob) - len(new_blob)
                print(f"  {img.get('name', img_index)}: {len(blob) // 1024}KB -> "
                      f"{len(new_blob) // 1024}KB ({'normal q88' if is_normal else 'colour q82'})")
                blob = new_blob
                img['mimeType'] = 'image/jpeg'
        new_bin += b'\x00' * ((4 - len(new_bin) % 4) % 4)
        bv['byteOffset'] = len(new_bin)
        bv['byteLength'] = len(blob)
        new_bin += blob

    js['buffers'][0]['byteLength'] = len(new_bin)
    total = save_glb(GLB, js, new_bin)
    print(f"BIN {before / 1048576:.2f}MB -> {len(new_bin) / 1048576:.2f}MB "
          f"(saved {saved // 1024}KB)")
    print(f"GLB total {total / 1048576:.2f}MB")


if __name__ == '__main__':
    main()
