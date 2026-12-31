// 「任 n 個」:輸出字串對物品的結果必須剛好等於「勾選的詞綴中了至少 n 個」。
import { describe, expect, it } from 'vitest'
import { AT_LEAST_MAX_TERMS, atLeastGroups, sanitizeNeed } from '../src/at-least'
import { decodeBookmarks, encodeBookmarks } from '../src/bookmarks-share'
import { combine } from '../src/combine'
import { charCount } from '../src/gen'
import { buildCorpus, entryLines, type RegexLang, type RegexPage } from '../src/data'
import { bookmarkBodyOf, combineSels, shareStateOf } from '../src/embed'
import { loadAllPagesFor } from '../src/node'
import type { AlgoValue } from '../src/pages'
import { sectionPageOf } from '../src/pages'
import { bookmarkQuery } from '../src/quick'
import { decodeShare, encodeShare } from '../src/share'
import { defaultRegexState, parseBookmark, parseRegexState, serializeRegexState } from '../src/state'

const poe2 = loadAllPagesFor('poe2')
const poe1 = loadAllPagesFor('poe1')
const tablet = poe2.find(p => p.id === 'tablet_mods')!
const waystone = poe2.find(p => p.id === 'waystone_mods')!
const map = poe1.find(p => p.id === 'map_mods')!

/** 遊戲搜尋列的簡化模型:引號 = 一個 term、空白 = 同時成立、`!` = 排除;不分大小寫、逐行 */
function lit (query: string, lines: string[]): boolean {
  const terms = [...query.matchAll(/"([^"]*)"|(\S+)/g)].map(m => m[1] ?? m[2])
  return terms.length > 0 && terms.every(t => {
    const no = t.startsWith('!')
    const re = new RegExp(no ? t.slice(1) : t, 'i')
    return lines.some(l => re.test(l)) !== no
  })
}
const subsets = <T>(a: T[]): T[][] => a.reduce<T[][]>((r, x) => [...r, ...r.map(s => [...s, x])], [[]])
const lineOf = (p: RegexPage, i: number, lang: RegexLang, n = 20) => entryLines(p.entries[i], lang).texts.map(t => t.replace(/#/g, String(n)))

describe('atLeastGroups', () => {
  it('每一種命中組合都等於「至少 n 個」', () => {
    for (let m = 1; m <= 7; m++) {
      const f = [...'abcdefg'].slice(0, m)
      for (let n = 1; n <= m; n++) {
        const g = atLeastGroups(f, n)!
        for (const s of subsets(f)) expect(g.every(t => t.some(x => s.includes(x)))).toBe(s.length >= n)
      }
    }
  })
  it('n 超過片段數 = 全部;組合太多 = null', () => {
    expect(atLeastGroups(['a', 'b'], 9)).toEqual([['a'], ['b']])
    expect(atLeastGroups([], 2)).toEqual([])
    const many = Array.from({ length: 40 }, (_, i) => `t${i}`)
    expect(atLeastGroups(many, 20)).toBeNull()
    expect(atLeastGroups(many, 2)).toHaveLength(40)
    expect(atLeastGroups(Array.from({ length: AT_LEAST_MAX_TERMS + 1 }, (_, i) => `t${i}`), 2)).toBeNull()
  })
  it('sanitizeNeed', () => {
    expect([undefined, NaN, 0, -3, 2.9, 999, '3'].map(sanitizeNeed)).toEqual([1, 1, 1, 1, 2, 50, 1])
  })
})

describe('combine:任 n 個', () => {
  for (const [p, name] of [[tablet, '碑牌'], [waystone, '換界石'], [map, 'PoE1 地圖']] as const) {
    for (const lang of ['zh', 'en'] as const) {
      it(`${name} ${lang}:5 個勾選的每種組合`, () => {
        const c = buildCorpus(p, lang)
        const ok = p.entries.map((_, i) => i).filter(i => !c.build([i], 'all').unresolved.length)
        for (const start of [0, 7, 15]) {
          const picks = Array.from({ length: 5 }, (_, k) => ok[(start + k * 5) % ok.length]).sort((a, b) => a - b)
          expect(new Set(picks).size).toBe(5)
          const other = ok.find(i => !picks.includes(i))!
          for (const need of [2, 3, 4, 5, 8]) {
            const r = combine({ lang, mode: 'any', need, pages: [{ page: p, picks }] })
            expect(r.conflicts).toEqual([])
            expect(r.length).toBe(charCount(r.query))
            for (const s of subsets(picks)) {
              const item = [...(p === tablet ? [lang === 'zh' ? '輻照碑牌' : 'Irradiated Tablet'] : []), ...lineOf(p, other, lang), ...s.flatMap(i => lineOf(p, i, lang))]
              expect(lit(r.query, item), `${r.query} ⇔ ${s.length}`).toBe(s.length >= Math.min(need, 5))
            }
            const cls = r.classTerm ? charCount(r.classTerm) + 1 : 0
            const quotes = r.query.split('"').length - 1 - (cls ? 2 : 0)
            expect(r.perPage[0].length).toBeCloseTo(r.length - cls - quotes + 1)
          }
        }
      })
    }
  }

  it('need = 1 / 其他模式不受影響', () => {
    const pages = [{ page: tablet, picks: [0, 3, 8, 12] }]
    for (const mode of ['any', 'all', 'none'] as const) {
      const base = combine({ lang: 'zh', mode, pages })
      expect(combine({ lang: 'zh', mode, need: 1, pages })).toEqual(base)
      if (mode !== 'any') expect(combine({ lang: 'zh', mode, need: 3, pages })).toEqual(base)
    }
  })

  it('帶數值的詞綴也算一個;數值不符不算', () => {
    const ids = ['TowerPackSizeIncrease1', 'TowerDroppedItemRarityIncrease1', 'TowerDroppedGoldIncrease1']
    const picks = ids.map(id => tablet.entries.findIndex(e => e.id === id))
    const r = combine({ lang: 'zh', mode: 'any', need: 2, pages: [{ page: tablet, picks, values: { [ids[0]]: { min: 6 } } }] })
    expect(r.conflicts).toEqual([])
    const item = (n: number) => ['輻照碑牌', ...lineOf(tablet, picks[0], 'zh', n), ...lineOf(tablet, picks[1], 'zh')]
    expect(lit(r.query, item(6))).toBe(true)
    expect(lit(r.query, item(5))).toBe(false)
    expect(lit(r.query, [...item(5), ...lineOf(tablet, picks[2], 'zh')])).toBe(true)
  })

  it('換界石:物品數量等條件與詞綴一起數', () => {
    const sec = sectionPageOf(poe2, 'waystone_mods')!
    const i = sec.entries.findIndex(e => (e as { followMode?: boolean }).followMode)
    const e = sec.entries[i] as unknown as { id: string, input: { def: AlgoValue }, fragment: (v: AlgoValue, l: RegexLang) => string }
    const r = combine({ lang: 'zh', mode: 'any', need: 2, pages: [{ page: waystone, picks: [2] }, { page: sec, picks: [i] }] })
    const mod = buildCorpus(waystone, 'zh').build([2], 'all').usedTokens[0]
    expect(r.query.replace(/"/g, '')).toBe(`${mod} ${e.fragment(e.input.def, 'zh')}`)
  })

  it('組合太多:不出字串,列 tooMany', () => {
    const r = combine({ lang: 'zh', mode: 'any', need: 10, pages: [{ page: waystone, picks: waystone.entries.slice(0, 30).map((_, i) => i) }] })
    expect(r.query).toBe('')
    expect(r.ok).toBe(false)
    expect(r.conflicts.some(c => c.kind === 'tooMany')).toBe(true)
  })
})

describe('存檔、書籤、分享碼', () => {
  const picks = { tablet_mods: [0, 3, 8] }
  const want = combine({ lang: 'zh', mode: 'any', need: 2, pages: combineSels(poe2, picks, {}, 'tablet_mods') }).query
  const body = (need: number, mode: 'any' | 'all' = 'any') => bookmarkBodyOf(poe2, tablet, picks, {}, { game: 'poe2', mode, need, lang: 'zh' })!

  it('書籤往返;n = 1 或其他模式不寫欄位', async () => {
    const b = { name: 'x', ...body(2) }
    expect(bookmarkQuery(poe2, parseBookmark(JSON.parse(JSON.stringify(b)))!)!.query).toBe(want)
    expect('need' in body(1)).toBe(false)
    expect('need' in body(3, 'all')).toBe(false)
    const s = { ...defaultRegexState(), need: 3, bookmarks: [b] }
    const back = parseRegexState(serializeRegexState(s)).state
    expect([back.need, back.bookmarks[0].need]).toEqual([3, 2])
    expect(serializeRegexState(defaultRegexState())).not.toContain('"need"')
    const pack = { kind: 'regex-bookmarks' as const, v: 1 as const, folders: { poe1: [], poe2: [] }, bookmarks: [b] }
    expect((await decodeBookmarks(await encodeBookmarks(pack))).pack.bookmarks[0].need).toBe(2)
  })

  it('分享碼往返', async () => {
    const s = shareStateOf('poe2', poe2, picks, {}, { mode: 'any', need: 2, custom: [], excludes: [] })
    const d = await decodeShare(await encodeShare(s))
    expect(d.warnings).toEqual([])
    expect(d.state.need).toBe(2)
    expect('need' in shareStateOf('poe2', poe2, picks, {}, { mode: 'any', need: 1, custom: [], excludes: [] })).toBe(false)
  })
})
