/**
 * 任何查價都不查「以物易物」(2026-12-24 使用者裁定),有兌換代碼的通貨也一律查「搜尋道具 › 即刻購買」。
 * 實測華麗之胎贈:以物易物標 1 神聖石,即刻購買 1 混沌石 —— 前者幾乎都是 1 換 1,不是買得到的價格。
 * 「原始碼不打 /exchange」的守門在 renderer/test/no-barter.test.ts。
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { init } from '@/assets/data'
import { parseClipboard, type ParsedItem } from '@/parser'
import { createPresets, createTradeRequest } from '../src/index'
import type { Realm } from '@exile-appraiser/core/realm'
import { setupTests } from './vitest.setup'

const DATA = path.resolve(__dirname, '../../data/poe2')
/** 物品文字依國際服掛單的欄位組成(沒有實機剪貼簿樣本) */
const wombgift = (name: string) => ['物品種類: 胎贈', '稀有度: 通貨', name, '--------', '物品等級: 70', '--------', '說明', ''].join('\r\n')
const parse = (text: string): ParsedItem => parseClipboard(text)._unsafeUnwrap()

function search (item: ParsedItem, realm: Realm, activateStockFilter = false) {
  const { presets, active } = createPresets(item, {
    league: 'Standard', realm, clientLanguage: 'cmn-Hant', searchStatRange: 10,
    currency: null, collapseListings: 'api', activateStockFilter, merchantOnly: false
  } as never)
  const p = presets.find(x => x.id === active)!
  return { filters: p.filters, query: createTradeRequest(p, item).query }
}

beforeAll(async () => {
  setupTests({ language: 'cmn-Hant' })
  await init('cmn-Hant')
})

describe('有兌換代碼的物品查搜尋道具 › 即刻購買', () => {
  it.each([
    ['華麗之胎贈', 'Ornate Wombgift'], ['圖章之胎贈', 'Signet Wombgift'], ['捆扎之胎贈', 'Banded Wombgift'], ['奢華之胎贈', 'Lavish Wombgift'], ['啟示之胎贈', 'Revelatory Wombgift']
  ])('%s:兩區各送自己的名稱', (zh, ref) => {
    const item = parse(wombgift(zh))
    expect(item.info).toMatchObject({ refName: ref })
    for (const [realm, type] of [['intl', ref], ['tw', zh]] as const) {
      const { filters, query } = search(item, realm)
      expect(filters.stackSize).toBeUndefined() // 不能堆疊 → 沒有「庫存」條件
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

  it('整份資料每一種(剪貼簿稀有度「通貨」與「中」都試):送得出自己的名稱、只查即刻購買、不帶「稀有度 = 普通」', () => {
    const rows = fs.readFileSync(path.join(DATA, 'cmn-Hant/items.ndjson'), 'utf8').split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l)).filter(r => r.tradeTag)
    const names = new Map<string, string>(rows.map(r => [r.name, r.refName]))
    expect(names.size).toBeGreaterThan(600)
    const bad: string[] = []
    for (const [name, ref] of names) {
      for (const rarity of ['通貨', '中']) {
        const { query } = search(parse(['物品種類: 可堆疊通貨', `稀有度: ${rarity}`, name, '--------', '堆疊數量: 3/10', '--------', '說明', ''].join('\r\n')), 'intl')
        // 交易站不把它們算成普通:帶了就 0 筆(實測遠古危機碎片 392 → 0)
        const normal = (query.filters as any).type_filters?.filters.rarity?.option === 'normal'
        if (query.type !== ref || query.status.option !== 'securable' || normal) bad.push(`${name}(${rarity}):${JSON.stringify(query)}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('可堆疊的(願力斷片):勾了「庫存」就送最低堆疊數量,沒勾不送', () => {
    const item = parse(['物品種類: 可堆疊通貨', '稀有度: 通貨', '願力斷片', '--------', '堆疊數量: 50/300', '--------', '說明', ''].join('\r\n'))
    const stack = (on: boolean) => (search(item, 'intl', on).query.filters as any).misc_filters?.filters.stack_size
    expect(stack(true)).toEqual({ min: 50 })
    expect(stack(false)).toBeUndefined()
  })
})
