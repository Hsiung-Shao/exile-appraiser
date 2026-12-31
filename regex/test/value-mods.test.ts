// 碑牌詞綴的數值條件(value-mods.ts):逐條、逐值、逐種印法核對,加實機剪貼簿樣本。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { combine } from '../src/combine'
import { buildCorpus, entryLines, pageAmbient, type RegexLang } from '../src/data'
import { bookmarkApplyOf, bookmarkBodyOf, combineSels, resolvedValues, shareStateOf } from '../src/embed'
import { bookmarkQuery } from '../src/quick'
import { decodeShare, encodeShare, resolveState } from '../src/share'
import { loadAllPagesFor } from '../src/node'
import type { AlgoValue } from '../src/pages'
import { entryHasValue, valueActive, valueFragment } from '../src/value-mods'

const pages = loadAllPagesFor('poe2')
const page = pages.find(p => p.id === 'tablet_mods')!
const LANGS: RegexLang[] = ['zh', 'en']
const at = (id: string) => page.entries.findIndex(e => e.id === id)
const ok = (v: AlgoValue, n: number) => n >= (v.min ?? 0) && n <= (v.max ?? Infinity)

/** 遊戲搜尋列的簡化模型:引號 = 一個 term、空白 = 同時成立、`!` = 排除;不分大小寫、逐行 */
function lit (query: string, item: string): boolean {
  const terms = [...query.matchAll(/"([^"]*)"|(\S+)/g)].map(m => m[1] ?? m[2])
  return terms.every(t => {
    const no = t.startsWith('!')
    const re = new RegExp(no ? t.slice(1) : t, 'i')
    return item.split(/\r?\n/).some(l => re.test(l)) !== no
  })
}

/** 同一個值遊戲可能的印法:一般、帶範圍、數字兩側有空白(只有中文,#151 #178) */
function shown (line: string, n: number): string[] {
  const unit = line[line.indexOf('#') + 1]
  const out = [line.replace('#', String(n)), line.replace('#', `${n}(${Math.max(1, n - 3)}-${n + 40})`), line.replace('#', `${n}(${n + 40}-${n})`)]
  if (unit === '%' && !/^[\x00-\x7f]*$/.test(line)) out.push(line.replace('#%', ` ${n}(2-90)% `))
  return out
}

const CONDS: AlgoValue[] = [
  { min: 2 }, { min: 7 }, { min: 10 }, { min: 15 }, { min: 30 }, { min: 100 }, { max: 1 }, { max: 9 }, { max: 25 }, { min: 5, max: 12 }, { min: 20, max: 30 }, { min: 95, max: 110 }
]
const VALUES = [1, 2, 3, 5, 6, 7, 9, 10, 12, 13, 15, 19, 20, 25, 26, 29, 30, 31, 45, 70, 95, 99, 100, 105, 110, 111, 130, 200]

/** 英文幾乎同字、意思相同的兩條:共用一個片段,互相會中(value-mods.ts SAME_MEANING) */
const SAME = ['TowerAdditionalAzmeriWisp1', 'TowerMapBossAdditionalSpirit']

describe('每一條有數值的碑牌詞綴', () => {
  for (const lang of LANGS) {
    it(`${lang}:中 = 值符合;不中其他詞綴與每件碑牌都有的行`, () => {
      const stuck: string[] = []
      let checked = 0
      const others = page.entries.map((e, i) => { const l = entryLines(e, lang); return { i, lines: [...l.texts, ...l.alts, ...l.hidden] } })
      const ambient = pageAmbient(page, lang).lines ?? []
      page.entries.forEach((e, i) => {
        if (!entryHasValue(page, i, lang)) return
        const same = lang === 'en' && SAME.includes(e.id)
        if (!same && buildCorpus(page, lang).build([i], 'any').unresolved.length) {
          expect(valueFragment(page, i, { min: 10 }, lang)).toBeNull()
          stuck.push(e.id)
          return
        }
        const l = entryLines(e, lang)
        for (const v of CONDS) {
          for (const compact of [false, true]) {
            const f = valueFragment(page, i, v, lang, compact)!
            expect(f, e.id).toBeTruthy()
            expect(f, e.id).not.toMatch(/^ | $| \*$/)
            const re = new RegExp(f, 'i')
            for (const line of [...l.texts, ...l.alts]) {
              if (!line.includes('#')) {
                // 不印數字(或印 1)的寫法 = 值 1
                expect(re.test(line), `${f} ⇔ ${line}`).toBe(ok(v, 1))
                continue
              }
              for (const n of VALUES) {
                for (const s of shown(line, n)) { checked++; if (re.test(s) !== ok(v, n)) throw new Error(`${e.id} ${JSON.stringify(v)} ${f} ⇔ ${s}`) }
              }
            }
          }
        }
        const any = new RegExp(valueFragment(page, i, { min: 2 }, lang)!, 'i')
        for (const s of [...others.filter(o => o.i !== i && !(same && SAME.includes(page.entries[o.i].id))).flatMap(o => o.lines), ...ambient]) {
          for (const n of ['1', '10', '50(30-90)']) {
            const t = s.replace(/#/g, n)
            if (any.test(t)) throw new Error(`${e.id} ${any.source} 誤中 ${t}`)
          }
        }
      })
      // 原本就無法單獨指定的(兩句幾乎同字)
      expect(stuck).toEqual(lang === 'zh' ? [] : ['TowerMapBossRarity'])
      expect(checked).toBeGreaterThan(50000)
    })
  }

  it('兩種語言有沒有數值可以填一致', () => {
    page.entries.forEach((e, i) => expect(entryHasValue(page, i, 'zh'), e.id).toBe(entryHasValue(page, i, 'en')))
  })

  it('空值、≥ 1 = 不限;上下限顛倒 = 不成立', () => {
    const i = at('TowerPackSizeIncrease1')
    for (const v of [undefined, {}, { min: 1 }, { min: 0 }]) expect(valueActive(page, i, v, 'zh')).toBe(false)
    expect(valueFragment(page, i, { min: 9, max: 3 }, 'zh')).toBeNull()
  })
})

const doc = (f: string) => readFileSync(join(__dirname, '../../poe2/test', f), 'utf8')

describe('實機剪貼簿碑牌', () => {
  // [檔案, 詞綴, 實際值]
  const CASES: Array<[string, string, number]> = [
    ['docs/issue-132.cmn-Hant.txt', 'TowerMonsterRarityIncrease1', 15],
    ['docs/issue-132.cmn-Hant.txt', 'TowerExpeditionLogbookIncrease', 24],
    ['docs/issue-151.cmn-Hant.txt', 'TowerPackSizeIncrease1', 7],
    ['docs/issue-178.cmn-Hant.txt', 'TowerMapDroppedMapsIncrease', 32],
    ['docs/issue-191.cmn-Hant.txt', 'TowerRitualTributeIncrease', 24],
    ['docs/issue-196.cmn-Hant.txt', 'TowerRitualOmenChance', 48],
    ['docs/issue-215.cmn-Hant.txt', 'TowerDroppedItemRarityIncrease1', 9],
    ['docs/issue-216.cmn-Hant.txt', 'TowerRareChestCount1', 3],
    ['docs/issue-216.cmn-Hant.txt', 'TowerDeliriumBossChance', 19],
    ['docs/issue-225.cmn-Hant.txt', 'TowerRitualRerollCostIncrease', 25],
    ['docs/issue-225.cmn-Hant.txt', 'TowerRitualDeferCostIncrease', 24],
    ['docs/issue-231.cmn-Hant.txt', 'TowerAbyssDepthsChance', 15],
    ['docs/issue-267.cmn-Hant.txt', 'TowerIncursionTokenChance', 5]
  ]
  const run = (id: string, v: AlgoValue, mode: 'any' | 'all' | 'none', lang: RegexLang = 'zh') =>
    combine({ lang, mode, pages: [{ page, picks: [at(id)], values: { [id]: v } }] })

  for (const [file, id, n] of CASES) {
    it(`${id} = ${n}`, () => {
      const item = doc(file)
      for (const mode of ['any', 'all'] as const) {
        expect(lit(run(id, { min: n }, mode).query, item)).toBe(true)
        expect(lit(run(id, { min: n + 1 }, mode).query, item)).toBe(false)
        expect(lit(run(id, { max: n }, mode).query, item)).toBe(true)
        expect(lit(run(id, { max: n - 1 }, mode).query, item)).toBe(false)
      }
      expect(lit(run(id, { min: n }, 'none').query, item)).toBe(false)
      expect(lit(run(id, { min: n + 1 }, 'none').query, item)).toBe(true)
    })
  }

  it('英文', () => {
    const item = doc('Parser/fixtures/delirium-tablet-magic.en.txt')
    expect(lit(run('TowerDeliriumMonsterSplinterIncrease', { min: 26 }, 'any', 'en').query, item)).toBe(true)
    expect(lit(run('TowerDeliriumMonsterSplinterIncrease', { min: 27 }, 'any', 'en').query, item)).toBe(false)
  })
})

describe('與其他勾選合併', () => {
  const picks = ['TowerPackSizeIncrease1', 'TowerDroppedItemRarityIncrease1', 'TowerAbyssAdditionalChance'].map(at)
  const values = { TowerPackSizeIncrease1: { min: 6 } }

  it('沒填數值 = 與以前逐字相同', () => {
    const a = combine({ lang: 'zh', mode: 'any', pages: [{ page, picks }] })
    const b = combine({ lang: 'zh', mode: 'any', pages: [{ page, picks, values: { TowerPackSizeIncrease1: {} } }] })
    expect(b).toEqual(a)
  })

  it('三種模式的組法', () => {
    const f = '([6-9]|[1-9][0-9]{1,})(\\([^)]*\\))?%.*內的怪'
    const q = (mode: 'any' | 'all' | 'none') => {
      const r = combine({ lang: 'zh', mode, pages: [{ page, picks, values }] })
      expect(r.conflicts).toEqual([])
      expect(r.perPage[0]).toMatchObject({ picked: 3, unresolved: 0 })
      return r.query
    }
    const rest = buildCorpus(page, 'zh')
    const plain = [picks[1], picks[2]]
    expect(q('any')).toBe(`"${[...rest.build(plain, 'any').usedTokens, f].join('|')}" "碑牌"`)
    expect(q('all')).toBe(`${[...rest.build(plain, 'all').usedTokens, f].join(' ')} "碑牌"`)
    expect(q('none')).toBe(`"碑牌" "!${[...rest.build(plain, 'none').usedTokens, f].join('|')}"`)
  })

  it('整串超過 250 字才改短寫', () => {
    const many = page.entries.map((_, i) => i).filter(i => entryHasValue(page, i, 'zh')).slice(0, 6)
    const vals = Object.fromEntries(many.map(i => [page.entries[i].id, { min: 23 }]))
    const few = combine({ lang: 'zh', mode: 'any', pages: [{ page, picks: many.slice(0, 3), values: vals }] })
    const all = combine({ lang: 'zh', mode: 'any', pages: [{ page, picks: many, values: vals }] })
    expect(few.query).toContain('[0-9]{2,}')
    expect(all.query).not.toContain('{2,}')
    expect(all.length).toBeLessThanOrEqual(250)
  })
})

describe('書籤與分享碼', () => {
  const i = at('TowerPackSizeIncrease1')
  const j = at('TowerDroppedGoldIncrease1')
  const picks = { tablet_mods: [i, j], tablet_mods_cond: [0] }
  const values = { tablet_mods: { TowerPackSizeIncrease1: { min: 6 }, item_rarity_class: { choice: 'r' } } }
  const want = combine({ lang: 'zh', mode: 'any', pages: combineSels(pages, picks, values, 'tablet_mods') }).query

  it('書籤還原出同一條;沒填的清成空值,不沿用畫面上的數字', () => {
    const body = bookmarkBodyOf(pages, page, picks, values, { game: 'poe2', mode: 'any', lang: 'zh' })!
    expect(bookmarkQuery(pages, { name: 'x', ...body })!.query).toBe(want)
    const a = bookmarkApplyOf(pages, { name: 'x', ...body })!
    expect(a.values.tablet_mods).toMatchObject({ TowerPackSizeIncrease1: { min: 6 }, TowerDroppedGoldIncrease1: {}, item_rarity_class: { choice: 'r' } })
  })

  it('分享碼還原出同一條', async () => {
    const s = shareStateOf('poe2', pages, picks, values, { mode: 'any', custom: [], excludes: [] })
    const { state, warnings } = await decodeShare(await encodeShare(s))
    expect(warnings).toEqual([])
    const r = resolveState(state, pages)
    expect(r.missed).toBe(0)
    const back = resolvedValues(r.values)
    expect(back.tablet_mods).toMatchObject({ TowerPackSizeIncrease1: { min: 6 }, TowerDroppedGoldIncrease1: {} })
    expect(combine({ lang: 'zh', mode: 'any', pages: combineSels(pages, r.picks, back, 'tablet_mods') }).query).toBe(want)
  })
})
