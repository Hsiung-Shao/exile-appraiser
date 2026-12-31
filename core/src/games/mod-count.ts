/**
 * 查價條件「詞綴數量」的純邏輯(2026-12-31 使用者要求:查「總共幾條詞綴」,例:6 條詞綴的換界石)。
 * 兩代 `filters/mod-count.ts` 建列,元件 `ModCountPicker.vue` 切換全部 / 前綴 / 後綴。
 * 送交易站的偽屬性「# Modifiers」「# Prefix Modifiers」「# Suffix Modifiers」;預設不勾、沒勾就不送。
 */
export const MOD_COUNT_KINDS = ['all', 'prefix', 'suffix'] as const
export type ModCountKind = typeof MOD_COUNT_KINDS[number]

/** 各選項對應的 stat ref(兩代相同) */
export const MOD_COUNT_REFS: Record<ModCountKind, string> = {
  all: '# Modifiers',
  prefix: '# Prefix Modifiers',
  suffix: '# Suffix Modifiers'
}

export interface ModCount {
  kind: ModCountKind
  counts: Record<ModCountKind, number>
  ids: Record<ModCountKind, string[]>
}

interface CountRoll {
  value: number
  min: number | '' | undefined
  max: number | '' | undefined
  default: { min: number, max: number }
  dp: boolean
  isNegated: boolean
}

export interface ModCountFilter {
  tradeId: string[]
  disabled: boolean
  roll?: CountRoll
  modCount?: ModCount
}

/**
 * 數前後綴。`isRandom` = 這條是不是隨機詞綴(固定 / 附魔 / 符文不算)。
 * 沒有前後綴標示的隨機詞綴(複製文字沒帶「{ 前綴 … }」)數不準 → null,不猜。
 */
export function countAffixes<T extends { generation?: string }> (
  mods: ReadonlyArray<{ info: T }>, isRandom: (info: T) => boolean
): Record<ModCountKind, number> | null {
  let prefix = 0
  let suffix = 0
  for (const { info } of mods) {
    if (info.generation === 'prefix') prefix++
    else if (info.generation === 'suffix') suffix++
    else if (info.generation === undefined && isRandom(info)) return null
  }
  return prefix + suffix ? { all: prefix + suffix, prefix, suffix } : null
}

/** 預設「至少這麼多條」;最大留空,點進去帶入同一個數字 */
export function countRoll (n: number): CountRoll {
  return { value: n, min: n, max: undefined, default: { min: n, max: n }, dp: false, isNegated: false }
}

/** 切換全部 / 前綴 / 後綴:換 trade id、數字換成這件物品的條數、勾選 */
export function selectModCount (filter: ModCountFilter, kind: ModCountKind): void {
  const mc = filter.modCount
  if (!mc) return
  mc.kind = kind
  filter.tradeId = [...mc.ids[kind]]
  filter.roll = countRoll(mc.counts[kind])
  filter.disabled = false
}
