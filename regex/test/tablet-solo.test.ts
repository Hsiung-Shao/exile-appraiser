// 「單條就亮」與碑牌種類條件(2026-12-31)。
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { soloGroups } from '../src/at-least'
import { TABLET_TYPES } from '../src/class-term'
import { combine } from '../src/combine'
import { buildCorpus, entryLines, type RegexLang } from '../src/data'
import { bookmarkApplyOf, bookmarkBodyOf, combineSels, resolvedValues, shareStateOf } from '../src/embed'
import { loadAllPagesFor } from '../src/node'
import { sectionPageOf, type AlgoValue } from '../src/pages'
import { bookmarkQuery } from '../src/quick'
import { decodeShare, encodeShare, resolveState } from '../src/share'
import { parseBookmark } from '../src/state'

const pages = loadAllPagesFor('poe2')
const tablet = pages.find(p => p.id === 'tablet_mods')!
const cond = sectionPageOf(pages, tablet)!
const at = (id: string): number => tablet.entries.findIndex(e => e.id === id)
const subsets = <T>(a: T[]): T[][] => a.reduce<T[][]>((r, x) => [...r, ...r.map(s => [...s, x])], [[]])
const LANGS = ['zh', 'en'] as const

/** 遊戲搜尋列的簡化模型:引號 = 一個 term、空白 = 同時成立;不分大小寫、逐行 */
function lit (query: string, lines: string[]): boolean {
  const terms = [...query.matchAll(/"([^"]*)"|(\S+)/g)].map(m => m[1] ?? m[2])
  return terms.length > 0 && terms.every(t => {
    const re = new RegExp(t, 'i')
    return lines.some(l => re.test(l))
  })
}
const nameOf = (type: string, lang: RegexLang): string => TABLET_TYPES.find(t => t.id === type)![lang]
const linesOf = (id: string, lang: RegexLang, n: number): string[] =>
  entryLines(tablet.entries[at(id)], lang).texts.map(t => t.replace(/#/g, String(n)))

describe('soloGroups', () => {
  it('每一種命中組合都等於「有任一個 solo,或其餘至少 n 個」', () => {
    for (let s = 0; s <= 2; s++) {
      for (let m = 0; m <= 5; m++) {
        if (!s && !m) continue
        const solo = ['x', 'y'].slice(0, s)
        const rest = [...'abcde'].slice(0, m)
        for (let n = 1; n <= Math.max(1, m); n++) {
          const g = soloGroups(rest, solo, n)!
          for (const hit of subsets([...solo, ...rest])) {
            const want = solo.some(x => hit.includes(x)) || (m > 0 && rest.filter(x => hit.includes(x)).length >= n)
            expect(g.every(t => t.some(x => hit.includes(x)))).toBe(want)
          }
        }
      }
    }
  })
})

describe('combine:單條就亮', () => {
  for (const lang of LANGS) {
    it(`${lang}:真的詞綴、有無數值,每種組合`, () => {
      const c = buildCorpus(tablet, lang)
      const ok = tablet.entries.map((_, i) => i).filter(i => !c.build([i], 'all').unresolved.length && entryLines(tablet.entries[i], lang).texts[0].includes('#'))
      for (const start of [0, 5, 11]) {
        const picks = Array.from({ length: 5 }, (_, k) => ok[(start + k * 7) % ok.length]).sort((a, b) => a - b)
        expect(new Set(picks).size).toBe(5)
        for (const soloN of [1, 2]) {
          for (const min of [undefined, 10]) {
            const solo = picks.slice(0, soloN)
            const values: Record<string, AlgoValue> = {}
            for (const i of solo) values[tablet.entries[i].id] = { solo: true, ...(min ? { min } : {}) }
            const r = combine({ lang, mode: 'any', need: 2, pages: [{ page: tablet, picks, values }] })
            expect(r.conflicts).toEqual([])
            for (const s of subsets(picks)) {
              const item = [nameOf('ritual', lang), ...s.flatMap(i => linesOf(tablet.entries[i].id, lang, 20))]
              expect(lit(r.query, item), `${r.query} ⇔ ${s}`).toBe(solo.some(i => s.includes(i)) || s.length >= 2)
            }
            const cls = `"${lang === 'zh' ? '碑牌' : 'tablet'}"`
            const quotes = r.query.split('"').length - 3
            expect(r.perPage[0].length).toBeCloseTo(r.length - cls.length - 1 - quotes + 1)
          }
        }
      }
    })
  }
  it('只在「至少中 n 個」(n ≥ 2)起作用;其他模式逐字不變', () => {
    const picks = [at('TowerPackSizeIncrease1'), at('TowerExperienceGainIncrease1')]
    const values = { TowerPackSizeIncrease1: { solo: true as const } }
    for (const [mode, need] of [['any', 1], ['all', 1], ['none', 1], ['all', 3]] as const) {
      const a = combine({ lang: 'zh', mode, need, pages: [{ page: tablet, picks, values }] })
      expect(a.query).toBe(combine({ lang: 'zh', mode, need, pages: [{ page: tablet, picks }] }).query)
    }
  })
  it('書籤、分享碼往返都帶著,清掉後不殘留', async () => {
    const id = 'TowerPackSizeIncrease1'
    const picks = { tablet_mods: [at(id), at('TowerExperienceGainIncrease1'), at('TowerDroppedGoldIncrease1')], [cond.id]: [1] }
    const values = { tablet_mods: { [id]: { solo: true as const }, tablet_type: { choice: 'breach' } } }
    const want = combine({ lang: 'zh', mode: 'any', need: 2, pages: combineSels(pages, picks, values, 'tablet_mods') }).query
    expect(want.endsWith(' 裂痕碑牌')).toBe(true)
    const body = bookmarkBodyOf(pages, tablet, picks, values, { game: 'poe2', mode: 'any', need: 2, lang: 'zh' })!
    const b = parseBookmark(JSON.parse(JSON.stringify({ name: 'x', ...body })))!
    expect(bookmarkQuery(pages, b)!.query).toBe(want)
    const s = (await decodeShare(await encodeShare(shareStateOf('poe2', pages, picks, values, { mode: 'any', need: 2, custom: [], excludes: [] })))).state
    const r = resolveState(s, pages)
    expect(combine({ lang: 'zh', mode: 'any', need: s.need, pages: combineSels(pages, r.picks, resolvedValues(r.values)) }).query).toBe(want)
    const plain = bookmarkBodyOf(pages, tablet, picks, {}, { game: 'poe2', mode: 'any', need: 2, lang: 'zh' })!
    expect(bookmarkApplyOf(pages, { name: 'y', ...plain })!.values.tablet_mods[id]).toEqual({})
  })
})

describe('碑牌種類', () => {
  it('八種名稱 = items.ndjson 的碑牌基底', () => {
    for (const [dir, lang] of [['cmn-Hant', 'zh'], ['en', 'en']] as const) {
      const names = readFileSync(join(__dirname, `../../data/poe2/${dir}/items.ndjson`), 'utf8').split(/\r?\n/).filter(Boolean)
        .map(l => JSON.parse(l) as { name: string, refName: string, namespace: string })
        .filter(x => x.namespace === 'ITEM' && / Tablet$/.test(x.refName))
      for (const t of TABLET_TYPES) expect(names.find(x => x.refName === t.en)?.name).toBe(t[lang])
    }
  })
  it('只亮選的那一種,且不再重複輸出「碑牌」', () => {
    for (const lang of LANGS) {
      for (const t of TABLET_TYPES) {
        const r = combine({ lang, mode: 'any', pages: combineSels(pages, { tablet_mods: [at('TowerPackSizeIncrease1')], [cond.id]: [1] }, { tablet_mods: { tablet_type: { choice: t.id } } }) })
        expect(r.conflicts).toEqual([])
        expect(r.classTerm).toBeNull()
        for (const o of TABLET_TYPES) expect(lit(r.query, [o[lang], ...linesOf('TowerPackSizeIncrease1', lang, 9)])).toBe(o.id === t.id)
      }
    }
  })
})

describe('八種碑牌的實際用法:逐一組合驗證條件', () => {
  /** 碑牌種類 → [單條就亮的, 其餘, 其餘至少幾個] */
  const X = 'TowerMapAdditionalModifier'
  const RULES: Record<string, [string[], string[], number]> = {
    irradiated: [[X], ['TowerMonsterEffectiveness1', 'TowerRarePackIncrease1'], 2],
    ritual: [[X, 'TowerRitualAdditionalReroll', 'TowerRitualOmenChance'], [], 1],
    expedition: [[X, 'TowerExpeditionChanceForVerisiumRemnant'], [], 1],
    delirium: [[X], ['TowerDeliriumMonsterSplinterIncrease', 'TowerDeliriumDoodadsIncrease', 'TowerDeliriumBossChance'], 2],
    breach: [[X], ['TowerBreachAdditionalRares', 'TowerBreachHivebloodQuantity', 'TowerBreachWombgiftQuantity', 'TowerMonsterEffectiveness1'], 2],
    abyss: [[X, 'TowerAbyssDepthsChance'], ['TowerMonsterEffectiveness1', 'TowerAbyssEffectivenessPerChasm', 'TowerAbyssRareMonsterIncrease', 'TowerAbyss4AdditionalChance'], 3],
    temple: [[X, 'TowerIncursionTokenChance'], [], 1],
    overseer: [[X, 'TowerAdditionalAzmeriWisp1', 'TowerMapBossAdditionalSpirit'], [], 1]
  }
  /** 有門檻的詞綴:達標 / 差一點 的數值 */
  const MIN: Record<string, number> = { TowerRitualOmenChance: 60, TowerBreachAdditionalRares: 2, TowerAdditionalAzmeriWisp1: 2, TowerMapBossAdditionalSpirit: 2 }
  /** 清單主寫法是「一名」的,數值要代進另一種寫法 */
  const mod = (id: string, lang: RegexLang, n: number): string => {
    const l = entryLines(tablet.entries[at(id)], lang)
    const all = [...l.texts, ...l.alts]
    return (n === 1 ? all.find(t => !t.includes('#')) ?? all[0] : all.find(t => t.includes('#')) ?? all[0]).replace(/#/g, String(n))
  }
  for (const [type, [solo, rest, need]] of Object.entries(RULES)) {
    it(type, () => {
      const picks = { tablet_mods: [...solo, ...rest].map(at), [cond.id]: [1] }
      const values: Record<string, AlgoValue> = { tablet_type: { choice: type } }
      for (const id of [...solo, ...rest]) values[id] = { ...(MIN[id] ? { min: MIN[id] } : {}), ...(rest.length && solo.includes(id) ? { solo: true as const } : {}) }
      for (const lang of LANGS) {
        const c = combine({ lang, mode: 'any', need, pages: combineSels(pages, picks, { tablet_mods: values }) })
        expect(c.conflicts).toEqual([])
        expect(c.length).toBeLessThanOrEqual(250)
        const val = (id: string): number => MIN[id] ?? 20
        for (const s of subsets([...solo, ...rest])) {
          const item = [nameOf(type, lang), ...s.map(id => mod(id, lang, val(id)))]
          const want = solo.some(id => s.includes(id)) || (rest.length > 0 && rest.filter(id => s.includes(id)).length >= need)
          expect(lit(c.query, item), `${lang} ${s} ${c.query}`).toBe(want)
        }
        // 差一點的門檻不亮;別種碑牌不亮;清單裡其他詞綴不亮
        for (const id of solo) if (MIN[id]) expect(lit(c.query, [nameOf(type, lang), mod(id, lang, MIN[id] - 1)]), `${lang} ${id}`).toBe(false)
        const other = type === 'ritual' ? 'breach' : 'ritual'
        expect(lit(c.query, [nameOf(other, lang), mod(X, lang, 1)])).toBe(false)
        for (const e of tablet.entries) {
          if (solo.includes(e.id) || rest.includes(e.id)) continue
          expect(lit(c.query, [nameOf(type, lang), mod(e.id, lang, 20)]), `${lang} ${e.id}`).toBe(false)
        }
      }
    })
  }
})
