/**
 * 符文塑形徽章的價格來源(2026-12-20,使用者裁定):先用**官方通貨交易所**上一個整點小時的成交均價,
 * 那一小時沒有成交 / 不能在交易所買賣 / 拿不到資料 → 退回 poe.ninja(徽章標「ninja」);台服沒有 poe.ninja → `no-source`,改查市集。
 * 2026-12-24(使用者要求):設定 `runeshapePriceSource` 可改成先用 poe.ninja,沒有才用交易所(徽章標「交易所」);台服沒有 poe.ninja,固定交易所。
 * 純函式,`renderer/test/rune-price.test.ts` 測。
 * - 一個物品可能同時有對神聖石 / 崇高石 / 混沌石的市場,取**成交總值最大**的那個(只成交一兩件的市場價格常常離譜)。
 * - 匯率取自先用的那一邊;另一邊的價格換到同一組匯率(以崇高石價為準),同一面板的數字才能互相比較。
 */
import { CX_UNIT_ID, cxRows, type CxHour, type CxUnit } from '@exile-appraiser/core/exchange'
import type { PriceOfHit, PriceOfResult } from '../background/price-of'

/** 設定 `runeshapePriceSource`:徽章先用哪一邊的價格 */
export type RuneSource = 'exchange' | 'ninja'
export const RUNE_SOURCES: readonly RuneSource[] = ['exchange', 'ninja']
export const normRuneSource = (v: unknown): RuneSource => v === 'ninja' ? 'ninja' : 'exchange'

/** 這一小時成交不到這個件數 → 標「?」(參考性低) */
export const CX_FEW_ITEMS = 5

/** 1 崇高石 / 1 神聖石 = 幾混沌石 */
export interface RuneRates { exalted: number, divine: number }

/** 成交總值最大的市場 */
function biggest<T extends { value: number, items: number }> (rows: T[]): T | undefined {
  return rows.length ? rows.reduce((a, b) => b.value * b.items > a.value * a.items ? b : a) : undefined
}

/** 交易所這一小時的匯率;缺任一個(冷門聯盟)→ null = 整個不用交易所 */
export function cxRates (hour: CxHour | null): RuneRates | null {
  if (!hour) return null
  const div = cxRows(hour, [CX_UNIT_ID.div]).find(r => r.unit === 'exalted')?.price
  if (!div) return null
  // 混沌石對神聖石的成交量通常遠大於對崇高石(2026-12-19 錄製檔 34 倍,兩邊換算差 11%)→ 一樣取總值最大的市場
  const chaos = biggest(cxRows(hour, [CX_UNIT_ID.chaos]).map(r => ({ value: r.unit === 'div' ? r.price * div : r.price, items: r.items })))?.value
  return chaos ? { exalted: 1 / chaos, divine: div / chaos } : null
}

export function cxPriceOf (hour: CxHour, rates: RuneRates, refName: string, ids: readonly string[]): PriceOfHit | null {
  const value: Record<CxUnit, number> = { div: rates.divine, exalted: rates.exalted, chaos: 1 }
  const hit = (chaos: number, items: number): PriceOfHit => ({
    status: 'ok', source: 'exchange', key: `currency|${refName}`, chaos, exalted: chaos / rates.exalted, divine: chaos / rates.divine, lowConfidence: items < CX_FEW_ITEMS
  })
  // 三種計價通貨本身照匯率,1 神聖石才會正好是 1 神聖石
  for (const u of ['div', 'exalted', 'chaos'] as const) if (ids.includes(CX_UNIT_ID[u])) return hit(value[u], Infinity)
  const best = biggest(cxRows(hour, ids).map(r => ({ value: r.price * value[r.unit], items: r.items })))
  return best ? hit(best.value, best.items) : null
}

/** 換到另一組匯率,崇高石價不變 */
function rebase (hit: PriceOfHit, rates: RuneRates | null): PriceOfHit {
  if (!rates || hit.exalted == null) return hit
  const chaos = hit.exalted * rates.exalted
  return { ...hit, chaos, divine: chaos / rates.divine }
}

/** `ninjaFirst` 有給 = 先用 poe.ninja(`failed` = 價格表抓不到,不再等它);沒給 = 先用交易所 */
export function runePriceOf (
  refName: string,
  cx: { hour: CxHour | null, rates: RuneRates | null, ids: readonly string[] | undefined, pending: boolean },
  ninja: PriceOfResult,
  ninjaFirst?: { rates: RuneRates | null, failed: boolean }
): PriceOfResult {
  const cxHit = cx.hour && cx.rates && cx.ids ? cxPriceOf(cx.hour, cx.rates, refName, cx.ids) : null
  const ninjaHit: PriceOfHit | null = ninja.status === 'ok' ? { ...ninja, source: 'ninja' } : null
  if (ninjaFirst) {
    if (ninjaHit) return ninjaHit
    // 價格表還在路上:等它,不先閃一下交易所價
    if (ninja.status === 'loading' && !ninjaFirst.failed) return ninja
    if (cxHit) return rebase(cxHit, ninjaFirst.rates)
  } else {
    if (cxHit) return cxHit
    if (ninjaHit) return rebase(ninjaHit, cx.rates)
  }
  // 交易所資料還在路上:先不當成「沒有價格」,否則會白白排進市集查詢
  return cx.pending ? { status: 'loading' } : ninja
}
