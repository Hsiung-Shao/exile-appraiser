# PoE2 章節地圖節點(mappins)與區域的傳送點旗標 → JSON(stdout)。
# 給 scripts/sync-campaign-guide-poe2.mjs 用(2026-12-11 章節助手地名懸停小視窗;同日 1.0 起另帶區域的章節 / 區域等級 /
# 頭目(monstervarieties 列號,名稱由同步腳本查 out/poe2/tables/monstervarieties.json)):
#   python -X utf8 scripts/poe2-campaign/dump_mappins.py <tools/ggpk2_zh 目錄>
# scripts/sync-campaign-maps-poe2.mjs 也用(`conn` = 這一區連到哪些區 → 地圖連線;`obj` = 場景裡的節點物件名 → 第 5、6 章節點座標)。
# 讀 <目錄>/cache/data/balance/{,traditional chinese/}{mappins,worldareas}.datc64,版面取 <目錄>/schema/poe2_schema.json
# (解析器 = 同目錄的 poe2_dat.py)。PoE2 的 mappins 沒有座標(世界地圖是 3D 場景,座標在場景檔裡,見 world_map.py)。
import json
import struct
import sys
from pathlib import Path

base = Path(sys.argv[1])
sys.path.insert(0, str(base))
from poe2_dat import Table, load_schema, schema_index, col_size  # noqa: E402

sch = schema_index(load_schema(base / 'schema/poe2_schema.json'), 2)
NULL = 0xFEFEFEFEFEFEFEFE


def layout(tbl):
    cols = sch[tbl]
    out, off = {}, 0
    for i, c in enumerate(cols):
        out[c['name'] or f'_{i}'] = (off, c)
        off += col_size(c)
    return out


def reader(name, tbl, zh=False):
    sub = 'traditional chinese/' if zh else ''
    return Table(base / f'cache/data/balance/{sub}{name}.datc64'), layout(tbl)


def cell(t, lay, r, col):
    off, c = lay[col]
    p = t.cell_offset(r, off)
    ty = c['type']
    if c.get('array'):
        cnt, o = struct.unpack_from('<QQ', t.data, p)
        size = 16 if ty == 'foreignrow' else 8
        return [struct.unpack_from('<Q', t.var, o + i * size)[0] for i in range(cnt)]
    if ty == 'string':
        return t.read_string(r, off)
    if ty == 'i32':
        return struct.unpack_from('<i', t.data, p)[0]
    if ty == 'bool':
        return t.data[p] != 0
    v = struct.unpack_from('<Q', t.data, p)[0]
    return None if v == NULL else v


def norm(s):
    return ' '.join(s.replace('\r\n', ' ').replace('\n', ' ').split())


wa, wal = reader('worldareas', 'worldareas')
area_ids = [cell(wa, wal, r, 'Id') for r in range(wa.rows)]
areas = {area_ids[r]: {'wp': cell(wa, wal, r, 'HasWaypoint'), 'town': cell(wa, wal, r, 'IsTown'),
                      'act': cell(wa, wal, r, 'Act'), 'lv': cell(wa, wal, r, 'AreaLevel'),
                      'bosses': cell(wa, wal, r, 'Bosses_MonsterVarietiesKeys'),
                      'conn': [area_ids[i] for i in cell(wa, wal, r, 'Connections') if i < len(area_ids)]} for r in range(wa.rows)}

OBJ = 140  # schema 沒命名的欄位:場景物件路徑(Metadata/Terrain/WorldMaps/ActN/Objects/MapPinXxx),1.0.0.5 實測
mp, mpl = reader('mappins', 'mappins')
mz, mzl = reader('mappins', 'mappins', zh=True)
assert mp.rows == mz.rows, 'mappins 繁中表列數不同'
pins = []
for r in range(mp.rows):
    pins.append({
        'row': r,
        'id': cell(mp, mpl, r, 'Id'),
        'act': cell(mp, mpl, r, 'Act'),
        'areas': [area_ids[i] for i in cell(mp, mpl, r, 'WorldAreasKeys') if i < len(area_ids)],
        'parent': cell(mp, mpl, r, 'ParentMapPin'),
        'kind': cell(mp, mpl, r, '_10'),
        'done': cell(mp, mpl, r, '_19'),
        'obj': mp.read_string(r, OBJ).split('/')[-1].removeprefix('MapPin'),
        'name': {'en': norm(cell(mp, mpl, r, 'Name')), 'zh': norm(cell(mz, mzl, r, 'Name'))},
        'flavour': {'en': norm(cell(mp, mpl, r, 'FlavourText')), 'zh': norm(cell(mz, mzl, r, 'FlavourText'))},
    })
json.dump({'areas': areas, 'pins': pins}, sys.stdout, ensure_ascii=False)
