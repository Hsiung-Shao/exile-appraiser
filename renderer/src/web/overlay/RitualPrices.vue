<!--
  PoE2 祭祀面板(恩賜之物)的價格徽章(只在 overlay 掛)。main `ocr/ritual-scan.ts` 用圖示認出每件獎勵 → 這裡貼上價格(poe.ninja / 通貨交易所,設定 `ritualPriceSource`)。
  - 每件物品右下角一枚「編號 + 價格」,通貨用 ex / div 或中文(設定 `ritualUnitLang`)。游標停在某件上 → 只留那一件(不蓋住遊戲說明框)。
  - 字級:設定 `ritualFontSize`,null = 跟隨徽章外觀。有用到交易所價 → 清單下面固定寫時段與「非即時」。
  - 面板旁邊的清單:同一個編號 → 物品名稱與價格;停格時標出那一列。
  - `peek`(main 要重讀畫面)→ 徽章全部收起、清單變淡(清單不在獎勵格上,不影響讀取)。整層點擊穿透,不送任何輸入。
-->
<template>
  <div v-if="shown" ref="layer" class="rs-layer rt-layer pob-dark" data-ritual-layer :style="styleVars">
    <div v-for="b in badges" :key="b.key" class="rs-badge rt-badge" :class="b.status === 'ok' ? `ptier-${b.tier}` : 'rt-dim'"
      :data-ritual="b.refName" :data-status="b.status" :style="{ left: `${b.x}px`, top: `${b.y}px`, maxWidth: `${b.width - 4}px` }">
      <span class="rt-no">{{ b.no }}</span>
      <span v-if="b.price" class="rs-total">{{ b.price.value }}<span class="rs-unit">{{ unit(b.price.unit) }}</span><span v-if="b.lowConfidence" class="rs-lc">?</span></span>
      <span v-else>{{ b.status === 'loading' ? '…' : t('ppz.runeshape.no_price') }}</span>
    </div>
    <div v-if="list.length && place" class="rt-list" :class="{ stale: shown.peek }" data-ritual-list :style="place.box">
      <div class="rt-grid" :style="{ gridTemplateRows: `repeat(${Math.min(place.rows, list.length)}, auto)` }">
      <div v-for="r in list" :key="r.key" class="rt-row" :class="{ hovered: r.hovered }" :data-ritual-row="r.no">
        <span class="rt-no">{{ r.no }}</span>
        <div class="rt-lines">
          <div v-for="(l, i) in r.lines" :key="i" class="rt-line">
            <span class="rt-name">{{ l.name }}<span v-if="r.more && r.lines.length === 1" class="rt-more"> +{{ r.more }}</span></span>
            <span v-if="l.source && l.source !== config.ritualPriceSource" class="rt-src">{{ l.source === 'ninja' ? 'ninja' : t('ppz.runeshape.src_exchange') }}</span>
            <span v-if="l.price" class="rt-price" :class="`rt-${l.tier}`">{{ l.price.value }} {{ unit(l.price.unit) }}<span v-if="l.lowConfidence" class="rt-lc">?</span></span>
            <span v-else class="rt-price rt-low">{{ l.status === 'loading' ? '…' : t('ppz.runeshape.no_price') }}</span>
          </div>
          <div v-if="r.more && r.lines.length > 1" class="rt-more">{{ t('ppz.ritual.more', { n: r.more }) }}</div>
        </div>
      </div>
      </div>
      <div v-if="cxNote" class="rt-note" data-ritual-note>{{ t('ppz.runeshape.cx_note', cxNote) }}</div>
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, onMounted, onUnmounted, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RitualScanEvent } from '@ipc/types'
import { itemByRef } from '@poe2-entry'
import { CX_HOUR_MS } from '@exile-appraiser/core/exchange'
import { AppConfig } from '../Config'
import { Host } from '../background/IPC'
import { usePoeninja } from '../background/Prices'
import { useCurrencyExchange } from '../background/currency-exchange'
import { loadedGame } from '../games/active'
import { badgeStyleVars } from './badge-style'
import { overlayLayers } from './overlay-content'
import { layoutRitualBadges, ritualList, ritualListPlace, ritualListRows, ritualPrices, ritualUnit } from './ritual-view'
import { dataGeneration } from './scan-dedupe'
import { useScanLayer } from './useScanLayer'

export default defineComponent({
  setup () {
    const { t } = useI18n()
    const config = AppConfig()
    const ninja = usePoeninja()
    const cx = useCurrencyExchange()
    const shown = shallowRef<RitualScanEvent | null>(null)
    const viewport = shallowRef({ w: window.innerWidth, h: window.innerHeight })

    function onScan (e: RitualScanEvent) {
      if (e.reason !== 'show' || loadedGame.value !== 'poe2' || config.realm === 'tw') { shown.value = null; return }
      if (!shown.value) ninja.queuePricesFetch()
      // 同一小時只抓一次
      void cx.request('Exalted Orb')
      viewport.value = { w: window.innerWidth, h: window.innerHeight }
      shown.value = e
    }

    const prices = computed(() => {
      const snap = ninja.snapshot.value
      return ritualPrices({
        snap: snap?.game === 'poe2' ? snap : null,
        ninjaFailed: ninja.lastError.value != null,
        cx: { hour: cx.hour.value, idsOf: cx.idsOf, pending: cx.target.value != null && !cx.hour.value && !cx.failed.value },
        first: config.ritualPriceSource
      })
    })
    const fontPx = computed(() => config.ritualFontSize ?? config.ocrBadgeStyle.fontSize)
    const unit = (u: string) => ritualUnit(u, config.ritualUnitLang, config.uiLanguage === 'cmn-Hans')
    const nameOf = (refName: string, unique: boolean) =>
      config.uiLanguage === 'en' ? refName : itemByRef(unique ? 'UNIQUE' : 'ITEM', refName)?.name
    const list = computed(() => {
      const e = shown.value
      if (!e) return []
      void dataGeneration.value
      return ritualList({ rewards: e.rewards, hover: e.hover, prices: prices.value, rows: place.value?.rows ?? 1, thresholds: config.runeshapeThresholds, nameOf })
    })
    const place = computed(() => {
      const e = shown.value
      if (!e?.panel || !(e.client.w > 0 && e.client.h > 0)) return null
      const p = ritualListPlace(e.panel, e.client, viewport.value)
      return {
        rows: ritualListRows(p.top, viewport.value.h, fontPx.value ?? config.fsBase),
        box: { ...(p.left != null ? { left: `${p.left}px` } : { right: `${p.right}px` }), top: `${p.top}px`, maxWidth: `${p.maxWidth}px` }
      }
    })
    const hhmm = (ms: number) => new Date(ms).toTimeString().slice(0, 5)
    /** 有任何一個用交易所價 → 固定寫時段(使用者 2026-12-19 裁定:一定要看得出不是即時價格) */
    const cxNote = computed(() => {
      const start = cx.hour.value?.start
      if (start == null || !list.value.some(r => r.lines.some(l => l.source === 'exchange'))) return null
      return { from: hhmm(start), to: hhmm(start + CX_HOUR_MS) }
    })
    const badges = computed(() => {
      const e = shown.value
      if (!e) return []
      return layoutRitualBadges({
        rewards: e.rewards,
        hover: e.hover,
        peek: e.peek === true,
        client: e.client,
        viewport: viewport.value,
        prices: prices.value,
        thresholds: config.runeshapeThresholds
      })
    })
    const styleVars = computed(() => badgeStyleVars({ ...config.ocrBadgeStyle, fontSize: fontPx.value }, 'rune'))

    const { layer } = useScanLayer<RitualScanEvent>({
      source: 'ritual',
      subscribe: cb => Host.onRitualScanResult?.(cb) ?? (() => {}),
      handleEvent: onScan,
      drawn: [badges, list, place, cxNote, styleVars, () => config.ritualUnitLang],
      showing: () => shown.value != null
    })

    const onResize = () => { viewport.value = { w: window.innerWidth, h: window.innerHeight } }
    onMounted(() => { window.addEventListener('resize', onResize) })
    onUnmounted(() => {
      window.removeEventListener('resize', onResize)
      overlayLayers.ritual = false
    })
    watch(loadedGame, (g) => { if (g !== 'poe2') shown.value = null })
    // 重讀(peek)時仍算有內容:overlay 視窗不要跟著閃
    watch(() => shown.value != null, (v) => { overlayLayers.ritual = v }, { immediate: true })

    return { t, config, layer, shown, badges, list, place, cxNote, unit, styleVars }
  }
})
</script>

<style>
/* 外觀沿用符文徽章(RuneshapePrices.vue 的 .rs-layer / .rs-badge / ptier-*),這裡只改擺法 */
.rt-layer .rt-badge {
  box-sizing: border-box;
  transform: translate(-100%, -100%);
  /* 字大到一件的寬度放不下時往左長,不蓋到右邊的物品 */
  min-width: min-content;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0 0.2em;
  padding: 0 2px;
  border-left-width: 2px;
  border-radius: 4px;
  font-size: var(--badge-fs, var(--fs-xs));
  line-height: 1.2;
}
.rt-layer .rt-badge.rt-dim { font-size: var(--badge-fs-xs, var(--fs-xs)); color: var(--ink-2); }
.rt-layer .rt-no {
  flex: none;
  min-width: 1.4em;
  padding: 0 0.25em;
  border-radius: 3px;
  background: var(--surface-3-c);
  color: var(--ink-0);
  font-weight: 600;
  text-align: center;
}
.rt-layer .rt-badge .rt-no { min-width: 0; padding: 0 0.2em; }
.rt-layer .rt-list {
  position: absolute;
  box-sizing: border-box;
  width: max-content;
  padding: 0.35em 0.5em;
  border-radius: 6px;
  background: color-mix(in srgb, var(--surface-1-c) 92%, transparent);
  box-shadow: var(--shadow-float);
  color: var(--ink-0);
  font-family: var(--badge-font, var(--font-ui));
  font-size: var(--badge-fs, var(--fs-sm));
  line-height: 1.45;
  font-variant-numeric: tabular-nums;
}
.rt-layer .rt-grid { display: grid; grid-auto-flow: column; column-gap: 0.75em; }
.rt-layer .rt-note { margin-top: 0.25em; font-size: var(--badge-fs-xs, var(--fs-xs)); color: var(--ink-1); }
.rt-layer .rt-src { flex: none; margin-left: auto; font-size: var(--badge-fs-xs, var(--fs-xs)); color: var(--ink-2); }
/* 重讀中:舊內容先變淡,不整個消失(會閃) */
.rt-layer .rt-list.stale { opacity: 0.45; }
.rt-layer .rt-row { display: flex; min-width: 0; align-items: flex-start; gap: 0.5em; padding: 1px 0.25em; border-radius: 3px; }
.rt-layer .rt-row.hovered { background: var(--surface-3-c); }
.rt-layer .rt-lines { flex: 1; min-width: 0; }
.rt-layer .rt-line { display: flex; justify-content: space-between; gap: 1em; }
.rt-layer .rt-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rt-layer .rt-price { flex: none; color: var(--badge-mid, var(--ink-0)); font-weight: var(--badge-weight-strong, 600); }
.rt-layer .rt-price.rt-low { color: var(--badge-low, var(--ink-2)); }
.rt-layer .rt-price.rt-high { color: var(--badge-high, var(--gold)); }
.rt-layer .rt-lc { margin-left: 0.15em; color: var(--warn); }
.rt-layer .rt-more { font-size: var(--badge-fs-xs, var(--fs-xs)); color: var(--ink-2); }
</style>
