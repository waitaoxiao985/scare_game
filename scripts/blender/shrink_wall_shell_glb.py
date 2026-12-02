"""Compress wall_plaster_shell.glb textures to 1024px JPEG and bake clean seam-free fallback tiles."""
import io
import json
import os
import struct
from PIL import Image

GLB = r"D:\scare_game\public\models\wall_plaster_shell.glb"
TEX_OUT_DIR = r"D:\scare_game\src\assets\textures"
TARGET_SIZE = 1024


def main():
    with open(GLB, 'rb') as f:
        data = f.read()
    magic, version, total = struct.unpack('<III', data[:12])
    assert magic == 0x46546C67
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

    mats = js.get('materials', [])
    texs = js.get('textures', [])
    images = js.get('images', [])
    bvs = js['bufferViews']

    normal_imgs = set()
    rough_imgs = set()
    albedo_imgs = set()
    panel_b_roles = {}

    for mi, m in enumerate(mats):
        pbr = m.get('pbrMetallicRoughness', {})
        bc = pbr.get('baseColorTexture')
        mr = pbr.get('metallicRoughnessTexture')
        nt = m.get('normalTexture')
        if bc is not None:
            src = texs[bc['index']]['source']
            albedo_imgs.add(src)
            if mi == 1:
                panel_b_roles['albedo'] = src
        if mr is not None:
            src = texs[mr['index']]['source']
            rough_imgs.add(src)
            if mi == 1:
                panel_b_roles['roughness'] = src
        if nt is not None:
            src = texs[nt['index']]['source']
            normal_imgs.add(src)
            if mi == 1:
                panel_b_roles['normal'] = src

    # Export clean seam-free 512px fallback maps from Panel B (avoiding x=0.5 UV seam & top fold)
    os.makedirs(TEX_OUT_DIR, exist_ok=True)
    for role, img_idx in panel_b_roles.items():
        bv = bvs[images[img_idx]['bufferView']]
        raw = bin_chunk[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
        im = Image.open(io.BytesIO(raw)).convert('RGB')
        w, h = im.size
        crop = im.crop((int(w * 0.05), int(h * 0.16), int(w * 0.45), int(h * 0.88)))
        tile = crop.resize((512, 512), Image.Resampling.LANCZOS)
        # Mirror-blend right 64px into left 64px for seamless horizontal wrap on lintels/jambs
        bw = 64
        out_px = tile.copy()
        p_src = tile.load()
        p_out = out_px.load()
        for y in range(512):
            for x in range(bw):
                t = x / float(bw)
                r1, g1, b1 = p_src[512 - bw + x, y]
                r2, g2, b2 = p_src[x, y]
                p_out[512 - bw + x, y] = (
                    int(r1 * (1.0 - t) + r2 * t),
                    int(g1 * (1.0 - t) + g2 * t),
                    int(b1 * (1.0 - t) + b2 * t),
                )
        out_path = os.path.join(TEX_OUT_DIR, f"wall_plaster_{role}.jpg")
        out_px.save(out_path, format='JPEG', quality=88 if role == 'normal' else 84, optimize=True)
        print(f"SAVED fallback {role} -> {out_path} ({os.path.getsize(out_path)//1024} KB)")

    image_bv_set = {img['bufferView'] for img in images if 'bufferView' in img}
    new_bin = bytearray()
    for idx, bv in enumerate(bvs):
        if idx in image_bv_set:
            continue
        off = bv.get('byteOffset', 0)
        ln = bv['byteLength']
        while len(new_bin) % 4:
            new_bin.append(0)
        bv['byteOffset'] = len(new_bin)
        new_bin.extend(bin_chunk[off:off + ln])

    for img_idx, img in enumerate(images):
        bv = bvs[img['bufferView']]
        off = bv.get('byteOffset', 0)
        ln = bv['byteLength']
        im = Image.open(io.BytesIO(bin_chunk[off:off + ln]))
        if im.mode != 'RGB':
            im = im.convert('RGB')
        is_norm = img_idx in normal_imgs
        is_rough = img_idx in rough_imgs
        sz = 1024 if (is_norm or img_idx in albedo_imgs) else 512
        if max(im.size) > sz:
            im = im.resize((sz, sz), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        q = 88 if is_norm else (78 if is_rough else 83)
        im.save(buf, format='JPEG', quality=q, optimize=True)
        enc = buf.getvalue()
        while len(new_bin) % 4:
            new_bin.append(0)
        bv['byteOffset'] = len(new_bin)
        bv['byteLength'] = len(enc)
        img['mimeType'] = 'image/jpeg'
        new_bin.extend(enc)

    while len(new_bin) % 4:
        new_bin.append(0)
    js['buffers'][0]['byteLength'] = len(new_bin)

    js_bytes = json.dumps(js, separators=(',', ':')).encode('utf-8')
    while len(js_bytes) % 4:
        js_bytes += b' '

    total_len = 12 + 8 + len(js_bytes) + 8 + len(new_bin)
    out = bytearray()
    out += struct.pack('<III', 0x46546C67, 2, total_len)
    out += struct.pack('<II', len(js_bytes), 0x4E4F534A) + js_bytes
    out += struct.pack('<II', len(new_bin), 0x004E4942) + new_bin
    with open(GLB, 'wb') as f:
        f.write(out)
    print(f"GLB compressed: {len(data)/1024:.0f} KB -> {len(out)/1024:.0f} KB | meshes={[m['name'] for m in js.get('meshes',[])]} | nodes={[n.get('name') for n in js.get('nodes',[])]}")


if __name__ == '__main__':
    main()
