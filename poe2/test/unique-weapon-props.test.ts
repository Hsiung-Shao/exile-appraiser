/** 傳奇武器的 DPS / 攻速 / 暴擊可以篩(2026-12-29 使用者回報「二元性」:同名傳奇依底材基礎數值不同)。 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { init } from '@/assets/data'
import { parseClipboard } from '@/parser'
import { createPresets, createTradeRequest } from '../src/index'
import { setupTests } from './vitest.setup'

const opts = { league: 'X', realm: 'intl', clientLanguage: 'cmn-Hant', searchStatRange: 10, currency: null, collapseListings: 'api', activateStockFilter: false, merchantOnly: false } as any
const file = (n: number) => fs.readFileSync(path.resolve(__dirname, `docs/issue-${n}.cmn-Hant.txt`), 'utf8')
const presetOf = (text: string, o: object = {}) => {
  const item = parseClipboard(text)._unsafeUnwrap()
  const { presets, active } = createPresets(item, { ...opts, ...o })
  return { item, preset: presets.find(p => p.id === active)! as any }
}
const row = (p: any, id: string) => p.stats.find((s: any) => s.tradeId[0] === id)

describe('傳奇武器數值', () => {
  beforeAll(async () => { setupTests({ language: 'cmn-Hant' }); await init('cmn-Hant') })

  it('列出 DPS / 攻速 / 暴擊:可見、預設不勾、不影響詞綴原本的自動勾選;全部預設勾選時也不勾', () => {
    for (const o of [{}, { defaultAllSelected: true }]) {
      const { preset } = presetOf(file(106), o)
      for (const id of ['item.physical_dps', 'item.aps', 'item.crit']) expect([id, row(preset, id).disabled, row(preset, id).hidden]).toEqual([id, true, undefined])
      expect(row(preset, 'explicit.stat_1509134228').disabled).toBe(false)
      expect(row(preset, 'explicit.stat_1509134228').revealed).toBeUndefined()
    }
  })
  it('沒汙染照交易站算到品質 20%;汙染的照物品印的', () => {
    const base = 94 * 1.45
    expect(row(presetOf(file(106)).preset, 'item.physical_dps').roll.value).toBeCloseTo(base * 1.2, -1)
    expect(row(presetOf(file(106).trimEnd() + '\r\n--------\r\n已汙染\r\n').preset, 'item.physical_dps').roll.value).toBeCloseTo(base, 0)
  })
  it('勾了就送出去;固定的暴擊率也有最小值', () => {
    const { item, preset } = presetOf(file(150))
    for (const id of ['item.physical_dps', 'item.crit']) row(preset, id).disabled = false
    const eq = (createTradeRequest(preset, item) as any).query.filters.equipment_filters.filters
    expect(eq.crit.min).toBe(6.5)
    expect(eq.pdps.min).toBeGreaterThan(500)
    expect(eq.aps).toBeUndefined()
  })
})
