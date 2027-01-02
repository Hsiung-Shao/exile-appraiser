/** PoE2 祭祀面板價格:價格對應、範圍、擺放、設定與字串 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseCxHour } from '@exile-appraiser/core/exchange'
import { HOST_CONFIG_IMMEDIATE_KEYS, _roundTripForTest } from '../src/web/Config'
import { REGION_PICKER_SPECS } from '../src/web/overlay/ocr-reveal'
import { ritualHidden, ritualList, ritualListCover, ritualListPlace, ritualListRows, ritualPriceOf, ritualPrices, ritualSourceTag, ritualUnit } from '../src/web/overlay/ritual-view'
import { normRitualMin, normRitualUnitLang, ritualLabelLang } from '../src/web/overlay/ritual-config'

const ROOT = path.resolve(__dirname, '../..')
const e = (c: number, lc = false) => ({ c, lc, n: 9, t: 'x' })
const snap = {
  prices: {
    'unique|Hiltless|Ultra Greatsword': e(4),
    'unique|Hiltless|Runeforged Ultra Greatsword': e(900),
    'unique|Hiltless Two|Thing': e(77),
    'currency|Omen A': e(10),
    'currency|Omen B': e(200, true)
  },
  divineRate: 100,
  exaltedRate: 0.5
} as unknown as Parameters<typeof ritualPriceOf>[0]
const reward = (items: string[], unique = false, x = 200) => ({ x, y: 400, w: 70, h: 70, items, unique })
const noCx = { hour: null, idsOf: () => undefined, pending: false }
const prices = (s: typeof snap | null = snap) => ritualPrices({ snap: s, cx: noCx })
const listOf = (over: Partial<Parameters<typeof ritualList>[0]>) => ritualList({
  rewards: [], hover: null, prices: prices(), rows: 24, thresholds: { low: 1, high: 50 }, nameOf: r => r, ...over
})

describe('祭祀面板價格', () => {
  it('傳奇用一般底材的價格(符鍛不算)、名稱要完全相同;其他物品用通貨鍵', () => {
    expect(ritualPriceOf(snap, 'Hiltless', true)).toEqual({ low: 4, high: 4, lc: false })
    expect(ritualPriceOf(snap, 'Omen A', false)?.low).toBe(10)
    expect(ritualPriceOf(snap, 'Hiltless', false)).toBeNull()
    expect(ritualPriceOf(snap, 'Omen A', true)).toBeNull()
  })
  it('依最高價格由高到低;範圍看最高價、沒有價格的在最後、同價照面板順序;停格標出', () => {
    // Hiltless 8 ex、Omen A 20 ex、Omen B 400 ex
    const rows = listOf({ rewards: [reward(['Nope']), reward(['Hiltless'], true), reward(['Omen A']), reward(['Omen A', 'Omen B']), reward(['Omen B']), reward(['Omen A'])], hover: 2 })
    expect(rows.map(r => r.key)).toEqual([3, 4, 2, 5, 1, 0])
    expect(rows.map(r => r.hovered)).toEqual([false, false, true, false, false, false])
    expect(rows[5].lines[0].status).toBe('no-price')
    expect(listOf({ rewards: [reward(['Omen A']), reward(['Omen B'])], prices: prices(null) }).map(r => [r.key, r.lines[0].status])).toEqual([[0, 'loading'], [1, 'loading']])
  })
  it('兩個來源價格不同:用較高的那個排', () => {
    const table: Record<string, [number, number]> = { A: [10, 40], B: [30, 20], C: [5, 35] }
    const of = (r: string) => [{ source: 'exchange' as const, low: table[r][0], high: table[r][0], lc: false }, { source: 'ninja' as const, low: table[r][1], high: table[r][1], lc: false }]
    expect(listOf({ rewards: ['B', 'C', 'A'].map(r => reward([r])), prices: { ...prices(), of } }).map(r => r.lines[0].name)).toEqual(['A', 'C', 'B'])
  })
  it('分不出的候選各一行、貴的在前(只列得下幾種時不會漏掉最貴的);件數多時只列一種與範圍', () => {
    const nameOf = (r: string) => r === 'Nope' ? undefined : `中${r}`
    const [row] = listOf({ rewards: [reward(['Nope', 'X', 'Omen A', 'Omen B'])], nameOf })
    expect(row.more).toBe(1)
    expect(row.lines.map(l => [l.name, ...l.prices.map(p => `${p.value} ${p.unit}${p.lowConfidence ? ' ?' : ''}`)])).toEqual([['中Omen B', '2 div ?'], ['中Omen A', '20 ex'], ['Nope']])
    // 交易所資料沒讀到 → 不能說其他物品只有 ninja 有;傳奇一定是
    expect(row.lines.map(l => l.ninjaOnly)).toEqual([false, false, false])
    expect(listOf({ rewards: [reward(['Hiltless'], true)] })[0].lines).toEqual([{ name: 'Hiltless', status: 'ok', prices: [{ value: '8', unit: 'ex', tier: 'mid', lowConfidence: false, source: 'ninja' }], ninjaOnly: true }])
    const many = listOf({ rewards: Array.from({ length: 13 }, () => reward(['Omen A', 'Omen B'])), nameOf })
    expect(many).toHaveLength(13)
    expect(many[0]).toMatchObject({ more: 1, lines: [{ name: '中Omen B', prices: [{ value: '0.1–2', unit: 'div' }] }] })
  })
  it('價格來源:清單兩個都列(通貨交易所在前)、只有 poe.ninja 有的標出', () => {
    const rec = JSON.parse(readFileSync(path.join(ROOT, 'core/test/recordings/currency-exchange/poe2.json'), 'utf8'))
    const hour = parseCxHour(rec, 0, 'Conquerors of Wraeclast')!
    const s2 = { ...snap, prices: { ...snap.prices, 'currency|Greater Chaos Orb': e(10) } } as typeof snap
    const idsOf = (r: string) => r === 'Greater Chaos Orb' || r === 'Only Cx' ? ['Currency/CurrencyRerollRare2'] : undefined
    const both = ritualPrices({ snap: s2, cx: { hour, idsOf, pending: false } })
    expect(both.of('Greater Chaos Orb', false)).toMatchObject([{ source: 'exchange' }, { source: 'ninja', high: 10 }])
    expect([both.of('Only Cx', false), both.of('Omen A', false), both.of('Hiltless', true), both.of('Nope', false)].map(h => h.map(x => x.source))).toEqual([['exchange'], ['ninja'], ['ninja'], []])
    const rewards = [reward(['Greater Chaos Orb']), reward(['Only Cx']), reward(['Omen A']), reward(['Hiltless'], true), reward(['Nope'])]
    const rows = listOf({ rewards, prices: both }).sort((a, b) => a.key - b.key)
    expect(rows.map(r => r.lines[0].ninjaOnly)).toEqual([false, false, true, true, false])
    expect(rows[0].lines[0].prices.map(p => p.source)).toEqual(['exchange', 'ninja'])
    expect(new Set(rows[0].lines[0].prices.map(p => p.unit)).size).toBe(1)
    // 沒有 poe.ninja 的匯率 → 用交易所的
    expect(ritualPrices({ snap: null, cx: { hour, idsOf, pending: false } }).of('Greater Chaos Orb', false)).toMatchObject([{ source: 'exchange', high: expect.closeTo(61818 / 21580, 6) }])
    expect([ritualPrices({ snap, cx: { ...noCx, pending: true } }).loading, prices().loading, prices(null).loading]).toEqual([true, false, true])
  })
  it('單位中 / 英、設定正規化、字大時一欄放得下的件數變少', () => {
    expect([ritualUnit('div', 'en'), ritualUnit('div', 'zh'), ritualUnit('div', 'zh', true), ritualUnit('ex', 'zh')]).toEqual(['div', '神聖', '神圣', '崇高'])
    expect([ritualSourceTag('exchange', 'zh'), ritualSourceTag('exchange', 'en'), ritualSourceTag('ninja', 'zh'), ritualSourceTag('ninja', 'en')]).toEqual(['市', 'CX', 'N', 'N'])
    expect([normRitualUnitLang(1), normRitualUnitLang('zh'), normRitualUnitLang('en')]).toEqual(['auto', 'zh', 'en'])
    expect([ritualLabelLang('auto', 'cmn-Hant'), ritualLabelLang('auto', 'cmn-Hans'), ritualLabelLang('auto', 'en'), ritualLabelLang('en', 'cmn-Hant'), ritualLabelLang('zh', 'en')]).toEqual(['zh', 'zh', 'en', 'en', 'zh'])
    expect(ritualListRows(266, 1080, 13)).toBe(18)
    expect(ritualListRows(100, 2160, 13)).toBe(24)
    const big = ritualListRows(266, 1080, 30)
    expect(266 + 30 * 1.5 + big * (30 * 3 + 2)).toBeLessThanOrEqual(1080)
    expect(big).toBeGreaterThan(6)
  })
  it('清單位置:左邊夠寬放左邊、不壓到面板外框;太窄放右邊', () => {
    const client = { w: 2560, h: 1440 }; const viewport = { w: 1280, h: 720 }
    const l = ritualListPlace({ x: 756, y: 355, w: 840, h: 700 }, client, viewport)
    expect(l).toEqual({ right: 1280 - (378 - 31.5), top: 177.5, maxWidth: 378 - 31.5 - 8 })
    const r = ritualListPlace({ x: 300, y: 355, w: 840, h: 700 }, client, viewport)
    expect(r).toEqual({ left: 570 + 31.5, top: 177.5, maxWidth: 1280 - 601.5 - 8 })
  })
  it('清單蓋住面板幾成(0–1)', () => {
    const panel = { left: 100, top: 100, w: 200, h: 100 }
    expect(ritualListCover({ left: 0, top: 0, w: 100, h: 500 }, panel)).toBe(0)
    expect(ritualListCover({ left: 0, top: 0, w: 150, h: 500 }, panel)).toBe(0.25)
    expect(ritualListCover({ left: 0, top: 0, w: 900, h: 900 }, panel)).toBe(1)
  })
  it('重讀時要讀獎勵格上方的「貢禮」→ 清單蓋到那一條也算蓋到', () => {
    const vue = readFileSync(path.join(ROOT, 'renderer/src/web/overlay/RitualPrices.vue'), 'utf8')
    expect(vue).toMatch(/top: panel\.top - panel\.h \* HEADER/)
  })
  it('物品上沒有標籤;標籤來源的設定已移除,舊設定檔照常讀', () => {
    const vue = readFileSync(path.join(ROOT, 'renderer/src/web/overlay/RitualPrices.vue'), 'utf8')
    expect(vue).not.toMatch(/rt-badge|data-ritual="/)
    const rt = _roundTripForTest(JSON.stringify({ ritualLabelSource: 'ninja' }))
    expect(JSON.parse(rt.serialized)).not.toHaveProperty('ritualLabelSource')
  })
  it('清單位置:預設 null、往返、壞值回 null', () => {
    expect(_roundTripForTest(null).config.ritualListPos).toBeNull()
    const rt = _roundTripForTest(JSON.stringify({ ritualListPos: { x: 0.2, y: 0.4 } }))
    expect(rt.config.ritualListPos).toEqual({ x: 0.2, y: 0.4 })
    expect(JSON.parse(rt.serialized).ritualListPos).toEqual({ x: 0.2, y: 0.4 })
    expect(_roundTripForTest(JSON.stringify({ ritualListPos: 'x' })).config.ritualListPos).toBeNull()
  })
  it('字串三語都有;App 掛載、設定頁有開關', () => {
    for (const l of ['cmn-Hant', 'cmn-Hans', 'en']) {
      const p = JSON.parse(readFileSync(path.join(ROOT, `renderer/src/i18n/${l}.json`), 'utf8')).ppz
      for (const k of ['section', 'hint', 'enabled', 'help', 'more', 'ninja_only', 'list_pos', 'list_pos_hint', 'list_drag', 'unit_lang', 'unit_lang_auto', 'unit_lang_en', 'unit_lang_zh', 'region', 'region_unset', 'region_hint']) expect(p.ritual[k], `${l} ${k}`).toBeTruthy()
      expect(p.menu.tg_ritual && p.menu.ritual_list_hint).toBeTruthy()
      expect(p.ritual, l).not.toHaveProperty('label_source')
      expect(p.ritual.picker.help && p.ritual.picker.sub).toBeTruthy()
    }
    expect(readFileSync(path.join(ROOT, 'renderer/src/web/App.vue'), 'utf8')).toContain('<ritual-prices v-if="isOverlay" :interactive="floatMenuOpen" />')
    expect(readFileSync(path.join(ROOT, 'renderer/src/web/settings/tabs/Recognition.vue'), 'utf8')).toContain('<ritual-prices-section')
  })
})

describe('框選區域', () => {
  it('預設 null(自動找)、存讀往返、壞值回 null、送給 main;框選層寫 ritualRegion', () => {
    expect(_roundTripForTest(null).config.ritualRegion).toBeNull()
    const r = { x: 0.15, y: 0.24, w: 0.35, h: 0.5 }
    const rt = _roundTripForTest(JSON.stringify({ ritualRegion: r }))
    expect(rt.config.ritualRegion).toEqual(r)
    expect(JSON.parse(rt.serialized).ritualRegion).toEqual(r)
    expect(_roundTripForTest(JSON.stringify({ ritualRegion: { x: 2 } })).config.ritualRegion).toBeNull()
    expect(HOST_CONFIG_IMMEDIATE_KEYS).toContain('ritualRegion')
    expect(REGION_PICKER_SPECS.ritual).toMatchObject({ field: 'ritualRegion', afterConfirm: 'focus-game', showLastDetected: false })
    expect(readFileSync(path.join(ROOT, 'main/src/main.ts'), 'utf8')).toContain("region: fitRegion(hostCfg?.ritualRegion, gameBounds(), 'center')")
    // 框選當時的長寬比一起存(換長寬比時換算用);壞值丟掉、區域照用
    expect(_roundTripForTest(JSON.stringify({ ritualRegion: { ...r, a: 2.3889 } })).config.ritualRegion).toEqual({ ...r, a: 2.3889 })
    expect(_roundTripForTest(JSON.stringify({ ritualRegion: { ...r, a: 'x' } })).config.ritualRegion).toEqual(r)
  })
})

describe('最低顯示價值(2026-12-29 使用者要求)', () => {
  // Hiltless 4c = 8 ex;Omen A 10c = 20 ex;Omen B 200c = 400 ex = 2 div
  const rewards = [reward(['Hiltless'], true), reward(['Omen A']), reward(['Omen B']), reward(['Omen A', 'Omen B']), reward(['Nope'])]
  const hidden = (value: number, unit: 'ex' | 'div', p = prices()) => [...ritualHidden(rewards, p, { value, unit })]
  it('0 = 全部顯示;到門檻就顯示;崇高 / 神聖切換;範圍看最高價;沒有價格的不顯示', () => {
    expect(hidden(0, 'ex')).toEqual([])
    expect(hidden(20, 'ex')).toEqual([0, 4])
    expect(hidden(21, 'ex')).toEqual([0, 1, 4])
    expect(hidden(2, 'div')).toEqual([0, 1, 4])
    expect(hidden(2.5, 'div')).toEqual([0, 1, 2, 3, 4])
  })
  it('價格或匯率還沒讀到 → 不能判斷,照常顯示', () => {
    expect(hidden(20, 'ex', prices(null))).toEqual([])
    expect(hidden(20, 'div', prices({ ...snap, divineRate: undefined } as unknown as typeof snap))).toEqual([])
  })
  it('兩個來源任一個到門檻就顯示(看較高的那個)', () => {
    const p = { ...prices(), of: () => [{ source: 'exchange' as const, low: 5, high: 5, lc: false }, { source: 'ninja' as const, low: 50, high: 50, lc: false }] }
    expect([20, 100, 101].map(value => ritualHidden([reward(['Omen A'])], p, { value, unit: 'ex' }).size)).toEqual([0, 0, 1])
  })
  it('清單過濾後照樣排序', () => {
    expect(listOf({ rewards, min: { value: 20, unit: 'ex' }, hover: 1 }).map(r => [r.key, r.hovered])).toEqual([[2, false], [3, false], [1, true]])
  })
  it('同一件分不出的幾種各自看門檻:沒到的不列、算進「還有幾種」(2026-12-31 使用者回報:設 50 仍列出 5.3)', () => {
    const r = [reward(['Omen A', 'Omen B', 'Nope'])]
    const rows = listOf({ rewards: r, min: { value: 50, unit: 'ex' } })
    expect(rows.map(x => [x.lines.map(l => l.name), x.of, x.more])).toEqual([[['Omen B'], 3, 2]])
    expect(listOf({ rewards: r, min: { value: 50, unit: 'ex' }, rows: 1 })[0].lines[0].prices[0].value).not.toContain('–')
    expect(listOf({ rewards: r }).map(x => [x.lines.length, x.of, x.more])).toEqual([[3, 3, 0]])
  })
  it('其中一種的價格還在讀 → 仍列出,就不能同時算進「未達門檻」', () => {
    const r = [reward(['Omen A', 'Nope'])]; const min = { value: 50, unit: 'ex' as const }; const p = { ...prices(), loading: true }
    expect(listOf({ rewards: r, min, prices: p }).map(x => x.lines.map(l => l.name))).toEqual([['Nope']])
    expect(ritualHidden(r, p, min).size).toBe(0)
  })
  it('已延後的不列,也不算進「未達門檻」', () => {
    const r = [{ ...reward(['Omen B']), deferred: true }, { ...reward(['Omen A']), deferred: true }, reward(['Omen A'])]
    expect(listOf({ rewards: r }).map(x => x.key)).toEqual([2])
    expect([...ritualHidden(r, prices(), { value: 50, unit: 'ex' })]).toEqual([2])
  })
  it('設定:預設 0 崇高、往返、壞值回預設', () => {
    expect(_roundTripForTest(null).config.ritualMin).toEqual({ value: 0, unit: 'ex' })
    const rt = _roundTripForTest(JSON.stringify({ ritualMin: { value: 1.5, unit: 'div' } }))
    expect(rt.config.ritualMin).toEqual({ value: 1.5, unit: 'div' })
    expect(JSON.parse(rt.serialized).ritualMin).toEqual({ value: 1.5, unit: 'div' })
    for (const bad of [null, 3, { value: -1, unit: 'x' }, { value: 'a' }, { value: '' }]) expect(normRitualMin(bad)).toEqual({ value: 0, unit: 'ex' })
    for (const l of ['cmn-Hant', 'cmn-Hans', 'en']) {
      const p = JSON.parse(readFileSync(path.join(ROOT, `renderer/src/i18n/${l}.json`), 'utf8')).ppz.ritual
      for (const k of ['min', 'min_hint', 'min_all', 'min_ex', 'min_div', 'min_note', 'one_of', 'deferred_note']) expect(p[k], `${l} ${k}`).toBeTruthy()
    }
  })
})
