import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { init, loadForLang } from '@/assets/data'
import { parseClipboard } from '@/parser'
import { createPresets } from '@/web/price-check/filters/create-presets'
import { createTradeRequest } from '@/web/price-check/trade/pathofexile-trade'
import { queryComplexity } from '@/web/price-check/trade/query-complexity'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const OPTS = { league: 'Standard', currency: null, collapseListings: 'api' as const, activateStockFilter: false, searchStatRange: 10, useEn: false, merchantOnly: false }

beforeAll(async () => {
  await init('cmn-Hant')
  await loadForLang('cmn-Hant')
})

/** issue #86 契約書的預設查詢,`mut` 依實測組合打開群組後算提醒 */
function complexityAfter (mut: (stats: any[]) => void) {
  const r = parseClipboard(fs.readFileSync(path.join(HERE, 'docs/issue-86.cmn-Hant.txt'), 'utf8'))
  if (r.isErr()) throw new Error(r.error)
  const preset = createPresets(r.value, OPTS).presets[0]
  const query = createTradeRequest(preset.filters, preset.stats).query as any
  mut(query.stats)
  return queryComplexity(query)
}
const on = (g: any, n: number) => { g.disabled = false; g.filters.slice(0, n).forEach((f: any) => { f.disabled = false }) }
const merc = (stats: any[]) => stats.filter(s => s.type === 'mercenary')
const count = (stats: any[]) => stats.find(s => s.type === 'count')

// 2026-12-02 匿名實測(Standard):同時啟用兩個傭兵技能組,或傭兵技能組 + 另一個技能 count 組,就算只勾 1 + 1 條也被拒;
// 單一傭兵組 4 條、傭兵組 + and / not、只有 count 組、count + count 都能查
describe('GitHub issue #86 傭兵契約書 Query is too complex', () => {
  it('預設(全部不勾)不提醒', () => {
    expect(complexityAfter(() => {})).toBeNull()
  })
  it('只啟用一個傭兵技能組(4 條)、或再加 and 群組,不提醒(實測可查)', () => {
    expect(complexityAfter(s => { on(merc(s)[0], 4) })).toBeNull()
    expect(complexityAfter(s => { on(merc(s)[0], 4); on(s.find(x => x.type === 'and'), 1) })).toBeNull()
  })
  it('只啟用技能 count 組不提醒(實測可查)', () => {
    expect(complexityAfter(s => { on(count(s), 2) })).toBeNull()
  })
  it('兩個傭兵技能組(各 1 條)→ 提醒(實測被拒)', () => {
    expect(complexityAfter(s => { on(merc(s)[0], 1); on(merc(s)[1], 1) })).toEqual({ kind: 'mercenary-groups', count: 2, limit: 1 })
  })
  it('傭兵技能組 + 技能 count 組 → 提醒(實測被拒)', () => {
    expect(complexityAfter(s => { on(merc(s)[0], 1); on(count(s), 1) })).toEqual({ kind: 'mercenary-groups', count: 2, limit: 1 })
  })
})
