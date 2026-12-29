// 符文塑形徽章的計價通貨(2026-12-19 使用者要求):設定正規化、換算、ninja 價與市集價一致、顏色不受影響。
import { describe, expect, it } from 'vitest'
import type { NinjaSnapshot } from '@exile-appraiser/core/ninja'
import { normRuneUnit, runeUnitOf, type FixedUnit } from '../src/web/overlay/rune-unit'
import { formatAmount, formatRuneTrade, layoutRunePrices, runeTradeTier, runeTradeToExalted, type MatchedRow } from '../src/web/overlay/runeshape-view'

// 1 崇高 = 0.5 混沌、1 神聖 = 100 混沌、1 富豪 = 0.1 混沌
const SNAP = { game: 'poe2', league: 'L', divineRate: 100, exaltedRate: 0.5, prices: { 'currency|Regal Orb': { c: 0.1, t: 'Currency' } } } as unknown as NinjaSnapshot
const lookup = (_ns: string, name: string) => name === 'Regal Orb' ? { name: '富豪石', icon: '' } : undefined
const unit = (k: string) => runeUnitOf(k, SNAP, lookup)
const row = (quantity = 1): MatchedRow => ({ text: 'x', x: 0, y: 0, w: 10, h: 10, refName: 'X', quantity, match: 'exact' })
const badge = (chaos: number, qty: number, fixed?: FixedUnit) => layoutRunePrices([row(qty)],
  () => ({ status: 'ok', key: 'k', chaos, exalted: chaos / 0.5, divine: chaos / 100, lowConfidence: false }), { w: 1, h: 1 }, { w: 1, h: 1 }, { low: 1, high: 100 }, undefined, fixed)[0]

describe('符文徽章計價通貨', () => {
  it('normRuneUnit:只收快照鍵,其他都是 auto', () => {
    expect([undefined, '', 'currency|', 'unique|X', 3].map(normRuneUnit)).toEqual(Array(5).fill('auto'))
    expect(normRuneUnit('currency|Chaos Orb')).toBe('currency|Chaos Orb')
  })
  it('runeUnitOf:自動 / 沒快照 / 沒有那種通貨的價格 → undefined(照自動)', () => {
    expect(unit('auto')).toBeUndefined()
    expect(runeUnitOf('currency|Chaos Orb', null, lookup)).toBeUndefined()
    // 台服沒有快照:有交易所均價就換算,名稱照客戶端語言
    expect(runeUnitOf('currency|Regal Orb', null, lookup, 0.2)).toEqual({ chaos: 0.2, unit: '富豪石' })
    expect(unit('currency|Nope')).toBeUndefined()
    expect(unit('currency|Divine Orb')).toEqual({ chaos: 100, unit: 'div' })
    expect(unit('currency|Regal Orb')).toEqual({ chaos: 0.1, unit: '富豪石' })
  })
  it('ninja 價:總價與單價都換成指定通貨;顏色分段不變', () => {
    expect(badge(30, 4)).toMatchObject({ lines: [{ total: { value: '1.2', unit: 'div' }, each: { value: '60', unit: 'ex' } }], tier: 'high' })
    expect(badge(30, 4, unit('currency|Chaos Orb'))).toMatchObject({ lines: [{ total: { value: '120', unit: 'c' }, each: { value: '30', unit: 'c' } }], tier: 'high' })
    expect(badge(30, 4, unit('currency|Regal Orb'))).toMatchObject({ lines: [{ total: { value: '1200', unit: '富豪石' } }], tier: 'high' })
    expect(badge(0.5, 1, unit('currency|Divine Orb'))).toMatchObject({ lines: [{ total: { value: '0.005', unit: 'div' } }] })
  })
  it('市集價:換算得了就用指定通貨;原幣(沒有匯率)照原幣', () => {
    const s = { unit: 'exalted', converted: true, count: 5, median: 80, min: 40, max: 400, few: false, skipped: 0 }
    const rates = { exalted: 0.5, divine: 100 }
    const c = formatRuneTrade(s, rates, unit('currency|Chaos Orb'))
    expect(c).toMatchObject({ headline: '40', unit: 'c', known: true, headlineEx: 80, min: { value: '20' }, max: { value: '200', unit: 'c' } })
    expect(formatRuneTrade(s, rates, unit('currency|Regal Orb'))).toMatchObject({ headline: '400', unit: '富豪石', known: false })
    expect(runeTradeTier(c, 1, { low: 1, high: 50 })).toBe('high')
    expect(formatRuneTrade({ ...s, converted: false, unit: 'divine' }, {}, unit('currency|Chaos Orb'))).toMatchObject({ headline: '80', unit: 'div' })
  })
  // 失敗代表:換成崇高石再換回來差 1e-16,「掛單 1 神聖」整小時都顯示成「掛單 512 崇高」
  it('標 1 神聖石的掛單,換算後仍顯示 1 神聖石', () => {
    const div = 158219 / 309
    const chaos = 980 / 22705 * div
    const rates = { exalted: 1 / chaos, divine: div / chaos }
    const ex = runeTradeToExalted(rates)(1, 'divine')!
    expect(ex * rates.exalted / rates.divine).toBeLessThan(1)
    expect(formatRuneTrade({ unit: 'exalted', converted: true, count: 1, min: ex, max: ex, few: true, skipped: 0 }, rates)).toMatchObject({ headline: '1', unit: 'div' })
  })
  it('很小的數量不顯示成 0', () => {
    expect([0.0046, 0.00032, 0.00001, 0].map(formatAmount)).toEqual(['0.005', '0.0003', '<0.0001', '0'])
  })
})
