// 2026-12-15:兩代 TradeListing 讀寫掛單通貨過濾(切換即寫設定,Config 的 watch 300 ms 後存檔)。
import { computed, type ComputedRef } from 'vue'
import { AppConfig } from '@/web/Config'
import type { PriceCheckWidget } from '@/web/overlay/interfaces'
import { normListingCurrencyPairs, pairKeeps, withListingCurrencyPair, type ListingCurrencyPair } from './currency-pair'

export function useListingCurrencyPair (game: 'poe1' | 'poe2'): {
  pair: ComputedRef<ListingCurrencyPair>
  setPair: (pair: ListingCurrencyPair) => void
  /** 給 useTradeApi:這筆掛單的標價通貨要不要顯示 */
  keeps: (currency: string) => boolean
} {
  const widget = () => AppConfig<PriceCheckWidget>('price-check')
  const pair = computed(() => normListingCurrencyPairs(widget().listingCurrencyPair)[game])
  return {
    pair,
    setPair (next) {
      const w = widget()
      if (normListingCurrencyPairs(w.listingCurrencyPair)[game] === next) return
      w.listingCurrencyPair = withListingCurrencyPair(w.listingCurrencyPair, game, next)
    },
    keeps: (currency) => pairKeeps(pair.value, currency)
  }
}
