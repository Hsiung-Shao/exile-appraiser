/**
 * 掛單卡上方要顯示哪一種提示(兩代 TradeListing 共用,畫面在 `ListingTimeHint.vue`)。
 * 官方通貨交易所買賣的物品不能標即刻購買,一定 0 筆 → 說明原因優先於「上架時間」
 * (記住過上架時間的人按「改查任何時間」仍是 0 筆,還會把自己的設定清掉);
 * 改查線上賣家後有結果,多半是買不到的假低價 → 固定提醒。
 */
export type ListingHintKind = 'exchange' | 'fake' | 'time' | 'instant'

export function listingHint (q: {
  /** 查到幾筆;還沒查完 = undefined */
  total: number | undefined
  /** 有上架時間限制 */
  timeLimited: boolean
  /** 只查即刻購買 */
  instantOnly: boolean
  /** 官方通貨交易所買賣的物品 */
  onExchange: boolean
}): ListingHintKind | null {
  if (q.total == null) return null
  if (q.onExchange) {
    if (q.instantOnly) return q.total === 0 ? 'exchange' : null
    if (q.total > 0) return 'fake'
  }
  if (q.total > 0) return null
  return q.timeLimited ? 'time' : q.instantOnly ? 'instant' : null
}
