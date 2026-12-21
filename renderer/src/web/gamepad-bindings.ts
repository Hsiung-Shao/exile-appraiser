/**
 * 2026-12-21 手把熱鍵的設定值(main/src/gamepad.ts 讀,會再正規化一次)。
 * 每個動作一個組合字串(`"LB + RB + A"`),空字串 = 不綁。錄製由 main 回傳已正規化的字串。
 */
export const GAMEPAD_ACTIONS = ['price', 'priceLocked', 'menu'] as const
export type GamepadActionId = typeof GAMEPAD_ACTIONS[number]
export type GamepadBindingsConfig = Record<GamepadActionId, string>

export function defaultGamepad (): GamepadBindingsConfig {
  return { price: '', priceLocked: '', menu: '' }
}

/** 舊設定檔沒有 / 壞值逐欄回空 */
export function normGamepad (v: unknown): GamepadBindingsConfig {
  const out = defaultGamepad()
  if (v && typeof v === 'object') {
    for (const k of GAMEPAD_ACTIONS) {
      const s = (v as Record<string, unknown>)[k]
      if (typeof s === 'string' && s.length <= 80) out[k] = s.trim()
    }
  }
  return out
}

/** 兩個動作綁同一組按鍵(按下去兩個都會觸發)→ 設定頁標出來 */
export function gamepadDuplicates (b: GamepadBindingsConfig): GamepadActionId[] {
  const seen = new Map<string, GamepadActionId>()
  const dup = new Set<GamepadActionId>()
  for (const k of GAMEPAD_ACTIONS) {
    const c = b[k]
    if (!c) continue
    const key = c.split('+').map(s => s.trim().toLowerCase()).sort().join('+')
    const first = seen.get(key)
    if (first) { dup.add(first); dup.add(k) } else seen.set(key, k)
  }
  return GAMEPAD_ACTIONS.filter(k => dup.has(k))
}
