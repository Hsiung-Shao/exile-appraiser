<!--
  通貨價格卡(2026-12-26,使用者要求重做):poe.ninja 與官方通貨交易所放在同一張對照表,字級、份量完全相同。兩代共用。
  原本 poe.ninja 是大字「市價」卡、通貨交易所是下面的小字表格 → 看起來 poe.ninja 比較準,實際上哪邊準常常互換。規則:
  - **不可替任何一邊放大、上色、標「建議」或排成主從**;同一列兩邊用同一個換算方向,數字才能直接比(`compareRows`)。
  - 「非即時價格」標在整張卡的標題旁(兩邊都不是即時);每個來源各自寫資料時間(判斷哪邊比較新的唯一依據);下方一行說明。
    這三樣(2026-12-19 使用者裁定)不可改成提示氣泡或可關閉;交易所時段取自資料本身、一定帶日期。
  - 漲跌 % 是「物品對那個單位」的價格,不可標在換算列旁(反向列會看成相反方向)→ 只在下方 poe.ninja 那行標一次並寫明單位。
  - 只有一邊有資料(台服沒有 poe.ninja;命運卡等不在交易所清單)就只剩一欄。兩邊都沒有 = 整塊不畫。
  「你的這一疊」也在同一張表,兩邊各算各的。取代 PriceHero / StackCard / ExchangeCard 三張卡。
-->
<template>
  <section v-if="ids || ninja" class="ph-card cp-card" data-currency-prices>
    <div class="ph-h">
      {{ t('ppz.hero.market') }}
      <span class="cx-tag" data-exchange-not-live>{{ t('ppz.exchange.not_live') }}</span>
      <span v-if="ninja?.baseItem" class="ph-sub" data-hero-base>{{ t('ppz.hero.base_item') }}</span>
    </div>
    <table class="cp-table" :data-sources="(ninja ? 1 : 0) + (ids ? 1 : 0)">
      <thead>
        <tr>
          <td></td>
          <th v-if="ninja" scope="col" data-source="ninja">
            <button type="button" class="cp-link" :title="t('ppz.hero.open_ninja')" @click="emit('open')">{{ t('ppz.hero.source_ninja') }} ↗</button>
            <span class="cp-sub" data-ninja-time>{{ fetched ? t('ppz.hero.fetched', { at: fetched }) : '' }}</span>
          </th>
          <th v-if="ids" scope="col" data-source="exchange" data-exchange-card>
            {{ t('ppz.exchange.title') }}
            <span v-if="period" class="cp-sub" data-exchange-window>{{ t('ppz.exchange.window', period) }}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="r in rows" :key="r.unit" :data-exchange-row="r.cx ? r.unit : undefined" :data-price-row="r.unit">
          <th scope="row">
            <span class="cp-num">1<img v-if="r.inverse" :src="unitIcon(r.unit)" alt=""><item-mark v-else />=</span>
            <span class="cp-sub">{{ t(`ppz.exchange.${r.unit}`) }}</span>
          </th>
          <td v-if="ninja" :data-hero-rate="r.unit === ninja.trendUnit ? '' : undefined">
            <template v-if="ninja.loading"><span class="cp-sub" data-hero-status>{{ t('ppz.hero.loading') }}</span></template>
            <template v-else-if="r.ninja">
              <span class="cp-num">{{ r.ninja }}<item-mark v-if="r.inverse" /><img v-else :src="unitIcon(r.unit)" alt=""></span>
            </template>
            <span v-else class="cp-none">—</span>
          </td>
          <td v-if="ids">
            <template v-if="r.cx">
              <span class="cp-num">{{ r.cx.value }}<item-mark v-if="r.inverse" /><img v-else :src="unitIcon(r.unit)" alt=""></span>
              <span class="cp-sub">{{ r.cx.range }} · {{ t('ppz.exchange.traded', [r.cx.items]) }}</span>
            </template>
            <span v-else class="cp-none">—</span>
          </td>
        </tr>
        <tr v-if="ids && !cx.length">
          <td :colspan="ninja ? 3 : 2" class="cp-sub cp-status" data-exchange-status>
            {{ t('ppz.exchange.title') }}:{{ t(hour ? 'ppz.exchange.none' : failed ? 'ppz.exchange.failed' : 'ppz.exchange.loading') }}
          </td>
        </tr>
      </tbody>
      <tbody v-if="stacks.length" class="cp-stack" data-stack-value>
        <tr v-for="s in stacks" :key="s.key" :data-stack-have="s.key === 'have' ? '' : undefined" :data-stack-max="s.key === 'max' ? '' : undefined">
          <th scope="row"><span class="cp-label">{{ t(s.key === 'have' ? 'ppz.hero.stack_have' : 'ppz.hero.stack_max', [s.count]) }}</span></th>
          <td v-if="ninja"><span v-if="s.ninja && !ninja.loading" class="cp-num">{{ s.ninja }}<img :src="unitIcon(s.unit)" :alt="s.unit"></span><span v-else class="cp-none">—</span></td>
          <td v-if="ids"><span v-if="s.cx" class="cp-num">{{ s.cx }}<img :src="unitIcon(s.unit)" :alt="s.unit"></span><span v-else class="cp-none">—</span></td>
        </tr>
      </tbody>
    </table>
    <button v-if="ninja && !ninja.loading && (ninja.change || ninja.volumeValue || ninja.volumeItems || ninja.highest)" type="button" class="cp-extra"
      :title="t('ppz.hero.open_ninja')" @click="emit('open')" data-ninja-extra>
      <span class="cp-extra-src">{{ t('ppz.hero.source_ninja') }}</span>
      <span v-if="ninja.change" class="cp-pair" data-price-change :data-tone="ninja.change.forecast" :aria-label="changeLabel(ninja.change)">
        {{ t('ppz.hero.graph_7d') }}(<item-mark />/<img :src="unitIcon(ninja.trendUnit)" :alt="ninja.trendUnit">)
        <span class="cp-mini">{{ ARROW[ninja.change.forecast] }} {{ ninja.change.text }}</span>
        <span class="cp-spark"><price-sparkline :points="ninja.change.graph.points" :draw-min="ninja.change.graph.drawMin" :draw-max="ninja.change.graph.drawMax" :tone="ninja.change.forecast" /></span>
      </span>
      <span v-if="ninja.volumeValue || ninja.volumeItems" class="cp-pair">{{ t('ppz.hero.vol_value') }}
        <span v-if="ninja.volumeValue" class="cp-mini" data-volume-value>{{ ninja.volumeValue.amount }}<img v-if="unitIcon(ninja.volumeValue.unit)" :src="unitIcon(ninja.volumeValue.unit)" alt=""></span>
        <span v-if="ninja.volumeItems" class="cp-mini" data-volume-item>{{ ninja.volumeItems.amount }}<item-mark /></span>
      </span>
      <span v-if="ninja.highest" class="cp-pair" data-highest-volume>{{ t('ppz.hero.highest') }}
        <img v-if="unitIcon(ninja.highest)" :src="unitIcon(ninja.highest)" :alt="ninja.highest"><template v-else>{{ ninja.highest }}</template>
      </span>
    </button>
    <div class="ph-sub" data-exchange-note>{{ t(!ids ? 'ppz.hero.note_ninja' : ninja ? 'ppz.hero.note_both' : 'ppz.exchange.note') }}</div>
  </section>
</template>

<script setup lang="ts">
import { computed, h, watch, type FunctionalComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import { cxRows, CX_HOUR_MS } from '@exile-appraiser/core/exchange'
import PriceSparkline from '../ui/PriceSparkline.vue'
import { usePoeninja } from '../background/Prices'
import { useCurrencyExchange } from '../background/currency-exchange'
import { compareRows, compareStack, unitIconFor, type Game, type MarketView, type PriceChange } from './price-hero'

const props = defineProps<{
  game: Game
  refName: string
  itemIcon: string
  itemName: string
  /** poe.ninja 的價格;沒有(台服 / 沒有價格 / 不是通貨)→ 只剩通貨交易所一欄 */
  ninja?: MarketView
  /** 「你的這一疊」的數量;不可堆疊 → 不給 */
  stack?: { have: number, max?: number }
}>()
const emit = defineEmits<{ (e: 'open'): void }>()

const { t } = useI18n()
const { hour, failed, target, idsOf, request } = useCurrencyExchange()
const { lastFetchedAt } = usePoeninja()

watch(() => [props.refName, target.value?.key], () => { void request(props.refName) }, { immediate: true })

const ARROW = { up: '▲', down: '▼', const: '±' } as const
const changeLabel = (c: PriceChange) => t(`ppz.hero.${c.forecast === 'up' ? 'change_up' : c.forecast === 'down' ? 'change_down' : 'change_flat'}`, [c.text])

const ids = computed(() => target.value?.game === props.game ? idsOf(props.refName) : undefined)
const cx = computed(() => hour.value && ids.value ? cxRows(hour.value, ids.value) : [])
const rows = computed(() => compareRows(props.game, props.ninja?.prices, cx.value))
const stacks = computed(() => {
  const s = props.stack
  if (!s) return []
  return ([['have', s.have], ['max', s.max]] as const).flatMap(([key, count]) => {
    const v = count ? compareStack(props.game, count, props.ninja?.prices, cx.value) : null
    return v ? [{ key, count, ...v }] : []
  })
})

const unitIcon = (unit: string) => unitIconFor(props.game, unit)
// 資料裡沒有圖示的物品(空字串 / `%NOT_FOUND%`)改寫名稱
const ItemMark: FunctionalComponent = () => /^(https?:)?\//.test(props.itemIcon)
  ? h('img', { src: props.itemIcon, alt: props.itemName })
  : h('span', { class: 'cp-name' }, props.itemName)

const hhmm = (ms: number) => {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
/** 一定帶日期:面板一直開著或隔天看到,也分得出是哪一天 */
const stamp = (ms: number) => `${new Date(ms).getMonth() + 1}/${new Date(ms).getDate()} ${hhmm(ms)}`
const period = computed(() => hour.value && { from: stamp(hour.value.start), to: hhmm(hour.value.start + CX_HOUR_MS) })
const fetched = computed(() => lastFetchedAt.value ? stamp(lastFetchedAt.value) : '')
</script>

<style src="./price-panel.css"></style>
