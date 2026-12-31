// 「任 n 個」(2026-12-31,使用者:「任一我需要調整成可以調整任 n 個詞綴」)。
//
// 遊戲搜尋沒有計數語法,只有「空白 = 同時成立」與「| = 任一」。m 個片段至少中 n 個
//   ⇔ 任意挑 m-n+1 個,裡面至少中 1 個(中的少於 n 個時,沒中的那 ≥ m-n+1 個會湊出一組全都沒中)。
// 所以每一種挑法各一個 `"a|b|…"` term、全部同時成立,就剛好是「至少 n 個」:
//   3 個中 2 個 = "a|b" "a|c" "b|c"。n = 1 → 一個 term(原本的任一);n = m → 每個片段各一個 term(全部)。

/** term 數上限:每個 term 至少 3 字(含空白),超過就一定放不進 250 字,不必展開 */
export const AT_LEAST_MAX_TERMS = 100

function choose (m: number, k: number): number {
  let r = 1
  for (let i = 1; i <= Math.min(k, m - k); i++) {
    r = r * (m - i + 1) / i
    if (r > AT_LEAST_MAX_TERMS) return Infinity
  }
  return Math.round(r)
}

/** 每個 term 要放哪些片段;組合太多 = null。`need` 超過片段數 = 全部都要 */
export function atLeastGroups (frags: readonly string[], need: number): string[][] | null {
  const m = frags.length
  const n = Math.min(Math.max(1, Math.trunc(need)), m)
  if (!m) return []
  const size = m - n + 1
  if (choose(m, size) > AT_LEAST_MAX_TERMS) return null
  const out: string[][] = []
  const pick = (from: number, cur: string[]): void => {
    if (cur.length === size) { out.push(cur); return }
    for (let i = from; i <= m - (size - cur.length); i++) pick(i + 1, [...cur, frags[i]])
  }
  pick(0, [])
  return out
}

/**
 * 加上「單條就亮」的片段:有任一個 solo,或其餘的至少 `need` 個。
 *   S ∨ (G1 ∧ G2 ∧ …) = (S ∨ G1) ∧ (S ∨ G2) ∧ …,所以把 solo 併進每一個 term 即可。
 * 其餘片段一個都沒有 = 只剩「任一個 solo」。
 */
export function soloGroups (frags: readonly string[], solo: readonly string[], need: number): string[][] | null {
  if (!solo.length) return atLeastGroups(frags, need)
  if (!frags.length) return [[...solo]]
  return atLeastGroups(frags, need)?.map(g => [...solo, ...g]) ?? null
}

/** 存檔 / 分享碼 / 輸入框的 n:整數 1–50;不合法 = 1 */
export const NEED_MAX = 50
export function sanitizeNeed (v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(NEED_MAX, Math.max(1, Math.trunc(v))) : 1
}
