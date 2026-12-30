/**
 * 符文塑形徽章的價格來源(2026-12-20,使用者裁定):先用**官方通貨交易所**上一個整點小時的成交均價,
 * 那一小時沒有成交 / 不能在交易所買賣 / 拿不到資料 → 退回 poe.ninja(徽章標「ninja」);台服沒有 poe.ninja → `no-source`,改查市集。
 * 2026-12-29(使用者要求):預設兩個來源都列(設定 `runeshapePriceShow` = `both`,`runeBothOf`),徽章每一列標來源簡稱(市 / N,英文 CX / N);
 * 也可只看一邊,那一邊沒有才用另一邊。台服沒有 poe.ninja,固定交易所。
 * 純函式,`renderer/test/rune-price.test.ts` 測。
 * - 一個物品可能同時有對神聖石 / 崇高石 / 混沌石的市場,取**成交總值最大**的那個(只成交一兩件的市場價格常常離譜)。
 * - 匯率取自先用的那一邊,同一面板的數字才能互相比較:poe.ninja 後援以崇高石價為準換過來,交易所後援直接用 poe.ninja 的匯率換算成交價。
 */
import { CX_UNIT_ID, cxRows, type CxHour, type CxUnit } from '@exile-appraiser/core/exchange'
import type { PriceOfHit, PriceOfResult } from '../background/price-of'

export type RuneSource = 'exchange' | 'ninja'
export const RUNE_SOURCES: readonly RuneSource[] = ['exchange', 'ninja']
/** 設定 `runeshapePriceShow`:徽章列哪個來源的價格 */
export type RunePriceShow = 'both' | RuneSource
export const RUNE_PRICE_SHOWS: readonly RunePriceShow[] = ['both', ...RUNE_SOURCES]
export const normRunePriceShow = (v: unknown): RunePriceShow => v === 'exchange' || v === 'ninja' ? v : 'both'
/** `also` = 另一個來源的價格(兩邊都有時,主要那個是交易所) */
export type RunePriceResult = PriceOfResult | (PriceOfHit & { also?: PriceOfHit })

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

/** `first` = 先用哪一邊(預設交易所);`ninjaFailed` = poe.ninja 價格表抓不到,不再等它 */
export function runePriceOf (
  refName: string,
  cx: { hour: CxHour | null, rates: RuneRates | null, ids: readonly string[] | undefined, pending: boolean },
  ninja: PriceOfResult,
  opts: { first?: RuneSource, ninjaRates?: RuneRates | null, ninjaFailed?: boolean } = {}
): PriceOfResult {
  const ninjaFirst = opts.first === 'ninja'
  const rates = (ninjaFirst ? opts.ninjaRates : null) ?? cx.rates
  const cxHit = cx.hour && rates && cx.ids ? cxPriceOf(cx.hour, rates, refName, cx.ids) : null
  if (ninja.status === 'ok' && (ninjaFirst || !cxHit)) {
    if (ninjaFirst || !cx.rates || ninja.exalted == null) return { ...ninja, source: 'ninja' }
    const chaos = ninja.exalted * cx.rates.exalted
    return { ...ninja, source: 'ninja', chaos, divine: chaos / cx.rates.divine }
  }
  // 先用 poe.ninja 但價格表還在讀(整輪要十幾秒,連線掛住更久)→ 也先用交易所價並標出來源,讀好自動換掉
  if (cxHit) return cxHit
  // 交易所資料還在路上:先不當成「沒有價格」,否則會白白排進市集查詢
  if (cx.pending) return { status: 'loading' }
  return ninja.status === 'loading' && opts.ninjaFailed ? { status: 'no-price' } : ninja
}

/** 兩個來源都要:同一組匯率(poe.ninja 的;沒有就用交易所的)才能互相比較;只有一邊有 → 同 `runePriceOf` */
export function runeBothOf (
  refName: string,
  cx: Parameters<typeof runePriceOf>[1],
  ninja: PriceOfResult,
  opts: { ninjaRates?: RuneRates | null, ninjaFailed?: boolean } = {}
): RunePriceResult {
  const rates = opts.ninjaRates ?? cx.rates
  const main = cx.hour && rates && cx.ids ? cxPriceOf(cx.hour, rates, refName, cx.ids) : null
  // 不給交易所資料 = 只取 poe.ninja 那一邊(沒有 poe.ninja 匯率時換到交易所的匯率)
  const also = runePriceOf(refName, { ...cx, hour: null, pending: false }, ninja, { ...opts, first: opts.ninjaRates ? 'ninja' : 'exchange' })
  if (main && also.status === 'ok') return { ...main, also }
  return runePriceOf(refName, cx, ninja, { ...opts, first: 'ninja' })
}
