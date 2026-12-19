<!--
  移植自 Awakened PoE Trade(SnosMe,MIT)經繁中 fork awakened-poe-trade-zh-TW(Hsiung-Shao,MIT)`renderer/src/web/price-check/CheckedItem.vue`。
  2026-10-14 B 改版:本檔呈現層已重寫 —— 頂端價格區 = renderer `price-panel/PriceHero.vue`(通貨:PriceTrend 的「市價」卡 +
  StackValue「你的這一疊」卡,移到篩選器上方)。一般物品的「建議售價」價格區使用者看過實機後移除(2026-10-14),
  一般物品只看掛單卡(標題列「最低」)。查詢組法、搜尋時機不變。
-->
<template>
  <div v-if="show" class="p-4 layout-column min-h-0">
    <filter-name
      :filters="itemFilters"
      :item="item" />
    <price-trend
      :item="item"
      :filters="itemFilters" />
    <stack-value :filters="itemFilters" :item="item"/>
    <!-- exile-appraiser: 官方通貨交易所每小時成交(2026-12-19) -->
    <exchange-card game="poe1" :ref-name="item.info.refName" :item-icon="item.info.icon" :item-name="item.info.name" />
    <filters-block
      ref="filtersComponent"
      :filters="itemFilters"
      :stats="itemStats"
      :item="item"
      :presets="presets"
      @preset="selectPreset"
      @submit="doSearch = true" />
    <trade-listing
      v-if="tradeAPI === 'trade' && doSearch"
      ref="tradeService"
      :filters="itemFilters"
      :stats="itemStats"
      :item="item"
      @reset="resetTradeResults" />
    <trade-bulk
      v-if="tradeAPI === 'bulk' && doSearch"
      ref="tradeService"
      :filters="itemFilters"
      :item="item"
      @reset="resetTradeResults" />
    <div v-if="!doSearch" class="flex justify-between items-center">
      <div class="flex w-40" @mouseenter="handleSearchMouseenter">
        <button class="btn" @click="doSearch = true" style="min-width: 5rem;">{{ t('Search') }}</button>
      </div>
      <trade-links v-if="tradeAPI === 'trade'"
        :get-link="makeTradeLink" />
    </div>
    <p v-if="showComplexityHint" :class="$style.complexityHint">
      <i class="fas fa-info-circle" />
      {{ t('item.complexity_hint') }}
    </p>
    <!-- exile-appraiser: 2026-11-18 傭兵契約書條件超過交易站大約能接受的條數時提醒(使用者要求) -->
    <p v-if="tooComplex" :class="[$style.complexityHint, $style.complexityWarn]" data-hint="query-too-complex">
      <i class="fas fa-exclamation-triangle" />
      {{ t(tooComplex.kind === 'mercenary-groups' ? 'ppz.listing.too_complex_merc_groups' : tooComplex.kind === 'mercenary' ? 'ppz.listing.too_complex_merc' : 'ppz.listing.too_complex', [tooComplex.count, tooComplex.limit]) }}
    </p>
  </div>
</template>

<script lang="ts">
// exile-appraiser: 移除 PricePrediction 與贊助區塊(showPredictedPrice / showSupportLinks);DustValue(拆粉量 + poe.ninja dust/chaos)2026-12-06 起改由 renderer App.vue 畫在神聖石匯率列旁(使用者裁定);overlay 型別改 @/web alias;交易站網址 ?q= 改 encodeURIComponent
// exile-appraiser(第 24 步):PriceTrend(通貨價格區:兌換價、7 天走勢、每小時成交量)/ StackValue 加回,只對 poe.ninja exchange 類顯示;
// 台服與沒有 ninja 價的物品整塊不顯示(元件內判斷)。PricePrediction 仍不做 → 不再用 v-else 掛在它後面
import { defineComponent, PropType, watch, ref, nextTick, computed, ComponentPublicInstance } from 'vue'
import { useI18n } from 'vue-i18n'
import { ItemRarity, ItemCategory, ParsedItem } from '@/parser'
import TradeListing from './trade/TradeListing.vue'
import TradeBulk from './trade/TradeBulk.vue'
import TradeLinks from './trade/TradeLinks.vue'
import { apiToSatisfySearch, getTradeEndpoint } from './trade/common'
import FiltersBlock from './filters/FiltersBlock.vue'
import { createPresets } from './filters/create-presets'
import FilterName from './filters/FilterName.vue'
import PriceTrend from './trends/PriceTrend.vue'
import ExchangeCard from '@/web/price-panel/ExchangeCard.vue'
import StackValue from './expected-value/StackValue.vue'
import { CATEGORY_TO_TRADE_ID, createTradeRequest } from './trade/pathofexile-trade'
import { queryComplexity } from './trade/query-complexity'
import { AppConfig } from '@/web/Config'
import { FilterPreset } from './filters/interfaces'
import { PriceCheckWidget } from '@/web/overlay/interfaces'
import { applyPoe1Memory } from '@/web/price-panel/online-filter-memory'
import { useLeagues } from '@/web/background/Leagues'

export default defineComponent({
  name: 'CheckedItem',
  components: {
    TradeListing,
    TradeBulk,
    TradeLinks,
    FiltersBlock,
    FilterName,
    PriceTrend,
    ExchangeCard,
    StackValue
  },
  props: {
    item: {
      type: Object as PropType<ParsedItem>,
      required: true
    },
    advancedCheck: {
      type: Boolean,
      required: true
    }
  },
  setup (props) {
    const widget = computed(() => AppConfig<PriceCheckWidget>('price-check')!)
    const leagues = useLeagues()

    const presets = ref<{ active: string, presets: FilterPreset[] }>(null!)
    const itemFilters = computed(() => presets.value.presets.find(preset => preset.id === presets.value.active)!.filters)
    // exile-appraiser: 2026-11-09 標題列聯盟 ↔ 掛單「線上」選單的聯盟同步(使用者回報兩處不同步);
    // 標題列改 → 這件物品所有 preset 跟著改;選單改 → 寫回標題列(全域聯盟)
    watch(() => leagues.selectedId.value, (id) => {
      if (!id || !presets.value) return
      for (const p of presets.value.presets) if (p.filters.trade.league !== id) p.filters.trade.league = id
    })
    watch(() => presets.value ? itemFilters.value.trade.league : undefined, (id) => {
      if (id && leagues.selectedId.value !== id) leagues.selectedId.value = id
    })
    const itemStats = computed(() => presets.value.presets.find(preset => preset.id === presets.value.active)!.stats)
    const doSearch = ref(false)
    const tradeAPI = ref<'trade' | 'bulk'>('bulk')

    // TradeListing.vue OR TradeBulk.vue
    const tradeService = ref<{ execSearch(): void } | null>(null)
    // FiltersBlock.vue
    const filtersComponent = ref<ComponentPublicInstance>(null!)

    watch(() => props.item, (item, prevItem) => {
      const prevCurrency = (presets.value != null) ? itemFilters.value.trade.currency : null

      presets.value = createPresets(item, {
        league: leagues.selectedId.value!,
        merchantOnly: widget.value.merchantOnly,
        collapseListings: widget.value.collapseListings,
        activateStockFilter: widget.value.activateStockFilter,
        searchStatRange: widget.value.searchStatRange,
        useEn: AppConfig().useIntlSite,
        currency: (prevItem &&
          item.info.namespace === prevItem.info.namespace &&
          item.info.refName === prevItem.info.refName
        ) ? prevCurrency : widget.value.defaultCurrency
      })
      // exile-appraiser: 2026-10-29 掛單卡「線上」選單記住的離線 / 上架時間套到每個 preset(online-filter-memory.ts;商人 / 通貨已由上面的 opts 讀設定)
      const onlineMemory = widget.value.onlineFilterMemory
      if (onlineMemory) {
        for (const p of presets.value.presets) applyPoe1Memory(p.filters.trade, onlineMemory)
      }

      if ((!props.advancedCheck && !widget.value.smartInitialSearch) ||
          (props.advancedCheck && !widget.value.lockedInitialSearch)) {
        doSearch.value = false
      } else {
        doSearch.value = Boolean(
          (item.rarity === ItemRarity.Unique) ||
          (presets.value.active === 'filters.preset_bulk') ||
          (item.mapCompletionReward) ||
          (item.category === ItemCategory.HeistContract) ||
          (item.category === ItemCategory.HeistBlueprint) ||
          (item.category === ItemCategory.SanctumRelic) ||
          (item.category === ItemCategory.Charm) ||
          (item.category === ItemCategory.Idol) ||
          (!CATEGORY_TO_TRADE_ID.has(item.category!) &&
            item.info.refName !== 'Mercenary Warrant') ||
          (item.isUnidentified) ||
          (item.isVeiled)
        )
      }

      tradeAPI.value = apiToSatisfySearch(props.item, itemStats.value, itemFilters.value)
    }, { immediate: true })

    watch(() => [props.item, doSearch.value], () => {
      if (doSearch.value === false) return

      tradeAPI.value = apiToSatisfySearch(props.item, itemStats.value, itemFilters.value)

      // NOTE: child `trade-xxx` component renders/receives props on nextTick
      nextTick(() => {
        if (tradeService.value) {
          tradeService.value.execSearch()
        }
      })
    }, { deep: false, immediate: true })

    watch(() => [props.item, doSearch.value, itemStats.value, itemFilters.value], (curr, prev) => {
      const cItem = curr[0]; const pItem = prev[0]
      const cIntaracted = curr[1]; const pIntaracted = prev[1]

      if (cItem === pItem && cIntaracted === true && pIntaracted === true) {
        // force user to press Search button on change
        doSearch.value = false
      }
    }, { deep: true })

    watch(() => [props.item, JSON.stringify(itemFilters.value.trade)], (curr, prev) => {
      const cItem = curr[0]; const pItem = prev[0]
      const cTrade = curr[1]; const pTrade = prev[1]

      if (cItem === pItem && cTrade !== pTrade) {
        nextTick(() => {
          doSearch.value = true
        })
      }
    }, { deep: false })

    const show = computed(() => {
      return !(props.item.rarity === ItemRarity.Unique &&
        props.item.isUnidentified &&
        props.item.info.unique == null)
    })

    function handleSearchMouseenter (e: MouseEvent) {
      if ((filtersComponent.value.$el as HTMLElement).contains(e.relatedTarget as HTMLElement)) {
        doSearch.value = true

        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur()
        }
      }
    }

    const { t } = useI18n()

    return {
      t,
      itemFilters,
      itemStats,
      doSearch,
      tradeAPI,
      tradeService,
      filtersComponent,
      show,
      handleSearchMouseenter,
      showComplexityHint: computed(() => !widget.value.builtinBrowser && !doSearch.value &&
        props.item.info.refName === 'Mercenary Warrant'),
      tooComplex: computed(() => {
        if (props.item.info.refName !== 'Mercenary Warrant') return null
        return queryComplexity(createTradeRequest(itemFilters.value, itemStats.value).query)
      }),
      presets: computed(() => presets.value.presets.map(preset =>
        ({ id: preset.id, active: (preset.id === presets.value.active) }))),
      selectPreset (id: string) {
        presets.value.active = id
      },
      makeTradeLink () {
        return `https://${getTradeEndpoint()}/trade/search/${itemFilters.value.trade.league}?q=${encodeURIComponent(JSON.stringify(createTradeRequest(itemFilters.value, itemStats.value)))}`
      },
      resetTradeResults () {
        doSearch.value = false
      }
    }
  }
})
</script>

<style lang="postcss" module>
@reference "../../../../renderer/src/theme/tailwind.css"; /* exile-appraiser: Tailwind 4 升級(2026-10-24),讓 @apply / theme() 認得 utility */
.complexityHint {
  display: flex;
  align-items: baseline;
  gap: theme('spacing.2');
  margin-top: theme('spacing.4');
  padding: theme('spacing.2') theme('spacing.4') theme('spacing.2') theme('spacing.3');
  border-radius: theme('borderRadius.DEFAULT');
  background: theme('colors.gray.900');
  text-wrap-style: pretty;

  & > i {
    color: theme('colors.gray.600');
  }
}

.complexityWarn {
  margin-top: theme('spacing.2');
  color: var(--warn);

  & > i {
    color: inherit;
  }
}
</style>
