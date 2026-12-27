/**
 * 傳奇的浮動詞綴骰到 0 時,遊戲多半不印那一行,交易站上也等於沒有這條詞綴(2026-12-27 國際服匿名實測:
 * 賭神芬多稀有度「剛好 0」0 筆、「沒有這條」2162 筆)→ 條件範圍包含 0 時不能要求「有這條詞綴」,
 * 改送「排除範圍外的」(not 群組)。實測稀有度 -2~2:原寫法 5547、改寫後 7709 = 5547 + 2162,pseudo 合計同樣成立。
 */
interface RollLike { min?: number | '', max?: number | '', bounds?: { min: number, max: number } }
interface StatLike { disabled: boolean, tag?: string, option?: unknown, roll?: RollLike }

/** 只收每件都有的詞綴;變體 / 汙染等不是每件都有,「沒有」不代表骰到 0 */
const ALWAYS_PRESENT = new Set(['explicit', 'implicit', 'pseudo'])

/** 條件範圍包含 0,而且這條詞綴真的骰得到 0(`bounds` 只有傳奇的浮動詞綴才有) */
export function includesHiddenZero (stat: StatLike): boolean {
  const { roll } = stat
  if (stat.disabled || stat.option != null || !roll?.bounds || !stat.tag || !ALWAYS_PRESENT.has(stat.tag)) return false
  if (roll.bounds.min > 0 || roll.bounds.max < 0) return false
  const min = typeof roll.min === 'number' ? roll.min : undefined
  const max = typeof roll.max === 'number' ? roll.max : undefined
  if (min === undefined && max === undefined) return false
  return (min ?? 0) <= 0 && (max ?? 0) >= 0
}

/** 交易站收小數界線;詞綴數值最多兩位小數 */
const STEP = 0.01
const shift = (n: number, by: number) => Number((n + by).toFixed(2))

/** 「在 min~max 之間」→ not 群組要排除的條件(查詢裡的數值,已換算正負) */
export function outsideRange (filters: ReadonlyArray<{ id: string, value?: { min?: number, max?: number } }>): Array<{ id: string, value: { min?: number, max?: number }, disabled: boolean }> {
  return filters.flatMap(({ id, value }) => [
    ...(value?.min !== undefined ? [{ id, value: { max: shift(value.min, -STEP) }, disabled: false }] : []),
    ...(value?.max !== undefined ? [{ id, value: { min: shift(value.max, STEP) }, disabled: false }] : [])
  ])
}
