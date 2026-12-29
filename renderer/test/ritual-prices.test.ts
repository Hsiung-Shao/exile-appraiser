/** PoE2 祭祀面板價格:價格對應、範圍、擺放、設定與字串 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseCxHour } from '@exile-appraiser/core/exchange'
import { layoutRitualBadges, normRitualPriceShow, normRitualUnitLang, ritualList, ritualListPlace, ritualListRows, ritualPriceOf, ritualPrices, ritualSourceTag, ritualUnit } from '../src/web/overlay/ritual-view'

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
const prices = (s: typeof snap | null = snap) => ritualPrices({ snap: s, cx: noCx, show: 'both' })
const lay = (over: Partial<Parameters<typeof layoutRitualBadges>[0]>) => layoutRitualBadges({
  rewards: [], hover: null, peek: false, client: { w: 2560, h: 1440 }, viewport: { w: 1280, h: 720 }, prices: prices(), thresholds: { low: 1, high: 50 }, ...over
})

describe('祭祀面板價格', () => {
  it('傳奇用一般底材的價格(符鍛不算)、名稱要完全相同;其他物品用通貨鍵', () => {
    expect(ritualPriceOf(snap, 'Hiltless', true)).toEqual({ low: 4, high: 4, lc: false })
    expect(ritualPriceOf(snap, 'Omen A', false)?.low).toBe(10)
    expect(ritualPriceOf(snap, 'Hiltless', false)).toBeNull()
    expect(ritualPriceOf(snap, 'Omen A', true)).toBeNull()
  })
  it('單一物品:換單位、顏色、CSS 座標', () => {
    const [b] = lay({ rewards: [reward(['Omen A'])] })
    expect(b).toMatchObject({ status: 'ok', prices: [{ source: 'ninja', value: '20', unit: 'ex', lowConfidence: false }], tier: 'mid', x: 135, y: 235 })
  })
  it('分不出的候選:最低–最高同一種單位;有一個查不到 → 標「?」', () => {
    expect(lay({ rewards: [reward(['Omen A', 'Omen B'])] })[0]).toMatchObject({ prices: [{ value: '0.1–2', unit: 'div', lowConfidence: true }], tier: 'high' })
    expect(lay({ rewards: [reward(['Omen A', 'Nope'])] })[0]).toMatchObject({ prices: [{ value: '20', unit: 'ex', lowConfidence: true }] })
  })
  it('沒有價格 / 還沒載入 / 重讀中 / 游標停格', () => {
    expect(lay({ rewards: [reward(['Nope'])] })[0].status).toBe('no-price')
    expect(lay({ rewards: [reward(['Omen A'])], prices: prices(null) })[0].status).toBe('loading')
    expect(lay({ rewards: [reward(['Omen A'])], peek: true })).toEqual([])
    const two = lay({ rewards: [reward(['Omen A']), reward(['Omen B'], false, 300)], hover: 1 })
    expect(two.map(b => [b.key, b.no, b.refName, b.x])).toEqual([[1, 2, 'Omen B', 185]])
  })
  it('清單:編號與標籤相同、每種可能各一行、停格標出、件數多時只列一種', () => {
    const list = (rewards: ReturnType<typeof reward>[], hover: number | null = null) => ritualList({ rewards, hover, prices: prices(), rows: 24, thresholds: { low: 1, high: 50 }, nameOf: r => r === 'Nope' ? undefined : `中${r}` })
    const rows = list([reward(['Hiltless'], true), reward(['Omen A', 'Omen B', 'Nope', 'X'])], 1)
    expect(rows.map(r => [r.no, r.hovered, r.more])).toEqual([[1, false, 0], [2, true, 1]])
    expect(rows[0].lines).toEqual([{ name: '中Hiltless', status: 'ok', prices: [{ value: '8', unit: 'ex', tier: 'mid', lowConfidence: false, source: 'ninja' }] }])
    expect(rows[1].lines.map(l => [l.name, ...l.prices.map(p => `${p.value} ${p.unit}${p.lowConfidence ? ' ?' : ''}`)])).toEqual([['中Omen A', '20 ex'], ['中Omen B', '2 div ?'], ['Nope']])
    const many = list(Array.from({ length: 13 }, () => reward(['Omen A', 'Omen B'])))
    expect(many.map(r => r.no)).toEqual(Array.from({ length: 13 }, (_, i) => i + 1))
    expect(many[0]).toMatchObject({ more: 1, lines: [{ name: '中Omen A', prices: [{ value: '0.1–2', unit: 'div' }] }] })
  })
  it('價格來源:兩個都列(通貨交易所在前);只看一邊時沒有才用另一邊;傳奇一律 poe.ninja;兩邊匯率不同時崇高石價不變', () => {
    const rec = JSON.parse(readFileSync(path.join(ROOT, 'core/test/recordings/currency-exchange/poe2.json'), 'utf8'))
    const hour = parseCxHour(rec, 0, 'Conquerors of Wraeclast')!
    const s2 = { ...snap, prices: { ...snap.prices, 'currency|Greater Chaos Orb': e(10) } } as typeof snap
    const idsOf = (r: string) => r === 'Greater Chaos Orb' || r === 'Only Cx' ? ['Currency/CurrencyRerollRare2'] : undefined
    const p = (show: 'both' | 'exchange' | 'ninja', pending = false) => ritualPrices({ snap: s2, cx: { hour, idsOf, pending }, show })
    const ex = p('exchange'); const nj = p('ninja')
    expect(nj.of('Greater Chaos Orb', false)).toMatchObject([{ source: 'ninja', high: 10 }])
    expect(nj.of('Only Cx', false)).toMatchObject([{ source: 'exchange' }])
    expect(ex.of('Greater Chaos Orb', false)).toMatchObject([{ source: 'exchange', high: expect.closeTo(61818 / 21580, 6) }])
    expect(ex.of('Omen A', false)).toMatchObject([{ source: 'ninja' }])
    expect(ex.of('Hiltless', true)).toMatchObject([{ source: 'ninja' }])
    expect(ex.of('Omen A', false)[0].high / ex.rates.exalted!).toBeCloseTo(20, 9)
    expect(ex.of('Nope', false)).toEqual([])
    const both = p('both')
    expect(both.of('Greater Chaos Orb', false)).toMatchObject([{ source: 'exchange' }, { source: 'ninja', high: 10 }])
    expect([both.of('Only Cx', false), both.of('Omen A', false), both.of('Hiltless', true)].map(h => h.map(x => x.source))).toEqual([['exchange'], ['ninja'], ['ninja']])
    // 同一件的兩個來源用同一種單位;候選有一邊查不到 → 只有那一邊標「?」
    const [b] = lay({ rewards: [reward(['Greater Chaos Orb', 'Omen A'])], prices: both })
    expect(b.prices.map(x => [x.source, x.lowConfidence])).toEqual([['exchange', true], ['ninja', false]])
    expect(new Set(b.prices.map(x => x.unit)).size).toBe(1)
    // 交易所讀不到 → 全部 poe.ninja,數字不變
    expect(ritualPrices({ snap, cx: noCx, show: 'exchange' }).of('Omen A', false)).toEqual([{ low: 10, high: 10, lc: false, source: 'ninja' }])
    expect([ritualPrices({ snap, cx: { ...noCx, pending: true }, show: 'exchange' }).loading, prices().loading, prices(null).loading]).toEqual([true, false, true])
  })
  it('單位中 / 英、設定正規化、字大時一欄放得下的件數變少', () => {
    expect([ritualUnit('div', 'en'), ritualUnit('div', 'zh'), ritualUnit('div', 'zh', true), ritualUnit('ex', 'zh')]).toEqual(['div', '神聖', '神圣', '崇高'])
    expect([ritualSourceTag('exchange', 'zh'), ritualSourceTag('exchange', 'en'), ritualSourceTag('ninja', 'zh'), ritualSourceTag('ninja', 'en')]).toEqual(['通', 'CX', 'N', 'N'])
    expect([normRitualPriceShow(undefined), normRitualPriceShow('exchange'), normRitualUnitLang(1), normRitualUnitLang('zh')]).toEqual(['both', 'exchange', 'en', 'zh'])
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
  it('字串三語都有;App 掛載、設定頁有開關', () => {
    for (const l of ['cmn-Hant', 'cmn-Hans', 'en']) {
      const p = JSON.parse(readFileSync(path.join(ROOT, `renderer/src/i18n/${l}.json`), 'utf8')).ppz
      for (const k of ['section', 'hint', 'enabled', 'help', 'more', 'price_both', 'price_source_hint', 'unit_lang', 'unit_lang_en', 'unit_lang_zh']) expect(p.ritual[k], `${l} ${k}`).toBeTruthy()
      expect(p.menu.tg_ritual).toBeTruthy()
    }
    expect(readFileSync(path.join(ROOT, 'renderer/src/web/App.vue'), 'utf8')).toContain('<ritual-prices v-if="isOverlay" />')
    expect(readFileSync(path.join(ROOT, 'renderer/src/web/settings/tabs/Recognition.vue'), 'utf8')).toContain('<ritual-prices-section')
  })
})
