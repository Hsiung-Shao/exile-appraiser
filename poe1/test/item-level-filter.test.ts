import * as fs from 'node:fs'
import * as path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { init, loadForLang } from '@/assets/data'
import { parseClipboard } from '@/parser'
import type { ParsedItem } from '@/parser/ParsedItem'
import { createPresets, createTradeRequest } from '../src/index'

// 使用者 2026-12-23 裁定(GitHub issue #177,兩代一致):物品等級條件直接用查價物品的等級;上游封頂 86
const TEXT = fs.readFileSync(path.resolve(__dirname, 'fixtures/quality/body-armour-q20-rare.txt'), 'utf8')

const OPTS = {
  league: 'Standard', realm: 'intl' as const, clientLanguage: 'cmn-Hant' as const, searchStatRange: 10,
  currency: null, collapseListings: 'api' as const, activateStockFilter: false, merchantOnly: false
}

function withLevel (level: number): ParsedItem {
  const text = TEXT.replace(/物品等級: \d+/, `物品等級: ${level}`)
  const r = parseClipboard(text)
  if (r.isErr()) throw new Error(`解析失敗:${r.error}`)
  expect(r.value.itemLevel).toBe(level)
  return r.value
}

describe('物品等級條件 = 物品的等級', () => {
  beforeAll(async () => {
    await init('cmn-Hant')
    await loadForLang('cmn-Hant')
  }, 180_000)

  // 失敗代表:又封頂了(87 以上顯示成 86),或勾選後送出的 ilvl.min 不是物品的等級
  it.each([100, 87, 86, 60])('L1 物品等級 %i', (level) => {
    const presets = createPresets(withLevel(level), OPTS).presets.filter(p => p.filters.itemLevel)
    expect(presets.length).toBeGreaterThan(0)
    for (const p of presets) {
      expect(p.filters.itemLevel!.value, p.id).toBe(level)
      p.filters.itemLevel!.disabled = false
      expect((createTradeRequest(p).query as any).filters.misc_filters.filters.ilvl, p.id).toEqual({ min: level })
    }
  })
})
