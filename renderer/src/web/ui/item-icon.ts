/**
 * 物品圖示(2026-12-21,使用者回報未鑑定的多個候選物品有的破圖、有的空白;符文選單整排破圖)。
 * - 資料裡沒有圖示的物品(PoE1 3.30 新傳奇等:`""` / `null` / `%NOT_FOUND%`)改用替代圖,不再當成網址。
 * - 遠端圖示(web.poecdn.com)下載失敗時也換成替代圖,只換一次(替代圖本身壞了不會無限重試)。
 *   失敗寫一行 `[icon]` 記錄(最多 20 行):符文選單整排破圖在這台機器重現不出來,留記錄判斷是不是當下的網路。
 */
export const ITEM_ICON_FALLBACK = '/images/404.png'

export function itemIconSrc (icon: string | null | undefined): string {
  return !icon || icon === '%NOT_FOUND%' ? ITEM_ICON_FALLBACK : icon
}

let logged = 0

export function onItemIconError (e: Event): void {
  const img = e.target as HTMLImageElement | null
  if (!img || img.dataset.iconFallback) return
  img.dataset.iconFallback = '1'
  if (logged < 20) {
    logged++
    console.warn(`[icon] 圖示載入失敗,改用替代圖:${img.src}`)
  }
  img.src = ITEM_ICON_FALLBACK
}
