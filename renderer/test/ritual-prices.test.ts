/** PoE2 祭祀面板價格:價格對應、範圍、擺放、設定與字串 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseCxHour } from '@exile-appraiser/core/exchange'
import { HOST_CONFIG_IMMEDIATE_KEYS, _roundTripForTest } from '../src/web/Config'
import { REGION_PICKER_SPECS } from '../src/web/overlay/ocr-reveal'
import { layoutRitualBadges, ritualHidden, ritualList, ritualListPlace, ritualListRows, ritualPriceOf, ritualPrices, ritualSourceTag, ritualUnit, spreadRitualBadges } from '../src/web/overlay/ritual-view'
import { normRitualLabelSource, normRitualMin, normRitualUnitLang, ritualLabelLang } from '../src/web/overlay/ritual-config'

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
const lay = (over: Partial<Parameters<typeof layoutRitualBadges>[0]>) => layoutRitualBadges({
  rewards: [], hover: null, peek: false, client: { w: 2560, h: 1440 }, viewport: { w: 1280, h: 720 }, prices: prices(), source: 'exchange', thresholds: { low: 1, high: 50 }, ...over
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
    expect(b).toMatchObject({ status: 'ok', price: { source: 'ninja', value: '20', unit: 'ex', tier: 'mid', lowConfidence: false }, x: 135, y: 235, h: 35 })
  })
  it('分不出的候選:最低–最高同一種單位;有一個查不到 → 標「?」', () => {
    expect(lay({ rewards: [reward(['Omen A', 'Omen B'])] })[0]).toMatchObject({ price: { value: '0.1–2', unit: 'div', tier: 'high', lowConfidence: true } })
    expect(lay({ rewards: [reward(['Omen A', 'Nope'])] })[0]).toMatchObject({ price: { value: '20', unit: 'ex', lowConfidence: true } })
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
    expect(rows[0].lines).toEqual([{ name: '中Hiltless', status: 'ok', prices: [{ value: '8', unit: 'ex', tier: 'mid', lowConfidence: false, source: 'ninja' }], ninjaOnly: true }])
    // 交易所資料沒讀到 → 不能說其他物品只有 ninja 有
    expect(rows[1].lines.map(l => l.ninjaOnly)).toEqual([false, false, false])
    expect(rows[1].lines.map(l => [l.name, ...l.prices.map(p => `${p.value} ${p.unit}${p.lowConfidence ? ' ?' : ''}`)])).toEqual([['中Omen A', '20 ex'], ['中Omen B', '2 div ?'], ['Nope']])
    const many = list(Array.from({ length: 13 }, () => reward(['Omen A', 'Omen B'])))
    expect(many.map(r => r.no)).toEqual(Array.from({ length: 13 }, (_, i) => i + 1))
    expect(many[0]).toMatchObject({ more: 1, lines: [{ name: '中Omen A', prices: [{ value: '0.1–2', unit: 'div' }] }] })
  })
  it('價格來源:清單兩個都列(通貨交易所在前)、只有 poe.ninja 有的標出;標籤只顯示選的那一個,沒有才用另一個', () => {
    const rec = JSON.parse(readFileSync(path.join(ROOT, 'core/test/recordings/currency-exchange/poe2.json'), 'utf8'))
    const hour = parseCxHour(rec, 0, 'Conquerors of Wraeclast')!
    const s2 = { ...snap, prices: { ...snap.prices, 'currency|Greater Chaos Orb': e(10) } } as typeof snap
    const idsOf = (r: string) => r === 'Greater Chaos Orb' || r === 'Only Cx' ? ['Currency/CurrencyRerollRare2'] : undefined
    const both = ritualPrices({ snap: s2, cx: { hour, idsOf, pending: false } })
    expect(both.of('Greater Chaos Orb', false)).toMatchObject([{ source: 'exchange' }, { source: 'ninja', high: 10 }])
    expect([both.of('Only Cx', false), both.of('Omen A', false), both.of('Hiltless', true), both.of('Nope', false)].map(h => h.map(x => x.source))).toEqual([['exchange'], ['ninja'], ['ninja'], []])
    const rewards = [reward(['Greater Chaos Orb']), reward(['Only Cx']), reward(['Omen A']), reward(['Hiltless'], true), reward(['Nope'])]
    const rows = ritualList({ rewards, hover: null, prices: both, rows: 24, thresholds: { low: 1, high: 50 }, nameOf: r => r })
    expect(rows.map(r => r.lines[0].ninjaOnly)).toEqual([false, false, true, true, false])
    expect(rows[0].lines[0].prices.map(p => p.source)).toEqual(['exchange', 'ninja'])
    expect(new Set(rows[0].lines[0].prices.map(p => p.unit)).size).toBe(1)
    const src = (source: 'exchange' | 'ninja') => lay({ rewards, prices: both, source }).map(b => b.price?.source)
    expect(src('exchange')).toEqual(['exchange', 'exchange', 'ninja', 'ninja', undefined])
    expect(src('ninja')).toEqual(['ninja', 'exchange', 'ninja', 'ninja', undefined])
    // 沒有 poe.ninja 的匯率 → 用交易所的
    expect(ritualPrices({ snap: null, cx: { hour, idsOf, pending: false } }).of('Greater Chaos Orb', false)).toMatchObject([{ source: 'exchange', high: expect.closeTo(61818 / 21580, 6) }])
    expect([ritualPrices({ snap, cx: { ...noCx, pending: true } }).loading, prices().loading, prices(null).loading]).toEqual([true, false, true])
  })
  it('標籤不重疊:整面 1×1、寬標籤、大字、混合大小都不互蓋,且不離開自己的物品', () => {
    type B = Parameters<typeof spreadRitualBadges>[0][number]
    const check = (items: B[]) => {
      const { scale, dy } = spreadRitualBadges(items)
      const box = items.map((b, i) => ({ l: b.x - b.w * scale, r: b.x, t: b.y - dy[i] - b.h * scale, b: b.y - dy[i], top: b.y - b.itemH }))
      box.forEach((p, i) => {
        if (dy[i] > 0) expect(p.t).toBeGreaterThanOrEqual(p.top - 0.02)
        box.slice(i + 1).forEach(q => expect(p.l < q.r - 0.02 && p.r > q.l + 0.02 && p.t < q.b - 0.02 && p.b > q.t + 0.02, JSON.stringify([p, q])).toBe(false))
      })
      return { scale, dy }
    }
    const C = 52.65
    const full = (w: (i: number) => number, h: number) => Array.from({ length: 120 }, (_, i) => ({ x: (Math.floor(i / 10) + 1) * C, y: (i % 10 + 1) * C, itemH: C, w: w(i), h }))
    // 放得下 = 不動、不縮
    expect(check(full(() => 50, 16))).toEqual({ scale: 1, dy: Array(120).fill(0) })
    // 稍寬:左右交錯,不縮小
    const zig = check(full(() => 68, 16))
    expect([zig.scale, new Set(zig.dy).size]).toEqual([1, 2])
    expect(check(full(i => i % 3 ? 61 : 100, 16)).scale).toBe(1)
    // 大字:只好縮小
    expect(check(full(() => 130, 30)).scale).toBeLessThan(1)
    check([{ x: 2 * C, y: 5 * C, itemH: 4 * C, w: 60, h: 16 }, { x: 3 * C, y: 5 * C, itemH: C, w: 100, h: 16 }, { x: 4 * C, y: 5 * C, itemH: 3 * C, w: 100, h: 16 }])
    expect(spreadRitualBadges([])).toEqual({ scale: 1, dy: [] })
  })
  it('單位中 / 英、設定正規化、字大時一欄放得下的件數變少', () => {
    expect([ritualUnit('div', 'en'), ritualUnit('div', 'zh'), ritualUnit('div', 'zh', true), ritualUnit('ex', 'zh')]).toEqual(['div', '神聖', '神圣', '崇高'])
    expect([ritualSourceTag('exchange', 'zh'), ritualSourceTag('exchange', 'en'), ritualSourceTag('ninja', 'zh'), ritualSourceTag('ninja', 'en')]).toEqual(['通', 'CX', 'N', 'N'])
    expect([normRitualLabelSource(undefined), normRitualLabelSource('ninja'), normRitualUnitLang(1), normRitualUnitLang('zh'), normRitualUnitLang('en')]).toEqual(['exchange', 'ninja', 'auto', 'zh', 'en'])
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
  it('字串三語都有;App 掛載、設定頁有開關', () => {
    for (const l of ['cmn-Hant', 'cmn-Hans', 'en']) {
      const p = JSON.parse(readFileSync(path.join(ROOT, `renderer/src/i18n/${l}.json`), 'utf8')).ppz
      for (const k of ['section', 'hint', 'enabled', 'help', 'more', 'label_source', 'ninja_only', 'price_source_hint', 'unit_lang', 'unit_lang_auto', 'unit_lang_en', 'unit_lang_zh', 'region', 'region_unset', 'region_hint']) expect(p.ritual[k], `${l} ${k}`).toBeTruthy()
      expect(p.menu.tg_ritual).toBeTruthy()
      expect(p.ritual.picker.help && p.ritual.picker.sub).toBeTruthy()
    }
    expect(readFileSync(path.join(ROOT, 'renderer/src/web/App.vue'), 'utf8')).toContain('<ritual-prices v-if="isOverlay" />')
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
    expect(readFileSync(path.join(ROOT, 'main/src/main.ts'), 'utf8')).toContain('region: hostCfg?.ritualRegion ?? null')
  })
})

describe('最低顯示價值(2026-12-29 使用者要求)', () => {
  // Hiltless 4c = 8 ex;Omen A 10c = 20 ex;Omen B 200c = 400 ex = 2 div
  const rewards = [reward(['Hiltless'], true), reward(['Omen A']), reward(['Omen B']), reward(['Omen A', 'Omen B']), reward(['Nope'])]
  const hidden = (value: number, unit: 'ex' | 'div', p = prices()) => [...ritualHidden(rewards, p, 'exchange', { value, unit })]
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
  it('以標籤上顯示的那個來源為準', () => {
    const p = { ...prices(), of: () => [{ source: 'exchange' as const, low: 5, high: 5, lc: false }, { source: 'ninja' as const, low: 50, high: 50, lc: false }] }
    const one = [reward(['Omen A'])]
    expect([...ritualHidden(one, p, 'exchange', { value: 20, unit: 'ex' })]).toEqual([0])
    expect([...ritualHidden(one, p, 'ninja', { value: 20, unit: 'ex' })]).toEqual([])
  })
  it('標籤與清單一起過濾,編號不變', () => {
    const h = ritualHidden(rewards, prices(), 'exchange', { value: 20, unit: 'ex' })
    expect(lay({ rewards, hidden: h }).map(b => b.no)).toEqual([2, 3, 4])
    expect(ritualList({ rewards, hidden: h, hover: 1, prices: prices(), rows: 24, thresholds: { low: 1, high: 50 }, nameOf: r => r }).map(r => [r.no, r.hovered])).toEqual([[2, true], [3, false], [4, false]])
  })
  it('設定:預設 0 崇高、往返、壞值回預設', () => {
    expect(_roundTripForTest(null).config.ritualMin).toEqual({ value: 0, unit: 'ex' })
    const rt = _roundTripForTest(JSON.stringify({ ritualMin: { value: 1.5, unit: 'div' } }))
    expect(rt.config.ritualMin).toEqual({ value: 1.5, unit: 'div' })
    expect(JSON.parse(rt.serialized).ritualMin).toEqual({ value: 1.5, unit: 'div' })
    for (const bad of [null, 3, { value: -1, unit: 'x' }, { value: 'a' }, { value: '' }]) expect(normRitualMin(bad)).toEqual({ value: 0, unit: 'ex' })
    for (const l of ['cmn-Hant', 'cmn-Hans', 'en']) {
      const p = JSON.parse(readFileSync(path.join(ROOT, `renderer/src/i18n/${l}.json`), 'utf8')).ppz.ritual
      for (const k of ['min', 'min_hint', 'min_all', 'min_ex', 'min_div', 'min_note']) expect(p[k], `${l} ${k}`).toBeTruthy()
    }
  })
})
