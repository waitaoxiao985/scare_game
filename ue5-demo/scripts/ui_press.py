"""Shared drawing tools for the UE canvas overlays. Coordinates are 720p reference pixels."""
from functools import lru_cache
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from ui_theme import save_if_changed


WHITE = (241, 239, 229, 255)
ASH = (192, 192, 182, 255)
DIM = (158, 159, 151, 255)
OCHRE = (230, 190, 102, 255)
ALERT = (231, 111, 91, 255)
INK = (31, 29, 24, 255)
RED_INK = (128, 39, 30, 255)
FONTS = {
    "text": ("NotoSansSC-VF.ttf", "msyh.ttc", "simhei.ttf"),
    "print": ("NotoSerifSC-VF.ttf", "STZHONGS.TTF", "simsun.ttc"),
    "hand": ("simkai.ttf", "STKAITI.TTF"),
    "dial": ("impact.ttf", "ARIALNB.TTF", "arialbd.ttf"),
    "type": ("consolab.ttf", "consola.ttf"),
}


@lru_cache(maxsize=144)
def font(role, px, weight=500):
    for name in FONTS[role]:
        path = Path("C:/Windows/Fonts") / name
        if path.is_file():
            face = ImageFont.truetype(str(path), px)
            if name.endswith("-VF.ttf"):
                axis = face.get_variation_axes()[0]
                face.set_variation_by_axes([max(axis["minimum"], min(axis["maximum"], weight))])
            return face
    raise FileNotFoundError(f"No installed font for {role}")


def noise(rng, w, h, sx, sy):
    """A small deterministic field, also used for dry printing and paper fibres."""
    patch = rng.integers(0, 256, size=(max(2, h // sy), max(2, w // sx)), dtype=np.uint8)
    return np.asarray(Image.fromarray(patch).resize((w, h), Image.Resampling.BICUBIC),
                      dtype=np.float32) / 255.0 - 0.5


def pigment(img, strength=1.0, seed=404):
    """Break up solid display lettering as if a worn printing block missed the paper."""
    w, h = img.size
    rng = np.random.default_rng(seed)
    texture = (noise(rng, w, h, 2, 2) * .60 + noise(rng, w, h, 9, 7) * .62
               + noise(rng, w, h, 3, 23) * .32 + noise(rng, w, h, 85, 54) * .32)
    wear = np.clip((.42 - texture) * 2.8, .035, 1) * (1 - np.maximum(0, texture) * .28)
    for _ in range(round(w * h / 5000)):
        x, y = rng.integers([0, 0], [w, h])
        length = int(rng.integers(4, 46))
        wear[y:y+1, x:x+length] *= .14
    a = np.asarray(img.getchannel("A"), dtype=np.float32) * (1 - strength * (1 - wear))
    img.putalpha(Image.fromarray(a.astype(np.uint8)))


class Sheet:
    """Render text and graphics at twice the reference size, with a single origin per panel."""
    def __init__(self, w, h, scale=2):
        self.w, self.h, self.s = w, h, scale
        self.image = Image.new("RGBA", (w * scale, h * scale))
        self.d = ImageDraw.Draw(self.image)

    def save(self, folder, name):
        save_if_changed(self.image, Path(folder) / name)

    def pt(self, *xy):
        return tuple(round(coord * self.s) for coord in xy)

    def line(self, points, color, width=1):
        self.d.line(self.pt(*points), fill=color, width=max(1, round(width * self.s)), joint="curve")

    def box(self, coords, color, outline=None, width=1):
        self.d.rectangle(self.pt(*coords), fill=color, outline=outline, width=round(width * self.s))

    def oval(self, coords, color, outline=None, width=1):
        self.d.ellipse(self.pt(*coords), fill=color, outline=outline, width=round(width * self.s))

    def poly(self, coords, color):
        self.d.polygon(self.pt(*coords), fill=color)

    def overlay(self, other, x=0, y=0):
        self.image.alpha_composite(other.image, self.pt(x, y))

    def width(self, txt, size, role="text", weight=500, gap=0):
        face = font(role, round(size * self.s), weight)
        return face.getlength(txt) / self.s + max(0, len(txt)-1) * gap

    def label(self, x, y, txt, size, color=WHITE, *, role="text", weight=500,
              align="l", gap=0, limit=None, shadow=False):
        """Ink is vertically centred, including for mixed CJK/ASCII strings."""
        txt = str(txt)
        if not txt:
            return
        s = self.s
        px = round(size * s)
        while True:
            face = font(role, px, weight)
            advance = face.getlength(txt) + (len(txt) - 1) * s * gap
            if not limit or advance <= limit*s:
                break
            px -= 1
            if px < 9*s:
                raise ValueError(f"Text too wide for a {limit}px slot: {txt}")
        _, top, _, bottom = face.getbbox(txt)
        xx = x*s - {"l": 0, "r": advance, "c": advance/2}[align]
        yy = round(y*s - (top+bottom)/2)
        def paint(t, left):
            if shadow:
                self.d.text((round(left), yy+s), t, font=face, fill=(0, 0, 0, 220),
                            stroke_width=max(1, round(.85*s)), stroke_fill=(0, 0, 0, 175))
            self.d.text((round(left), yy), t, font=face, fill=color)
        if gap:
            for ch in txt:
                paint(ch, xx)
                xx += face.getlength(ch) + gap*s
        else:
            paint(txt, xx)

    def wrap(self, txt, width, size, role="text", weight=500):
        face = font(role, round(size * self.s), weight)
        lines, line, advance = [], "", 0
        for ch in txt:
            ch_w = face.getlength(ch)
            if line and advance + ch_w > width * self.s:
                if ch in "。，！、：；）”》】？…" or line[-1] in "（“《【[":
                    lines.append(line[:-1])
                    line = line[-1]
                    advance = face.getlength(line)
                else:
                    lines.append(line)
                    line, advance = "", 0
            line += ch
            advance += ch_w
        if line:
            lines.append(line)
        return lines

    def wash(self, *, opacity=230, side=.12, end=.12, vertical=.15,
             grain=6, rgb=(10, 11, 10), paper=False, seed=404):
        """Faded side scrim or fibrous form stock. Keeps letter areas contrast-stable."""
        w, h = self.image.size
        rng = np.random.default_rng(seed)
        x = np.linspace(0, 1, w, dtype=np.float32)[None, :]
        y = np.linspace(0, 1, h, dtype=np.float32)[:, None]
        def fade(t, span):
            if not span:
                return 1.
            t = np.clip(t/span, 0, 1)
            return t*t*(3-2*t)
        a = fade(x, side) * fade(1-x, end) * fade(np.minimum(y, 1-y), vertical)
        f = (noise(rng, w, h, 2, 2) + .62*noise(rng, w, h, 41, 32)) * grain
        if paper:
            edge = np.minimum(np.minimum(x, 1-x), np.minimum(y, 1-y))
            f += 7*noise(rng, w, h, 2, 21) + 11*noise(rng, w, h, 84, 109)
            f -= 46*np.exp(-edge*58) + 14*np.exp(-np.abs(x-.51)*310)
            f += 9*np.exp(-np.abs(x-.514)*450)
        buf = np.empty((h, w, 4), dtype=np.uint8)
        for i, val in enumerate(rgb):
            buf[:, :, i] = np.clip(val+f, 0, 255).astype(np.uint8)
        buf[:, :, 3] = np.clip(a*opacity, 0, 255)
        self.image.paste(Image.fromarray(buf))
        return self

    def key(self, cx, cy, key, h=22, invert=False):
        w = max(h+2, self.width(key, h*.68, "type")+11)
        edge, fg = (OCHRE, INK) if invert else (WHITE, WHITE)
        self.box((cx-w/2, cy-h/2, cx+w/2, cy+h/2), OCHRE if invert else (14, 15, 13, 245), edge, 1)
        self.label(cx, cy-.5, key, h*.68, fg, role="type", align="c")
        return w

    def cassette(self, x, y, k=1, color=WHITE):
        # Compact VHS silhouette with punched windows and two reels.
        def p(*v):
            return tuple((x if i%2 == 0 else y)+c*k for i, c in enumerate(v))
        self.box(p(0, 0, 40, 24), None, color, 1.6*k)
        self.box(p(4, 4, 36, 15), None, color, 1.2*k)
        for u in (10, 30):
            self.oval(p(u-3, 6.5, u+3, 12.5), None, color, 1.5*k)
        self.line(p(8, 24, 10, 19, 30, 19, 32, 24), color, 1.3*k)


def masthead(w=390, h=194):
    title = Sheet(w, h)
    # Old cast type beside three tightly spaced mechanical-register digits.
    title.label(17, 78, "幸福里", 73, role="print", weight=900, gap=-1)
    title.label(245, 78, "404", 86, OCHRE, role="dial", gap=1, limit=129)
    pigment(title.image, .95)
    title.label(21, 144, "夜间抄表守则", 18, WHITE, weight=600, gap=10)
    title.line((202, 144, w-24, 144), (192, 184, 158, 145))
    return title
