<!--
  移植自 Awakened PoE Trade(SnosMe,MIT)經繁中 fork awakened-poe-trade-zh-TW(Hsiung-Shao,MIT)
  `renderer/src/web/price-check/trends/PriceTrend.vue`。授權見 NOTICE.md / LICENSES/。
  exile-appraiser(第 24 步)的改動以 `exile-appraiser:` 註解標出:走勢圖改手繪 SVG(不加 apexcharts)、
  只顯示 poe.ninja exchange 類(通貨價格區)、沒有價格整塊不顯示;另照 Exiled Exchange 2 的 PriceTrend 加上
  每小時成交量(通貨 / 物品,依設定「通貨每小時成交量」)與「成交量最大」通貨;外開走 Host.openExternal。
  2026-10-14 B 改版:本檔呈現層已重寫 —— 本檔只組資料(`market`),價格 / 走勢 / 成交量的計算與只顯示 exchange 類的條件不變。
  2026-12-23:走勢與漲跌 % 跟著卡片上的價格單位(`trendIn(price.currency)` + `marketChangeOf`,與懸浮選單 / 物價追蹤同一套);
  上游的 deltaFromGraph(原始走勢、標準差 × 2 的波動幅度)移除。
  2026-12-26(使用者要求):改畫 renderer `price-panel/CurrencyPrices.vue` —— poe.ninja 與官方通貨交易所並排、份量相同;
  「你的這一疊」與通貨交易所也由它畫(原 StackValue / ExchangeCard 移除),所以沒有 poe.ninja 價格時本元件仍要掛著。
-->
<template>
  <currency-prices game="poe1" :ref-name="item.info.refName" :item-icon="item.info.icon" :item-name="item.info.name"
    :ninja="market" :stack="stack" @open="openNinja" />
</template>

<script lang="ts">
import { defineComponent, PropType, computed, watch } from 'vue'
import { useI18nNs } from '@/web/i18n'
import { displayRounding, usePoeninja } from '@/web/background/Prices'
import { isValuableBasetype, getDetailsId } from './getDetailsId'
import { ParsedItem } from '@/parser'
import { artificialSlowdown } from '../trade/artificial-slowdown'
import { ItemFilters } from '../filters/interfaces'
// exile-appraiser: 成交量設定 / 外開;2026-10-14 B 改版:走勢圖仍是手繪 SVG PriceSparkline,在 CurrencyPrices 內
import { volumeParts as volumePartsOf } from '@/web/background/price-trend'
import CurrencyPrices from '@/web/price-panel/CurrencyPrices.vue'
import { marketTrend, type MarketView } from '@/web/price-panel/price-hero'
import { AppConfig } from '@/web/Config'
import { PriceCheckWidget } from '@/web/overlay/interfaces'
import { Host } from '@/web/background/IPC'

const slowdown = artificialSlowdown(800)

export default defineComponent({
  components: {
    CurrencyPrices
  },
  props: {
    item: {
      type: Object as PropType<ParsedItem>,
      required: true
    },
    filters: {
      type: Object as PropType<ItemFilters>,
      required: true
    }
  },
  setup (props) {
    const { t } = useI18nNs('trade_result')
    const { findPriceByQuery, autoCurrency } = usePoeninja()

    watch(() => props.item, (item) => {
      slowdown.reset(item)
    }, { immediate: true })

    const trend = computed(() => {
      const detailsId = getDetailsId(props.item)
      const trend = detailsId && findPriceByQuery(detailsId)
      if (!trend) return
      // exile-appraiser: 通貨價格區只顯示 poe.ninja exchange 類(通貨、碎片、命運卡…);傳奇 / 寶石等 item overview 不顯示
      if (!trend.exchange) return

      const price = (props.item.info.refName === 'Divine Orb')
        ? { min: trend.chaos, max: trend.chaos, currency: 'chaos' as const }
        : autoCurrency(trend.chaos)

      // exile-appraiser: 每小時成交量(volumeChaos 為 chaos 單位;物品數 = 成交額 / 單價)、成交量最大的對手通貨
      let volume: { currency: string, perHour: string, itemsPerHour: string, highest?: string } | undefined
      if (trend.volumeChaos !== undefined) {
        const perHour = autoCurrency(trend.volumeChaos)
        volume = {
          currency: perHour.currency,
          perHour: displayRounding(perHour.min),
          itemsPerHour: displayRounding(trend.volumeChaos / trend.chaos),
          highest: trend.maxVolumeCurrency
        }
      }

      return {
        prices: trend.prices,
        ...marketTrend(trend.prices, price.currency, trend.trendIn),
        url: trend.url,
        volume
      }
    })

    const volumeSetting = computed(() => AppConfig<PriceCheckWidget>('price-check')!.currencyVolume)
    const volumeParts = computed(() => volumePartsOf(volumeSetting.value))
    const valuableBasetype = computed(() => isValuableBasetype(props.item))

    // CurrencyPrices 的 poe.ninja 那一欄(數字與單位照原本的 trend)
    const market = computed<MarketView | undefined>(() => {
      const tr = trend.value
      if (!tr) return undefined
      const vol = tr.volume
      return {
        loading: !valuableBasetype.value && !slowdown.isReady.value,
        prices: tr.prices,
        trendUnit: tr.trendUnit,
        change: tr.change,
        volumeValue: vol && volumeParts.value.value ? { amount: vol.perHour, unit: vol.currency } : undefined,
        volumeItems: vol && volumeParts.value.item ? { amount: vol.itemsPerHour } : undefined,
        highest: vol?.highest,
        baseItem: valuableBasetype.value
      }
    })

    const stack = computed(() => props.filters.stackSize
      ? { have: props.filters.stackSize.value, max: props.item.stackSize?.max }
      : undefined)

    return {
      t,
      trend,
      market,
      stack,
      openNinja () {
        // exile-appraiser: window.open → Host.openExternal(系統瀏覽器)
        void Host.openExternal(trend.value!.url)
      },
      isValuableBasetype: valuableBasetype,
      slowdown,
      volumeParts
    }
  }
})
</script>
