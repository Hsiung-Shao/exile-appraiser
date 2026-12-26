// 2026-12-26 使用者要求:符合超過 1 萬筆時自動加「價格上限」再查,找出真正最便宜的掛單(兩代 useTradeApi 共用)。
// 交易站的限制(國際服匿名實測):一次搜尋最多回 50 筆編號;`total` 最多報到 10000 並帶 `inexact: true`,
// 這時價格排序不完整,第一筆不一定最便宜(幽暗之衣:不設上限前 10 筆全是 4 崇高石,上限 2 就有 1 蛻變石)。
// 上限的單位:沒選通貨 / 兩種通貨的選項 = 等同崇高石(PoE2)、等同混沌石(PoE1);只選一種通貨 = 那種通貨。
import { RateLimiter } from '../http/RateLimiter'

export interface SearchLike { id: string, result: string[], total: number, inexact?: boolean }
export interface PriceLike { priceAmount: number, priceCurrency: string }
/** `found` = 已找出最便宜的;`unsure` = 沒能壓到 1 萬筆以內,最低價可能不準 */
export type CapState = 'found' | 'unsure'

/** 第一次的上限 = 目前看到的最低價;還是超過 1 萬筆就再壓低(最多多查 3 次) */
export const CAP_STEPS: readonly number[] = [1, 1 / 2, 1 / 8]

/** 目前看到的最低價換成價格上限的單位;換不出來(沒有神聖石匯率)→ null */
export function firstCap (prices: readonly PriceLike[], game: 'poe1' | 'poe2', option: string | undefined | null, divineRate: number | undefined): number | null {
  const base = game === 'poe2' ? 'exalted' : 'chaos'
  const priced = prices.filter(p => p.priceAmount > 0)
  const low = priced[0]
  if (!low) return null
  if (low.priceCurrency === option || low.priceCurrency === base) return low.priceAmount
  if (low.priceCurrency === 'divine') return divineRate ? low.priceAmount * divineRate : null
  // 其他通貨(富豪石、蛻變石…)沒有匯率:後面有基準通貨標價的就用它(依價格排序,一定不低於最低價),都沒有就從 1 開始
  return priced.find(p => p.priceCurrency === base)?.priceAmount ?? 1
}

/** 現在再查一次要不要等限流;要等就不多查(不能拖慢使用者的下一次查價) */
export function canSearchNow (limits: Iterable<RateLimiter>): boolean {
  const all = [...limits]
  return all.every(l => l.queue.value === 0) && RateLimiter.estimateTime(1, all) <= 0
}

export async function findCheapest<R extends SearchLike> (first: R, o: {
  cap: number
  search: (max: number) => Promise<R>
  canSearch: () => boolean
  log?: (line: string) => void
}): Promise<{ result: R, state: CapState }> {
  let best: R = first
  let state: CapState = 'unsure'
  const steps: string[] = []
  try {
    for (const step of CAP_STEPS) {
      if (!o.canSearch()) { steps.push('要等限流,不再查'); break }
      const max = Number((o.cap * step).toPrecision(6))
      const r = await o.search(max)
      steps.push(`≤ ${max}:${r.total}${r.inexact ? '+' : ''} 筆`)
      // 便宜的放前面,原本看到的接在後面(只補足筆數);總筆數維持原本條件的。編號換成加了上限的那次 → 「交易」開的網頁與面板一致
      if (r.result.length) best = { ...first, id: r.id, result: [...new Set([...r.result, ...best.result])] }
      if (!r.inexact) { state = 'found'; break }
    }
  } catch (e) {
    steps.push(`失敗:${e instanceof Error ? e.message : String(e)}`) // 多查的失敗不影響原本的結果
  }
  o.log?.(`[trade] 符合超過 1 萬筆,加價格上限再查:${steps.join(' → ')}`)
  return { result: best, state }
}
