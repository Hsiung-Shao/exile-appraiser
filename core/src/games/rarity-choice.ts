/** 查價條件「稀有度」選單的純邏輯(GitHub issue #210;元件 `RarityPicker.vue`,兩代 FiltersBlock 共用) */

/** 交易站 `type_filters.rarity` 的值(兩代相同);`nonunique` = 普通 / 魔法 / 稀有都算,畫面寫「稀有度不限」 */
export const RARITY_VALUES = ['nonunique', 'normal', 'magic', 'rare'] as const
export type RarityValue = typeof RARITY_VALUES[number]

export interface RarityFilter {
  value: string
  /** PoE1:停用 = 送 `nonunique` */
  disabled?: boolean
  /** 可以選的稀有度;沒有 = 不畫選單 */
  choices?: readonly RarityValue[]
}

/** 選了一定 0 筆的不列(國際服實測):藥劑 / 護符 / 萃取物沒有稀有;聖物 / 硬幣(`magic-only`)連普通也沒有 */
export function rarityChoices (kind: 'any' | 'no-rare' | 'magic-only'): readonly RarityValue[] {
  if (kind === 'any') return RARITY_VALUES
  return RARITY_VALUES.filter(v => v !== 'rare' && (kind === 'no-rare' || v !== 'normal'))
}

/** 目前實際送出的稀有度 */
export function currentRarity (filter: RarityFilter): string {
  return filter.disabled ? 'nonunique' : filter.value
}

export function setRarity (filter: RarityFilter, value: string): void {
  if (!filter.choices?.includes(value as RarityValue)) return
  filter.value = value
  if (filter.disabled != null) filter.disabled = false
}
