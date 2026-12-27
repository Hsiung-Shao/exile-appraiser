// 傳奇詞綴骰到 0 時遊戲與交易站都沒有那一條(2026-12-27)→ 條件範圍包含 0 就改送「排除範圍外的」,兩代共用 core 判斷。
import { beforeAll, describe, expect, it } from 'vitest'
import { includesHiddenZero, outsideRange } from '@exile-appraiser/core/games/zero-roll'
import { init } from '@/assets/data'
import { parseClipboard } from '@/parser'
import { createPresets, createTradeRequest } from '../src/index'
import { setupTests } from './vitest.setup'

const RARITY = ['explicit.stat_3917489142', 'explicit.stat_2306002879']
beforeAll(async () => { setupTests(); await init('cmn-Hant') })

function query (line: string, searchStatRange: number) {
  const r = parseClipboard(`物品種類: 戒指\n稀有度: 傳奇\n賭神芬多\n黃金戒指\n--------\n物品等級: 82\n--------\n{ 傳奇詞綴 }\n${line}\n`)
  if (r.isErr()) throw new Error(r.error)
  const { presets, active } = createPresets(r.value, { league: 'S', realm: 'intl', clientLanguage: 'cmn-Hant', searchStatRange, currency: null, collapseListings: 'api', activateStockFilter: false, merchantOnly: false })
  const p = presets.find(x => x.id === active)!
  for (const s of p.stats) s.disabled = !s.tradeId.includes(RARITY[0])
  const { query: q } = createTradeRequest(p, r.value) as unknown as { query: { stats: Array<{ type: string, disabled?: boolean, filters: Array<{ id: string, disabled?: boolean, value?: object }> }> } }
  return q.stats.filter(g => !g.disabled).map(g => ({ type: g.type, filters: g.filters.filter(f => !f.disabled && RARITY.includes(f.id)).map(f => f.value) })).filter(g => g.filters.length)
}

describe('範圍包含 0', () => {
  it('+3(-40-40)、容差 10% → 排除低於 -5 的,骰到 0(沒有這條)的留得住', () => {
    expect(query('增加3(-40-40)%物品稀有度', 10)).toEqual([{ type: 'not', filters: [{ max: -5.01 }, { max: -5.01 }] }])
  })
  it('負值 -3、容差 0% → 至少 -3 也包含 0', () => {
    expect(query('減少3(-40-40)%物品稀有度', 0)).toEqual([{ type: 'not', filters: [{ max: -3.01 }, { max: -3.01 }] }])
  })
  it('不包含 0(+3、容差 0%;+30)→ 照舊要求有這條詞綴', () => {
    const one = (min: number) => [{ type: 'count', filters: [{ min }, { min }].map(v => expect.objectContaining(v)) }]
    expect(query('增加3(-40-40)%物品稀有度', 0)).toEqual(one(3))
    expect(query('增加30(-40-40)%物品稀有度', 0)).toEqual(one(30))
  })
})

describe('includesHiddenZero / outsideRange', () => {
  const s = (roll: object, more: object = {}) => ({ disabled: false, tag: 'explicit', roll: { bounds: { min: -40, max: 40 }, ...roll }, ...more })
  it('反例:沒勾、不是每件都有的詞綴、非傳奇(沒有 bounds)、骰不到 0、沒填數值 → 不改', () => {
    expect(includesHiddenZero(s({ min: -5 }))).toBe(true)
    expect(includesHiddenZero(s({ max: 5 }))).toBe(true)
    for (const x of [s({ min: -5 }, { disabled: true }), s({ min: -5 }, { tag: 'variant' }), s({ min: -5 }, { tag: 'corrupted' }), s({ min: -5, bounds: undefined }), s({ min: -12, bounds: { min: -20, max: -10 } }), s({}), s({ min: '' }), s({ min: 1 }), s({ max: -1 }), s({ min: -5 }, { option: { value: 1 } })]) {
      expect(includesHiddenZero(x), JSON.stringify(x)).toBe(false)
    }
  })
  it('兩端都有 → 兩條排除;小數沒有浮點誤差', () => {
    expect(outsideRange([{ id: 'a', value: { min: -0.3, max: 2 } }])).toEqual([{ id: 'a', value: { max: -0.31 }, disabled: false }, { id: 'a', value: { min: 2.01 }, disabled: false }])
  })
})
