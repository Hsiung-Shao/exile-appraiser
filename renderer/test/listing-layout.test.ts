// 查價面板 B 改版 P4(2026-10-14):掛單「方塊 / 長條」設定(Q12)與兩代接線守門。
import * as fs from 'node:fs'
import * as path from 'node:path'
import { describe, expect, it } from 'vitest'
import { _roundTripForTest, defaultPriceCheck } from '../src/web/Config'
import { normListingLayout } from '../src/web/price-panel/listing-layout'

const ROOT = path.resolve(__dirname, '../..')
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8')

describe('normListingLayout', () => {
  it('缺值或壞值回預設(方塊)', () => {
    for (const v of [undefined, null, 'grid', 3, [], {}]) expect(normListingLayout(v)).toEqual({ item: 'grid' })
  })
  it('舊設定檔的通貨欄(以物易物的掛單列表,2026-12-24 拿掉)忽略', () => {
    expect(normListingLayout({ item: 'list', bulk: 'grid' })).toEqual({ item: 'list' })
    expect(normListingLayout({ item: 7, bulk: 'grid' })).toEqual({ item: 'grid' })
  })
})

describe('設定檔往返', () => {
  it('全新與舊設定檔沒有這欄時用預設並寫進檔', () => {
    expect(defaultPriceCheck().listingLayout).toEqual({ item: 'grid' })
    for (const raw of [null, '{"game":"poe1"}', '{"priceCheck":{"showSeller":"ign"}}']) {
      const { config, serialized } = _roundTripForTest(raw)
      expect(config.priceCheck.listingLayout).toEqual({ item: 'grid' })
      expect(JSON.parse(serialized).priceCheck.listingLayout).toEqual({ item: 'grid' })
    }
  })
  it('改過的值往返後相同', () => {
    const { config, serialized } = _roundTripForTest('{"priceCheck":{"listingLayout":{"item":"list","bulk":"grid"}}}')
    expect(config.priceCheck.listingLayout).toEqual({ item: 'list' })
    expect(JSON.parse(serialized).priceCheck.listingLayout).toEqual({ item: 'list' })
  })
  it('壞值回預設', () => {
    expect(_roundTripForTest('{"priceCheck":{"listingLayout":"list"}}').config.priceCheck.listingLayout).toEqual({ item: 'grid' })
  })
  it('預設值物件不共用(改一份不影響下一份)', () => {
    const a = defaultPriceCheck(); a.listingLayout.item = 'list'
    expect(defaultPriceCheck().listingLayout.item).toBe('grid')
  })
})

const FILES = {
  poe1Listing: 'poe1/src/web/price-check/trade/TradeListing.vue',
  poe2Listing: 'poe2/src/web/price-check/trade/TradeListing.vue',
  poe2Item: 'poe2/src/web/price-check/trade/TradeItem.vue'
}

describe('兩代接線', () => {
  it('兩代掛單元件都有方塊 / 長條切換、讀設定、保留回報掛點', () => {
    for (const [k, f] of Object.entries(FILES)) {
      if (k === 'poe2Item') continue
      const src = read(f)
      expect(src, f).toContain('<listing-layout-toggle')
      expect(src, f).toContain('useListingLayout()')
      expect(src, f).toContain('mode="trade"')
    }
  })
  it('改到的移植檔檔頭標註 B 改版', () => {
    for (const f of Object.values(FILES)) expect(read(f), f).toContain('2026-10-14 B 改版:呈現層已重寫')
  })
  it('PoE2 每筆掛單在 TradeItem:長條仍是表格列、方塊是卡片,兩者都當浮窗目標', () => {
    const src = read(FILES.poe2Item)
    expect(src).toMatch(/<tr\s+v-if="layout !== 'grid'"\s+ref="target"/)
    expect(src).toMatch(/<div\s+v-else\s+ref="target"/)
  })
  it('字串兩語都有', () => {
    for (const lang of ['cmn-Hant', 'en']) {
      const l = JSON.parse(read(`renderer/src/i18n/${lang}.json`)).ppz.listing
      for (const k of ['title', 'lowest', 'layout_group', 'layout_grid', 'layout_list', 'stock']) {
        expect(l?.[k], `${lang} ppz.listing.${k}`).toBeTruthy()
      }
    }
  })
})
