// 第 37 步:物品詞綴數值頁(`item_mod_values` / `item_mod_values_poe2`)。
// 片段的組法與唯一性推理見 regex/src/pages/item-mods.ts 檔頭。本檔驗:
//   ① 唯一性(全量,不抽樣):每個可選詞綴 × 兩語言,把片段的數值換成 `[0-9]+`(任何數值條件的超集合),對該語言**全部** stat 模板行
//      (全部類別、含 negate / 固定值 / 偽詞綴、多行拆開)逐行測試;每行的 `#` 依序代入 16 種數值、前面有 / 沒有 `+`。
//      不含片段字面文字的行不可能命中 → 先以字面文字篩(這一步是證明,不是抽樣;篩後的行全部用 RegExp 跑)。
//      只有「與自己文字相同的行」與同一 stat 的非 negate 行(固定值寫法)例外。
//   ② 自身模板逐值:每個詞綴 × 兩語言,輪替一種條件(≥ / ≤ / 區間,門檻由詞綴序號決定)對 0–999 逐值 + 1000 以上,
//      另兩種條件在門檻 ±3、0、999、1000、12345 抽查;前面有 / 沒有 `+` 兩種寫法。常用 10 條三種條件 × 多組門檻全部逐值。
//   ③ 分類純函式、清單篩選、排除統計(數量鎖住:資料同步後數字變了要看過再改)、書籤 / 分享碼往返、合併。
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { combine } from '../src/combine'
import { bookmarkApplyOf, bookmarkBodyOf, combineSels, shareStateOf } from '../src/embed'
import { defaultRegexDataDir, loadAllPagesFor, loadItemModData } from '../src/node'
import {
  ITEM_MOD_CATEGORIES, ITEM_MOD_PAGE_IDS, MAX_ANCHOR_TEXT, escapeFragText, filterItemMods, isItemModPageId, itemModCategory, itemModFragment,
  itemModGroupCounts, itemModPage, parseStatsNdjson, type ItemModData, type ItemModEntryData, type ModAnchor, type StatLite
} from '../src/pages'
import { bookmarkQuery } from '../src/quick'
import { decodeShare, encodeShare, resolveState } from '../src/share'
import type { RegexLang, RegexPage } from '../src/data'

const DATA_DIR = path.resolve(defaultRegexDataDir(), '..')
const GAMES = ['poe1', 'poe2'] as const
const LANGS: RegexLang[] = ['zh', 'en']
const LANG_DIR: Record<RegexLang, string> = { zh: 'cmn-Hant', en: 'en' }

const stats = (game: string, lang: RegexLang): StatLite[] =>
  parseStatsNdjson(fs.readFileSync(path.join(DATA_DIR, game, LANG_DIR[lang], 'stats.ndjson'), 'utf8'))

const DATA: Record<string, ItemModData> = { poe1: loadItemModData('poe1'), poe2: loadItemModData('poe2') }

const stripPlus = (s: string): string => s.replace(/\+(?=#)/g, '').trim()

/** 片段的結構版本:數值換成 `[0-9]+`(任何條件的超集合) */
function genericOf (a: ModAnchor): RegExp {
  return new RegExp(`${a.caret ? '^' : ''}${escapeFragText(a.p)}${a.plus ? '\\+?' : ''}[0-9]+${escapeFragText(a.s)}${a.dollar ? '$' : ''}`, 'i')
}

/** 片段字面文字裡不含數字的最長一段(用來篩候選行) */
function filterKey (a: ModAnchor): string {
  const parts = `${a.p}\u0001${a.s}`.split(/[0-9\u0001]+/)
  return parts.reduce((x, y) => (y.length > x.length ? y : x), '').toLowerCase()
}

const VALUES = ['0', '1', '2', '5', '7', '9', '10', '12', '25', '50', '99', '100', '200', '999', '1000', '12345']

/** 一行模板的全部實例(`#` 依序代入同一個數值;有 / 沒有 `+`) */
function instances (line: string): string[] {
  if (!line.includes('#')) return [line]
  const out: string[] = []
  for (const v of VALUES) {
    out.push(line.replace(/#/g, v))
    out.push(line.replace(/\+?#/g, '+' + v))
  }
  return out
}

interface Corpus { lines: string[], lower: string[] }
const CORPUS: Record<string, Corpus> = {}
const SAME: Record<string, Map<string, Set<string>>> = {}
for (const g of GAMES) {
  for (const l of LANGS) {
    const st = stats(g, l)
    const set = new Set<string>()
    for (const s of st) for (const str of s.strings) for (const part of str.split('\n')) { const t = part.trim(); if (t) set.add(t) }
    const lines = [...set]
    CORPUS[`${g}.${l}`] = { lines, lower: lines.map(x => x.toLowerCase()) }
    // 同一個 stat(鍵 = statId|ref)的非 negate 行:命中不算誤中
    const m = new Map<string, Set<string>>()
    for (const s of st) {
      if (!s.statId) continue
      const k = `${s.statId}|${s.ref}`
      const cur = m.get(k) ?? new Set<string>()
      for (const str of s.same) for (const part of str.split('\n')) cur.add(sameKey(part, l))
      m.set(k, cur)
    }
    SAME[`${g}.${l}`] = m
  }
}

/**
 * 「與自己同字」的比較鍵:`#` 前的 `+` 去掉;英文不分大小寫(遊戲搜尋不分大小寫 —— 例如兩個不同 stat 的
 * 「Socketed Gems are supported by Level #…」/「…Supported by…」在物品上就是同一行字,分不出來也不必分)
 */
function sameKey (s: string, l: RegexLang): string {
  const t = stripPlus(s)
  return l === 'en' ? t.toLowerCase() : t
}

const keyOfEntry = (e: ItemModEntryData): string => (e.id.includes('|') ? e.id : `${e.id}|${e.ref}`)
const templateOf = (e: ItemModEntryData, l: RegexLang): string => (l === 'zh' ? e.zh : e.en)

describe('排除統計(資料同步後數字變了要看過再改)', () => {
  it('PoE1 / PoE2 可選詞綴數與排除原因', () => {
    const summary = (d: ItemModData) => ({ itemStats: d.itemStats, entries: d.entries.length, merged: d.merged, excluded: d.excluded })
    expect(summary(DATA.poe1)).toEqual({
      // 2026-11-14:資料更新到 3.30(scripts/poe1-season,docs/poe1-season/3.30-report.md):交易站移除 id 的詞綴不再是物品詞綴(7550 → 7444;之後交易站陸續開放 3.30 新詞綴,補進後 7471;同日再跑一次又開放 63 條 → 7529、再 4 條 → 7533、晚上再 5 條 → 7538、11-15 再 3 條 → 7541、補臟器等舊 stat 的固定詞綴 → 7602、交易站再開 12 條 → 7614、補交易站 id 等 → 7663),
      // 被取代的舊寫法(superseded)不當模板;同一句分成多句或交易站另有現行寫法的列入 multi_form(12 → 26)
      itemStats: 8431, // 2026-12-17 3.30.0.9:交易站新列 Gain # Rage on Hit with Axes or Swords +1、瑪文邀請 / 祭壇鑰匙兩條固定詞綴交易站拿掉 id(只解析)−2; 2026-12-06 交易站新列「Socketed Gems are Supported by Level # Cull the Weak Support」+1(#92); 2026-11-24 交易站新列「Socketed Gems are Supported by Level # Annihilation Support」+1(規則 15); 2026-11-24 規則 4 放寬(寫死數字的同形句不擋)新增 3 條(寫死數字 → multi_value +1;與寫死句撞 → no_unique +2); 2026-11-24 規則 32 新增「全部 連結：秘能 寶石等級」+1; 2026-11-24 規則 30 擴充(同 ref 重複群組、(Random Support Gem) 配對)再併 9 列 -9; 2026-11-24 規則 30 併掉 76 列固定 / 隨機輔助同句的重複列 -76; 2026-11-24 規則 28 補舊版永恆珠寶征服者 5 列(兩行句 → multiline +5); 2026-11-22 交易站新列「Socketed Gems are Supported by Level # Divine Sentinel Support」+1(規則 15); 2026-11-20 資料更新到 3.30.0c:交易站新列 5 條(爪對貧血敵人、擊殺之擊消耗屍體、召喚物轉閃電、高階釋放 / 聚眾輔助)全部收錄; 2026-11-18 禁忌烈焰 / 血肉新天賦 Instruments of Justice +2(沒有數字 → multi_value +2); 2026-11-17 交易站新列「Damage with Hits is Lucky while your Offhand is Magic」+1(沒有數字 → multi_value +1); 2026-11-16 交易站新列固定詞綴「Kill Undead Enemies that have 15% or lower Life…」+1(沒有數字 → multi_value +1); 2026-11-15 交易站新列「# Prefix Modifier cannot be changed」+1; 2026-11-15 再補主描述檔的物品詞綴 267 條(GitHub issue #16) // 2026-11-15 補地圖 / 輿圖詞綴 653 條(規則 4 例外)後 +491; 規則 16 掛上缺的類型 id 後 +4; 2026-11-15:交易站新開放 1 條;effect_ 新 id 逐條比對後新增 56 條、12 條舊詞綴拿到 id(規則 15)
      // 2026-10-08:假掰(The Adorned)補上遊戲內寫法 → 該條有兩種繁中寫法,改列 multi_form(4786 → 4785、86 → 87)
      // 2026-10-10:多種寫法改查 poe2db / poedb 仲裁檔 data/regex/item-mod-forms.json(4785 → 4854、multi_form 87 → 12;
      // 原卡在 multi_form 的條目往下走,改由 multiline +2、too_long +4 排除)
      entries: 5338, // 2026-12-17 3.30.0.9:交易站新列 Gain # Rage on Hit with Axes or Swords +1、瑪文邀請 / 祭壇鑰匙兩條固定詞綴交易站拿掉 id(只解析)−2; 2026-12-06 交易站新列「Socketed Gems are Supported by Level # Cull the Weak Support」+1(#92); 2026-11-27 規則 35 刪掉 Life Regeneration 錯掛的「生命恢復率」→ 只剩一種寫法、改為可選 +1;
      merged: 34,
      excluded: { decimal: 149, multi_value: 2470, multi_form: 29, multiline: 170, missing_lang: 0, no_unique: 4, too_long: 237 } // multi_form -1 同上
    })
    expect(summary(DATA.poe2)).toEqual({
      itemStats: 2384, // 2026-12-26 重抓交易站 P10 +5(都沒有數字 → multi_value); 2026-12-24 GGPK 1.0.1.1 重抓交易站 +30(收錄 +10、multi_value +20); 2026-12-17 GGPK 1.0.0.5 + 重抓交易站 P10 +5(收錄 +3、multi_value +2;回復 4 生命多一種寫死 0.5 的寫法); 2026-12-14 再抓交易站 P10 +3(收錄 +1、multi_value +2); 2026-12-14 1.0.0.3 重抓交易站:P10 + 親和選項(P19)共 +32(收錄 +13、multi_value +19); 2026-12-13 重抓交易站兩次:P10 +56(收錄 +24、multi_value +32); 2026-12-12 第四次查交易站:P10 +58(物品詞綴 +54:收錄 +32、multi_value +20、multiline +2); 規則 P16 熔爐標記 +2(都是 multi_value); 2026-12-12 第三次查交易站:P10 +184(物品詞綴 +168:收錄 +105、multi_value +59、multiline +2、multi_form +1、no_unique +1); 2026-12-12 同日再查交易站:P10 新增 230 條(物品詞綴 +185:收錄 +115、multi_value +61、multiline +4、multi_form +3、too_long +2); 2026-12-12 1.0.0.2 開季:規則 P10 新增 20 條(物品詞綴 +12:收錄 +8、multi_value +3、multiline +1); 2026-12-11 交易站重新調查:規則 P10 新增 12 條(物品詞綴 +7:收錄 +5、沒有數字 → multi_value +2)
      // 2026-12-11 PoE2 1.0.0.1:交易站拿掉 44 個 id(規則 P4)→ 物品詞綴 1847 → 1825、收錄 1294 → 1280(decimal 30 → 29、multi_value 441 → 434)
      // 2026-10-10:同上仲裁(1198 → 1294、multi_form 135 → 33、too_long 6 → 12)
      // 2026-12-11 同日:PoE1 規則 A / B 與 P9 補 1.0 改字的新寫法(舊句 superseded),遊戲兩種寫法並存的 18 條改列 multi_form(1280 → 1264)
      // 2026-12-24 GGPK 1.0.1.1 重抓交易站:收錄 +10;祭壇貢禮 GGPK 換句後與輿圖寫法並存 → multi_form(−1)
      // 2026-12-26 GitHub issue #213:有實機剪貼簿的寫法(printed)也命中,滿溢穿透 / 符文怪物印記由 multi_form 改為收錄 +2
      // 2026-12-27 規則 P39:玩家最大抗性的聖物新寫法與舊寫法並存 → multi_form(−1)
      entries: 1581,
      merged: 0,
      excluded: { decimal: 29, multi_value: 659, multi_form: 56, multiline: 43, missing_lang: 2, no_unique: 1, too_long: 13 } // 2026-12-16 GGPK 1.0.0.4.2「Grants Skill: Sigil of Power」繁中改成「賦予技能：」(遊戲譯文漏技能名)→ 兩種寫法 multi_value → multi_form
    })
    for (const g of GAMES) {
      const d = DATA[g]
      const ex = Object.values(d.excluded).reduce((a, b) => a + b, 0)
      // 每個物品詞綴不是收錄、併入同字列,就是有排除原因
      expect(d.entries.length + d.merged + ex).toBe(d.itemStats)
      // 多數值詞綴(「附加 # 至 # 火焰傷害」)不收
      expect(d.samples.multi_value.some(r => /# to # Added .*Damage|# to # .*Damage/i.test(r))).toBe(true)
    }
  })

  it('id 唯一、兩語模板恰好一個 #、P + S 不超過上限', () => {
    for (const g of GAMES) {
      const ids = DATA[g].entries.map(e => e.id)
      expect(new Set(ids).size).toBe(ids.length)
      for (const e of DATA[g].entries) {
        for (const l of LANGS) {
          expect((templateOf(e, l).match(/#/g) ?? []).length).toBe(1)
          expect(e.anchors[l].cost).toBeLessThanOrEqual(MAX_ANCHOR_TEXT[l])
        }
      }
    }
  })
})

describe('好讀:預設整行、縮只縮在詞界(協調者裁定 2026-10-04)', () => {
  const isBreak = (c: string | undefined): boolean => c !== undefined && /[\s,，、:：;；。.!！?？()（）「」『』[\]/·]/.test(c)
  it('P 是 # 前文字的尾段且起點在詞界、S 是 # 後文字的前段且終點在詞界;錨點 = 整段;整行沒超過上限就一定是整行', () => {
    const bad: string[] = []
    let full = 0
    let total = 0
    for (const g of GAMES) {
      for (const e of DATA[g].entries) {
        for (const l of LANGS) {
          const a = e.anchors[l]
          const shown = stripPlus(templateOf(e, l))
          const at = shown.indexOf('#')
          const B = shown.slice(0, at)
          const A = shown.slice(at + 1)
          total++
          if (!B.endsWith(a.p) || !A.startsWith(a.s)) { bad.push(`不是模板文字:${e.ref} [${l}]`); continue }
          const pStart = B.length - a.p.length
          if (pStart > 0 && !isBreak(B[pStart - 1])) bad.push(`P 斷在詞中:${e.ref} [${l}] 「${a.p}」`)
          if (a.s.length < A.length && !isBreak(A[a.s.length])) bad.push(`S 斷在詞中:${e.ref} [${l}] 「${a.s}」`)
          if (a.caret && pStart !== 0) bad.push(`^ 但 P 不是整段:${e.ref} [${l}]`)
          if (a.dollar && a.s.length !== A.length) bad.push(`$ 但 S 不是整段:${e.ref} [${l}]`)
          const fullCost = escapeFragText(B).length + escapeFragText(A).length + 2
          if (fullCost <= MAX_ANCHOR_TEXT[l] && !(a.caret && a.dollar)) bad.push(`整行沒超過上限卻縮了:${e.ref} [${l}]`)
          if (a.caret && a.dollar) full++
        }
      }
    }
    expect(bad.slice(0, 10)).toEqual([])
    console.log(`[item-mods] 整行(^…$):${full} / ${total}(詞綴 × 語言)`)
  })
})

describe('① 唯一性:片段(數值任意)不命中該語言任何其他模板行(全量)', () => {
  for (const g of GAMES) {
    for (const l of LANGS) {
      it(`${g} ${l}`, () => {
        const corpus = CORPUS[`${g}.${l}`]
        const same = SAME[`${g}.${l}`]
        let checkedLines = 0
        let checkedStrings = 0
        const bad: string[] = []
        for (const e of DATA[g].entries) {
          const a = e.anchors[l]
          const re = genericOf(a)
          const key = filterKey(a)
          const own = sameKey(templateOf(e, l), l)
          const sameSet = same.get(keyOfEntry(e)) ?? new Set<string>()
          for (let i = 0; i < corpus.lines.length; i++) {
            if (key && !corpus.lower[i].includes(key)) continue
            const line = corpus.lines[i]
            const norm = sameKey(line, l)
            if (norm === own || sameSet.has(norm)) continue
            checkedLines++
            for (const s of instances(line)) {
              checkedStrings++
              if (re.test(s)) { bad.push(`${e.ref} | ${re.source} | ${s}`); break }
            }
          }
          // 自己的模板一定要中(數值任意)
          if (!re.test(templateOf(e, l).replace('#', '12'))) bad.push(`自己不中:${e.ref} | ${re.source}`)
        }
        expect(bad.slice(0, 10)).toEqual([])
        // 篩選後實際以 RegExp 檢查的行數(報告用)
        expect(checkedLines).toBeGreaterThan(0)
        console.log(`[item-mods] ${g} ${l}:${DATA[g].entries.length} 條 × 候選行 ${checkedLines} 行 / ${checkedStrings} 個實例,0 命中`)
      })
    }
  }
})

type Cond = { v: { min?: number, max?: number }, ok: (n: number) => boolean }
const ge = (m: number): Cond => ({ v: { min: m }, ok: n => n >= m })
const le = (m: number): Cond => ({ v: { max: m }, ok: n => n <= m })
const rg = (a: number, b: number): Cond => ({ v: { min: a, max: b }, ok: n => n >= a && n <= b })

/** 實際模板 → 遊戲顯示行(數值 n;withPlus = 數值前加 +) */
function shown (template: string, n: number, withPlus: boolean): string {
  return stripPlus(template).replace('#', (withPlus ? '+' : '') + String(n))
}

function checkValues (e: ItemModEntryData, l: RegexLang, c: Cond, values: Iterable<number>): string | null {
  const f = itemModFragment(e.anchors[l], c.v)
  if (!f) return `沒有片段:${e.ref} ${JSON.stringify(c.v)}`
  const re = new RegExp(f)
  for (const n of values) {
    for (const p of [false, true]) {
      const s = shown(templateOf(e, l), n, p)
      if (re.test(s) !== c.ok(n)) return `${e.ref} [${l}] ${JSON.stringify(c.v)} ${f} 對「${s}」判斷錯`
    }
  }
  return null
}

const ALL_VALUES = [...Array.from({ length: 1000 }, (_, i) => i), 1000, 1001, 1234, 2000, 9999, 12345]

describe('② 自身模板逐值', () => {
  for (const g of GAMES) {
    it(`${g}:每條 × 兩語,輪替一種條件 0–999 逐值 + 另兩種條件邊界抽查`, () => {
      const bad: string[] = []
      let full = 0
      DATA[g].entries.forEach((e, idx) => {
        const m = 1 + ((idx * 37) % 300)
        const conds = [ge(m), le(m), rg(m, m + 1 + ((idx * 13) % 120))]
        for (const l of LANGS) {
          const rot = idx % 3
          const r = checkValues(e, l, conds[rot], ALL_VALUES)
          if (r) bad.push(r)
          full++
          conds.forEach((c, ci) => {
            if (ci === rot) return
            const edge = [0, 1, m - 3, m - 2, m - 1, m, m + 1, m + 2, m + 3, 999, 1000, 12345].filter(n => n >= 0)
            if (c.v.max !== undefined) edge.push(c.v.max - 1, c.v.max, c.v.max + 1)
            const r2 = checkValues(e, l, c, edge)
            if (r2) bad.push(r2)
          })
        }
      })
      expect(bad.slice(0, 10)).toEqual([])
      console.log(`[item-mods] ${g}:${full} 組(詞綴 × 語言)0–999 逐值,另 ${full * 2} 組邊界抽查`)
    })
  }
})

// ---- 常用 10 條 ----

const COMMON: Array<{ ref: string, m: number, zh: string, en: string }> = [
  { ref: '+# to maximum Life', m: 80, zh: '^\\+?([89][0-9]|[1-9][0-9]{2,}) 最大生命($| \\()', en: '^\\+?([89][0-9]|[1-9][0-9]{2,}) to maximum Life($| \\()' },
  { ref: '+#% to Fire Resistance', m: 30, zh: '^\\+?([3-9][0-9]|[1-9][0-9]{2,})% 火焰抗性($| \\()', en: '^\\+?([3-9][0-9]|[1-9][0-9]{2,})% to Fire Resistance($| \\()' },
  { ref: '+#% to Cold Resistance', m: 30, zh: '^\\+?([3-9][0-9]|[1-9][0-9]{2,})% 冰冷抗性($| \\()', en: '^\\+?([3-9][0-9]|[1-9][0-9]{2,})% to Cold Resistance($| \\()' },
  { ref: '+#% to Lightning Resistance', m: 30, zh: '^\\+?([3-9][0-9]|[1-9][0-9]{2,})% 閃電抗性($| \\()', en: '^\\+?([3-9][0-9]|[1-9][0-9]{2,})% to Lightning Resistance($| \\()' },
  { ref: '+#% to Chaos Resistance', m: 20, zh: '^\\+?([2-9][0-9]|[1-9][0-9]{2,})% 混沌抗性($| \\()', en: '^\\+?([2-9][0-9]|[1-9][0-9]{2,})% to Chaos Resistance($| \\()' },
  { ref: '+#% to all Elemental Resistances', m: 10, zh: '^\\+?[1-9][0-9]{1,}% 全部元素抗性($| \\()', en: '^\\+?[1-9][0-9]{1,}% to all Elemental Resistances($| \\()' },
  { ref: '+# to Strength', m: 30, zh: '^\\+?([3-9][0-9]|[1-9][0-9]{2,}) 力量($| \\()', en: '^\\+?([3-9][0-9]|[1-9][0-9]{2,}) to Strength($| \\()' },
  { ref: '+# to Dexterity', m: 30, zh: '^\\+?([3-9][0-9]|[1-9][0-9]{2,}) 敏捷($| \\()', en: '^\\+?([3-9][0-9]|[1-9][0-9]{2,}) to Dexterity($| \\()' },
  { ref: '+# to Intelligence', m: 30, zh: '^\\+?([3-9][0-9]|[1-9][0-9]{2,}) 智慧($| \\()', en: '^\\+?([3-9][0-9]|[1-9][0-9]{2,}) to Intelligence($| \\()' },
  { ref: '#% increased Movement Speed', m: 25, zh: '^增加 \\+?(2[5-9]|[3-9][0-9]|[1-9][0-9]{2,})% 移動速度($| \\()', en: '^\\+?(2[5-9]|[3-9][0-9]|[1-9][0-9]{2,})% increased Movement Speed($| \\()' }
]

// T6(2026-10-09):行尾可接「空白 + 括號標記」(破裂 / 固定 / 符文…),原本以 `$` 結尾的片段改以 `($| \()` 結尾
describe('PoE1 常用 10 條', () => {
  it('繁中模板用現行寫法,不用標 superseded 的舊句(單手近戰武器暴擊加成)', () => {
    expect(DATA.poe1.entries.find(e => e.id === 'stat_670153687')?.zh).toBe('#% 單手近戰武器暴擊加成')
  })

  const find = (ref: string): ItemModEntryData => {
    const e = DATA.poe1.entries.find(x => x.ref === ref)
    if (!e) throw new Error(`沒有 ${ref}`)
    return e
  }
  it('片段字串(兩語)', () => {
    for (const c of COMMON) {
      const e = find(c.ref)
      expect(itemModFragment(e.anchors.zh, { min: c.m }), c.ref).toBe(c.zh)
      expect(itemModFragment(e.anchors.en, { min: c.m }), c.ref).toBe(c.en)
    }
  })
  it('三種條件 × 多組門檻 0–999 逐值', () => {
    const bad: string[] = []
    for (const c of COMMON) {
      const e = find(c.ref)
      for (const m of [0, 1, 9, 10, 25, 80, 99, 100, 101, 150, 999]) {
        for (const cond of [ge(m), le(m), rg(m, Math.min(999, m + 15)), rg(Math.max(0, m - 40), m)]) {
          for (const l of LANGS) { const r = checkValues(e, l, cond, ALL_VALUES); if (r) bad.push(r) }
        }
      }
    }
    expect(bad).toEqual([])
  })
  it('分類', () => {
    const cats = COMMON.map(c => find(c.ref).cat)
    expect(cats).toEqual(['life', 'resist', 'resist', 'resist', 'resist', 'resist', 'attr', 'attr', 'attr', 'move'])
  })
  it('真實物品行:不中別的詞綴(附加的小天賦、最大抗性、幽魂生命…)', () => {
    const life = find('+# to maximum Life')
    const re = new RegExp(itemModFragment(life.anchors.zh, { min: 80 })!)
    expect(re.test('+90 最大生命')).toBe(true)
    expect(re.test('90 最大生命')).toBe(true)
    expect(re.test('+79 最大生命')).toBe(false)
    expect(re.test('附加的小天賦給予：+90 最大生命')).toBe(false)
    expect(re.test('+90 幽魂最大生命')).toBe(false)
    const fire = find('+#% to Fire Resistance')
    const rf = new RegExp(itemModFragment(fire.anchors.zh, { min: 30 })!)
    expect(rf.test('+45% 火焰抗性')).toBe(true)
    expect(rf.test('+4% 最大火焰抗性')).toBe(false)
    expect(rf.test('+45% 火焰與冰冷抗性')).toBe(false)
    const rfEn = new RegExp(itemModFragment(fire.anchors.en, { min: 30 })!, 'i')
    expect(rfEn.test('+45% to Fire Resistance')).toBe(true)
    expect(rfEn.test('+45% to Fire and Cold Resistances')).toBe(false)
    expect(rfEn.test('+4% to maximum Fire Resistance')).toBe(false)
  })
})

describe('PoE2 實機寫法(GitHub issue #198 審查:新舊標記反了,正則對不到遊戲文字)', () => {
  it.each([
    '+3全部法術技能等級', '+5全部投射物技能等級', '+2全部召喚物技能等級', '+1全部物理法術技能等級', '全部技能等級+1',
    '10%的承受傷害會穿透能量護盾', '效果期間內29%的承受傷害會補償為生命'
  ])('%s:剛好一條詞綴的正則命中', line => {
    const hits = DATA.poe2.entries.filter(e => new RegExp(itemModFragment(e.anchors.zh, { min: 1 })!).test(line))
    expect(hits).toHaveLength(1)
  })
})

describe('實機印的寫法與現行寫法並存(GitHub issue #213:賽季腳本 EXTRA_ZH_MATCHERS 的 printed)', () => {
  const hitsOf = (g: 'poe1' | 'poe2', line: string, v = { min: 1 }) =>
    DATA[g].entries.filter(e => new RegExp(itemModFragment(e.anchors.zh, v)!).test(line)).map(e => e.ref)
  it.each([
    ['poe2', 'Minions deal #% increased Damage with Command Skills', ['召喚物的號令技能增加42%造成的傷害', '增加42%召喚物的號令技能造成的傷害']],
    ['poe2', '#% increased Light Radius', ['照亮範圍增加15%', '增加15%照亮範圍']],
    ['poe2', '#% increased Damage with Hits against Rare and Unique Enemies', ['擊中對稀有和傳奇敵人增加20%傷害', '擊中對稀有和傳奇增加20%傷害']],
    ['poe2', '#% chance to double Projectiles of Merging Skills', ['有19%機率會使融合技能的投射物數量變為兩倍', '融合技能有19%機率會使投射物數量變為兩倍']],
    ['poe2', '#% chance to Pierce an Enemy', ['有+20%滿溢機率穿透一個目標']],
    ['poe2', 'Map has # additional random Modifier', ['地圖有12個額外隨機詞綴', '地圖有12個額外變動詞綴']],
    ['poe2', '#% increased Quantity of Waystones found in Map', ['增加 32% 地圖中找到的換界石數量', '增加32%地圖內找到的換界石數量']],
    ['poe1', '+# to Accuracy Rating', ['+587 點命中', '+587 命中值']]
  ] as const)('%s %s:每種寫法都剛好中這一條', (g, ref, lines) => {
    for (const line of lines) {
      expect(hitsOf(g, line), line).toEqual([ref])
      expect(hitsOf(g, line + ' (fractured)'), line).toEqual([ref])
    }
  })
  it('數值條件對每種寫法都有效(#213:≥ 40、20–41、≤ 41)', () => {
    const e = DATA.poe2.entries.find(x => x.ref === 'Minions deal #% increased Damage with Command Skills')!
    for (const at of [(n: number) => `召喚物的號令技能增加${n}%造成的傷害`, (n: number) => `增加${n}%召喚物的號令技能造成的傷害`]) {
      for (const [v, ok] of [[{ min: 40 }, (n: number) => n >= 40], [{ min: 20, max: 41 }, (n: number) => n >= 20 && n <= 41], [{ max: 41 }, (n: number) => n <= 41]] as const) {
        const re = new RegExp(itemModFragment(e.anchors.zh, v)!)
        for (let n = 0; n <= 999; n++) expect(re.test(at(n)), at(n)).toBe(ok(n))
      }
    }
  })
  it('仲裁檔的 printed = 兩代賽季腳本標 printed 的寫法(改了清單要重跑 gen-item-mod-forms.mjs),每一種都有條目命中', async () => {
    const forms = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'regex/item-mod-forms.json'), 'utf8'))
    for (const g of GAMES) {
      const { EXTRA_ZH_MATCHERS } = await import(`../../scripts/${g}-season/lib.mjs`) as { EXTRA_ZH_MATCHERS: Array<{ ref: string, zh: string, printed?: boolean }> }
      const listed = EXTRA_ZH_MATCHERS.filter(x => x.printed).map(x => x.zh)
      expect([...new Set(Object.values(forms[g].printed as Record<string, string[]>).flat())].sort()).toEqual([...listed].sort())
      for (const s of listed) expect(hitsOf(g, s.replace('#', '12')), s).toHaveLength(1)
    }
  })
  it('清單搜尋打遊戲上看到的字也找得到', () => {
    const p = itemModPage('poe2', DATA.poe2)
    const r = filterItemMods(p, [], { search: '召喚物的號令技能增加', group: -1, pickedOnly: false }, 50)
    expect(r.rows.map(i => p.entries[i].en[0])).toContain('Minions deal #% increased Damage with Command Skills')
  })
})

describe('③ 分類 / 篩選 / 頁', () => {
  it('itemModCategory', () => {
    expect(itemModCategory('#% increased Movement Speed')).toBe('move')
    expect(itemModCategory('+#% to Fire Resistance')).toBe('resist')
    expect(itemModCategory('+#% to all Elemental Resistances')).toBe('resist')
    expect(itemModCategory('+# to Strength')).toBe('attr')
    expect(itemModCategory('+# to all Attributes')).toBe('attr')
    expect(itemModCategory('+# to maximum Energy Shield')).toBe('es')
    expect(itemModCategory('#% increased Energy Shield Recharge Rate')).toBe('es')
    expect(itemModCategory('+# to maximum Life')).toBe('life')
    expect(itemModCategory('Regenerate # Life per second')).toBe('life')
    expect(itemModCategory('+# to maximum Mana')).toBe('mana')
    expect(itemModCategory('#% increased Attack Speed')).toBe('speed')
    expect(itemModCategory('#% increased Cast Speed')).toBe('speed')
    expect(itemModCategory('#% increased Fire Damage')).toBe('damage')
    expect(itemModCategory('+# to Armour')).toBe('other')
    // 先符合先贏:移速優先於「傷害」等;抗性優先於屬性
    expect(itemModCategory('#% increased Movement Speed if you have dealt Damage Recently')).toBe('move')
    expect(itemModCategory('+#% to Fire Resistance per 10 Strength')).toBe('resist')
    expect(ITEM_MOD_CATEGORIES.map(c => c.id)).toEqual(['life', 'mana', 'es', 'resist', 'attr', 'speed', 'damage', 'move', 'other'])
  })

  it('條件不成立 = null(沒有值、上限超過 999、下限大於上限);≥ 沒有上限', () => {
    const e = DATA.poe1.entries.find(x => x.ref === '+# to maximum Life')!
    expect(itemModFragment(e.anchors.zh, {})).toBeNull()
    expect(itemModFragment(e.anchors.zh, { max: 1000 })).toBeNull()
    expect(itemModFragment(e.anchors.zh, { min: 10, max: 1500 })).toBeNull()
    expect(itemModFragment(e.anchors.zh, { min: 50, max: 10 })).toBeNull()
    expect(new RegExp(itemModFragment(e.anchors.zh, { min: 1200 })!).test('+1500 最大生命')).toBe(true)
    expect(new RegExp(itemModFragment(e.anchors.zh, { max: 999 })!).test('+1000 最大生命')).toBe(false)
  })

  it('itemModPage:頁 id、未載入時沒有項目、groups 對應分類', () => {
    expect(itemModPage('poe1', null).entries).toEqual([])
    expect(itemModPage('poe1', null).id).toBe(ITEM_MOD_PAGE_IDS.poe1)
    expect(itemModPage('poe2', null).id).toBe(ITEM_MOD_PAGE_IDS.poe2)
    expect(isItemModPageId('item_mod_values')).toBe(true)
    expect(isItemModPageId('item_mod_values_poe2')).toBe(true)
    expect(isItemModPageId('map_mods')).toBe(false)
    const p = itemModPage('poe1', DATA.poe1)
    expect(p.entries.length).toBe(DATA.poe1.entries.length)
    expect(p.groups.length).toBe(ITEM_MOD_CATEGORIES.length)
    expect(p.entries.every(e => e.g >= 0 && e.g < p.groups.length)).toBe(true)
    const counts = itemModGroupCounts(p)
    expect(counts.reduce((a, b) => a + b, 0)).toBe(p.entries.length)
    // 頁 id 不與既有頁撞
    for (const g of GAMES) expect(loadAllPagesFor(g).some(x => isItemModPageId(x.id))).toBe(false)
  })

  it('filterItemMods:關鍵字(繁中 / 英文 / 多字)、分類、只看已勾選、上限、已勾選置頂', () => {
    const p = itemModPage('poe1', DATA.poe1)
    const life = p.entries.findIndex(e => e.en[0] === '+# to maximum Life')
    const byZh = filterItemMods(p, [], { search: '最大生命', group: -1, pickedOnly: false }, 5000)
    expect(byZh.rows).toContain(life)
    const byEn = filterItemMods(p, [], { search: 'MAXIMUM life', group: -1, pickedOnly: false }, 5000)
    expect(byEn.rows).toContain(life)
    const two = filterItemMods(p, [], { search: 'fire resistance', group: -1, pickedOnly: false }, 5000)
    expect(two.rows.every(i => /fire/i.test(p.entries[i].en[0]) && /resistance/i.test(p.entries[i].en[0] + p.entries[i].hiddenEn[0]))).toBe(true)
    const g = ITEM_MOD_CATEGORIES.findIndex(c => c.id === 'resist')
    const res = filterItemMods(p, [], { search: '', group: g, pickedOnly: false }, 5000)
    expect(res.rows.every(i => p.entries[i].g === g)).toBe(true)
    expect(res.total).toBe(itemModGroupCounts(p)[g])
    const capped = filterItemMods(p, [life], { search: '', group: g, pickedOnly: false }, 10)
    expect(capped.rows[0]).toBe(life)
    expect(capped.rows.length).toBe(11)
    expect(capped.total).toBe(res.total + 1)
    expect(filterItemMods(p, [life, 3], { search: 'zzz', group: -1, pickedOnly: true }).rows).toEqual([3, life].sort((a, b) => a - b))
  })
})

describe('③ 書籤 / 分享碼 / 合併', () => {
  const pagesFor = (game: 'poe1' | 'poe2'): RegexPage[] => [...loadAllPagesFor(game), itemModPage(game, DATA[game])]

  it('書籤往返:單頁輸出逐字相同(兩遊戲 × 兩語 × 隨機勾選與數值)', () => {
    for (const game of GAMES) {
      const pages = pagesFor(game)
      const page = pages.find(p => p.id === ITEM_MOD_PAGE_IDS[game])!
      for (let seed = 1; seed <= 12; seed++) {
        const picked = [...new Set(Array.from({ length: 1 + (seed % 5) }, (_, k) => (seed * 977 + k * 131) % page.entries.length))].sort((a, b) => a - b)
        const vals: Record<string, { min?: number, max?: number }> = {}
        picked.forEach((i, k) => { vals[page.entries[i].id] = k % 3 === 0 ? { min: 10 + seed } : k % 3 === 1 ? { max: 50 + seed } : { min: 5, max: 40 + seed } })
        const picks = { [page.id]: picked }
        const values = { [page.id]: vals }
        for (const lang of LANGS) {
          const direct = combine({ lang, mode: 'any', pages: combineSels(pages, picks, values, page.id) })
          expect(direct.query.length).toBeGreaterThan(0)
          expect(direct.conflicts.filter(c => c.kind === 'invalid')).toEqual([])
          const body = bookmarkBodyOf(pages, page, picks, values, { game, mode: 'any', lang })!
          const back = JSON.parse(JSON.stringify({ name: 'x', ...body }))
          const q = bookmarkQuery(pages, back)!
          expect(q.query).toBe(direct.query)
          expect(q.missed).toBe(0)
          const a = bookmarkApplyOf(pages, back)!
          expect(a.picks[page.id]).toEqual(picked)
        }
      }
    }
  })

  it('分享碼往返:鍵 = stat id(語言無關),還原勾選與數值', async () => {
    for (const game of GAMES) {
      const pages = pagesFor(game)
      const page = pages.find(p => p.id === ITEM_MOD_PAGE_IDS[game])!
      const picked = [0, 7, 42].filter(i => i < page.entries.length)
      const vals: Record<string, { min?: number, max?: number }> = {}
      picked.forEach((i, k) => { vals[page.entries[i].id] = { min: 3 + k } })
      const s = shareStateOf(game, pages, { [page.id]: picked }, { [page.id]: vals }, { mode: 'all', custom: [], excludes: [] })
      expect(s.pages[page.id]).toEqual(picked.map(i => page.entries[i].id))
      expect(s.pages[page.id].every(k => /^stat_\d+(\|.+)?$/.test(k))).toBe(true)
      const d = await decodeShare(await encodeShare(s))
      const r = resolveState(d.state, pages)
      expect(r.picks[page.id]).toEqual(picked)
      expect(r.values[page.id]).toEqual(vals)
      expect(r.missed).toBe(0)
      // 頁還沒載入(沒有項目)時解析 = 全部還原不到(store 會先載入再套用)
      const r2 = resolveState(d.state, [...loadAllPagesFor(game), itemModPage(game, null)])
      expect(r2.missed).toBe(picked.length)
    }
  })

  it('與地圖詞綴頁合併:片段不誤中語料頁詞綴(fragment 衝突 = 0)', () => {
    const pages = pagesFor('poe1')
    const page = pages.find(p => p.id === ITEM_MOD_PAGE_IDS.poe1)!
    const life = page.entries.findIndex(e => e.en[0] === '+# to maximum Life')
    const fire = page.entries.findIndex(e => e.en[0] === '+#% to Fire Resistance')
    const r = combine({
      lang: 'zh',
      mode: 'any',
      pages: combineSels(pages, { [page.id]: [life, fire], map_mods: [0, 1] }, { [page.id]: { [page.entries[life].id]: { min: 80 } } })
    })
    expect(r.conflicts.filter(c => c.kind === 'fragment')).toEqual([])
    // 「含任一個」:兩條數值併成自己的一個 term(任一成立),與詞綴那個 term 分開
    expect(r.query).toMatch(/^"[^"]+" "\^\\\+\?\(\[89\]\[0-9\]\|\[1-9\]\[0-9\]\{2,\}\) 最大生命\(\$\| \\\(\)\|\^[^"]*火焰抗性[^"]*"$/)
  })
})

// ---- 片段頭尾空白(遊戲會丟掉引號內開頭的空白;結尾空白的行為未證實,一律避開) ----
// 片段 = `^?` + p + 數值 + s + `$?`:沒有 `^` 時 p 不可空白開頭、沒有 `$` 時 s 不可空白結尾,整個片段頭尾也不可是空白。
const isSpace = (ch: string | undefined): boolean => ch !== undefined && /\s/.test(ch)

/** 錨點 + 其片段的頭尾空白違規;空陣列 = 合格 */
function edgeSpaceViolations (a: ModAnchor): string[] {
  const out: string[] = []
  if (!a.caret && a.p && isSpace(a.p[0])) out.push(`p 以空白開頭: ${JSON.stringify(a.p)}`)
  if (!a.dollar && a.s && isSpace(a.s[a.s.length - 1])) out.push(`s 以空白結尾: ${JSON.stringify(a.s)}`)
  const frag = itemModFragment(a, { min: 1 })
  if (frag) {
    if (isSpace(frag[0])) out.push(`片段以空白開頭: ${JSON.stringify(frag)}`)
    if (isSpace(frag[frag.length - 1])) out.push(`片段以空白結尾: ${JSON.stringify(frag)}`)
  }
  return out
}

describe('片段頭尾空白(物品詞綴數值頁)', () => {
  const findEn = (pred: (en: string) => boolean): ItemModEntryData | undefined => DATA.poe1.entries.find(e => pred(e.en))

  it('M1 前段不以空白開頭:PoE1 英文「Every 4 seconds, Regenerate …」(共兩條)逗號後的空白不可當片段開頭', () => {
    const es = DATA.poe1.entries.filter(e => e.en.startsWith('Every 4 seconds, Regenerate'))
    expect(es.length, '找不到以 Every 4 seconds, Regenerate 開頭的詞綴').toBeGreaterThan(0)
    const bad: string[] = []
    for (const e of es) {
      const a = e.anchors.en
      const frag = itemModFragment(a, { min: 1 })
      expect(frag, `anchor ${JSON.stringify(a)}`).not.toBeNull()
      if (!a.caret && isSpace(a.p[0])) bad.push(`${e.en} -> p=${JSON.stringify(a.p)}`)
      if (isSpace(frag![0])) bad.push(`${e.en} -> 片段 ${JSON.stringify(frag)}`)
    }
    expect(bad, '開頭是空白的詞綴').toEqual([])
  })

  it('M2 後段不以空白結尾:PoE1 英文「… Memory Tears (Tier 16+)」的 `(` 前空白不可當片段結尾', () => {
    const e = findEn(en => en === '#% increased chance for your Maps to contain Memory Tears (Tier 16+)')
    expect(e, '找不到 Memory Tears (Tier 16+) 詞綴').toBeDefined()
    const a = e!.anchors.en
    const frag = itemModFragment(a, { min: 1 })
    expect(frag, `anchor ${JSON.stringify(a)}`).not.toBeNull()
    if (!a.dollar && a.s) expect(isSpace(a.s[a.s.length - 1]), `s=${JSON.stringify(a.s)}`).toBe(false)
    expect(isSpace(frag![frag!.length - 1]), `片段 ${frag}`).toBe(false)
  })

  for (const game of GAMES) {
    for (const lang of LANGS) {
      it(`M3 ${game} ${lang}:全部物品詞綴錨點與片段頭尾都沒有空白`, () => {
        let bad = 0
        let first = ''
        for (const e of DATA[game].entries) {
          const v = edgeSpaceViolations(e.anchors[lang])
          if (v.length) {
            if (!bad) first = `${game}/${lang} 英文模板 ${JSON.stringify(e.en)} -- ${v.join('; ')}`
            bad++
          }
        }
        expect(bad, `違規 ${bad} 筆,第一筆: ${first}`).toBe(0)
      })
    }
  }
})
