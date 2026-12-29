<!--
  PoE2 祭祀面板(恩賜之物)的價格徽章(只在 overlay 掛)。main `ocr/ritual-scan.ts` 用圖示認出每件獎勵 → 這裡貼上價格(通貨交易所與 poe.ninja,設定 `ritualPriceShow` 可只看一邊)。
  - 每件物品右下角一枚「編號|來源簡稱 價格」,同一個字級;兩個來源上下疊(左右排會蓋到旁邊那件)。簡稱與通貨用中文或英文(設定 `ritualUnitLang`)。游標停在某件上 → 只留那一件(不蓋住遊戲說明框)。
  - 字體 / 字級 / 顏色都跟「徽章外觀」(與符文徽章同一組)。有用到交易所價 → 清單下面固定寫時段與「非即時」。
  - 面板旁邊的清單:一件兩行,「編號|物品名稱」、下一行「通 價格|N 價格」(2026-12-29 使用者指定);停格時標出那一列。
  - `peek`(main 要重讀畫面)→ 徽章全部收起、清單變淡(清單不在獎勵格上,不影響讀取)。整層點擊穿透,不送任何輸入。
-->
<template>
  <div v-if="shown" ref="layer" class="rs-layer rt-layer pob-dark" data-ritual-layer :style="styleVars">
    <div v-for="b in badges" :key="b.key" class="rs-badge rt-badge" :class="b.status === 'ok' ? `ptier-${b.tier}` : 'rt-dim'"
      :data-ritual="b.refName" :data-status="b.status" :style="{ left: `${b.x}px`, top: `${b.y}px` }">
      <span v-for="(p, i) in b.prices" :key="p.source" class="rt-lab"><template v-if="i === 0"><span>{{ b.no }}</span><span class="rt-sep">|</span></template><span class="rt-tag">{{ tag(p.source) }}</span>{{ p.value }}<span class="rs-unit">{{ unit(p.unit) }}</span><span v-if="p.lowConfidence" class="rs-lc">?</span></span>
      <span v-if="!b.prices.length" class="rt-lab"><span>{{ b.no }}</span><span class="rt-sep">|</span>{{ b.status === 'loading' ? '…' : t('ppz.runeshape.no_price') }}</span>
    </div>
    <div v-if="list.length && place" class="rt-list" :class="{ stale: shown.peek }" data-ritual-list :style="place.box">
      <div class="rt-grid" :style="{ gridTemplateRows: `repeat(${Math.min(place.rows, list.length)}, auto)` }">
      <div v-for="r in list" :key="r.key" class="rt-row" :class="{ hovered: r.hovered }" :data-ritual-row="r.no">
        <template v-for="(l, i) in r.lines" :key="i">
          <div class="rt-name"><template v-if="i === 0"><span>{{ r.no }}</span><span class="rt-sep">|</span></template>{{ l.name }}<span v-if="r.more && r.lines.length === 1" class="rt-more"> +{{ r.more }}</span></div>
          <div class="rt-cols">
            <template v-for="(p, j) in l.prices" :key="p.source"><span v-if="j" class="rt-sep">|</span><span class="rt-price" :class="`rt-${p.tier}`"><span class="rt-tag">{{ tag(p.source) }}</span>{{ p.value }} {{ unit(p.unit) }}<span v-if="p.lowConfidence" class="rt-lc">?</span></span></template>
            <span v-if="!l.prices.length" class="rt-price rt-low">{{ l.status === 'loading' ? '…' : t('ppz.runeshape.no_price') }}</span>
          </div>
        </template>
        <div v-if="r.more && r.lines.length > 1" class="rt-more">{{ t('ppz.ritual.more', { n: r.more }) }}</div>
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
import type { RuneSource } from './rune-price'
import { itemByRef } from '@poe2-entry'
import { CX_HOUR_MS } from '@exile-appraiser/core/exchange'
import { AppConfig } from '../Config'
import { Host } from '../background/IPC'
import { usePoeninja } from '../background/Prices'
import { useCurrencyExchange } from '../background/currency-exchange'
import { loadedGame } from '../games/active'
import { badgeStyleVars } from './badge-style'
import { overlayLayers } from './overlay-content'
import { layoutRitualBadges, ritualList, ritualListPlace, ritualListRows, ritualPrices, ritualSourceTag, ritualUnit } from './ritual-view'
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
        show: config.ritualPriceShow
      })
    })
    const unit = (u: string) => ritualUnit(u, config.ritualUnitLang, config.uiLanguage === 'cmn-Hans')
    const tag = (s: RuneSource) => ritualSourceTag(s, config.ritualUnitLang)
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
        rows: ritualListRows(p.top, viewport.value.h, config.ocrBadgeStyle.fontSize ?? config.fsBase),
        box: { ...(p.left != null ? { left: `${p.left}px` } : { right: `${p.right}px` }), top: `${p.top}px`, maxWidth: `${p.maxWidth}px` }
      }
    })
    const hhmm = (ms: number) => new Date(ms).toTimeString().slice(0, 5)
    /** 有任何一個用交易所價 → 固定寫時段(使用者 2026-12-19 裁定:一定要看得出不是即時價格) */
    const cxNote = computed(() => {
      const start = cx.hour.value?.start
      if (start == null || !list.value.some(r => r.lines.some(l => l.prices.some(p => p.source === 'exchange')))) return null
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
    const styleVars = computed(() => badgeStyleVars(config.ocrBadgeStyle, 'rune'))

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

    return { t, config, layer, shown, badges, list, place, cxNote, unit, tag, styleVars }
  }
})
</script>

<style>
/* 外觀沿用符文徽章(RuneshapePrices.vue 的 .rs-layer / .rs-badge / ptier-*),這裡只改擺法 */
.rt-layer .rt-badge {
  box-sizing: border-box;
  transform: translate(-100%, -100%);
  /* 兩個來源上下疊、靠右對齊,編號只在第一行;盡量窄(一格的物品只有約 4 個字寬),放不下時往左長 */
  flex-direction: column;
  align-items: flex-end;
  gap: 0;
  padding: 0 2px;
  border-left-width: 2px;
  border-radius: 4px;
  font-weight: var(--badge-weight-strong, 600);
  line-height: 1.2;
}
.rt-layer .rt-badge .rs-unit, .rt-layer .rt-badge .rs-lc { margin: 0; font-size: inherit; font-weight: inherit; }
.rt-layer .rt-lab { display: inline-flex; gap: 0.1em; }
.rt-layer .rt-tag { opacity: 0.75; }
.rt-layer .rt-price .rt-tag { margin-right: 0.25em; }
.rt-layer .rt-sep { opacity: 0.6; }
.rt-layer .rt-name .rt-sep { margin: 0 0.2em; }
.rt-layer .rt-badge.rt-dim { color: var(--ink-2); }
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
/* 重讀中:舊內容先變淡,不整個消失(會閃) */
.rt-layer .rt-list.stale { opacity: 0.45; }
.rt-layer .rt-row { min-width: 0; padding: 1px 0.25em; border-radius: 3px; }
.rt-layer .rt-row.hovered { background: var(--surface-3-c); }
.rt-layer .rt-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rt-layer .rt-cols { display: flex; gap: 0.35em; white-space: nowrap; }
.rt-layer .rt-price { flex: none; color: var(--badge-mid, var(--ink-0)); font-weight: var(--badge-weight-strong, 600); }
.rt-layer .rt-price.rt-low { color: var(--badge-low, var(--ink-2)); }
.rt-layer .rt-price.rt-high { color: var(--badge-high, var(--gold)); }
.rt-layer .rt-lc { margin-left: 0.15em; color: var(--warn); }
.rt-layer .rt-more { font-size: var(--badge-fs-xs, var(--fs-xs)); color: var(--ink-2); }
</style>
