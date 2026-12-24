/**
 * 通貨交易所買不到的物品不查「以物易物」(2026-12-24 使用者裁定)。
 * 實測華麗之胎贈:以物易物標 1 神聖石,即刻購買 1 混沌石 —— 前者幾乎都是 1 換 1,不是買得到的價格。
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { configureDataSource, init } from '@/assets/data'
import { nodeDataSource } from '@/assets/data/node-source'
import { parseClipboard, type ParsedItem } from '@/parser'
import { apiToSatisfySearch } from '@/web/price-check/trade/common'
import { createPresets, createTradeRequest } from '../src/index'
import type { Realm } from '@exile-appraiser/core/realm'
import { setupTests } from './vitest.setup'

const DATA = path.resolve(__dirname, '../../data/poe2')
const read = (f: string) => fs.readFileSync(path.join(DATA, f), 'utf8')
/** 物品文字依國際服掛單的欄位組成(沒有實機剪貼簿樣本) */
const wombgift = (name: string) => ['物品種類: 胎贈', '稀有度: 通貨', name, '--------', '物品等級: 70', '--------', '說明', ''].join('\r\n')
const parse = (text: string): ParsedItem => parseClipboard(text)._unsafeUnwrap()

function search (item: ParsedItem, realm: Realm, activateStockFilter = false) {
  const { presets, active } = createPresets(item, {
    league: 'Standard', realm, clientLanguage: 'cmn-Hant', searchStatRange: 10,
    currency: null, collapseListings: 'api', activateStockFilter, merchantOnly: false
  } as never)
  const p = presets.find(x => x.id === active)!
  return { api: apiToSatisfySearch(item, p.stats, p.filters), filters: p.filters, query: createTradeRequest(p, item).query }
}

beforeAll(async () => {
  setupTests({ language: 'cmn-Hant' })
  await init('cmn-Hant')
})
afterEach(() => { vi.restoreAllMocks() })

describe('有兌換代碼的物品要查哪一邊', () => {
  it.each([
    ['華麗之胎贈', 'Ornate Wombgift'], ['圖章之胎贈', 'Signet Wombgift'], ['捆扎之胎贈', 'Banded Wombgift'], ['奢華之胎贈', 'Lavish Wombgift'], ['啟示之胎贈', 'Revelatory Wombgift']
  ])('%s → 搜尋道具 › 即刻購買,兩區各送自己的名稱', (zh, ref) => {
    const item = parse(wombgift(zh))
    expect(item.info).toMatchObject({ refName: ref })
    for (const [realm, type] of [['intl', ref], ['tw', zh]] as const) {
      const { api, filters, query } = search(item, realm)
      expect(api).toBe('trade')
      expect(filters.stackSize).toBeUndefined() // 不能堆疊、也不查以物易物 → 沒有「庫存」條件
      expect(query).toEqual({
        status: { option: 'securable' }, type, stats: [{ type: 'and', filters: [] }],
        filters: {
          type_filters: { filters: { ilvl: { min: 70 } } }, // 等級影響價格(實測 70 級約 1 混沌石、82 級約 3–5 混沌石),以物易物分不出來
          misc_filters: { filters: { fractured_item: { option: 'false' } } },
          trade_filters: { filters: { collapse: { option: 'true' } } }
        }
      })
    }
  })

  it('整份資料:查以物易物的 = 有兌換代碼、而且通貨交易所買賣得到的', () => {
    const exchange = new Set(Object.keys(JSON.parse(read('exchange-ids.json')).ids))
    const rows = read('cmn-Hant/items.ndjson').split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l)).filter(r => r.tradeTag)
    const bulk = (info: ParsedItem['info']) => apiToSatisfySearch({ info } as ParsedItem, [], {} as never) === 'bulk'
    expect(rows.filter(r => bulk(r) !== exchange.has(r.refName)).map(r => r.refName)).toEqual([])
    expect(rows.filter(bulk).length).toBeGreaterThan(600)
    expect(new Set(rows.filter(r => !bulk(r)).map(r => r.refName)).size).toBeGreaterThan(0)
  })

  it('血禍碎片:剪貼簿稀有度是「中」(Normal)也不帶稀有度條件(交易站不算普通,帶了 0 筆)', () => {
    const { api, query } = search(parse(['物品種類: 巔峰鑰匙', '稀有度: 中', '第一血禍碎片', '--------', '說明', ''].join('\r\n')), 'intl')
    expect(api).toBe('trade')
    expect(query.type).toBe('Primary Calamity Fragment')
    expect((query.filters as any).type_filters?.filters.rarity?.option).not.toBe('normal')
  })

  it('可堆疊的(願力斷片):勾了「庫存」就送最低堆疊數量,沒勾不送', () => {
    const item = parse(['物品種類: 可堆疊通貨', '稀有度: 通貨', '願力斷片', '--------', '堆疊數量: 50/300', '--------', '說明', ''].join('\r\n'))
    const stack = (on: boolean) => (search(item, 'intl', on).query.filters as any).misc_filters?.filters.stack_size
    expect(search(item, 'intl').api).toBe('trade')
    expect(stack(true)).toEqual({ min: 50 })
    expect(stack(false)).toBeUndefined()
  })

  it('讀不到通貨交易所清單 → 照舊依兌換代碼查以物易物,並留下記錄', async () => {
    const real = nodeDataSource(DATA)
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      configureDataSource({ ...real, text: async (rel) => { if (rel === 'exchange-ids.json') throw new Error('no file'); return await real.text(rel) } })
      await init('cmn-Hant')
      expect(search(parse(wombgift('華麗之胎贈')), 'intl').api).toBe('bulk')
      expect(err.mock.calls.flat().join(' ')).toContain('通貨交易所物品清單載入失敗')
    } finally {
      configureDataSource(real)
      await init('cmn-Hant')
    }
    expect(search(parse(wombgift('華麗之胎贈')), 'intl').api).toBe('trade')
  })
})
