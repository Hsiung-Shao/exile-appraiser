# PoE2 祭祀面板:傳奇藥劑的「空瓶」圖(只讀 Content.ggpk)→ <out>/<圖檔名>.png。由 scripts/sync-ritual-icons.mjs --content 呼叫。
#   python -X utf8 scripts/poe2-ritual/empty_flasks.py <tools/ggpk2_zh 目錄> <Content.ggpk> <輸出資料夾> <2DItems/... 圖檔>...
# 祭祀面板上的藥劑是 0 充能,遊戲不畫液體;官方圖片 CDN 只有裝滿的圖。
# 遊戲原圖 316 × 212 = 三層左右並排(各 104 × 208,間隔 2):瓶身前面、瓶子裡面、液體。空瓶 = 裡面 + 前面。
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'poe2-campaign'))
from world_map import Files  # noqa: E402

tools, content, out = sys.argv[1:4]
files = Files(tools, content, None)
for path in sys.argv[4:]:
    im = files.image(f'art/{path}.dds').convert('RGBA')
    if im.size != (316, 212):
        sys.exit(f'{path}:大小 {im.size} 不是 316 × 212,三層的位置要重看')
    front, back = (im.crop((x, 0, x + 104, 208)) for x in (0, 106))
    back.alpha_composite(front)
    back.save(Path(out) / f'{Path(path).name}.png')
