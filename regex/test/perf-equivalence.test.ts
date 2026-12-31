// 效能修正(hiddenIndex 只收可見鍵 / build memo / combine 重用)的行為等價守門。
// golden(`golden/perf-equivalence.json`)由修改「之前」的實作產生:每個情境的 build / combine 輸出的 sha256。
// 產生來源:commit 36d0ac2 的父 commit bb686d0(修改前實作)+ 本檔(36d0ac2 版)以 PERF_EQ_WRITE=1 重產,與 repo 內 golden 逐位元組相同(2026-10-02 code review 第 D 批複驗)。
// 2026-10-04 第 35 步(數值區嚴格片段 + 稀有度列)重產:804 鍵中只有 120 鍵變 —— poe1|map_numeric 36、poe2|waystone_numeric 36、
// 兩遊戲 multi(帶數值頁 picks [0,1])30 + 18;語料頁 build / verify 與商店頁全部不變。
// 2026-10-09 R10(階級 ≥ 帶上限、百分比行「標籤: \+?N%」、稀有度短 term)重產:只有 300 鍵變 —— map_numeric / waystone_numeric 各 36、
// 五個條件區(vendor_bases_cond ×2、item_mod_values_cond、item_mod_values_poe2_cond、tablet_mods_cond)各 36、multi 30 + 18;
// 語料頁 build / verify 與商店頁全部不變。
// 2026-10-09 併入碑牌補漏(alts + class-term,另一 session 單獨重產時 42 鍵變:poe2|tablet_mods 36 + multi waystone_mods+tablet_mods 6)後重產:
// 對 87121ad 共 336 鍵變 = R10 300 + 碑牌 42 − 重疊 6(multi waystone_mods+tablet_mods 兩語 × 三模式);tablet_mods_cond 只在 R10 那 36 鍵
// (條件區單獨合併沒有語料頁,不加物品類型 term)。
// 2026-10-09 碑牌 ambient 補固有詞綴(繁中 +16 行、英文 +16 行)後重產:只有 12 鍵變 —— poe2|tablet_mods 9
// (zh all × all / r3x40 / r4x120;en any / all / none × all / r4x120)、multi waystone_mods+tablet_mods en 三模式 3;tablet_mods_cond 不變。
// 2026-11-08 地圖數值區拿掉「更多聖甲蟲」列(3.30 移除聖甲蟲)後重產:只有 poe1|map_numeric 36 鍵變(兩語 × 三模式 × 六組勾選),
// multi(數值頁勾 [0,1] = 階級 / 數量)與其他鍵不變。
// 2026-11-13 萃取物(新頁 tincture_mods + vendor_bases 加萃取物組)後重產:1062 → 1098 鍵;新增 poe1|tincture_mods 36、
// 變動 poe1|vendor_bases 30(列數 1057 → 1067,隨機勾選與避讓語料都變);multi 相鄰頁配對因頁序位移換了 24 鍵(其餘 12 鍵值不變);其他鍵 0 變動。
// 2026-11-13 聖甲蟲頁整頁刪除後重產:1098 → 1062 鍵;移除 poe1|scarabs 36 + multi scarabs+flask_mods 6,
// multi 相鄰頁配對因頁序位移換了 24 → 30 鍵(舊配對全刪、新配對全新增);既有鍵值 0 變動。
// 2026-11-18 PoE1 正則資料以 GGPK 3.30.0.1 重產後重產:1062 鍵中 278 鍵變,全是資料有變的 poe1 語料頁(map / logbook / gem / tattoos /
// heist_equipment / heist_contracts / vendor_bases / beasts / magic_affixes)與 poe1 multi;poe2、演算法頁、flask / cluster / tincture 0 變動。
// 2026-11-26 PoE1 地圖數值區「物品數量」換成「輿圖掉落物」後重產:72 鍵變 = poe1|map_numeric 36 + poe1 multi 36(數值頁勾 [0,1] = 階級 / 輿圖掉落物);其他鍵 0 變動。
// 2026-12-28 GitHub issue #226(兩種寫法合成「a|b」)重產:804 鍵中只有 6 鍵變 —— poe2|tablet_mods zh all 3、multi waystone_mods+tablet_mods zh 3。
// 2026-12-31 碑牌頁條件區加「碑牌種類」列後重產:1064 鍵中只有 poe2|tablet_mods_cond 36 鍵變。
// 2026-12-31 PoE2 正則資料以 GGPK 1.0.1.2 重產後重產(PoE1 3.30.0.9):1062 鍵中 141 鍵變,全是資料有變的 poe2 語料頁(gem_names 36、vendor_bases 36、
// tablet_mods 16、flask_charm_mods 12、expedition_relic_mods 20、waystone_mods 3)與含這些頁的 multi 18;relic_mods、演算法頁與 poe1 0 變動。
// 重生(僅在演算法有意改動時):`PERF_EQ_WRITE=1 npx vitest run test/perf-equivalence.test.ts`
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { combine } from '../src/combine'
import { buildCorpus, isCorpusPage, type RegexPage } from '../src/data'
import type { Mode } from '../src/gen'
import { loadAllPagesFor } from '../src/node'
import { samplePicks } from '../src/rng'

const GOLDEN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'golden', 'perf-equivalence.json')
const sha = (v: unknown): string => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16)
const MODES: Mode[] = ['any', 'all', 'none']
const LANGS = ['zh', 'en'] as const

function pickSets (p: RegexPage): Array<[string, number[]]> {
  const n = p.entries.length
  const all = Array.from({ length: n }, (_, i) => i)
  const sets: Array<[string, number[]]> = [['all', all], ['first5', all.slice(0, 5)]]
  for (const [seed, cnt] of [[1, 3], [2, 10], [3, 40], [4, 120]] as const) sets.push([`r${seed}x${cnt}`, samplePicks(seed, n, cnt)])
  // 全選在 all 模式下很慢的超大頁:仍照跑(等價性最重要),上限由 vitest timeout 兜底
  return sets.filter(([, pk]) => pk.length > 0)
}

/**
 * 2026-10-09 `CombineResult` 加了 `classTerm`(物品類型條件,`class-term.ts`)。沒有條件(null)= 改版前的輸出,
 * 雜湊時拿掉這個欄位,golden 才能繼續證明「沒有條件的頁逐字不變」;有條件的頁(碑牌單頁)照實改變。
 */
function legacyShape (r: ReturnType<typeof combine>): unknown {
  if (r.classTerm !== null) return r
  const { classTerm: _omit, ...rest } = r
  return rest
}

function compute (): Record<string, string> {
  const out: Record<string, string> = {}
  for (const game of ['poe1', 'poe2'] as const) {
    const pages = loadAllPagesFor(game)
    const corpusPages = pages.filter(isCorpusPage)
    for (const p of pages) {
      for (const lang of LANGS) {
        for (const mode of MODES) {
          for (const [name, pk] of pickSets(p)) {
            const key = `${game}|${p.id}|${lang}|${mode}|${name}`
            const parts: unknown[] = []
            if (isCorpusPage(p)) {
              const c = buildCorpus(p, lang)
              parts.push(c.build(pk, mode), c.build(pk, mode)) // 連兩次:memo 命中也必須同值
              parts.push(c.verify(pk, c.build(pk, mode).query))
            }
            const cmb = combine({ lang, mode, pages: [{ page: p, picks: pk }], excludes: name === 'r2x10' ? ['魔法', 'Life'] : undefined })
            parts.push(legacyShape(cmb))
            out[key] = sha(parts)
          }
        }
      }
    }
    // 多頁合併(聯集 corpus + 演算法片段 + 自訂 + 排除詞)
    for (let i = 0; i + 1 < corpusPages.length; i += 2) {
      const a = corpusPages[i]; const b = corpusPages[i + 1]
      const algo = pages.find(x => !isCorpusPage(x))
      for (const lang of LANGS) {
        for (const mode of MODES) {
          const sels = [
            { page: a, picks: samplePicks(11, a.entries.length, 15) },
            { page: b, picks: samplePicks(12, b.entries.length, 15) },
            ...(algo ? [{ page: algo, picks: [0, 1] }] : [])
          ]
          out[`${game}|multi|${a.id}+${b.id}|${lang}|${mode}`] = sha(legacyShape(combine({ lang, mode, pages: sels, custom: ['abc.d'], excludes: ['火', 'cold'] })))
        }
      }
    }
  }
  return out
}

describe('perf 修正的行為等價(對修改前的 golden)', () => {
  it('所有頁 × 語言 × 模式 × 多組勾選的 build / verify / combine 輸出逐字相同', () => {
    const got = compute()
    if (process.env.PERF_EQ_WRITE) {
      fs.writeFileSync(GOLDEN, JSON.stringify(got, null, 1) + '\n')
      return
    }
    const want = JSON.parse(fs.readFileSync(GOLDEN, 'utf8')) as Record<string, string>
    expect(Object.keys(got).sort()).toEqual(Object.keys(want).sort())
    const bad = Object.keys(want).filter(k => got[k] !== want[k])
    expect(bad).toEqual([])
  }, 900_000)
})
