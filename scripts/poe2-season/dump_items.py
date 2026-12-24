"""PoE2 物品名稱的 GGPK 匯出(2026-12-11,1.0 開季):給 scripts/poe2-season/update.mjs 的物品規則用。

    python dump_items.py <tools/ggpk2_zh> <out.json>

讀兩個來源:
- 版本庫 <ggpk2_zh>/db/ggpk2_zh.sqlite 最新兩個完整版本(與 poe1-season/dump_ggpk.py 同樣的選法):
  baseitemtypes 每個 Metadata Id 的英文 / 繁中名、words(傳奇名)以內部名 Text 為鍵的顯示名 Text2。
- 抽取快取 <ggpk2_zh>/cache(SOURCE.json 的 game_version 必須等於新版):新版底材的物品種類、格子大小、標籤,
  新增列用。版面取 layout_poe2.FULL_LAYOUT(ItemClass / Width / Height / Tags 皆有逐列證據)。
- 塗油配方(blightcraftingrecipes → results → passiveskills):天賦圖 id → 情緒編號「a,b,c」
  (2026-12-13 與資料既有的 856 個逐一相同;版面:recipes 結果@8、材料陣列@24,results 天賦@24)。
- 主動技能名(activeskills.DisplayedName,版本庫全部完整版本,舊 → 新):規則 P25 的技能名稱表。
- 傳奇名稱(words 的 Wordlist@0 = 6):規則 P31;元素轉換符文嵌入後改印的句子(clientstrings2):規則 P30。
- 新版 passiveskills 的英文 → 繁中名(規則 P8「Allocates X」新天賦用;同一個英文有兩種繁中 = null,判不準)。
"""
import json
import sqlite3
import struct
import sys
from pathlib import Path

root, out = Path(sys.argv[1]), Path(sys.argv[2])
sys.path.insert(0, str(root))
import layout_poe2  # noqa: E402
import poe2_dat  # noqa: E402

con = sqlite3.connect(root / "db" / "ggpk2_zh.sqlite")
vers = con.execute("select id, game_version from version where complete = 1 order by id desc limit 2").fetchall()
new, old = vers[0], vers[-1]


def bases(vid):
    return {i: {"en": en, "zh": zh} for i, en, zh in con.execute(
        "select ident, en, zh_tw from cell where version_id = ? and tbl = 'baseitemtypes' and col = 'Name'", (vid,))}


def words(vid):
    rows = {}
    for row, col, en, zh in con.execute(
            "select row, col, en, zh_tw from cell where version_id = ? and tbl = 'words' and col in ('Text2', 'Text2<-Text')", (vid,)):
        rows.setdefault(row, {})[col] = (en, zh)
    res = {}
    for r in rows.values():
        if "Text2" in r and "Text2<-Text" in r:
            res[r["Text2<-Text"][0]] = {"en": r["Text2"][0], "zh": r["Text2"][1]}
    return res


def passives(vid):
    res = {}
    for en, zh in con.execute(
            "select en, zh_tw from cell where version_id = ? and tbl = 'passiveskills' and col = 'Name'", (vid,)):
        if not en:
            continue
        res[en] = zh if res.get(en, zh) == zh else None
    return res


def passive_ids(vid):
    """圖 id → 名字。圖 id 在 offset 48(u16;2026-12-12 以交易站「Allocates X」909 個選項的 id 全數對上)。"""
    t = poe2_dat.Table(root / "cache" / "data" / "balance" / "passiveskills.datc64")
    zh = dict(con.execute(
        "select ident, zh_tw from cell where version_id = ? and tbl = 'passiveskills' and col = 'Name'", (vid,)))
    at = layout_poe2.FULL_LAYOUT["passiveskills"]["columns"] if "passiveskills" in layout_poe2.FULL_LAYOUT else {}
    name = at.get("Name", {}).get("offset", 50)
    return {struct.unpack_from("<H", t.data, t.cell_offset(r, 48))[0]: {"en": t.read_string(r, name), "zh": zh.get(t.read_string(r, 0))}
            for r in range(t.rows)}


def anoints():
    rec, res, ps = (poe2_dat.Table(root / "cache" / "data" / "balance" / f"{t}.datc64")
                    for t in ("blightcraftingrecipes", "blightcraftingresults", "passiveskills"))
    assert rec.row_size == 40 and res.row_size == 40, "塗油配方表的列寬變了:先重驗版面"
    u64 = lambda t, r, o: struct.unpack_from("<Q", t.data, t.cell_offset(r, o))[0]  # noqa: E731
    ids = {}
    for r in range(rec.rows):
        cnt, off = struct.unpack_from("<QQ", rec.data, rec.cell_offset(r, 24))
        k = u64(rec, r, 8)
        p = u64(res, k, 24) if k < res.rows else ps.rows
        if p < ps.rows:
            graph = struct.unpack_from("<H", ps.data, ps.cell_offset(p, 48))[0]
            ids[graph] = ",".join(str(struct.unpack_from("<Q", rec.var, off + i * 16)[0]) for i in range(cnt))
    return ids


def affinities():
    """親和詞綴(1.0 傳奇珠寶):值 @16(u32,各等階從 1 起)、名稱 @20;值與交易站選項逐一核對由 applyAffinities 做。"""
    t = poe2_dat.Table(root / "cache" / "data" / "balance" / "affinities.datc64")
    assert t.row_size == 184, "affinities 列寬變了:先重驗版面"
    return [{"value": struct.unpack_from("<I", t.data, t.cell_offset(r, 16))[0], "en": t.read_string(r, 20)} for r in range(t.rows)]


def support_texts(vid):
    """輔助寶石底材 → 說明文字繁中(規則 P20 分辨同名寶石):skillgems 底材@0、gemeffects 陣列@140
    (1.0.0.3 以沃拉娜的圍攻實機文字逐字核對)。"""
    sg, ge, bt = (poe2_dat.Table(root / "cache" / "data" / "balance" / f"{t}.datc64") for t in ("skillgems", "gemeffects", "baseitemtypes"))
    assert sg.row_size == 250, "skillgems 列寬變了:先重驗版面"
    zh = dict(con.execute("select ident, zh_tw from cell where version_id = ? and tbl = 'gemeffects' and col = 'SupportText'", (vid,)))
    res = {}
    for r in range(sg.rows):
        (k,) = struct.unpack_from("<Q", sg.data, sg.cell_offset(r, 0))
        cnt, off = struct.unpack_from("<QQ", sg.data, sg.cell_offset(r, 140))
        if k >= bt.rows or not cnt:
            continue
        (g,) = struct.unpack_from("<Q", sg.var, off)
        if g < ge.rows and zh.get(ge.read_string(g, 0)):
            res[bt.read_string(k, 0)] = zh[ge.read_string(g, 0)]
    return res


stamp = json.loads((root / "cache" / "SOURCE.json").read_text(encoding="utf-8"))
if stamp.get("game_version") != new[1]:
    sys.exit(f"cache 是 {stamp.get('game_version')},版本庫最新是 {new[1]}:先跑 snapshot.py")
bal = root / "cache" / "data" / "balance"
full = layout_poe2.FULL_LAYOUT["baseitemtypes"]["columns"]
b, ic, tg = (poe2_dat.Table(bal / f"{t}.datc64") for t in ("baseitemtypes", "itemclasses", "tags"))
assert b.row_size == layout_poe2.FULL_LAYOUT["baseitemtypes"]["row_size"], "baseitemtypes 列寬變了:先重驗 layout_poe2"
ic_id = [ic.read_string(r, 0) for r in range(ic.rows)]
tag_id = [tg.read_string(r, 0) for r in range(tg.rows)]
info = {}
for r in range(b.rows):
    o = lambda c: b.cell_offset(r, full[c]["offset"])  # noqa: E731
    (k,) = struct.unpack_from("<Q", b.data, o("ItemClass"))
    (w,) = struct.unpack_from("<i", b.data, o("Width"))
    (h,) = struct.unpack_from("<i", b.data, o("Height"))
    cnt, off = struct.unpack_from("<QQ", b.data, o("Tags"))
    tags = [tag_id[struct.unpack_from("<Q", b.var, off + i * 16)[0]] for i in range(cnt)]
    info[b.read_string(r, 0)] = {"cls": ic_id[k] if k < len(ic_id) else None, "w": w, "h": h, "tags": tags}

def unique_stat_skills():
    """「+# to Level of all X Skills」的選項(交易站 explicit.stat_448592698|N):skillgemsforuniquestat 每列 Id(= N)+ 寶石陣列,
    寶石 → skillgems.BaseItemType → baseitemtypes 名稱(新版)。2026-12-16:1.0.0.3.3 是 244 筆 = 交易站 1–244 逐一相同,1.0.0.4.2 增為 301 筆。"""
    t = poe2_dat.Table(root / "cache" / "data" / "balance" / "skillgemsforuniquestat.datc64")
    g = poe2_dat.Table(root / "cache" / "data" / "balance" / "skillgems.datc64")
    assert t.row_size == 29, "skillgemsforuniquestat 列寬變了"
    names = {r: (en, zh) for r, en, zh in con.execute(
        "select row, en, zh_tw from cell where version_id = ? and tbl = 'baseitemtypes' and col = 'Name'", (new[0],))}
    res = []
    for r in range(t.rows):
        idv, cnt, off = struct.unpack_from("<IqQ", t.data, t.cell_offset(r, 0))
        gems = [struct.unpack_from("<q", t.var, off + 16 * k)[0] for k in range(cnt)]
        nm = [names.get(struct.unpack_from("<q", g.data, g.cell_offset(x, 0))[0]) for x in gems]
        if len(nm) == 1 and nm[0] and nm[0][0]:
            res.append({"value": idv, "en": nm[0][0], "zh": nm[0][1]})
    return res


def active_skills():
    """[版本 id, 技能 Id, 英文, 繁中],舊版在前。技能 Id = 交易站 `skill.<Id>`(2026-12-19:國際服 220 個 id 對上 219 個、英文全同)。"""
    return con.execute(
        "select version_id, ident, en, zh_tw from cell where tbl = 'activeskills' and col = 'DisplayedName' and ident is not null "
        "and version_id in (select id from version where complete = 1) order by version_id, row").fetchall()


def unique_names():
    """傳奇名稱 [英文, 繁中](規則 P31):words 的 Wordlist@0 = 6(2026-12-24:交易站清單的 527 個傳奇名全在這一類;也含 PoE1 遺留的)。"""
    t = poe2_dat.Table(bal / "words.datc64")
    assert t.row_size == 64, "words 列寬變了:先重驗版面"
    return [[en, zh] for row, en, zh in con.execute(
        "select row, en, zh_tw from cell where version_id = ? and tbl = 'words' and col = 'Text2' order by row", (new[0],))
        if en and struct.unpack_from("<i", t.data, t.cell_offset(row, 0))[0] == 6]


def martial_augments():
    """「武術武器 + 施法武器」部位的符文(規則 P32):英文名 → 施法那幾種的物品種類。
    soulcorestats 符文@0、部位@16;soulcorestatcategories 名稱@0、種類陣列@8、種類群組@32(0 = 武術武器、5 = 護甲、8 = 只看陣列)。
    2026-12-24:只有「Martial Or Caster Weapon」「Martial Weapon Wand or Staff」兩種同時有群組 0 與陣列。"""
    sc, ss, ct, ic = (poe2_dat.Table(bal / f"{t}.datc64") for t in ("soulcores", "soulcorestats", "soulcorestatcategories", "itemclasses"))
    assert (sc.row_size, ss.row_size, ct.row_size) == (98, 96, 36), "符文表的列寬變了:先重驗版面"
    u64 = lambda t, r, o: struct.unpack_from("<Q", t.data, t.cell_offset(r, o))[0]  # noqa: E731
    names = dict(con.execute("select row, en from cell where version_id = ? and tbl = 'baseitemtypes' and col = 'Name'", (new[0],)))
    res = {}
    for r in range(ss.rows):
        core, k = u64(ss, r, 0), u64(ss, r, 16)
        cnt, off = u64(ct, k, 8), u64(ct, k, 16)
        (group,) = struct.unpack_from("<I", ct.data, ct.cell_offset(k, 32))
        name = names.get(u64(sc, core, 0))
        if name and group == 0 and cnt:
            res[name] = [ic.read_string(struct.unpack_from("<Q", ct.var, off + 16 * i)[0], 0) for i in range(cnt)]
    return res


def rune_overrides():
    """符文嵌入物品後改印的句子(規則 P30):clientstrings2 `ItemDescriptionRuneConvert<元素>EnhancementTextOverride`。"""
    head, tail = "ItemDescriptionRuneConvert", "EnhancementTextOverride"
    return {i[len(head):-len(tail)].lower(): {"en": en, "zh": zh} for i, en, zh in con.execute(
        "select ident, en, zh_tw from cell where version_id = ? and tbl = 'clientstrings2' and col = 'Text' and ident like ?",
        (new[0], f"{head}%{tail}"))}


def monster_mods():
    """獵首附魔的怪物詞綴編號 → 名稱(規則 P29):indexablemonstermods 編號@0(i32)、mods 外鍵@4;archnemesismods 的 mods 外鍵@0、Name@16。
    2026-12-23:編號 1–73 與 mods 裡五條附魔的數值範圍相同,每個編號恰好一個名稱;52 = 迷霧之體(#179 實機)。"""
    ix, en = (poe2_dat.Table(bal / f"{t}.datc64") for t in ("indexablemonstermods", "archnemesismods"))
    zh = poe2_dat.Table(bal / "traditional chinese" / "archnemesismods.datc64")
    assert ix.row_size == 20 and en.row_size == 63 and zh.rows == en.rows, "怪物詞綴表的列寬變了:先重驗版面"
    names = {struct.unpack_from("<Q", en.data, en.cell_offset(r, 0))[0]: (en.read_string(r, 16), zh.read_string(r, 16)) for r in range(en.rows)}
    res = []
    for r in range(ix.rows):
        value, k = struct.unpack_from("<iQ", ix.data, ix.cell_offset(r, 0))
        if names.get(k, ("",))[0]:
            res.append({"value": value, "en": names[k][0], "zh": names[k][1]})
    return sorted(res, key=lambda x: x["value"])


out.write_text(json.dumps({
    "old": {"id": old[0], "gameVersion": old[1]}, "new": {"id": new[0], "gameVersion": new[1]},
    "bases": {"old": bases(old[0]), "new": bases(new[0])},
    "words": {"old": words(old[0]), "new": words(new[0])},
    "info": info,
    "passives": passives(new[0]),
    "passiveIds": passive_ids(new[0]),
    "anoints": anoints(),
    "affinities": affinities(),
    "supportTexts": support_texts(new[0]),
    "uniqueStatSkills": unique_stat_skills(),
    "activeSkills": active_skills(),
    "monsterMods": monster_mods(),
    "uniqueNames": unique_names(),
    "runeOverrides": rune_overrides(),
    "martialAugments": martial_augments(),
}, ensure_ascii=False), encoding="utf-8")
