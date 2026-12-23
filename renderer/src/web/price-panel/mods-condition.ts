/**
 * 掛單卡「不看詞綴再查」(2026-12-23,GitHub issue #181:使用者拿帶詞綴條件的最低價,跟自己在市集沒設詞綴查到的價格比,以為查錯)。
 * 只換這一次送出的條件,不動使用者在面板上勾的詞綴(改了會讓 CheckedItem 收起結果)。
 */
interface StatLike { disabled: boolean, group?: string, meta?: { disabled: boolean }, stats?: StatLike[] }

/** 會送進查詢的詞綴條件數(含防禦 / DPS / 偽屬性合計);群組停用時裡面的都不算 */
export function activeModCount (stats: readonly unknown[]): number {
  return (stats as readonly StatLike[]).reduce((n, s) => {
    if (s.group) return n + (s.meta?.disabled ? 0 : s.stats!.filter(x => !x.disabled).length)
    return n + (s.disabled ? 0 : 1)
  }, 0)
}

/** 同一個底材、不看詞綴:查類別的改查基底(否則整類物品的最低價沒有參考價值),其餘條件(汙染、品質、聯盟…)照舊 */
export function filtersWithoutMods<T extends { searchRelaxed?: { disabled: boolean } }> (filters: T): T {
  return filters.searchRelaxed ? { ...filters, searchRelaxed: { ...filters.searchRelaxed, disabled: true } } : filters
}
