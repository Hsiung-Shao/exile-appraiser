/** 任何查價都不查「以物易物」(2026-12-24 使用者裁定):PoE1 有兌換代碼的通貨也一律查「搜尋道具」,預設只看可直接購買。 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { beforeAll, expect, it } from 'vitest'
import { init } from '@/assets/data'
import { parseClipboard } from '@/parser'
import { createPresets, createTradeRequest } from '../src/index'

const ROWS = path.resolve(__dirname, '../../data/poe1/cmn-Hant/items.ndjson')
const search = (name: string, rarity: string, activateStockFilter = false) => {
  const item = parseClipboard(['物品種類: 可堆疊通貨', `稀有度: ${rarity}`, name, '--------', '堆疊數量: 3/20', '--------', '說明', ''].join('\r\n'))._unsafeUnwrap()
  const { presets, active } = createPresets(item, {
    league: 'Standard', realm: 'intl', clientLanguage: 'cmn-Hant', searchStatRange: 10,
    currency: null, collapseListings: 'api', activateStockFilter, merchantOnly: true
  })
  return createTradeRequest(presets.find(x => x.id === active)!).query as any
}
beforeAll(async () => { await init('cmn-Hant') })

it('神聖石:查名稱、只看可直接購買;勾了「庫存」才帶堆疊數量', () => {
  const q = search('神聖石', '通貨')
  expect([q.type, q.status.option]).toEqual(['Divine Orb', 'securable'])
  expect(q.filters.misc_filters?.filters.stack_size).toBeUndefined()
  expect(search('神聖石', '通貨', true).filters.misc_filters.filters.stack_size).toEqual({ min: 3 })
})

it('整份資料每一種有兌換代碼的物品都送得出自己的名稱、只看可直接購買、不帶稀有度條件', () => {
  const names = new Map<string, string>(fs.readFileSync(ROWS, 'utf8').split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l)).filter(r => r.tradeTag).map(r => [r.name, r.refName]))
  expect(names.size).toBeGreaterThan(500)
  const bad: string[] = []
  for (const [name, ref] of names) {
    for (const rarity of ['通貨', '普通']) {
      const q = search(name, rarity)
      const type = typeof q.type === 'object' ? q.type.option : q.type
      if (type !== ref || q.status.option !== 'securable' || q.filters.type_filters?.filters.rarity) bad.push(`${name}(${rarity}):${JSON.stringify(q)}`)
    }
  }
  expect(bad).toEqual([])
})
