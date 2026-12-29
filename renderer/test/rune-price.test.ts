// 符文塑形徽章的價格來源(2026-12-20):通貨交易所上一小時成交均價 → 沒有才退回 poe.ninja。資料 = 真實錄製檔。
import * as fs from 'node:fs'
import * as path from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseCxHour } from '@exile-appraiser/core/exchange'
import type { PriceOfHit, PriceOfResult } from '../src/web/background/price-of'
import { cxPriceOf, cxRates, normRunePriceShow, runeBothOf, runePriceOf } from '../src/web/overlay/rune-price'
import { layoutRunePrices, runeFitFontPx, type MatchedRow } from '../src/web/overlay/runeshape-view'

const REC = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../core/test/recordings/currency-exchange/poe2.json'), 'utf8'))
const load = (league: string) => parseCxHour(REC, 0, league)!
const hour = load('Conquerors of Wraeclast')
const rates = cxRates(hour)!
const GREATER_CHAOS = ['Currency/CurrencyRerollRare2']
const cx = (ids?: readonly string[], over = {}) => ({ hour, rates, ids, pending: false, ...over })
const none: PriceOfResult = { status: 'no-price' }
const ninja: PriceOfHit = { status: 'ok', key: 'k', chaos: 10, exalted: 100, divine: 0.5, lowConfidence: false }

describe('符文徽章價格來源', () => {
  it('匯率取自同一小時;冷門聯盟缺匯率 → null', () => {
    expect(rates.divine / rates.exalted).toBeCloseTo(4131736 / 14568, 6)
    // 混沌石匯率走對神聖石的市場(成交總值大得多)
    expect(rates.divine).toBeCloseTo(3331978 / 167460, 6)
    expect(cxRates(null)).toBeNull()
    expect(cxRates(load('沒有這個聯盟'))).toBeNull()
  })
  it('取成交總值最大的市場(這一筆是對混沌石:61818 混沌 > 1743 神聖 > 237583 崇高)', () => {
    expect(cxPriceOf(hour, rates, 'Greater Chaos Orb', GREATER_CHAOS)).toMatchObject({ source: 'exchange', chaos: expect.closeTo(61818 / 21580, 6), lowConfidence: false })
  })
  it('三種計價通貨照匯率:1 神聖石正好 1 神聖石', () => {
    expect(cxPriceOf(hour, rates, 'Divine Orb', ['Currency/CurrencyModValues'])!.divine).toBe(1)
    expect(cxPriceOf(hour, rates, 'Exalted Orb', ['Currency/CurrencyAddModToRare'])!.exalted).toBe(1)
  })
  it('成交不到 5 件 → 參考性低', () => {
    const few = { ...hour, markets: [...hour.markets, { pair: ['X', 'Currency/CurrencyAddModToRare'], volume: [2, 10], lowest: [1, 5], highest: [1, 5] }] } as typeof hour
    expect(cxPriceOf(few, rates, 'X', ['X'])).toMatchObject({ exalted: expect.closeTo(5, 6), lowConfidence: true })
  })
  it('交易所有成交就用它;沒有 → poe.ninja,崇高石價不變、神聖石 / 混沌石換到同一組匯率', () => {
    expect(runePriceOf('Greater Chaos Orb', cx(GREATER_CHAOS), ninja)).toMatchObject({ source: 'exchange' })
    const f = runePriceOf('Y', cx(['Y']), ninja) as PriceOfHit
    expect(f).toMatchObject({ source: 'ninja', exalted: 100 })
    expect(f.chaos / f.exalted!).toBeCloseTo(rates.exalted, 9)
    expect(f.chaos / f.divine!).toBeCloseTo(rates.divine, 9)
    expect(runePriceOf('Y', cx(undefined, { hour: null, rates: null }), ninja)).toEqual({ ...ninja, source: 'ninja' })
  })
  it('交易所還在讀 → 讀取中(不白排市集查詢);讀不到 → 無價格', () => {
    const wait = { hour: null, rates: null }
    expect(runePriceOf('Y', cx(undefined, { ...wait, pending: true }), none)).toEqual({ status: 'loading' })
    expect(runePriceOf('Y', cx(undefined, wait), none)).toEqual(none)
  })
  it('台服(沒有 poe.ninja):有成交用均價;沒有成交 / 讀不到 → 沒有來源(改查市集);還在讀 → 讀取中', () => {
    const tw: PriceOfResult = { status: 'no-source' }
    expect(runePriceOf('Greater Chaos Orb', cx(GREATER_CHAOS), tw)).toMatchObject({ status: 'ok', source: 'exchange' })
    expect(runePriceOf('Y', cx(['Y']), tw)).toEqual(tw)
    expect(runePriceOf('Y', cx(undefined, { hour: null, rates: null }), tw)).toEqual(tw)
    expect(runePriceOf('Y', cx(undefined, { hour: null, rates: null, pending: true }), tw)).toEqual({ status: 'loading' })
  })
  it('poe.ninja 抓不到、交易所也沒有成交 → 無價格(改查市集),不一直停在讀取中', () => {
    const wait: PriceOfResult = { status: 'loading' }
    expect(runePriceOf('Y', cx([]), wait)).toEqual(wait)
    for (const first of ['exchange', 'ninja'] as const) expect(runePriceOf('Y', cx([]), wait, { first, ninjaFailed: true })).toEqual(none)
  })
  describe('設定改成先用 poe.ninja', () => {
    // 與交易所不同的匯率,才看得出有沒有換算
    const nj = { first: 'ninja', ninjaRates: { exalted: 0.1, divine: 20 } } as const
    it('設定值:認不得的一律同時顯示', () => {
      expect([undefined, null, '', 'x', 'exchange', 'ninja'].map(normRunePriceShow)).toEqual(['both', 'both', 'both', 'both', 'exchange', 'ninja'])
    })
    it('兩邊都有 → poe.ninja 原價(不換匯率)', () => {
      expect(runePriceOf('Greater Chaos Orb', cx(GREATER_CHAOS), ninja, nj)).toEqual({ ...ninja, source: 'ninja' })
    })
    it('poe.ninja 沒有 → 交易所成交價,用 poe.ninja 的匯率換算', () => {
      const f = runePriceOf('Greater Chaos Orb', cx(GREATER_CHAOS), none, nj) as PriceOfHit
      expect(f).toMatchObject({ source: 'exchange', chaos: expect.closeTo(61818 / 21580, 6) })
      expect(f.chaos / f.exalted!).toBeCloseTo(0.1, 9)
      expect(f.chaos / f.divine!).toBeCloseTo(20, 9)
    })
    // 失敗代表:poe.ninja 只有「通貨」類抓失敗時,1 神聖石顯示成幾百崇高石,「換算成神聖石」也全部偏掉
    it('三種計價通貨退回交易所時照 poe.ninja 匯率:1 神聖石正好 1 神聖石', () => {
      expect(runePriceOf('Divine Orb', cx(['Currency/CurrencyModValues']), none, nj)).toMatchObject({ source: 'exchange', divine: 1, chaos: 20 })
      expect(runePriceOf('Exalted Orb', cx(['Currency/CurrencyAddModToRare']), none, nj)).toMatchObject({ exalted: 1, chaos: 0.1 })
    })
    it('價格表還在讀 → 先用交易所價(不等整輪);交易所也沒有才等', () => {
      const wait: PriceOfResult = { status: 'loading' }
      expect(runePriceOf('Greater Chaos Orb', cx(GREATER_CHAOS), wait, { first: 'ninja', ninjaRates: null })).toEqual(cxPriceOf(hour, rates, 'Greater Chaos Orb', GREATER_CHAOS))
      expect(runePriceOf('Y', cx([]), wait, { first: 'ninja', ninjaRates: null })).toEqual(wait)
      expect(runePriceOf('Y', cx(undefined, { hour: null, rates: null, pending: true }), none, nj)).toEqual(wait)
      expect(runePriceOf('Y', cx([]), none, nj)).toEqual(none)
    })
  })
  describe('兩個來源同時列(2026-12-29 使用者要求)', () => {
    const nj = { ninjaRates: { exalted: 0.1, divine: 20 } }
    const both = (ref: string, c = cx(GREATER_CHAOS), n: PriceOfResult = ninja, o: object = nj) => runeBothOf(ref, c, n, o) as PriceOfHit & { also?: PriceOfHit }
    it('交易所在前、poe.ninja 在後,同一組匯率', () => {
      const r = both('Greater Chaos Orb')
      expect(r).toMatchObject({ source: 'exchange', also: { source: 'ninja', chaos: 10, exalted: 100 } })
      expect(r.chaos / r.exalted!).toBeCloseTo(0.1, 9)
      // 沒有 poe.ninja 匯率 → 兩個都用交易所的
      const x = both('Greater Chaos Orb', undefined, ninja, { ninjaRates: null })
      expect(x.chaos / x.exalted!).toBeCloseTo(rates.exalted, 9)
      expect(x.also!.chaos / x.also!.exalted!).toBeCloseTo(rates.exalted, 9)
    })
    it('只有一邊有 → 只有那一邊;都沒有 → 無價格;交易所還在讀 → 先列 poe.ninja', () => {
      const n = both('Y', cx([])); const x = both('Greater Chaos Orb', undefined, none)
      expect([n.source, n.also, x.source, x.also]).toEqual(['ninja', undefined, 'exchange', undefined])
      expect(runeBothOf('Y', cx([]), none, nj)).toEqual(none)
      const wait = cx(undefined, { hour: null, rates: null, pending: true })
      expect(runeBothOf('Y', wait, ninja, nj)).toMatchObject({ source: 'ninja' })
      expect(runeBothOf('Y', wait, none, nj)).toEqual({ status: 'loading' })
    })
    it('徽章兩列用同一種單位(看較高的那個)、分段也看較高的;數量 > 1 各有單價', () => {
      const p = { status: 'ok', source: 'exchange', key: 'k', chaos: 18, exalted: 180, divine: 0.9, lowConfidence: true, also: { status: 'ok', source: 'ninja', key: 'k', chaos: 22, exalted: 220, divine: 1.1, lowConfidence: false } } as const
      const row: MatchedRow = { text: 'x', x: 0, y: 0, w: 1, h: 1, refName: 'Y', quantity: 1, match: 'exact' }
      const at = (quantity: number, high: number) => layoutRunePrices([{ ...row, quantity }], () => p, { w: 1, h: 1 }, { w: 1, h: 1 }, { low: 1, high })[0]
      expect(at(1, 200).lines).toEqual([
        { source: 'exchange', total: { value: '0.9', unit: 'div' }, lowConfidence: true },
        { source: 'ninja', total: { value: '1.1', unit: 'div' }, lowConfidence: false }
      ])
      expect([at(1, 200).tier, at(1, 230).tier]).toEqual(['high', 'mid'])
      expect(at(2, 1).lines.map(l => [l.total.value, l.each?.value])).toEqual([['1.8', '0.9'], ['2.2', '1.1']])
    })
    it('字級上限:兩列放得進最窄的獎勵條間距;只有一枚不限', () => {
      const fit = runeFitFontPx([{ top: 147 }, { top: 100 }, { top: 210 }])!
      expect(fit * 2.4 + 2).toBeLessThan(47)
      expect(fit).toBeGreaterThan(16)
      expect(runeFitFontPx([{ top: 5 }])).toBeUndefined()
    })
  })
  it('徽章:poe.ninja 後援標記;任務符文「不可交易」且不查市集', () => {
    const row = (o: Partial<MatchedRow>): MatchedRow => ({ text: 'x', x: 0, y: 0, w: 1, h: 1, refName: 'Y', quantity: 1, match: 'exact', ...o })
    const b = layoutRunePrices([row({}), row({ refName: 'Greater Chaos Orb' }), row({ refName: "Uhtred's Boon", kind: 'recipe', unpriced: 'untradable' })],
      r => runePriceOf(r, cx(r === 'Y' ? [] : GREATER_CHAOS), ninja), { w: 1, h: 1 }, { w: 1, h: 1 }, { low: 1, high: 9 }, () => 'k')
    expect(b.map(x => [x.kind, x.lines[0]?.source, x.noPrice, x.tradeKey])).toEqual([['price', 'ninja', undefined, undefined], ['price', 'exchange', undefined, undefined], ['no-price', undefined, 'untradable', undefined]])
  })
})
