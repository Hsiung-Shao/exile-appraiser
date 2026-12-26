// P2(查價面板 B 改版):價格區 PriceHero 的純邏輯 —— 一般物品摘要(建議售價 / 最低 / 中位 / 符合)與通貨兌換比
import { describe, expect, it } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { compareRows, compareStack, fmtAmount, marketTrend, unitIconFor } from '../src/web/price-panel/price-hero'


describe('數字與筆數格式', () => {
  it('金額:< 1 取兩位有效、< 10 一位小數、其餘取整加千分位', () => {
    expect(fmtAmount(0.04321)).toBe('0.043')
    expect(fmtAmount(2.5)).toBe('2.5')
    expect(fmtAmount(3)).toBe('3')
    expect(fmtAmount(12.6)).toBe('13')
    expect(fmtAmount(1234.4)).toBe('1,234')
  })
})

describe('unitIconFor(單位 → 圖示,兩代分開)', () => {
  it('PoE1 走 /images/、PoE2 走 /images/poe2/', () => {
    expect(unitIconFor('poe1', 'chaos')).toBe('/images/chaos.png')
    expect(unitIconFor('poe1', 'div')).toBe('/images/divine.png')
    expect(unitIconFor('poe2', 'exalted')).toBe('/images/poe2/exa.png')
    expect(unitIconFor('poe2', 'divine')).toBe('/images/poe2/divine.png')
  })
  it('不認得的幣別回 undefined(只顯示文字)', () => {
    expect(unitIconFor('poe1', 'alch')).toBeUndefined()
  })
})

const cx = (unit: 'div' | 'exalted' | 'chaos', price: number, low = price, high = price, items = 1000) => ({ unit, price, low, high, items })

describe('compareRows(兩個來源並排)', () => {
  it('同一列兩邊同一個換算方向;反向時最低 / 最高跟著對調', () => {
    expect(compareRows('poe2', { div: 0.1, exalted: 15 }, [cx('div', 0.125, 0.1, 0.2), cx('exalted', 35.6, 32, 39, 4164)])).toEqual([
      { unit: 'div', inverse: true, ninja: '10', cx: { value: '8', range: '5 – 10', items: '1,000' } },
      { unit: 'exalted', inverse: false, ninja: '15', cx: { value: '35.6', range: '32 – 39', items: '4,164' } }
    ])
  })
  it('兩邊落在 1 的兩側:仍然同方向', () => {
    const [a] = compareRows('poe2', { div: 0.8 }, [cx('div', 1.5)])
    expect(a).toMatchObject({ inverse: false, ninja: '0.8', cx: { value: '1.5', range: '1.5' } })
    const [b] = compareRows('poe2', { div: 1.25 }, [cx('div', 0.5)])
    expect(b).toMatchObject({ inverse: true, ninja: '0.8', cx: { value: '2' } })
  })
  it('只有一邊有資料照樣列;PoE1 只有 poe.ninja 時不列崇高石', () => {
    expect(compareRows('poe2', undefined, [cx('chaos', 3)])).toEqual([{ unit: 'chaos', inverse: false, cx: { value: '3', range: '3', items: '1,000' } }])
    expect(compareRows('poe2', { exalted: 3 }, [])).toEqual([{ unit: 'exalted', inverse: false, ninja: '3' }])
    expect(compareRows('poe1', { div: 2, exalted: 9, chaos: 400 }, []).map(r => r.unit)).toEqual(['div', 'chaos'])
    expect(compareRows('poe1', { exalted: 9 }, [cx('exalted', 8)]).map(r => r.unit)).toEqual(['exalted'])
    expect(compareRows('poe2', undefined, [])).toEqual([])
  })
})

describe('compareStack(你的這一疊)', () => {
  it('兩邊用同一個單位;任一邊滿 1 神聖石就用神聖石', () => {
    expect(compareStack('poe2', 7, { div: 0.1, exalted: 15 }, [cx('div', 0.12), cx('exalted', 36)])).toEqual({ unit: 'exalted', ninja: '105', cx: '252' })
    expect(compareStack('poe2', 9, { div: 0.1, exalted: 15 }, [cx('div', 0.12), cx('exalted', 36)])).toEqual({ unit: 'div', ninja: '0.9', cx: '1.1' })
  })
  it('優先挑兩邊都有價格的單位;神聖石保留一位小數;都沒有 → null', () => {
    expect(compareStack('poe1', 25, { div: 0.5, chaos: 100 }, [cx('chaos', 90)])).toEqual({ unit: 'chaos', ninja: '2,500', cx: '2,250' })
    expect(compareStack('poe1', 25, { div: 0.5, chaos: 100 }, [])).toEqual({ unit: 'div', ninja: '12.5' })
    expect(compareStack('poe1', 25, undefined, [])).toBeNull()
  })
})

describe('marketTrend', () => {
  it('物品自己就是自動選的單位 → 改用有價格的單位', () => {
    const asked: string[] = []
    const trendIn = (u: string) => { asked.push(u); return { points: [], change: null, tone: 'const' as const, drawMin: 0, drawMax: 0 } }
    expect(marketTrend({ div: 0.1, exalted: 15 }, 'chaos', trendIn).trendUnit).toBe('div')
    expect(marketTrend({ div: 0.1, chaos: 15 }, 'chaos', trendIn).trendUnit).toBe('chaos')
    expect(asked).toEqual(['div', 'chaos'])
  })
})

describe('兩個來源份量相同(2026-12-26 使用者要求)', () => {
  it('樣式不替任何一邊另外寫規則;不留大字價格卡', () => {
    const read = (f: string) => fs.readFileSync(path.resolve(__dirname, '../src/web/price-panel', f), 'utf8')
    const css = read('price-panel.css')
    expect(css).not.toMatch(/data-source|ph-big|ph-hero/)
    expect([...read('CurrencyPrices.vue').matchAll(/<style[^>]*>/g)].map(m => m[0])).toEqual(['<style src="./price-panel.css">'])
    for (const f of ['PriceHero.vue', 'StackCard.vue', 'ExchangeCard.vue']) expect(fs.existsSync(path.resolve(__dirname, '../src/web/price-panel', f)), f).toBe(false)
  })
})

describe('fmtAmount 依單位保留小數', () => {
  it('神聖石 / 崇高石保留一位小數(12.5 div 不取整)', () => {
    expect(fmtAmount(12.5, 'div')).toBe('12.5')
    expect(fmtAmount(12, 'div')).toBe('12')
    expect(fmtAmount(0.5, 'div')).toBe('0.5')
    expect(fmtAmount(1234.56, 'exalted')).toBe('1,234.6')
  })
  it('chaos:小於 10 一位小數、10 以上取整', () => {
    expect(fmtAmount(7.46, 'chaos')).toBe('7.5')
    expect(fmtAmount(123.4, 'chaos')).toBe('123')
  })
})
