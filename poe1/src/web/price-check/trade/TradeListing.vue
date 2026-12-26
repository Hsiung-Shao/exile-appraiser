<template>
  <div v-if="!error" class="listing-root">
    <div v-if="item.info.exchangeable" :class="$style.legacyMessage">
      {{ t(':legacy_bulk_xchg_msg') }}
    </div>
    <div class="listing-card" data-listing-kind="item">
    <div class="listing-head">
      <span class="listing-head-title">{{ t('ppz.listing.title') }}</span>
      <span v-if="lowest" class="listing-head-sub" data-listing-lowest>{{ t('ppz.listing.lowest', { price: lowest }) }}</span>
      <span class="flex items-baseline">
        <span class="mr-1">{{ t(':matched') }}</span>
        <span v-if="!list" class="text-gray-600">...</span>
        <span v-else class="text-gray-400">{{ list.total }}{{ list.inexact ? '+' : '' }}</span>
      </span>
      <online-filter v-if="list" :filters="filters" />
      <!-- 交易鈕固定在第 2 行(使用者 2026-11-16) -->
      <span class="listing-spacer"></span>
      <listing-layout-toggle :model-value="layout" @update:model-value="setLayout" />
      <div v-if="list" class="listing-head-row2">
        <trade-links v-if="list"
          :get-link="makeTradeLink" />
        <listing-currency-pair :model-value="pair" :scanned="scanned" :kept="kept" @update:model-value="setPair" />
      </div>
    </div>
    <div class="listing-body">
      <listing-time-hint v-if="hint" :kind="hint" :limit="timeLimit" @any-time="clearTimeLimit" @include-online="includeOnline" />
      <listing-cap-note v-if="capState" :state="capState" />
      <listing-mods-hint v-if="modCount" :count="modCount" :ignored="ignoreMods" @toggle="toggleMods" />
      <div v-if="layout === 'grid'" class="listing-grid" data-listing-layout="grid">
        <template v-for="(result, idx) in groupedResults">
          <div v-if="!result" :key="idx" class="listing-tile is-placeholder"></div>
          <!-- exile-appraiser(2026-10-15):一筆掛單抽成 TradeItem(持有懸停浮窗的 tippy) -->
          <trade-item v-else :key="result.id" :result="result" :item="item" :filters="filters" :show-seller="showSeller" layout="grid" />
        </template>
      </div>
      <table v-else class="table-stripped w-full" data-listing-layout="list">
        <thead>
          <tr class="text-left">
            <th :class="$style.tableHeading">
              <div class="px-2">{{ t(':price') }}</div>
            </th>
            <th v-if="item.stackSize" :class="$style.tableHeading">
              <div class="px-2">{{ t(':stock') }}</div>
            </th>
            <th v-if="filters.itemLevel" :class="$style.tableHeading">
              <div class="px-2">{{ t(':item_level') }}</div>
            </th>
            <th v-if="item.category === 'Gem'" :class="$style.tableHeading">
              <div class="px-2">{{ t(':gem_level') }}</div>
            </th>
            <th v-if="(filters.quality && !filters.quality.disabled) || item.category === 'Gem'" :class="$style.tableHeading">
              <div class="px-2">{{ t(':quality') }}</div>
            </th>
            <th :class="[$style.tableHeading, { 'w-full': !showSeller }]">
              <div class="pr-2 pl-4">
                <span class="ml-1" style="padding-left: 0.375rem;">{{ t(':listed') }}</span>
              </div>
            </th>
            <th v-if="showSeller" class="w-full" :class="$style.tableHeading">
              <div class="px-2">{{ t(':seller') }}</div>
            </th>
          </tr>
        </thead>
        <tbody style="overflow: scroll;">
          <template v-for="(result, idx) in groupedResults">
            <tr v-if="!result" :key="idx">
              <td colspan="100" class="text-transparent">***</td>
            </tr>
            <trade-item v-else :key="result.id" :result="result" :item="item" :filters="filters" :show-seller="showSeller" layout="list" />
          </template>
        </tbody>
      </table>
    </div>
    </div>
  </div>
  <ui-error-box v-else>
    <template #name>{{ t(':error') }}</template>
    <p v-if="error.includes('JSON')">{{ t('app.leagues_failed_help') }}</p>
    <trade-error-text v-else :error="error" />
    <template #actions>
      <button class="btn" @click="retrySearch">{{ t('Retry') }}</button>
      <button class="btn" @click="openTradeLink">{{ t('Browser') }}</button>
      <report-inline mode="trade" :detail="error" />
    </template>
  </ui-error-box>
</template>

<script lang="ts">
// exile-appraiser: 2026-10-14 B 改版:呈現層已重寫(掛單卡標題列 + 方塊 / 長條切換;方塊 = 兩欄小卡片,長條 = 原本的表格列;
// 搜尋 / 分組 / 查詢組法不動。setup 回傳的 list / groupedResults / error 名稱與形狀維持,CheckedItem 的價格區會讀)
// exile-appraiser(2026-10-15):每筆掛單的長條列 / 方塊卡片搬到 TradeItem.vue(加懸停浮窗;合併掛單 = groupedResults 的第一筆)
// exile-appraiser: 交易層 request 函式改帶 TradeContext(activeTradeContext());requestResults 不再收 opts;交易站網址的 ?q= 改 encodeURIComponent
import { defineComponent, computed, watch, PropType, inject, shallowReactive, shallowRef } from 'vue'
import { useI18nNs } from '@/web/i18n'
import UiErrorBox from '@/web/ui/UiErrorBox.vue'
// exile-appraiser: 就地回報(2026-10-08):查價失敗時錯誤框多一顆「回報問題」(沒有宿主注入時不畫)
import ReportInline from '@/web/ui/ReportInline.vue'
// exile-appraiser: 限流 / Cloudflare / 交易站故障 / 網路不通改成一般說明(2026-12-19)
import TradeErrorText from '@/web/ui/TradeErrorText.vue'
import { requestTradeResultList, requestResults, createTradeRequest, PricingResult, SearchResult } from './pathofexile-trade'
import { activeTradeContext, getTradeEndpoint, tradeSession } from './common'
// exile-appraiser: 2026-12-26 符合超過 1 萬筆 → 自動加價格上限再查,找出真正最便宜的
import { setProperty } from 'dot-prop'
import { canSearchNow, findCheapest, firstCap, type CapState } from '@exile-appraiser/core/price/cheapest'
import { usePoeninja } from '@/web/background/Prices'
import ListingCapNote from '@/web/price-panel/ListingCapNote.vue'
import { AppConfig } from '@/web/Config'
import { PriceCheckWidget } from '@/web/overlay/interfaces'
import { ItemFilters, FilterOrGroup } from '../filters/interfaces'
import { ParsedItem } from '@/parser'
import { artificialSlowdown } from './artificial-slowdown'
import OnlineFilter from './OnlineFilter.vue'
import TradeLinks from './TradeLinks.vue'
import ListingLayoutToggle from '@/web/price-panel/ListingLayoutToggle.vue'
import TradeItem from './TradeItem.vue'
// exile-appraiser: 2026-12-13 查到 0 筆而且有上架時間限制 → 提示 + 一鍵改查任何時間(GitHub issue #111;改條件後 CheckedItem 會重新查詢)
import ListingTimeHint from '@/web/price-panel/ListingTimeHint.vue'
import { listingHint } from '@/web/price-panel/listing-hint'
import { useCurrencyExchange } from '@/web/background/currency-exchange'
// exile-appraiser: 2026-12-23 價格帶了幾條詞綴條件 + 一鍵不看詞綴再查(GitHub issue #181;查詢組法不動,只換傳進去的條件)
import ListingModsHint from '@/web/price-panel/ListingModsHint.vue'
import { activeModCount, carryIgnoreMods, filtersWithoutMods, takeIgnoreMods } from '@/web/price-panel/mods-condition'
import { listedLimit, rememberPoe1 } from '@/web/price-panel/online-filter-memory'
import { useListingLayout } from '@/web/price-panel/useListingLayout'
import ListingCurrencyPair from '@/web/price-panel/ListingCurrencyPair.vue'
import { useListingCurrencyPair } from '@/web/price-panel/useListingCurrencyPair'

const slowdown = artificialSlowdown(900)

const SHOW_RESULTS = 20
const API_FETCH_LIMIT = 100
const MIN_NOT_GROUPED = 7
const MIN_GROUPED = 10

// exile-appraiser: 2026-12-15 只看 D/C、D/E、E/C 標價(`keeps`):分組前先濾掉,補抓頁數照濾過的數量算;
// 切換時 `refill()` 從停下的地方接著抓(上限同原本 API_FETCH_LIMIT)。查詢組法不動
function useTradeApi (keeps: (currency: string) => boolean) {
  let searchId = 0
  let more: (() => Promise<void>) | null = null
  let fetching = 0
  let collapseMerchant = false
  const error = shallowRef<string | null>(null)
  const searchResult = shallowRef<SearchResult | null>(null)
  const fetchResults = shallowRef<PricingResult[]>([])
  const capState = shallowRef<CapState | null>(null)

  const groupedResults = computed(() => {
    const out: Array<PricingResult & { listedTimes: number }> = []
    for (const result of fetchResults.value) {
      if (result == null) break
      if (!keeps(result.priceCurrency)) continue
      if (out.length === 0 || (result.hasFee && !collapseMerchant)) {
        out.push({ listedTimes: 1, ...result })
        continue
      }
      const existingRes = out.find((added, idx) =>
        (
          added.accountName === result.accountName &&
          added.priceCurrency === result.priceCurrency &&
          added.priceAmount === result.priceAmount
        ) ||
        (
          added.accountName === result.accountName &&
          (out.length - idx) <= 2 // last or prev
        )
      )
      if (existingRes) {
        if (existingRes.stackSize) {
          existingRes.stackSize += result.stackSize!
        } else {
          existingRes.listedTimes += 1
        }
      } else {
        out.push({ listedTimes: 1, ...result })
      }
    }
    return out
  })

  async function search (filters: ItemFilters, stats: FilterOrGroup[]) {
    // exile-appraiser: 移到 try 外,舊的一次失敗時 catch 才比得出來
    searchId += 1
    const _searchId = searchId
    try {
      more = null
      error.value = null
      searchResult.value = null
      capState.value = null
      const _fetchResults: PricingResult[] = shallowReactive([])
      fetchResults.value = _fetchResults

      const request = createTradeRequest(filters, stats)
      let _searchResult = await requestTradeResultList(activeTradeContext(), request, filters.trade.league)
      if (_searchId !== searchId) {
        return
      }
      searchResult.value = _searchResult
      if (_searchResult.inexact && _searchResult.result.length) {
        const ctx = activeTradeContext()
        const cap = firstCap(await requestResults(ctx, _searchResult.id, _searchResult.result.slice(0, 10)), 'poe1', filters.trade.currency, usePoeninja().xchgRate.value)
        if (_searchId !== searchId) return
        const found = cap == null
          ? { result: _searchResult, state: 'unsure' as const }
          : await findCheapest(_searchResult, {
            cap,
            canSearch: () => _searchId === searchId && canSearchNow(tradeSession(ctx.realm).limits.SEARCH),
            search: (max) => {
              const capped = createTradeRequest(filters, stats) // 重新組一份,不能複製(台服的條件過濾認物件身分)
              setProperty(capped.query.filters, 'trade_filters.filters.price.max', max)
              return requestTradeResultList(ctx, capped, filters.trade.league)
            },
            log: line => { console.log(line) }
          })
        if (_searchId !== searchId) return
        _searchResult = found.result
        searchResult.value = _searchResult
        capState.value = found.state
      }
      collapseMerchant = filters.trade.collapseMerchant

      // first two req are parallel, then sequential on demand
      {
        const r1 = (_searchResult.result.length > 0)
          ? requestResults(activeTradeContext(), _searchResult.id, _searchResult.result.slice(0, 10))
              .then(results => { _fetchResults.push(...results) })
          : Promise.resolve()
        const r2 = (_searchResult.result.length > 10)
          ? requestResults(activeTradeContext(), _searchResult.id, _searchResult.result.slice(10, 20))
              .then(results => r1
                .then(() => { _fetchResults.push(...results) }))
          : Promise.resolve()
        await Promise.all([r1, r2])
      }

      let fetched = 20
      async function fetchMore (): Promise<void> {
        if (_searchId !== searchId) return
        const totalGrouped = groupedResults.value.length
        const totalNotGrouped = groupedResults.value.reduce((len, res) =>
          res.listedTimes <= 2 ? len + 1 : len, 0)
        if (
          (totalNotGrouped < MIN_NOT_GROUPED || totalGrouped < MIN_GROUPED) &&
          fetched < _searchResult.result.length &&
          fetched < API_FETCH_LIMIT
        ) {
          await requestResults(activeTradeContext(), _searchResult.id, _searchResult.result.slice(fetched, fetched + 10))
            .then(results => { _fetchResults.push(...results) })
          fetched += 10
          return fetchMore()
        }
      }
      more = fetchMore
      await runMore() // 要 await:只 return 的話,補抓失敗不會進下面的 catch,畫面上沒有任何提示
    } catch (err) {
      // exile-appraiser: 已經開始另一次查詢(「不看詞綴再查」)→ 舊的失敗不能蓋掉新結果
      if (_searchId !== searchId) return
      error.value = (err as Error).message
      // exile-appraiser: GitHub issue #97 —— 錯誤框只有訊息;堆疊進記錄,回報才查得到是哪一行
      console.error(`[trade] 查價失敗:${(err as Error)?.stack ?? String(err)}`)
    }
  }

  /** 同一次搜尋只跑一個補抓迴圈(迴圈每輪都重看條件,切換過濾時正在跑的那個會接手) */
  async function runMore () {
    const id = searchId
    if (!more || fetching === id) return
    fetching = id // 上一次搜尋的迴圈還沒結束也不擋這一次
    try { await more() } finally { if (fetching === id) fetching = 0 }
  }

  return {
    error,
    searchResult,
    capState,
    groupedResults,
    search,
    /** 已抓回的掛單數 / 其中標價通貨符合的筆數(過濾說明用) */
    scanned: computed(() => fetchResults.value.length),
    kept: computed(() => fetchResults.value.filter(r => r != null && keeps(r.priceCurrency)).length),
    refill () {
      const id = searchId
      runMore().catch((err) => {
        if (id !== searchId) return
        error.value = (err as Error).message
        console.error(`[trade] 查價失敗:${(err as Error)?.stack ?? String(err)}`)
      })
    }
  }
}

export default defineComponent({
  components: { ListingCapNote, OnlineFilter, TradeLinks, UiErrorBox, ReportInline, TradeErrorText, ListingLayoutToggle, TradeItem, ListingTimeHint, ListingModsHint, ListingCurrencyPair },
  emits: ['reset'],
  props: {
    filters: {
      type: Object as PropType<ItemFilters>,
      required: true
    },
    stats: {
      type: Array as PropType<FilterOrGroup[]>,
      required: true
    },
    item: {
      type: Object as PropType<ParsedItem>,
      required: true
    }
  },
  setup (props, ctx) {
    const widget = computed(() => AppConfig<PriceCheckWidget>('price-check')!)

    watch(() => props.item, (item) => {
      slowdown.reset(item)
    }, { immediate: true })

    const { pair, setPair, keeps } = useListingCurrencyPair('poe1')
    const { error, searchResult, capState, groupedResults, search, scanned, kept, refill } = useTradeApi(keeps)
    watch(pair, () => { refill() })

    const showBrowser = inject<(url: string) => void>('builtin-browser')!

    const { idsOf } = useCurrencyExchange()
    const ignoreMods = shallowRef(false)
    const queryArgs = (): [ItemFilters, FilterOrGroup[]] => ignoreMods.value
      ? [filtersWithoutMods(props.filters), []]
      : [props.filters, props.stats]

    function makeTradeLink () {
      return (searchResult.value)
        ? `https://${getTradeEndpoint()}/trade/search/${props.filters.trade.league}/${searchResult.value.id}`
        : `https://${getTradeEndpoint()}/trade/search/${props.filters.trade.league}?q=${encodeURIComponent(JSON.stringify(createTradeRequest(...queryArgs())))}`
    }

    const { t } = useI18nNs('trade_result')
    const { layout, setLayout } = useListingLayout()

    return {
      t,
      layout,
      setLayout,
      pair,
      setPair,
      scanned,
      kept,
      lowest: computed(() => {
        const first = groupedResults.value[0]
        return (slowdown.isReady.value && first) ? `${first.priceAmount} ${first.priceCurrency}` : null
      }),
      list: searchResult,
      capState,
      timeLimit: computed(() => listedLimit(props.filters.trade, 'poe1')),
      // exile-appraiser: GitHub issue #111 #120 與通貨交易所的提示,規則在 listing-hint.ts
      hint: computed(() => listingHint({
        total: searchResult.value?.total,
        timeLimited: listedLimit(props.filters.trade, 'poe1') != null,
        instantOnly: !props.filters.trade.offline && props.filters.trade.merchantOnly,
        onExchange: idsOf(props.item.info.refName) != null
      })),
      includeOnline () {
        carryIgnoreMods(props.item, ignoreMods.value)
        props.filters.trade.merchantOnly = false
      },
      clearTimeLimit () {
        carryIgnoreMods(props.item, ignoreMods.value)
        props.filters.trade.listed = null
        rememberPoe1(widget.value, { listed: null })
      },
      groupedResults: computed(() => {
        if (!slowdown.isReady.value) {
          return Array<undefined>(SHOW_RESULTS)
        } else {
          return [
            ...groupedResults.value,
            ...(groupedResults.value.length < SHOW_RESULTS
              ? Array<undefined>(SHOW_RESULTS - groupedResults.value.length)
              : [])
          ]
        }
      }),
      execSearch: () => {
        ignoreMods.value = takeIgnoreMods(props.item)
        search(...queryArgs())
      },
      // 重試維持「不看詞綴」的選擇(execSearch 是 CheckedItem 重新查詢,回到有詞綴)
      retrySearch: () => { search(...queryArgs()) },
      ignoreMods,
      modCount: computed(() => activeModCount(props.stats)),
      toggleMods () {
        ignoreMods.value = !ignoreMods.value
        search(...queryArgs())
      },
      error,
      showSeller: computed(() => widget.value.showSeller),
      makeTradeLink,
      openTradeLink () {
        showBrowser(makeTradeLink())
        ctx.emit('reset')
      }
    }
  }
})
</script>

<style lang="postcss" module>
@reference "../../../../../renderer/src/theme/tailwind.css"; /* exile-appraiser: Tailwind 4 升級(2026-10-24),讓 @apply / theme() 認得 utility */
.tableHeading {
  @apply sticky top-0;
  @apply bg-gray-800;
  @apply p-0 m-0;
  white-space: nowrap;

  & > div {
    @apply border-b border-gray-700;
  }
}

.legacyMessage {
  @apply rounded p-2 mb-3;
  @apply border border-gray-600 bg-gray-700;
  text-wrap-style: balance;
  text-align: center;
}
</style>
