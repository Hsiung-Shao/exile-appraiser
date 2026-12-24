// 符文塑形徽章的價格來源(2026-12-20):通貨交易所上一小時成交均價 → 沒有才退回 poe.ninja。資料 = 真實錄製檔。
import * as fs from 'node:fs'
import * as path from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseCxHour } from '@exile-appraiser/core/exchange'
import type { PriceOfHit, PriceOfResult } from '../src/web/background/price-of'
import { cxPriceOf, cxRates, normRuneSource, runePriceOf } from '../src/web/overlay/rune-price'
import { layoutRunePrices, type MatchedRow } from '../src/web/overlay/runeshape-view'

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
  describe('設定改成先用 poe.ninja', () => {
    // 與交易所不同的匯率,才看得出有沒有換算
    const nj = { rates: { exalted: 0.1, divine: 20 }, failed: false }
    it('normRuneSource:只認 ninja,其他都是通貨交易所', () => {
      expect([undefined, null, '', 'x', 'exchange', 'ninja'].map(normRuneSource)).toEqual(['exchange', 'exchange', 'exchange', 'exchange', 'exchange', 'ninja'])
    })
    it('兩邊都有 → poe.ninja 原價(不換匯率)', () => {
      expect(runePriceOf('Greater Chaos Orb', cx(GREATER_CHAOS), ninja, nj)).toEqual({ ...ninja, source: 'ninja' })
    })
    it('poe.ninja 沒有 → 交易所,崇高石價不變、換到 poe.ninja 的匯率', () => {
      const own = cxPriceOf(hour, rates, 'Greater Chaos Orb', GREATER_CHAOS)!
      const f = runePriceOf('Greater Chaos Orb', cx(GREATER_CHAOS), none, nj) as PriceOfHit
      expect(f).toMatchObject({ source: 'exchange', exalted: own.exalted })
      expect(f.chaos / f.exalted!).toBeCloseTo(0.1, 9)
      expect(f.chaos / f.divine!).toBeCloseTo(20, 9)
      expect(runePriceOf('Greater Chaos Orb', cx(GREATER_CHAOS), none, { ...nj, rates: null })).toEqual(own)
    })
    it('價格表還在讀 → 等它;抓不到 → 改用交易所;兩邊都沒有 → 無價格', () => {
      const wait: PriceOfResult = { status: 'loading' }
      expect(runePriceOf('Greater Chaos Orb', cx(GREATER_CHAOS), wait, nj)).toEqual(wait)
      expect(runePriceOf('Greater Chaos Orb', cx(GREATER_CHAOS), wait, { rates: null, failed: true })).toMatchObject({ source: 'exchange' })
      expect(runePriceOf('Y', cx(undefined, { hour: null, rates: null, pending: true }), none, nj)).toEqual(wait)
      expect(runePriceOf('Y', cx([]), none, nj)).toEqual(none)
    })
  })
  it('徽章:poe.ninja 後援標記;任務符文「不可交易」且不查市集', () => {
    const row = (o: Partial<MatchedRow>): MatchedRow => ({ text: 'x', x: 0, y: 0, w: 1, h: 1, refName: 'Y', quantity: 1, match: 'exact', ...o })
    const b = layoutRunePrices([row({}), row({ refName: 'Greater Chaos Orb' }), row({ refName: "Uhtred's Boon", kind: 'recipe', unpriced: 'untradable' })],
      r => runePriceOf(r, cx(r === 'Y' ? [] : GREATER_CHAOS), ninja), { w: 1, h: 1 }, { w: 1, h: 1 }, { low: 1, high: 9 }, () => 'k')
    expect(b.map(x => [x.kind, x.source, x.noPrice, x.tradeKey])).toEqual([['price', 'ninja', undefined, undefined], ['price', 'exchange', undefined, undefined], ['no-price', undefined, 'untradable', undefined]])
  })
})
