// P1 通貨圖示兩代分開:PoE2 用自己的圖(來源 items.ndjson icon),不再借 PoE1 的圖。
import { describe, expect, it, vi } from 'vitest'
import { currencyIcon } from '../src/web/price-panel/currency-icon'

describe('currencyIcon', () => {
  it('Q1 兩代回傳不同路徑,PoE2 在 /images/poe2/ 底下', () => {
    for (const k of ['exa', 'divine', 'chaos', 'annul', 'wisdom'] as const) {
      expect(currencyIcon('poe1', k)).toBe(`/images/${k}.png`)
      expect(currencyIcon('poe2', k)).toBe(`/images/poe2/${k}.png`)
    }
  })
  it('瀏覽器設定頁(網址帶 token)用相對路徑,否則根目錄 404', () => {
    vi.stubGlobal('location', { pathname: '/t/abc/' })
    expect(currencyIcon('poe1', 'chaos')).toBe('./images/chaos.png')
    vi.unstubAllGlobals()
  })
})
