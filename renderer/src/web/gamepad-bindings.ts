/**
 * 2026-12-21 手把熱鍵的設定值(main/src/gamepad.ts 讀,會再正規化一次)。
 * 每個動作一個組合字串(`"LB + RB + A"`),空字串 = 不綁。錄製由 main 回傳已正規化的字串。
 */
export const GAMEPAD_ACTIONS = ['price', 'priceLocked', 'menu'] as const
export type GamepadActionId = typeof GAMEPAD_ACTIONS[number]
/** `style`:設定頁顯示 Xbox 或 PlayStation 的按鍵名稱(用 DS4 / DualSense 錄過就改 ps);存的組合一律是 Xbox 名稱 */
export type GamepadBindingsConfig = Record<GamepadActionId, string> & { style: 'xbox' | 'ps' }

export function defaultGamepad (): GamepadBindingsConfig {
  return { price: '', priceLocked: '', menu: '', style: 'xbox' }
}

/** 與 main/src/gamepad.ts `PS_LABELS` 相同(main/test/gamepad.test.ts 守門) */
export const PS_LABELS: Record<string, string> = {
  LB: 'L1', RB: 'R1', LT: 'L2', RT: 'R2', A: '✕', B: '○', X: '□', Y: '△',
  Back: 'Share', Start: 'Options', LS: 'L3', RS: 'R3', Up: 'Up', Down: 'Down', Left: 'Left', Right: 'Right'
}

/** 組合字串照顯示方式換名稱 */
export function gamepadLabel (combo: string, style: 'xbox' | 'ps'): string {
  if (style !== 'ps' || !combo) return combo
  return combo.split(' + ').map(n => PS_LABELS[n] ?? n).join(' + ')
}

/** 舊設定檔沒有 / 壞值逐欄回空 */
export function normGamepad (v: unknown): GamepadBindingsConfig {
  const out = defaultGamepad()
  if (v && typeof v === 'object') {
    for (const k of GAMEPAD_ACTIONS) {
      const s = (v as Record<string, unknown>)[k]
      if (typeof s === 'string' && s.length <= 80) out[k] = s.trim()
    }
    if ((v as Record<string, unknown>).style === 'ps') out.style = 'ps'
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
