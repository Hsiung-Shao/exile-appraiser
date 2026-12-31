// 地圖 / 換界石數值條件的短寫:逐值、不中別行、實機樣本。
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { entryLines, pageAmbient } from '../src/data'
import { atLeastRegex } from '../src/numeric'
import { loadAllPagesFor } from '../src/node'
import { isAlgoPage, sectionPageOf, type AlgoPage, type AlgoValue } from '../src/pages'

describe('atLeastRegex', () => {
  it('寫法', () => {
    expect([0, 5, 10, 30, 37, 80, 100, 130, 200].map(atLeastRegex)).toEqual([
      '\\d+', '([5-9]|\\d\\d+)', '\\d\\d+', '([3-9]|\\d\\d+)\\d', '(3[7-9]|[4-9]\\d|\\d{3,})', '([89]|\\d\\d+)\\d', '\\d{3,}',
      '(1[3-9]|[2-9]\\d|\\d{3,})\\d', '([2-9]|\\d\\d+)\\d\\d'
    ])
  })
  it('每個下限 0–999 × 值 0–1100 整段比對', () => {
    for (let min = 0; min <= 999; min++) {
      const re = new RegExp(`^${atLeastRegex(min)}$`)
      for (let n = 0; n <= 1100; n++) if (re.test(String(n)) !== n >= min) throw new Error(`${re} ${n}`)
    }
  })
})

const CONDS: AlgoValue[] = [{ min: 5 }, { min: 30 }, { min: 37 }, { min: 80 }, { min: 100 }, { min: 130 }, { min: 200 }, { max: 9 }, { max: 50 }, { max: 120 }, { min: 40, max: 65 }, { min: 95, max: 130 }]

for (const [game, host] of [['poe1', 'map_mods'], ['poe2', 'waystone_mods']] as const) {
  const pages = loadAllPagesFor(game)
  const hostPage = pages.find(p => p.id === host)!
  const sec = sectionPageOf(pages, host)! as AlgoPage
  const rows = sec.entries.filter(e => e.input.kind === 'range' && e.input.percent)
  describe(`${game} 數值條件`, () => {
    for (const lang of ['zh', 'en'] as const) {
      it(`${lang}:自己那一行逐值對;同頁其他屬性與詞綴一律不中`, () => {
        const a = pageAmbient(hostPage, lang)
        const corpus = [...hostPage.entries.flatMap(e => { const l = entryLines(e, lang); return [...l.texts, ...l.alts, ...l.hidden] }), ...(a.lines ?? []), ...(a.nameLeft ?? []), ...(a.nameRight ?? [])]
        const quality = lang === 'zh' ? ['品質: +20% (augmented)', '品質（稀有度）: +20% (augmented)', '地圖掉落機率: +150%', '已汙染物品機率: +150%'].slice(0, game === 'poe1' ? 2 : 1) : ['Quality: +20% (augmented)', 'Quality (Rarity): +20% (augmented)']
        for (const e of rows) {
          const label = e[lang][0]
          for (const v of CONDS) {
            const f = e.fragment(v, lang)!
            const re = new RegExp(f, 'i')
            const dotAll = new RegExp(f, 'is')
            for (let n = 0; n <= 1200; n++) {
              const want = n >= (v.min ?? 0) && n <= (v.max ?? Infinity)
              for (const l of [`${label}: +${n}% (augmented)`, `${label}: ${n}%`]) if (re.test(l) !== want) throw new Error(`${f} × ${l}`)
            }
            for (const n of ['1', '8', '50', '100', '150', '250']) {
              for (const o of rows) if (o !== e) expect(re.test(`${o[lang][0]}: +${n}% (augmented)`), `${f} × ${o[lang][0]}`).toBe(false)
              for (const l of [...corpus, ...quality]) if (!l.startsWith(`${label}:`) && re.test(l.replace(/#/g, n))) throw new Error(`${f} 誤中 ${l}`)
            }
            // 就算 `.` 會跨行也不會抓到下一行的數字
            const bad = [1, 45, 999].find(n => !(n >= (v.min ?? 0) && n <= (v.max ?? Infinity)))!
            for (const n of [1, 45, 110, 999]) expect(dotAll.test(`${label}: +${bad}%\nX: +${n}%`)).toBe(false)
          }
        }
      })
    }
    it('樣本檔:中的正好是數值符合的那一行', () => {
      const text = fs.readFileSync(path.join(__dirname, 'fixtures/regex_samples', game === 'poe1' ? 'poe1_maps_zh.txt' : 'poe2_items_zh.txt'), 'utf8').split(/\r?\n/)
      let hits = 0
      for (const e of rows) {
        const re = new RegExp(e.fragment({ min: 40 }, 'zh')!, 'i')
        for (const l of text) {
          const m = l.startsWith(`${e.zh[0]}: +`) ? parseInt(l.slice(e.zh[0].length + 3)) : 0
          expect(re.test(l), `${re.source} × ${l}`).toBe(m >= 40)
          if (m >= 40) hits++
        }
      }
      expect(hits).toBeGreaterThan(0)
    })
  })
}

it('isAlgoPage', () => expect(isAlgoPage(sectionPageOf(loadAllPagesFor('poe2'), 'waystone_mods')!)).toBe(true))
