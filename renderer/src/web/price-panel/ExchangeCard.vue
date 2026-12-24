<!--
  官方通貨交易所「上一個整點小時」的成交(2026-12-19,使用者要求:一定要看得出是 1 小時內的資訊、不是即時價格)。兩代共用。
  標題旁固定顯示「非即時價格」與資料時段,下方一行說明;這三樣不可改成提示氣泡或可關閉。
  只對交易所清單裡的物品出現(國際服、台服各用自己的資料;background/currency-exchange.ts);沒有清單 = 整塊不畫。
-->
<template>
  <section v-if="ids" class="ph-card cx-card" data-exchange-card>
    <div class="ph-h">
      {{ t('ppz.exchange.title') }}
      <span class="cx-tag" data-exchange-not-live>{{ t('ppz.exchange.not_live') }}</span>
      <span v-if="period" class="ph-sub cx-window" data-exchange-window>{{ t('ppz.exchange.window', period) }}</span>
    </div>
    <table v-if="rows.length" class="cx-table">
      <thead>
        <tr>
          <th>{{ t('ppz.exchange.avg') }}</th>
          <th>{{ t('ppz.exchange.range') }}</th>
          <th>{{ t('ppz.exchange.items') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="r in rows" :key="r.unit" :data-exchange-row="r.unit">
          <td class="cx-rate">
            <b>{{ r.left }}</b><img v-if="hasIcon" :src="itemIcon" :alt="itemName"><span v-else class="cx-unit"> {{ itemName }}</span>
            <span class="cx-eq">=</span>
            <b>{{ r.right }}</b><img :src="r.icon" alt=""> <span class="cx-unit">{{ t(`ppz.exchange.${r.unit}`) }}</span>
          </td>
          <td>{{ r.range }}</td>
          <td>{{ r.items }}</td>
        </tr>
      </tbody>
    </table>
    <div v-else class="ph-sub" data-exchange-status>
      {{ t(hour ? 'ppz.exchange.none' : failed ? 'ppz.exchange.failed' : 'ppz.exchange.loading') }}
    </div>
    <div class="ph-sub" data-exchange-note>{{ t('ppz.exchange.note') }}</div>
  </section>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { cxRows, CX_HOUR_MS } from '@exile-appraiser/core/exchange'
import { useCurrencyExchange } from '../background/currency-exchange'
import { exchangeRowText, unitIconFor, type Game } from './price-hero'

const props = defineProps<{ game: Game, refName: string, itemIcon: string, itemName: string }>()

const { t } = useI18n()
const { hour, failed, target, idsOf, request } = useCurrencyExchange()

watch(() => [props.refName, target.value?.key], () => { void request(props.refName) }, { immediate: true })

const ids = computed(() => target.value?.game === props.game ? idsOf(props.refName) : undefined)
const rows = computed(() => hour.value && ids.value
  ? cxRows(hour.value, ids.value).map(r => ({ ...exchangeRowText(r), unit: r.unit, icon: unitIconFor(props.game, r.unit) }))
  : [])

// 資料裡沒有圖示的物品(空字串 / `%NOT_FOUND%`)改寫名稱
const hasIcon = computed(() => /^(https?:)?\//.test(props.itemIcon))

const hhmm = (ms: number) => {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
const md = (ms: number) => `${new Date(ms).getMonth() + 1}/${new Date(ms).getDate()}`
/** 一定帶日期:面板一直開著或隔天看到,也分得出是哪一天 */
const period = computed(() => hour.value && { from: `${md(hour.value.start)} ${hhmm(hour.value.start)}`, to: hhmm(hour.value.start + CX_HOUR_MS) })
</script>

<style src="./price-panel.css"></style>
<style>
.cx-card .ph-h { flex-wrap: wrap; row-gap: 0.25em; }
.cx-tag {
  padding: 0.1em 0.55em;
  border: 1px solid color-mix(in srgb, var(--warn) 55%, transparent);
  border-radius: 1em;
  color: var(--warn);
  font-size: 0.9em;
  letter-spacing: 0;
  white-space: nowrap;
}
.cx-window { color: var(--ink-1); }
.cx-table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.cx-table th { padding: 0 0 0.3em; font-size: 0.85em; font-weight: 400; color: var(--ink-2); text-align: right; }
.cx-table td { padding: 0.3em 0; border-top: 1px solid var(--edge-0); font-family: var(--font-mono); text-align: right; white-space: nowrap; }
.cx-table th + th, .cx-table td + td { padding-left: 0.8em; }
.cx-table th:first-child, .cx-table td:first-child { text-align: left; }
/* 窄面板:數字很長時讓「均價」欄換行,不擠到旁邊兩欄 */
.cx-table td.cx-rate { white-space: normal; }
.cx-rate img { display: inline-block; width: 1.4em; height: 1.4em; margin-left: 0.15em; object-fit: contain; vertical-align: middle; }
.cx-unit { font-family: var(--font-ui, inherit); font-size: 0.9em; color: var(--ink-1); }
.cx-eq { margin: 0 0.45em; color: var(--ink-3); }
</style>
