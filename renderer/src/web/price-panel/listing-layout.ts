// 查價面板 B 改版 P4(2026-10-14):掛單顯示方式「方塊 / 長條」。
// 純函式(不 import Config / vue),Config.ts 與 useListingLayout.ts 共用。
// 設定檔是 `{ item }`:原本通貨另記一格 `bulk`,2026-12-24 不再查以物易物後只剩一種掛單卡,舊檔的 `bulk` 丟掉。
export type ListingLayoutMode = 'grid' | 'list'
export interface ListingLayout { item: ListingLayoutMode }

export function defaultListingLayout (): ListingLayout {
  return { item: 'grid' }
}

/** 舊設定檔沒有 / 壞值 → 預設 */
export function normListingLayout (v: unknown): ListingLayout {
  const item = (v != null && typeof v === 'object') ? (v as Record<string, unknown>).item : undefined
  return item === 'grid' || item === 'list' ? { item } : defaultListingLayout()
}
