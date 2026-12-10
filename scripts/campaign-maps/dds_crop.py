# 章節地圖(2026-12-09):GGPK 抽出來的 DDS 解碼、裁出一塊存 webp。
#   python -I scripts/campaign-maps/dds_crop.py <dds> <x1> <y1> <x2> <y2> <out.webp> [--width N]
# 由 scripts/sync-campaign-maps.mjs 呼叫(Pillow ≥ 9.3 才能解 BC7)。輸出不含時間戳。
import sys
from PIL import Image


def main() -> int:
    args = sys.argv[1:]
    width = None
    if '--width' in args:
        i = args.index('--width')
        width = int(args[i + 1])
        del args[i:i + 2]
    if len(args) != 6:
        print('用法:dds_crop.py <dds> <x1> <y1> <x2> <y2> <out.webp> [--width N]', file=sys.stderr)
        return 2
    src, x1, y1, x2, y2, out = args[0], *map(int, args[1:5]), args[5]
    im = Image.open(src)
    im.load()
    im = im.crop((x1, y1, x2, y2)).convert('RGB')
    if width and im.width != width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    im.save(out, 'WEBP', quality=82, method=6)
    print(f'{out} {im.width}x{im.height}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
