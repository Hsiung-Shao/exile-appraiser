// 傳奇詞綴骰到 0 時交易站沒有那一條(2026-12-27)→ 條件範圍包含 0 就送「排除範圍外的」。判斷規則的反例在 poe2/test/zero-roll.test.ts(共用 core)。
import { beforeAll, expect, it } from 'vitest'
import { init } from '@/assets/data'
import { parseClipboard } from '@/parser'
import { createPresets, createTradeRequest } from '../src/index'

const ID = 'explicit.stat_3917489142'
beforeAll(async () => { await init('en') })

it.each([
  [3, 10, { type: 'not', value: { max: -5.01 } }],
  [3, 0, { type: 'and', value: { min: 3 } }],
  [30, 10, { type: 'and', value: { min: 22 } }]
])('賭神芬多 稀有度 %i(-40-40)、容差 %i%%', (roll, searchStatRange, want) => {
  const r = parseClipboard(`Item Class: Rings\nRarity: Unique\nVentor's Gamble\nGold Ring\n--------\nItem Level: 82\n--------\n{ Unique Modifier }\n${roll}(-40-40)% increased Rarity of Items found\n`)
  if (r.isErr()) throw new Error(r.error)
  const { presets, active } = createPresets(r.value, { league: 'S', realm: 'intl', clientLanguage: 'en', searchStatRange, currency: undefined, collapseListings: 'api', activateStockFilter: false, merchantOnly: false } as never)
  const p = presets.find(x => x.id === active)!
  for (const s of p.stats) (s as { disabled: boolean }).disabled = !(s as { tradeId: string[] }).tradeId.includes(ID)
  const groups = createTradeRequest(p).query.stats.flatMap(g => g.filters.filter(f => f.id === ID && !f.disabled).map(f => ({ type: g.type, value: JSON.parse(JSON.stringify(f.value)) })))
  expect(groups).toEqual([want])
})
