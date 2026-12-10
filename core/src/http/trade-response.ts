/**
 * GitHub issue #97(2026-12-10,台服阿茲瓦特史記):查價失敗只留下「Cannot read properties of undefined (reading 'length')」。
 * 交易站的搜尋 / 明細 / 大宗回應沒有 `error` 也沒有 `result` 時,原本直接讀 `result.length` / `result.filter` /
 * `Object.values(result)` 拋出看不懂的錯誤。改成拋出說得出 HTTP 狀態的錯誤,並在記錄裡留下回應開頭,下次回報有東西可查。
 */

/**
 * 交易站回應的 `result` 形狀不對時回傳要拋出的錯誤(對就回 null)。
 * search / fetch 的 `result` 是陣列;exchange(大宗)是「id → 掛單」的物件。
 */
export function tradeListError (what: 'search' | 'fetch' | 'exchange', status: number, data: unknown): Error | null {
  const result = (data != null && typeof data === 'object') ? (data as { result?: unknown }).result : undefined
  const ok = what === 'exchange'
    ? (result != null && typeof result === 'object')
    : Array.isArray(result)
  if (ok) return null
  let head: string
  try { head = JSON.stringify(data) ?? String(data) } catch { head = String(data) }
  head = head.length > 300 ? `${head.slice(0, 300)}…` : head
  console.warn(`[trade] 交易站 ${what} 回應沒有結果清單(HTTP ${status}):${head}`)
  return new Error(`交易站回應格式不對(HTTP ${status},沒有結果清單),請稍後再試 / The trade site returned no result list (HTTP ${status}); try again later`)
}
