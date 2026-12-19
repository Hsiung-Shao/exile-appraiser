/**
 * 匯率列(查價面板最上方、懸浮選單「市況」):「通貨 A : 通貨 B」+ 7 天走勢,**只讀 poe.ninja 既有快照**(`usePoeninja().snapshot`),
 * 不觸發上網(不呼叫 `queuePricesFetch`,維持第 30.8 步閒置降耗;使用者裁定)。
 *
 * - 2026-12-19(使用者要求):兩種通貨可自己選,最多三組,兩代各記各的(設定 `ratePairs`);預設 PoE1 神聖石 : 混沌石、PoE2 神聖石 : 崇高石。
 *   值是快照鍵(`currency|<英文名>`,語言無關)。選擇面板 `RatePicker.vue`,共用狀態 `use-rate-pair.ts`。
 * - 比值 = 兩邊的混沌價相除;走勢 = 兩列走勢相除(price-track.ts `trendBetween`;PoE2 神聖石 : 崇高石 = 崇高石列逐點反算)。
 * - A 比 B 便宜時左右順序不變、改寫數量(「200 混沌石 = 1 神聖石」)。
 * - 沒快照 / 沒目標(台服、私人聯盟、還沒選聯盟)/ 快照是別的遊戲或聯盟 / 其中一種沒有價格 → null。
 *
 * 純函式,`renderer/test/float-menu-items.test.ts`(F4–F6)與 `renderer/test/rate-pair.test.ts` 測。
 */
import type { NinjaGame, NinjaSnapshot } from '@exile-appraiser/core/ninja'
import { trendBetween, type TrackRow, type TrackTrend } from './price-track'

export const CHAOS_KEY = 'currency|Chaos Orb'
export const DIVINE_KEY = 'currency|Divine Orb'
export const EXALTED_KEY = 'currency|Exalted Orb'
/** 選擇面板排最前面的主要通貨 */
export const MAIN_KEYS: readonly string[] = [DIVINE_KEY, EXALTED_KEY, CHAOS_KEY]

export interface RatePair { a: string, b: string }
export type RatePairConfig = Record<NinjaGame, RatePair[]>
export type RateSide = keyof RatePair
/** 查價面板最上方最多幾組(使用者 2026-12-19) */
export const RATE_PAIR_MAX = 3

export function defaultPairOf (game: NinjaGame): RatePair {
  return { a: DIVINE_KEY, b: game === 'poe2' ? EXALTED_KEY : CHAOS_KEY }
}
export function defaultRatePairs (): RatePairConfig {
  return { poe1: [defaultPairOf('poe1')], poe2: [defaultPairOf('poe2')] }
}

/** 設定檔沒有 / 沒有任何一組有效 → 那一代回預設一組;壞掉或兩邊相同的那組丟掉,最多 `RATE_PAIR_MAX` 組 */
export function normRatePairs (v: unknown): RatePairConfig {
  const out = defaultRatePairs()
  const ok = (k: unknown): k is string => typeof k === 'string' && /^currency\|./.test(k)
  for (const g of ['poe1', 'poe2'] as const) {
    const list = (v as Partial<Record<NinjaGame, unknown>> | null | undefined)?.[g]
    if (!Array.isArray(list)) continue
    const good = (list as Array<Partial<RatePair> | null>)
      .flatMap(p => p && ok(p.a) && ok(p.b) && p.a !== p.b ? [{ a: p.a, b: p.b }] : [])
      .slice(0, RATE_PAIR_MAX)
    if (good.length) out[g] = good
  }
  return out
}

/** 「+」加的那一組:主要通貨的組合裡還沒顯示的第一個(左右對調算同一組) */
export function nextRatePair (pairs: readonly RatePair[], game: NinjaGame): RatePair {
  const options: RatePair[] = [defaultPairOf(game), { a: DIVINE_KEY, b: CHAOS_KEY }, { a: DIVINE_KEY, b: EXALTED_KEY }, { a: CHAOS_KEY, b: EXALTED_KEY }]
  return options.find(o => !pairs.some(p => (p.a === o.a && p.b === o.b) || (p.a === o.b && p.b === o.a))) ?? options[0]
}

/** 選了一邊;選到另一邊正在用的通貨 = 兩邊對調 */
export function pickRate (pair: RatePair, side: RateSide, key: string): RatePair {
  const other = side === 'a' ? 'b' : 'a'
  return { [side]: key, [other]: pair[other] === key ? pair[side] : pair[other] } as unknown as RatePair
}

export interface MarketRate extends TrackTrend {
  /** 1 個 A = 幾個 B */
  rate: number
  /** 顯示的數量:`left` 個 A = `right` 個 B(其中一邊是 1) */
  left: string
  right: string
}

/** 以 A 計的 B 漲 p% → 以 B 計的 A 漲跌 %(百分比) */
export function invertChange (p: number): number {
  if (p === 0) return 0
  return (1 / (1 + p / 100) - 1) * 100
}

/** ≥ 100 取整數(千分位),其他 1 位小數 */
function rateText (n: number): string {
  return n >= 100 ? Math.round(n).toLocaleString('en-US') : String(Math.round(n * 10) / 10)
}

/** 一個通貨 = 幾混沌石(快照沒有 → 0) */
export function chaosOf (snap: NinjaSnapshot, key: string): number {
  if (key === CHAOS_KEY) return 1
  if (key === DIVINE_KEY && snap.divineRate) return snap.divineRate
  if (key === EXALTED_KEY && snap.exaltedRate) return snap.exaltedRate
  return snap.prices[key]?.c ?? 0
}

export function marketRateOf (snap: NinjaSnapshot | null, target: { game: NinjaGame, league: string } | null, pair?: RatePair): MarketRate | null {
  if (!snap || !target || snap.game !== target.game || snap.league !== target.league) return null
  const { a, b } = pair ?? defaultPairOf(snap.game)
  const ca = chaosOf(snap, a)
  const cb = chaosOf(snap, b)
  if (!(ca > 0 && cb > 0)) return null
  const rate = ca / cb
  return {
    rate,
    left: rate < 1 ? rateText(1 / rate) : '1',
    right: rate < 1 ? '1' : rateText(rate),
    ...trendBetween(snap.game, snap.prices, a, b)
  }
}

/** 選擇面板的清單:沒搜尋 = 主要通貨(只在「通貨」類)+ 該類依價格;有搜尋 = 全部類別裡符合的(每個字都要出現在名稱 / 英文名) */
export function ratePickRows (rows: readonly TrackRow[], mains: readonly TrackRow[], group: string, query: string): TrackRow[] {
  const words = query.normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean)
  const rest = rows.filter(r => r.info.kind === 'currency' && !MAIN_KEYS.includes(r.key)).sort((x, y) => y.chaos - x.chaos)
  if (!words.length) return group === 'Currency' ? [...mains, ...rest.filter(r => r.group === group)] : rest.filter(r => r.group === group)
  return [...mains, ...rest].filter((r) => {
    const hay = `${r.name} ${r.info.name}`.normalize('NFKC').toLowerCase()
    return words.every(w => hay.includes(w))
  })
}
