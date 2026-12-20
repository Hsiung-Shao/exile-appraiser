/**
 * 符文塑形徽章的計價通貨(2026-12-19,使用者要求「調整想要物品比值,並且轉換」):設定 `runeshapePriceUnit` = `auto` 或
 * poe.ninja 快照鍵(`currency|<英文名>`)。只讀快照,不觸發上網。純函式,`renderer/test/rune-unit.test.ts` 測。
 */
import type { NinjaSnapshot } from '@exile-appraiser/core/ninja'
import { CHAOS_KEY, DIVINE_KEY, EXALTED_KEY, chaosOf } from './market-rate'
import { trackRowOf, type TrackLookup } from './price-track'

export type PriceUnit = 'ex' | 'div' | 'c'
/** 指定的計價通貨:`chaos` = 1 個值幾混沌石;`unit` = 徽章單位(主要三種用 PriceUnit,其他直接是通貨名稱) */
export interface FixedUnit { chaos: number, unit: string }

export const RUNE_UNIT_AUTO = 'auto'
const MAIN: Record<string, PriceUnit> = { [DIVINE_KEY]: 'div', [EXALTED_KEY]: 'ex', [CHAOS_KEY]: 'c' }

export function normRuneUnit (v: unknown): string {
  return typeof v === 'string' && /^currency\|./.test(v) ? v : RUNE_UNIT_AUTO
}

/** `value` = 這種通貨值幾混沌石(徽章用的價格來源,overlay/rune-price.ts);不給 = 看快照 */
export function runeUnitOf (key: string, snap: NinjaSnapshot | null, lookup: TrackLookup, value?: number): FixedUnit | undefined {
  if (key === RUNE_UNIT_AUTO || (!snap && value == null)) return undefined
  // 混沌石以外的價格都要看快照;神聖 / 崇高石匯率缺了也不硬換
  const chaos = value ?? chaosOf(snap!, key)
  if (!(chaos > 0)) return undefined
  return { chaos, unit: MAIN[key] ?? (snap ? trackRowOf(snap.prices, key, lookup)?.name : undefined) ?? key.slice('currency|'.length) }
}
