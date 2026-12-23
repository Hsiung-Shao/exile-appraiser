# PoE2 章節地圖的底圖(2026-12-23,使用者要求「跟 1 代一樣用原本的地圖」)→ <out>/act1..6.webp;stdout = 場景節點座標 JSON。
#   python -X utf8 scripts/poe2-campaign/world_map.py <tools/ggpk2_zh 目錄> <Content.ggpk> <輸出資料夾> [--acts 1-6] [--pins-only] [--cache <資料夾>]
# 由 scripts/sync-campaign-maps-poe2.mjs 呼叫;需要 numpy、numba、Pillow。只讀 Content.ggpk。
#   - 第 1–4 章:遊戲檔裡有整張平面原圖(exileconworldmapactN.dds,3008 × 1608)→ 只裁掉右 / 下的白邊、提亮。
#   - 第 5、6 章:沒有平面圖,遊戲內是 3D 場景 → 讀場景拼塊(.arm)與模型(.tgm),用遊戲同樣的 45° 正交視角、
#     頂點色 + 線稿 + 羊皮紙材質畫成一張;節點座標就是場景裡 MapPin 物件的位置(投影到同一張圖上)。
# 遊戲內每個角色的地圖排法可能不同(第 5 章 8 種、第 6 章 6 種,第 1–4 章也有好幾種方位);這裡固定畫第一種。
# 座標單位 = 面板像素(PANEL,圖檔是它的 IMG_K 倍)。輸出不含時間戳,同一份遊戲檔重跑相同。
#
# 檔案格式(2026-12-23 解出,1.0.0.5):
#   .arm  場景:字串表 + H 列,每格 `k w h 邊[4] 出口[8] 地面[4] 高度[4] 標籤 原點`、`n` = 多格拼塊的延續;之後是物件(前兩個數字 × 250/23 = 世界座標)
#   .tst / .gft  拼塊清單 / 各地面的填底拼塊(含權重);.tdt 拼塊定義(二進位);.tgt 模型 + 材質 + 每個子格用哪些材質
#   .tgm  u8 版本, u16 w, u16 h, u16;每個子格 u8 有無 + 50 bytes 檔頭 + shape × 38;再來 `DOLm` 網格(有兩段時後面那段才是外觀)
#   邊 0 = 上一列、1 = 右一欄、2 = 下一列、3 = 左一欄;角 i 在邊 i−1 與邊 i 之間;一格 250;z 向下為正。
import argparse
import io
import json
import random
import re
import struct
import sys
from pathlib import Path

import numba as nb
import numpy as np
from PIL import Image

PANEL = (1496, 800)
IMG_K = 1.25
CELL = 250
FLAT = 'art/textures/interface/2d/2dart/uiimages/ingame/worldmap/act{0}/exileconworldmapact{0}.dds'
FLAT_GAIN = {1: 1.6, 2: 1.25, 3: 1.6, 4: 1.6}
WM = 'metadata/terrain/worldmaps/'
PAPER = 'art/models/terrain/worldmap/textures/paper/parchmentpaper01_colour.dds'
SEED = 5


# ---------- 讀檔 ----------
class Files:
    """虛擬路徑 → bytes:一般索引沒有的(串流貼圖)改查高解析索引;--cache 給了就把讀過的存起來"""

    def __init__(self, tools, ggpk, cache):
        sys.path.insert(0, str(tools))
        import ggpk2
        self.g = ggpk2
        self.c = ggpk2.Content(ggpk)
        self.high = self._high()
        self.bundles = {}
        self.cache = Path(cache) if cache else None

    def _high(self):
        """Bundles2/_.index.high.bin:格式同主索引,但沒有路徑段 → {hash: (bundle, offset, size)}"""
        d = self.g.bundle_decompress(self.c.ggpk.read_file('Bundles2/_.index.high.bin'))
        n, p, names, files = struct.unpack_from('<I', d, 0)[0], 4, [], {}
        for _ in range(n):
            k, = struct.unpack_from('<I', d, p)
            names.append(d[p + 4:p + 4 + k].decode())
            p += 8 + k
        n, = struct.unpack_from('<I', d, p)
        for h, b, o, z in struct.iter_unpack('<QIII', d[p + 4:p + 4 + n * 20]):
            files[h] = (names[b], o, z)
        return files

    def read(self, path):
        path = path.lower()
        local = self.cache / path if self.cache else None
        if local and local.exists():
            return local.read_bytes()
        try:
            b = self.c.read(path)
        except FileNotFoundError:
            loc = self.high.get(self.g.path_hash(path))
            if not loc:
                raise
            name, off, size = loc
            if name not in self.bundles:
                self.bundles[name] = self.g.bundle_decompress(self.c.ggpk.read_file(f'Bundles2/{name}.bundle.bin'))
            b = self.bundles[name][off:off + size]
        if local:
            local.parent.mkdir(parents=True, exist_ok=True)
            local.write_bytes(b)
        return b

    def text(self, path):
        b = self.read(path)
        if b[:2] == b'\xff\xfe':
            return b.decode('utf-16')
        return b.decode('utf-16le') if b[1:2] == b'\0' else b.decode('utf8', 'replace')

    def image(self, path):
        b = bytearray(self.read(path))
        if b[84:88] == b'DX10':  # Pillow 不認 sRGB 的 BC1 / BC2 / BC3 → 換成同格式的線性代號(位元組相同)
            f, = struct.unpack_from('<I', b, 128)
            struct.pack_into('<I', b, 128, {72: 71, 75: 74, 78: 77}.get(f, f))
        return Image.open(io.BytesIO(bytes(b)))


# ---------- 場景拼塊 ----------
class Tiles:
    def __init__(self, files, tst, gft):
        self.f = files
        self.gt = {}
        self.list = [t for line in files.text(tst).splitlines() if not line.strip().startswith('//')
                     for m in [re.match(r'\s*(\d+)?\s*"([^"]+\.tdt)"', line)] if m
                     for t in [self.tdt(m.group(2), int(m.group(1) or 1))] if t]
        self.fill, key = {}, None
        for line in files.text(gft).splitlines():
            q = re.match(r'\s*(\d+)\s+"([^"]+\.tdt)"', line)
            k = re.match(r'\s*"([^"]+)"\s*$', line)
            if q:
                t = self.tdt(q.group(2), int(q.group(1)))
                if t and t['wh'] == (1, 1):
                    self.fill.setdefault(key, []).append(t)
            elif k:
                key = k.group(1).lower()

    def tdt(self, path, weight):
        try:
            b = self.f.read(path)
        except FileNotFoundError:
            return None
        n, = struct.unpack_from('<I', b, 4)
        names = b[8:8 + 2 * n].decode('utf-16le')
        o = 8 + 2 * n
        q, g = struct.unpack_from('<7i', b, o), struct.unpack_from('<4i', b, o + 30)
        if any(k >= len(names) for k in (*q, *g)):  # 只有 Void_St_01 是別種寫法(洞穴的邊,這兩章用不到)
            return None

        def s(k):
            return '' if k < 0 else names[k:].split('\0')[0].lower()
        ex = b[o + 50:o + 58]
        return {'weight': weight, 'tgt': s(q[1]), 'tag': s(q[2]), 'edge': [s(k) for k in q[3:7]], 'wh': (b[o + 28], b[o + 29]),
                'ground': [s(k) for k in g], 'exit': list(ex[:4])}

    def ground(self, path):
        if path not in self.gt:
            self.gt[path] = re.match(r'\W*(\w+)', self.f.text(path)).group(1).lower() if path.endswith('.gt') else ''
        return self.gt[path]

    def pick(self, slot, rnd):
        """格子 → (拼塊, 轉幾次 90°, 是否鏡射);整格同一種地面用填底清單,其他挑邊 / 地面 / 出口最合的"""
        if not slot['tag'] and not any(slot['edge']) and len(set(slot['ground'])) == 1 and slot['wh'] == (1, 1):
            c = self.fill.get(self.ground(slot['ground'][0])) or self.fill.get('default')
            if c:
                return rnd.choices(c, [t['weight'] for t in c])[0], 0, False
        best, top = [], -1
        for t in self.list:
            if t['tag'] != slot['tag']:
                continue
            for flip in (False, True):
                for rot in range(4):
                    if (t['wh'][::-1] if rot % 2 else t['wh']) != slot['wh']:
                        continue
                    # 左右鏡射:邊 i → 邊 (4−i)%4、角 i → 角 (5−i)%4;再轉 rot 次
                    edge = [t['edge'][(rot - i) % 4 if flip else (i - rot) % 4] for i in range(4)]
                    exits = [t['exit'][(rot - i) % 4 if flip else (i - rot) % 4] for i in range(4)]
                    ground = [t['ground'][(5 - i + rot) % 4 if flip else (i - rot) % 4] for i in range(4)]
                    if any(a != b and 'wildcard' not in a + b for a, b in zip(edge, slot['edge'])):
                        continue
                    if any(a and b and a != b for a, b in zip(ground, slot['ground'])):
                        continue
                    score = sum(a == b for a, b in zip(exits, slot['exit'])) + sum(bool(a) and a == b for a, b in zip(ground, slot['ground']))
                    if score > top:
                        best, top = [], score
                    if score == top:
                        best.append((t, rot, flip))
        return rnd.choices(best, [t[0]['weight'] for t in best])[0] if best else None


def room(files, path):
    """.arm → (格子, {節點物件名: 世界座標})"""
    lines = files.text(path).splitlines()
    n = int(lines[1])
    names = [''] + [x.strip('"').lower() for x in lines[2:2 + n]]
    i0 = next(i for i, x in enumerate(lines) if x.startswith('k '))
    rows = int(lines[i0].split()[2])
    slots, pins, r = [], {}, 0
    for line in lines[i0 + 1:]:
        if r < rows and line[:2] in ('k ', 's ', 'n ', 'f ', 'o '):
            t, j, c = line.split(), 0, 0
            while j < len(t):
                if t[j] == 'k':
                    v = [int(x) for x in t[j + 1:j + 25]]
                    slots.append({'c': c, 'r': r, 'wh': (v[0], v[1]), 'edge': [names[x] for x in v[2:6]], 'exit': v[6:14:2],
                                  'ground': [names[x] for x in v[14:18]], 'tag': names[v[22]]})
                    j += 24
                elif t[j] == 'f':
                    j += 1
                j += 1
                c += 1
            r += 1
            continue
        m = re.search(r'Marker_Pin_Location\w*\.ao" "[^"]*/MapPin(\w+)" \d+$', line)
        if m:
            q = line.split()
            pins.setdefault(m.group(1), (float(q[0]) * CELL / 23, float(q[1]) * CELL / 23))
    return slots, pins


def surround(slots, n):
    """場景外圍再補 n 格地面(沿用最近那格的地面種類),讓畫面四角不露空"""
    ground = {(c, r): s['ground'][0] for s in slots for c in range(s['c'], s['c'] + s['wh'][0]) for r in range(s['r'], s['r'] + s['wh'][1])}
    w, h = max(c for c, _ in ground) + 1, max(r for _, r in ground) + 1
    return [{'c': c, 'r': r, 'wh': (1, 1), 'edge': [''] * 4, 'exit': [0] * 4, 'tag': '',
             'ground': [ground.get((min(max(c, 0), w - 1), min(max(r, 0), h - 1)), '')] * 4}
            for r in range(-n, h + n) for c in range(-n, w + n) if not (0 <= c < w and 0 <= r < h)]


# ---------- 模型與材質 ----------
def field(v, off, n, kind):
    return v[:, off:off + n * np.dtype(kind).itemsize].copy().view(kind).astype(float)


def model(files, path):
    """.tgt + .tgm → 頂點(原點 = 拼塊中心)與 [(材質路徑, 頂點索引)];沒有外觀的拼塊回 None"""
    s = files.text(path)
    w, h = map(int, re.search(r'Size (\d+) (\d+)', s).groups())
    root = re.search(r'TileMeshRoot "([^"]+)"', s)
    if not root or 'SubTileMaterialIndices' not in s:
        return None
    b = files.read(root.group(1) + '.tgm')
    if b.find(b'DOLm') < 0:
        return None
    mats = re.findall(r'^\s*"([^"]*)"', s.split('NormalMaterials')[1].split('SubTile')[0], re.M)  # 空字串也算一項(索引會用到)
    use = [[int(x) for x in q.split()] for q in s.split('SubTileMaterialIndices')[1].splitlines() if q.strip()]
    o, shapes = 7, {}
    for i in range(w * h):
        o += 1
        if b[o - 1]:
            ns, = struct.unpack_from('<H', b, o + 28)
            shapes[i] = [struct.unpack_from('<II', b, o + 50 + 38 * j + 30) for j in range(ns)]
            o += 50 + 38 * ns
    k = b.rfind(b'DOLm')
    _, lod, extra, fmt = struct.unpack_from('<HBHI', b, k + 4)
    nt, nv = struct.unpack_from('<II', b, k + 13)
    o = k + 21 + 8 * extra * lod
    kind = '<u4' if nv > 65535 else '<u2'
    idx = np.frombuffer(b, kind, nt * 3, o).astype(np.int64)
    stride = {569: 28, 570: 28, 571: 32}[fmt]
    v = np.frombuffer(b, 'u1', nv * stride, o + nt * 3 * int(kind[-1])).reshape(nv, stride)
    pos = field(v, 0, 3, '<f4')
    owner, parts = np.zeros(nv, int), []
    for cell, group in shapes.items():
        q, j = use[cell], 0
        for a, b_ in group:
            owner[idx[a:a + b_]] = cell
        for i in range(q[0]):
            for a, b_ in group[j:j + q[2 + 2 * i]]:
                if mats[q[1 + 2 * i]]:
                    parts.append((mats[q[1 + 2 * i]], idx[a:a + b_]))
            j += q[2 + 2 * i]
    pos[:, 0] += owner % w * CELL - w * CELL / 2
    pos[:, 1] += owner // w * CELL - h * CELL / 2
    colour = {571: 28, 570: 24}.get(fmt)
    return {'pos': pos, 'normal': v[:, 12:15].astype(np.int8) / 127., 'uv': field(v, 20, 2, '<f2'),
            'colour': v[:, colour:colour + 3] / 255. if colour else np.ones((nv, 3)), 'parts': parts}


def material(files, path):
    s = files.text(path)
    r = {'vertex': False, 'blend': False, 'tex': None, 'line': None, 'line_world': False, 'world': False, 'tweak': [], 'outline': 0,
         'paper': .8, 'sat': (.3, .7), 'val': (0, .728)}
    for g in json.loads(s[s.index('{'):])['graphinstances']:
        name = g['parent'].split('/')[-1].split('.')[0]
        q = {x['name']: x['parameters'][0] if x['parameters'] else {} for x in g.get('custom_parameters', [])}

        def val(key, default):
            v = q.get(key, {}).get('value')
            return default if v is None else v
        if name == 'VertexColourToAlbedo':
            r['vertex'] = True
        elif name == 'WorldMap_BaseShading':
            r['sat'], r['val'] = val('Saturation Clamp Min Max', r['sat']), val('Value Clamp Min Max', r['val'])
            r['paper'] = sum(val('Parchment Colour Overlay Blend', (.706, .9))) / 2
        elif 'Lineart' in name:
            r['line'], r['line_world'] = q.get('Lineart', {}).get('path'), 'Tiling' in name
        elif name == 'BasicColour':
            r['tex'] = q.get('base_color_texture', {}).get('path') or r['tex']
        elif name == 'WorldProjectUVs':
            r['world'] = True
        elif 'AlphaBlend' in name or name == 'ForceAlpha':
            r['blend'] = True
        elif name == 'WorldMapSecondPass':
            r['outline'] = val('Expand distance', 3)
        elif 'TWEAK_Albedo' in name:
            r['tweak'].append((val('Hue', 0), val('Saturation', 1), val('Value Multiplier', 1)))
        elif 'ColourVariance' in name:  # 依世界座標的雜訊混入另一組色調;這裡取平均量
            f = min(1, val('Mask Multiplier', 1)) * .35
            r['tweak'].append((((val('Hue', 0) + 180) % 360 - 180) * f, 1 - f + f * val('Saturation', 1), 1 - f + f * val('Value', 1)))
    return r


def to_hsv(c):
    mx, mn = c.max(1), c.min(1)
    d, h = mx - mn, np.zeros(len(c))
    r, g, b = c.T
    k = d > 1e-9
    for sel, x, base in ((k & (mx == r), g - b, 0), (k & (mx == g) & (mx != r), b - r, 2), (k & (mx == b) & (mx != r) & (mx != g), r - g, 4)):
        h[sel] = (x[sel] / d[sel] + base) % 6
    return h / 6, np.where(mx > 0, d / np.maximum(mx, 1e-9), 0), mx


def to_rgb(h, s, v):
    h = (h % 1) * 6
    i = np.floor(h).astype(int) % 6
    f = h - np.floor(h)
    p, q, t = v * (1 - s), v * (1 - f * s), v * (1 - (1 - f) * s)
    return np.stack([np.choose(i, [v, q, p, p, t, v]), np.choose(i, [t, v, v, q, p, p]), np.choose(i, [p, p, t, v, v, q])], 1)


# ---------- 光柵 ----------
CLEAR = np.zeros((1, 1, 4), np.uint8)


@nb.njit(cache=False)
def raster(col, depth, pts, uv, colour, world, idx, tex, paper, keep, mode, bias):
    """mode 0 = 頂點色 + 羊皮紙 + 線稿(tex 的 alpha = 線的覆蓋率)、1 = 半透明疊上(不寫深度)、2 = 貼圖當底色(alpha 測試)"""
    hh, ww = depth.shape
    th, tw = tex.shape[0], tex.shape[1]
    ph, pw = paper.shape[0], paper.shape[1]
    for t in range(0, len(idx), 3):
        a, b, c = idx[t], idx[t + 1], idx[t + 2]
        x0, y0, z0 = pts[a]
        x1, y1, z1 = pts[b]
        x2, y2, z2 = pts[c]
        d = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        if abs(d) < 1e-9:
            continue
        xa, xb = max(0, int(np.floor(min(x0, x1, x2)))), min(ww - 1, int(np.ceil(max(x0, x1, x2))))
        ya, yb = max(0, int(np.floor(min(y0, y1, y2)))), min(hh - 1, int(np.ceil(max(y0, y1, y2))))
        if xb < xa or yb < ya:
            continue
        # 以三角形的 uv 面積估計取樣步距(線稿縮小時不閃爍)
        du = (uv[b, 0] - uv[a, 0]) * (uv[c, 1] - uv[a, 1]) - (uv[c, 0] - uv[a, 0]) * (uv[b, 1] - uv[a, 1])
        st = min(6, max(1, int(np.sqrt(abs(du) * tw * th / abs(d)) + .5)))
        for y in range(ya, yb + 1):
            for x in range(xa, xb + 1):
                px, py = x + .5, y + .5
                w1 = ((px - x0) * (y2 - y0) - (x2 - x0) * (py - y0)) / d
                w2 = ((x1 - x0) * (py - y0) - (px - x0) * (y1 - y0)) / d
                w0 = 1 - w1 - w2
                if w0 < -1e-6 or w1 < -1e-6 or w2 < -1e-6:
                    continue
                z = w0 * z0 + w1 * z1 + w2 * z2 + bias
                if z >= depth[y, x]:
                    continue
                u = w0 * uv[a, 0] + w1 * uv[b, 0] + w2 * uv[c, 0]
                v = w0 * uv[a, 1] + w1 * uv[b, 1] + w2 * uv[c, 1]
                ix, iy = int(np.floor((u - np.floor(u)) * tw)), int(np.floor((v - np.floor(v)) * th))
                r = g = bl = al = 0.
                for jy in range(st):
                    for jx in range(st):
                        s = tex[(iy + jy - st // 2) % th, (ix + jx - st // 2) % tw]
                        r += s[0]
                        g += s[1]
                        bl += s[2]
                        al += s[3]
                n = st * st * 255.
                line = (r / n, g / n, bl / n)
                al /= n
                if mode == 1:
                    for k in range(3):
                        col[y, x, k] = col[y, x, k] * (1 - al) + line[k] * al
                    continue
                if mode == 2:
                    if al >= .35:
                        depth[y, x] = z
                        for k in range(3):
                            col[y, x, k] = line[k]
                    continue
                wx = w0 * world[a, 0] + w1 * world[b, 0] + w2 * world[c, 0]
                wy = w0 * world[a, 1] + w1 * world[b, 1] + w2 * world[c, 1]
                s = paper[int(np.floor((wy - np.floor(wy)) * ph)) % ph, int(np.floor((wx - np.floor(wx)) * pw)) % pw]
                depth[y, x] = z
                for k in range(3):
                    q = w0 * colour[a, k] + w1 * colour[b, k] + w2 * colour[c, k]
                    q = q * keep + s[k] / 255. * (1 - keep)
                    col[y, x, k] = q * (1 - al) + line[k] * al


class Scene:
    """遊戲世界地圖的視角:繞 z 轉 45°、前傾 45° 的正交投影(螢幕右 = x − y、上 = x + y)"""

    def __init__(self, files, scale, center, k=2):
        self.f, self.k, self.scale, self.center = files, k, scale * k, np.array([*center, 0.])
        self.w, self.h = PANEL[0] * k, PANEL[1] * k
        self.col, self.depth = np.zeros((self.h, self.w, 3)), np.full((self.h, self.w), 1e30)
        self.late, self.models, self.mats, self.tex = [], {}, {}, {}
        self.paper = np.asarray(files.image(PAPER).convert('RGBA'))

    def project(self, p):
        q = (np.asarray(p, float) - self.center) * self.scale
        r = .5 ** .5
        x, y, z = (q[..., 0] - q[..., 1]) * r, (q[..., 0] + q[..., 1]) * r, q[..., 2]
        return np.stack([x + self.w / 2, (z - y) * r + self.h / 2, (z + y) * r], -1)

    def texture(self, path):
        if path not in self.tex:
            self.tex[path] = np.asarray(self.f.image(path).convert('RGBA')) if path else CLEAR
        return self.tex[path]

    def add(self, tgt, x, y, rot=0, flip=False):
        """把拼塊放到世界座標 (x, y)(拼塊中心):先左右鏡射、再轉 rot 次 90°"""
        if tgt not in self.models:
            self.models[tgt] = model(self.f, tgt)
        m = self.models[tgt]
        if not m:
            return

        def turn(p):
            a, b = -p[:, 0] if flip else p[:, 0], p[:, 1]
            for _ in range(rot):
                a, b = -b, a
            return np.stack([a, b, p[:, 2]], 1)
        pos, normal = turn(m['pos']) + [x, y, 0], turn(m['normal'])
        pts, world, flat = self.project(pos), pos[:, :2] / 4000, pos[:, :2] / 2000
        light = .62 + .38 * np.clip(-normal[:, 2] * .75 - (normal[:, 0] + normal[:, 1]) * .25 + .1, 0, 1)[:, None]
        for path, idx in m['parts']:
            if path not in self.mats:
                self.mats[path] = material(self.f, path)
            q = self.mats[path]
            if q['outline']:  # 遊戲用放大的外殼描黑邊;往後推一點只露出輪廓
                raster(self.col, self.depth, self.project(pos + normal * q['outline']), m['uv'], np.full_like(pos, .05), world, idx, CLEAR, self.paper, 1., 0, 6.)
            elif q['vertex']:
                h, s, v = to_hsv(m['colour'])
                s, v = np.clip(s, *q['sat']), np.clip(v, *q['val'])
                for hue, sat, value in q['tweak']:
                    h, s, v = h + ((hue + 180) % 360 - 180) / 360, np.clip(s * sat, 0, 1), np.clip(v * value, 0, 1)
                raster(self.col, self.depth, pts, flat if q['line_world'] else m['uv'], to_rgb(h, s, v) * light, world, idx,
                       self.texture(q['line']), self.paper, q['paper'], 0, 0.)
            elif q['tex']:
                uv, tex = flat if q['world'] else m['uv'], self.texture(q['tex'])
                if q['blend']:
                    self.late.append((pts, uv, pos, world, idx, tex))
                else:
                    raster(self.col, self.depth, pts, uv, pos, world, idx, tex, self.paper, 1., 2, 0.)

    def image(self, gain, back=None):
        """疊上半透明的部分 → 調成跟第 1–4 章原圖接近的羊皮紙色調、四周壓暗"""
        for pts, uv, pos, world, idx, tex in self.late:
            raster(self.col, self.depth, pts, uv, pos, world, idx, tex, self.paper, 1., 1, -4.)
        a = self.col
        y, x = np.mgrid[0:self.h, 0:self.w]
        if back is not None:  # 沒有地面的地方(第 6 章是虛空)
            ph, pw = self.paper.shape[:2]
            a = np.where((self.depth > 1e29)[..., None], a + self.paper[y % ph, x % pw, :3] / 255. * back, a)
        lum = a @ [.3, .59, .11]
        a = (lum[..., None] + (a - lum[..., None]) * .85) * .8 + lum[..., None] * np.array([1.12, .98, .78]) * .2
        edge = np.maximum(abs(x / self.w * 2 - 1), abs(y / self.h * 2 - 1)) ** 3.2
        return Image.fromarray((np.clip(a * gain * (1 - .6 * edge)[..., None], 0, 1) * 255).astype(np.uint8))


# ---------- 各章 ----------
def act5(files, draw):
    base = WM + 'act5/'
    slots, pins = room(files, base + 'rooms/oriath_island_01.arm')
    s, lost = Scene(files, .2075, (4420, 3860)), 0
    if not draw:
        return s, pins, None
    tiles, rnd = Tiles(files, base + 'tiles.tst', base + 'fill_tiles.gft'), random.Random(SEED)
    for q in surround(slots, 14) + slots:
        m = tiles.pick(q, rnd)
        if not m:
            lost += 1
        elif m[0]['tgt']:
            s.add(m[0]['tgt'], (q['c'] + q['wh'][0] / 2) * CELL, (q['r'] + q['wh'][1] / 2) * CELL, m[1], m[2])
    if lost:
        raise SystemExit(f'第 5 章有 {lost} 格找不到拼塊')
    return s, pins, s.image(1.5)


def act6(files, draw):
    _, pins = room(files, WM + 'act6/rooms/unique/act6_01.arm')
    s = Scene(files, .19, (3230, 3230))
    if not draw:
        return s, pins, None
    s.add('art/models/terrain/worldmap/act6/countess_01.tgt', 2875, 3125)  # 整個場景都在這個模型裡
    return s, pins, s.image(1.6, back=(.11, .07, .075))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('tools', type=Path)
    ap.add_argument('ggpk')
    ap.add_argument('out', type=Path)
    ap.add_argument('--acts', default='1-6')
    ap.add_argument('--pins-only', action='store_true')
    ap.add_argument('--cache')
    a = ap.parse_args()
    lo, hi = (a.acts + '-' + a.acts).split('-')[:2]
    files, pins = Files(a.tools, a.ggpk, a.cache), {}
    a.out.mkdir(parents=True, exist_ok=True)
    for act in range(int(lo), int(hi) + 1):
        if act <= 4 and a.pins_only:
            continue
        if act <= 4:
            im = files.image(FLAT.format(act)).convert('RGB').crop((0, 0, PANEL[0] * 2, PANEL[1] * 2))
            im = im.point(lambda v, g=FLAT_GAIN[act]: min(255, round(v * g)))
        else:
            s, at, im = (act5 if act == 5 else act6)(files, not a.pins_only)
            pins[act] = {n: [round(float(v) / s.k, 1) for v in s.project([*p, 0])[:2]] for n, p in at.items()}
        if not im:
            continue
        im = im.resize((round(PANEL[0] * IMG_K), round(PANEL[1] * IMG_K)), Image.LANCZOS)
        im.save(a.out / f'act{act}.webp', 'WEBP', quality=70, method=6)
        print(f'act{act}.webp {im.width}x{im.height} {(a.out / f"act{act}.webp").stat().st_size >> 10} KB', file=sys.stderr)
    json.dump({'panel': {'w': PANEL[0], 'h': PANEL[1]}, 'pins': pins}, sys.stdout)


if __name__ == '__main__':
    main()
