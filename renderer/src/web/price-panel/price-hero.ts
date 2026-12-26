/**
 * 查價面板「通貨價格卡」(`CurrencyPrices.vue`)的純邏輯(只用相對路徑 import;renderer 的 node vitest 沒有別名)。
 * 2026-12-26 起 poe.ninja(兩代 `trends/PriceTrend.vue` 算好的 `MarketView`)與通貨交易所並排對照:`compareRows` / `compareStack`
 * 決定每一列的換算方向與單位,兩邊一定用同一個。
 */
import type { CxRow, CxUnit } from '@exile-appraiser/core/exchange'
import type { TrackTrend } from '../overlay/price-track'
import { currencyIcon, type CurrencyIconKey } from './currency-icon'

export type Game = 'poe1' | 'poe2'

export interface Money {
  amount: number
  /** `chaos` / `div` / `exalted` 等顯示單位 */
  unit: string
}

/** 高價單位(神聖石 / 崇高石 / 鏡子):任何大小都保留一位小數(12.5 div 不取整成 13) */
const DECIMAL_UNITS = new Set(['div', 'divine', 'exalted', 'exa', 'mirror'])

/**
 * 金額顯示:< 1 取兩位有效、< 10 一位小數;10 以上 chaos(或沒給單位)取整,高價單位(`DECIMAL_UNITS`)保留一位小數;千分位。
 * (上游 `displayRounding` ≥ 10 一律取整,使用者 2026-10-14 要求高價單位保留小數)
 */
export function fmtAmount (n: number, unit?: string): string {
  const a = Math.abs(n)
  if (a > 0 && a < 1) return String(Number(n.toPrecision(2)))
  if (a < 10) return String(Number(n.toFixed(1)))
  if (unit != null && DECIMAL_UNITS.has(unit.toLowerCase())) {
    return Number(n.toFixed(1)).toLocaleString('en-US', { maximumFractionDigits: 1 })
  }
  return Math.round(n).toLocaleString('en-US')
}

const UNIT_ICON: Record<string, CurrencyIconKey> = {
  chaos: 'chaos',
  div: 'divine',
  divine: 'divine',
  exalted: 'exa',
  exa: 'exa',
  annul: 'annul'
}

/** 單位 / 幣別 id → 圖示(兩代分開,`currencyIcon`);不認得 → undefined(只顯示文字) */
export function unitIconFor (game: Game, unit: string): string | undefined {
  const key = UNIT_ICON[unit.toLowerCase()]
  return key ? currencyIcon(game, key) : undefined
}

export interface PriceChange {
  forecast: 'up' | 'down' | 'const'
  text: string
  graph: { points: number[], drawMin: number, drawMax: number }
}

/** 1 個物品 = 幾個單位;物品自己就是那個單位的不列 */
export type UnitPrices = Partial<Record<CxUnit, number>>

/** poe.ninja(exchange 類)那一欄的資料;兩代 `trends/PriceTrend.vue` 組好傳給 CurrencyPrices */
export interface MarketView {
  /** 上游 artificialSlowdown 還沒到(顯示讀取中) */
  loading: boolean
  prices: UnitPrices
  /** 7 天漲跌以哪個單位計價 */
  trendUnit: CxUnit
  change?: PriceChange
  /** 每小時成交額(已格式化的數字 + 單位) */
  volumeValue?: { amount: string, unit: string }
  /** 每小時成交件數 */
  volumeItems?: { amount: string }
  /** 成交量最大的對手通貨 id */
  highest?: string
  /** 有價值的底材(上游 `isValuableBasetype`):市價卡標示「底材」(原本 ItemQuickPrice `#item` 插槽的 `:base_item`) */
  baseItem?: boolean
}

/**
 * 走勢(已換成價格的單位)→ 市價卡的漲跌:方向與 % 都是 7 天首尾漲跌,與懸浮選單市況 / 物價追蹤相同
 * (% 不帶正負號,方向由箭頭表示)。沒有走勢 → undefined(不畫)。
 */
export function marketChangeOf (tr: TrackTrend): PriceChange | undefined {
  if (tr.change == null || !tr.points.length) return undefined
  return {
    forecast: tr.tone,
    text: `${Math.abs(tr.change).toFixed(1)}%`,
    graph: { points: tr.points, drawMin: tr.drawMin, drawMax: tr.drawMax }
  }
}

/** 7 天漲跌用原本自動選的單位 `auto`;物品自己就是那個單位(沒有價格)時改用有價格的第一個 */
export function marketTrend (prices: UnitPrices, auto: CxUnit, trendIn: (u: CxUnit) => TrackTrend): Pick<MarketView, 'trendUnit' | 'change'> {
  const trendUnit = prices[auto] !== undefined ? auto : UNITS.find(u => prices[u] !== undefined) ?? auto
  return { trendUnit, change: marketChangeOf(trendIn(trendUnit)) }
}

const UNITS: readonly CxUnit[] = ['div', 'exalted', 'chaos']

export interface CompareRow {
  unit: CxUnit
  /** true = 「1 個單位 = N 個物品」;false = 「1 個物品 = N 個單位」。兩邊共用,數字才能直接比 */
  inverse: boolean
  ninja?: string
  cx?: { value: string, range: string, items: string }
}

/** 兩個來源 × 神聖石 / 崇高石 / 混沌石。PoE1 平常不用崇高石計價 → 交易所有成交才列 */
export function compareRows (game: Game, ninja: UnitPrices | undefined, cx: readonly CxRow[]): CompareRow[] {
  const f = (v: number) => fmtAmount(v, 'div')
  return UNITS.flatMap(unit => {
    const c = cx.find(r => r.unit === unit)
    const n = ninja?.[unit]
    if (!c && (n === undefined || (game === 'poe1' && unit === 'exalted'))) return []
    // 兩邊剛好落在 1 的兩側時取中間,不偏向任一邊
    const inverse = (n ?? c!.price) * (c?.price ?? n!) < 1
    const show = (v: number) => f(inverse ? 1 / v : v)
    const row: CompareRow = { unit, inverse }
    if (n !== undefined) row.ninja = show(n)
    if (c) {
      const [a, b] = inverse ? [show(c.high), show(c.low)] : [show(c.low), show(c.high)]
      row.cx = { value: show(c.price), range: a === b ? a : `${a} – ${b}`, items: c.items.toLocaleString('en-US') }
    }
    return [row]
  })
}

/** 一疊 `count` 個值多少:兩邊同一個單位。任一邊 ≥ 1 神聖石用神聖石,否則 PoE1 混沌石 / PoE2 崇高石;優先挑兩邊都有價格的單位 */
export function compareStack (game: Game, count: number, ninja: UnitPrices | undefined, cx: readonly CxRow[]): { unit: CxUnit, ninja?: string, cx?: string } | null {
  const of = (u: CxUnit) => [ninja?.[u], cx.find(r => r.unit === u)?.price] as const
  const low: CxUnit = game === 'poe1' ? 'chaos' : 'exalted'
  const big = of('div').some(v => v !== undefined && v * count >= 1)
  const order = big ? (['div', low, 'chaos', 'exalted'] as const) : ([low, 'chaos', 'exalted', 'div'] as const)
  const has = (u: CxUnit) => of(u).filter(v => v !== undefined).length
  const most = Math.max(...order.map(has))
  if (!most) return null
  const unit = order.find(u => has(u) === most)!
  const [n, c] = of(unit)
  const f = (v: number) => fmtAmount(v * count, 'div')
  return { unit, ...(n !== undefined ? { ninja: f(n) } : {}), ...(c !== undefined ? { cx: f(c) } : {}) }
}
