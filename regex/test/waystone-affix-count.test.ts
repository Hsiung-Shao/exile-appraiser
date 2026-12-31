// 換界石「詞綴數量」條件(2026-12-31):遊戲搜尋不能數詞綴,換算成「可用的復活數」= max(0, 6 − 詞綴數)。
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { combine } from '../src/combine'
import { combineSels } from '../src/embed'
import { entryLines, pageAmbient } from '../src/data'
import { loadAllPagesFor } from '../src/node'
import { sectionPageOf, type AlgoPage, type AlgoValue } from '../src/pages'

const pages = loadAllPagesFor('poe2')
const host = pages.find(p => p.id === 'waystone_mods')!
const sec = sectionPageOf(pages, 'waystone_mods') as AlgoPage
const at = sec.entries.findIndex(e => e.id === 'affix_count')
const row = sec.entries[at]
const LINE = { zh: (affixes: number) => `可用的復活數: ${Math.max(0, 6 - affixes)}`, en: (affixes: number) => `Revives Available: ${Math.max(0, 6 - affixes)}` }

describe('詞綴數量條件', () => {
  for (const lang of ['zh', 'en'] as const) {
    it(`${lang}:逐值對(有無 (augmented)),不中同頁其他行`, () => {
      const a = pageAmbient(host, lang)
      const others = [...host.entries.flatMap(e => { const l = entryLines(e, lang); return [...l.texts, ...l.alts, ...l.hidden] }), ...(a.lines ?? []), ...sec.entries.filter(e => e !== row).flatMap(e => e[lang])]
      for (const v of [{ min: 6 }, { min: 6, max: 6 }, { min: 4 }, { max: 3 }, { min: 5, max: 5 }, { min: 2, max: 4 }, { max: 0 }] as AlgoValue[]) {
        const re = new RegExp(row.fragment(v, lang)!, 'i')
        for (let n = 0; n <= 8; n++) {
          const c = Math.min(n, 6) // 6 = 6 條以上
          const want = c >= (v.min ?? 0) && c <= (v.max ?? 6)
          for (const l of [LINE[lang](n), `${LINE[lang](n)} (augmented)`]) expect(re.test(l), `${re} ${l}`).toBe(want)
          for (const l of others) expect(re.test(l.replace(/#/g, String(n))), `${re} ${l}`).toBe(false)
        }
      }
    })
    it(`${lang}:換界石詞綴單選的片段都不會中復活數那一行`, () => {
      const bad: string[] = []
      host.entries.forEach((e, i) => {
        const r = combine({ lang, mode: 'any', pages: combineSels(pages, { waystone_mods: [i] }, {}) })
        for (const t of r.query.match(/"([^"]*)"|\S+/g) ?? []) for (const n of [0, 2, 6]) {
          if (new RegExp(t.replace(/"/g, ''), 'i').test(`${LINE[lang](n)} (augmented)`)) bad.push(`${e.zh[0]} → ${t}`)
        }
      })
      expect(bad).toEqual([])
    })
  }
  it('「任一」模式下仍是另外一個條件(同時成立),預設 6 條 = 復活 0', () => {
    const r = combine({ lang: 'zh', mode: 'any', pages: combineSels(pages, { waystone_mods: [0, 1], waystone_numeric: [at] }, { waystone_mods: {} }) })
    expect(r.query).toContain('"復活數: 0"')
  })
  it('實機樣本:4 條詞綴 = 2、6 條 = 0', () => {
    const count = (t: string) => t.split('--------').join('\n').match(/^\{ (前綴|後綴)/gm)!.length
    const t2 = fs.readFileSync(path.join(__dirname, 'fixtures/regex_samples/poe2_items_zh.txt'), 'utf8').split(/(?=物品種類: )/)[0]
    const t15 = fs.readFileSync(path.join(__dirname, '../../poe2/test/docs/report-waystone-t15-1.0.cmn-Hant.txt'), 'utf8')
    for (const t of [t2, t15]) expect(t).toContain(`可用的復活數: ${6 - count(t)}`)
  })
})
