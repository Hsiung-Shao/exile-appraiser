/**
 * 官方通貨交易所 API(`https://web.poecdn.com/api/currency-exchange[/poe2]/<整點 unix 秒>`,匿名可用)的純函式。
 * 回應 = `[hour, hour + 3600)` 這一小時內的成交彙總,**不是即時價格**;當下這一小時還沒結束 → 404 + 空 `markets`。
 * 物品以 GGPK `Metadata/Items/…` Id 表示;refName → Id 對照在 `data/poe{1,2}/exchange-ids.json`(scripts/sync-exchange-ids.mjs)。
 * 2026-12-19 實測兩代各兩小時共 6729 個有成交的市場:`volume_traded` 兩邊相除 = 均價,全部落在 lowest / highest_ratio 之間。
 * 台服是另一個網域,格式與物品 Id 相同,聯盟名 = 台服交易站的繁中聯盟名(2026-12-24 實測 18 個小時 5303 個有成交的市場,規則同上)。
 */
import type { Realm } from '../realm/config'

export const CX_HOST: Record<Realm, string> = { intl: 'web.poecdn.com', tw: 'webtw.poecdn.com' }
export const CX_HOUR_MS = 3600_000
/** 資料裡的 Id 省略這段前綴 */
export const CX_ID_PREFIX = 'Metadata/Items/'

export type CxGame = 'poe1' | 'poe2'
export type CxUnit = 'div' | 'exalted' | 'chaos'

export interface CxMarket {
  /** 兩個物品的 Id(已去 `CX_ID_PREFIX`),以下各欄同順序 */
  pair: [string, string]
  volume: [number, number]
  lowest: [number, number]
  highest: [number, number]
}

export interface CxHour {
  /** 這一小時的起點(ms) */
  start: number
  league: string
  markets: CxMarket[]
}

export interface CxRow {
  unit: CxUnit
  /** 1 個物品 = 幾個 unit(這一小時成交均價) */
  price: number
  low: number
  high: number
  /** 這一小時成交的物品數 */
  items: number
}

/** 三種計價通貨的 Id */
export const CX_UNIT_ID: Record<CxUnit, string> = {
  div: 'Currency/CurrencyModValues',
  exalted: 'Currency/CurrencyAddModToRare',
  chaos: 'Currency/CurrencyRerollRare'
}

/** 最後一個已結束的整點小時的起點 */
export function lastClosedHour (now: number): number {
  return Math.floor(now / CX_HOUR_MS) * CX_HOUR_MS - CX_HOUR_MS
}

export function cxUrl (realm: Realm, game: CxGame, start: number): string {
  return `https://${CX_HOST[realm]}/api/currency-exchange/${game === 'poe2' ? 'poe2/' : ''}${start / 1000}`
}

/** 只留指定聯盟;格式不對回 null(呼叫端當成抓取失敗) */
export function parseCxHour (body: unknown, start: number, league: string): CxHour | null {
  const markets = (body as { markets?: unknown } | null)?.markets
  if (!Array.isArray(markets)) return null
  const out: CxMarket[] = []
  for (const m of markets) {
    if (m?.league !== league || !Array.isArray(m.market_pair) || m.market_pair.length !== 2) continue
    const [a, b] = m.market_pair as [string, string]
    const two = (o: Record<string, number> | undefined): [number, number] => [Number(o?.[a]) || 0, Number(o?.[b]) || 0]
    const short = (id: string) => id.startsWith(CX_ID_PREFIX) ? id.slice(CX_ID_PREFIX.length) : id
    out.push({ pair: [short(a), short(b)], volume: two(m.volume_traded), lowest: two(m.lowest_ratio), highest: two(m.highest_ratio) })
  }
  return { start, league, markets: out }
}

/** 物品對神聖石 / 崇高石 / 混沌石的成交(沒有成交的省略)。`ids`:同名物品可能有好幾個 Id,每種單位取成交較多的 */
export function cxRows (hour: CxHour, ids: readonly string[]): CxRow[] {
  const rows: CxRow[] = []
  for (const unit of ['div', 'exalted', 'chaos'] as const) {
    let best: CxRow | undefined
    for (const m of hour.markets) {
      const u = m.pair.indexOf(CX_UNIT_ID[unit])
      if (u < 0) continue
      const i = 1 - u
      if (!ids.includes(m.pair[i]) || !(m.volume[0] > 0 && m.volume[1] > 0)) continue
      const price = m.volume[u] / m.volume[i]
      const range = [m.lowest, m.highest].map(r => r[u] / r[i]).filter(x => Number.isFinite(x) && x > 0)
      if (!best || m.volume[i] > best.items) {
        best = { unit, price, low: Math.min(price, ...range), high: Math.max(price, ...range), items: m.volume[i] }
      }
    }
    if (best) rows.push(best)
  }
  return rows
}
