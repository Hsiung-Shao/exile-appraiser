/**
 * exile-appraiser: renderer(Vite + Vue)用的 PoE2 入口。
 *
 * 為什麼另外一個檔:renderer 的 tsconfig 把 `@/parser` 等指到 poe1(poe1 的移植檔逐字用 `@/…`),
 * 同一個 TS program 不可能讓 poe2 的 `@/…` 指到 poe2。所以 renderer **型別上**不讀 poe2 的原始碼,
 * 只認 `renderer/src/web/games/poe2-entry.d.ts` 這份宣告;執行期由 Vite 的 `@poe2-entry` alias 指到這裡,
 * 再由 vite.config.mts 的 importer 感知解析器讓 poe2 檔案內的 `@/…` 先找 poe2/src、找不到才退回 renderer/src。
 * 宣告與實作是否一致,由 `renderer-entry.check.ts`(poe2 的 vue-tsc 專案)把關。
 */
export { poe2Adapter, browserDataSource, setTradeContextProvider, setHostOptionsProvider } from './index'
// exile-appraiser(第 24 步):查價面板「通貨價格區」—— renderer 注入 poe.ninja 價格源(web/background/Prices.ts)
export { setPriceSource } from '@/web/background/Prices'
// exile-appraiser(2026-10-15):查價結果懸停浮窗繁中資料在啟動後閒置時預先載入(第一次查價就能翻)
export { scheduleDisplayZhPreload } from '@/web/price-check/trade/display-zh'
// exile-appraiser(2026-10-15):懸浮選單標題列的限流狀態點讀 PoE2 交易站限流規則(renderer/src/web/overlay/FloatMenu.vue)
export { tradeSession as poe2TradeSession } from '@/web/price-check/trade/common'
// exile-appraiser(2026-11-30):懸浮選單「物價追蹤」的名稱 / 圖示(renderer/src/web/overlay/FloatMenuPriceTrack.vue)
export { itemByRef } from './index'
// exile-appraiser: 一鍵回報(renderer/src/web/report.ts)用預設篩選重算查詢 JSON
export { createPresets, createTradeRequest } from './index'
export { parseClipboard } from '@/parser'
export { poe2dbUrl, poe2wikiUrl } from '@/web/item-check/poedb'
// exile-appraiser(WP-S):靈魂之井揭露面板 OCR 的比對與顯示字串(renderer/src/web/overlay/OcrBadges.vue)
export { matchRevealLines, poolLabel as revealPoolLabel, rangeLabel as revealRangeLabel } from './desecration/reveal-entry'
// exile-appraiser(WP-R2):符文塑形面板 OCR 列 → refName / poe.ninja 鍵(renderer/src/web/overlay/RuneshapePrices.vue;docs/runeshape.md)
export { matchRunesRows, matchRunesRowsFor, ensureRuneshapeIndex } from './runeshape/match'
// exile-appraiser:符文塑形無 ninja 價的列 → 自動查交易站(帶與產物相符的篩選;docs/runeshape.md「自動查市集」)
export { planRuneTradeQuery, runeTradeUnavailable, summarizeRuneTrade, createRuneTradeQueue, withRuneTrade429 } from './runeshape/trade-lookup'
export { default as CheckedItem } from '@/web/price-check/CheckedItem.vue'
// exile-appraiser(2026-10-03):未鑑定傳奇選擇(上游 PriceCheckWindow.vue 掛在 CheckedItem 上方;沒掛 = 未鑑定傳奇的查價面板一片空白)
export { default as UnidentifiedResolver } from '@/web/price-check/unidentified-resolver/UnidentifiedResolver.vue'
export { default as RateLimiterState } from '@/web/price-check/trade/RateLimiterState.vue'
// exile-appraiser:查價面板旁的相關物品(上游 PriceCheckWindow.vue 掛在限流鈕旁;資料 item-drop.json)
export { default as RelatedItems } from '@/web/price-check/related-items/RelatedItems.vue'
