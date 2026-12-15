// 2026-12-15 使用者要求:掛單卡「只看 D/C、D/E、E/C 標價的掛單」。交易站查詢不動(兩代交易站只各有一種兩通貨組合:
// PoE1 chaos_divine、PoE2 exalted_divine),在我們這邊從抓回來的掛單裡過濾。兩代各記一個。
// 純函式(不 import Config / vue),Config.ts、useListingCurrencyPair.ts、兩代 TradeListing 共用。
export type ListingCurrencyPair = 'all' | 'dc' | 'de' | 'ec'
export type ListingCurrencyPairs = Record<'poe1' | 'poe2', ListingCurrencyPair>

export const LISTING_CURRENCY_PAIRS: readonly ListingCurrencyPair[] = ['all', 'dc', 'de', 'ec']

/** 交易站掛單的 `listing.price.currency`(兩代同 id) */
const MEMBERS: Record<Exclude<ListingCurrencyPair, 'all'>, readonly string[]> = {
  dc: ['divine', 'chaos'],
  de: ['divine', 'exalted'],
  ec: ['exalted', 'chaos']
}

/** 這筆掛單的標價通貨要不要顯示 */
export function pairKeeps (pair: ListingCurrencyPair, currency: string): boolean {
  return pair === 'all' || MEMBERS[pair].includes(currency)
}

export function defaultListingCurrencyPairs (): ListingCurrencyPairs {
  return { poe1: 'all', poe2: 'all' }
}

const normPair = (v: unknown): ListingCurrencyPair =>
  (LISTING_CURRENCY_PAIRS as readonly unknown[]).includes(v) ? v as ListingCurrencyPair : 'all'

/** 舊設定檔沒有 / 壞值 → 全部顯示;逐欄回預設 */
export function normListingCurrencyPairs (v: unknown): ListingCurrencyPairs {
  const o = (v != null && typeof v === 'object' && !Array.isArray(v)) ? v as Record<string, unknown> : {}
  return { poe1: normPair(o.poe1), poe2: normPair(o.poe2) }
}

/** 切換後的新設定物件(不改原物件,讓 Config 的序列化 watch 看得到變化) */
export function withListingCurrencyPair (cur: unknown, game: 'poe1' | 'poe2', pair: ListingCurrencyPair): ListingCurrencyPairs {
  return { ...normListingCurrencyPairs(cur), [game]: normPair(pair) }
}
