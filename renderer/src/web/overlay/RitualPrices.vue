<!--
  PoE2 祭祀面板(恩賜之物)旁的價格清單(只在 overlay 掛)。main `ocr/ritual-scan.ts` 用圖示認出每件獎勵 → 這裡列名稱與價格(通貨交易所 / poe.ninja;台服只有通貨交易所)。
  - 物品上不放標籤,只有清單;最高價格由高到低(2026-12-29 使用者裁定)。一件兩行:物品名稱、「市 價格|N 價格」,只有 poe.ninja 有價格的標「僅 ninja」;
    游標停在某件獎勵上 → 標出那一列。簡稱與通貨用中文或英文(設定 `ritualUnitLang`)。
  - 字體 / 字級 / 顏色都跟「徽章外觀」(與符文徽章同一組)。有用到交易所價 → 清單下面固定寫時段與「非即時」。
  - 設定 `ritualMin`(最低顯示價值):沒到的不顯示,清單最下面寫還有幾件沒顯示。
  - 位置:預設在面板旁邊;懸浮選單開著(prop `interactive`)時可拖曳,放開寫設定 `ritualListPos`。其他時候整層點擊穿透,不送任何輸入。
  - `peek`(main 要重讀畫面)→ 清單變淡;拖到獎勵格或上方「貢禮」那一條上的話整張先收起,才讀得到底下的圖示。蓋住超過一半 = main 看不到格線會誤判面板關了 → 改用預設位置。
-->
<template>
  <div v-if="shown" ref="layer" class="rs-layer rt-layer pob-dark" data-ritual-layer :style="styleVars">
    <div v-if="listShown && place" ref="listEl" class="rt-list" :class="{ stale: shown.peek, movable: interactive, dragging }" data-ritual-list
      :title="interactive ? t('ppz.ritual.list_drag') : undefined" :style="[place.box, { transform: `scale(${listScale})` }]"
      @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onUp">
      <div v-if="list.length" class="rt-grid" :style="{ gridTemplateRows: `repeat(${Math.min(place.rows, list.length)}, auto)` }">
      <div v-for="r in list" :key="r.key" class="rt-row" :class="{ hovered: r.hovered }" :data-ritual-row="r.key">
        <template v-for="(l, i) in r.lines" :key="i">
          <div class="rt-name">{{ l.name }}<span v-if="r.of > 1 && !i" class="rt-more" data-ritual-of> {{ t('ppz.ritual.one_of', { n: r.of }) }}</span></div>
          <div class="rt-cols">
            <template v-for="(p, j) in l.prices" :key="p.source"><span v-if="j" class="rt-sep">|</span><span class="rt-price" :class="`rt-${p.tier}`"><span class="rt-tag">{{ tag(p.source) }}</span>{{ p.value }} {{ unit(p.unit) }}<span v-if="p.lowConfidence" class="rt-lc">?</span></span></template>
            <span v-if="l.ninjaOnly" class="rt-only">{{ t('ppz.ritual.ninja_only') }}</span>
            <span v-if="!l.prices.length" class="rt-price rt-low">{{ l.status === 'loading' ? '…' : t('ppz.runeshape.no_price') }}</span>
          </div>
        </template>
        <div v-if="r.more && r.lines.length > 1" class="rt-more">{{ t('ppz.ritual.more', { n: r.more }) }}</div>
      </div>
      </div>
      <div v-if="hidden.size" class="rt-note" data-ritual-hidden>{{ t('ppz.ritual.min_note', { n: hidden.size, min: `${config.ritualMin.value} ${unit(config.ritualMin.unit)}` }) }}</div>
      <div v-if="deferred" class="rt-note" data-ritual-deferred>{{ t('ppz.ritual.deferred_note', { n: deferred }) }}</div>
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
import { overlayPlace, overlayPosOf } from './float-menu-geom'
import { ritualHidden, ritualList, ritualListCover, ritualListPlace, ritualListRows, ritualPrices, ritualSourceTag, ritualUnit } from './ritual-view'
import { ritualLabelLang } from './ritual-config'
import { dataGeneration } from './scan-dedupe'
import { useScanLayer } from './useScanLayer'

/** 清單蓋住獎勵格超過這個比例 → 用預設位置 */
const MAX_COVER = 0.5
/** 獎勵格上方的「貢禮」那一條(佔獎勵格高度;10 列中的 1.7 列)main 重讀時也要讀 */
const HEADER = 0.17

export default defineComponent({
  props: {
    /** 懸浮選單開著 = overlay 可互動 → 清單可拖曳 */
    interactive: { type: Boolean, default: false }
  },
  setup (props) {
    const { t } = useI18n()
    const config = AppConfig()
    const ninja = usePoeninja()
    const cx = useCurrencyExchange()
    const shown = shallowRef<RitualScanEvent | null>(null)
    const viewport = shallowRef({ w: window.innerWidth, h: window.innerHeight })

    function onScan (e: RitualScanEvent) {
      if (e.reason !== 'show' || loadedGame.value !== 'poe2') { shown.value = null; return }
      if (!shown.value) ninja.queuePricesFetch()
      // 同一小時只抓一次
      void cx.request('Exalted Orb')
      viewport.value = { w: window.innerWidth, h: window.innerHeight }
      shown.value = e
    }

    const prices = computed(() => {
      const snap = ninja.snapshot.value
      // 台服沒有 poe.ninja(2026-12-30 使用者要求支援台服):只用台服通貨交易所,傳奇顯示「無價格」
      const tw = config.realm === 'tw'
      return ritualPrices({
        snap: !tw && snap?.game === 'poe2' ? snap : null,
        ninjaFailed: tw || ninja.lastError.value != null,
        cx: { hour: cx.hour.value, idsOf: cx.idsOf, pending: cx.target.value != null && !cx.hour.value && !cx.failed.value }
      })
    })
    const labelLang = computed(() => ritualLabelLang(config.ritualUnitLang, config.uiLanguage))
    const unit = (u: string) => ritualUnit(u, labelLang.value, config.uiLanguage === 'cmn-Hans')
    const tag = (s: RuneSource) => ritualSourceTag(s, labelLang.value)
    const nameOf = (refName: string, unique: boolean) =>
      config.uiLanguage === 'en' ? refName : itemByRef(unique ? 'UNIQUE' : 'ITEM', refName)?.name
    const hidden = computed(() => ritualHidden(shown.value?.rewards ?? [], prices.value, config.ritualMin))
    const deferred = computed(() => shown.value?.rewards.filter(r => r.deferred).length ?? 0)
    const list = computed(() => {
      const e = shown.value
      if (!e) return []
      void dataGeneration.value
      return ritualList({ rewards: e.rewards, min: config.ritualMin, hover: e.hover, prices: prices.value, rows: place.value?.rows ?? 1, thresholds: config.runeshapeThresholds, nameOf })
    })
    /** 拖曳中的位置;放開才寫設定 */
    const draft = shallowRef<{ left: number, top: number } | null>(null)
    const dragging = shallowRef(false)
    /** 清單畫出來的大小(CSS px,含縮放) */
    const size = shallowRef({ w: 0, h: 0 })
    const listEl = shallowRef<HTMLElement | null>(null)
    const panelBox = computed(() => {
      const e = shown.value
      if (!e?.panel || !(e.client.w > 0 && e.client.h > 0)) return null
      const sx = viewport.value.w / e.client.w; const sy = viewport.value.h / e.client.h
      return { left: e.panel.x * sx, top: e.panel.y * sy, w: e.panel.w * sx, h: e.panel.h * sy }
    })
    /** 使用者放的位置(夾回畫面內);null = 用面板旁邊的預設 */
    const custom = computed(() => {
      const panel = panelBox.value
      if (!panel) return null
      if (draft.value) return draft.value
      if (!config.ritualListPos) return null
      const at = overlayPlace(config.ritualListPos, viewport.value, size.value, { left: 0, top: 0 })
      return ritualListCover({ ...at, ...size.value }, panel) > MAX_COVER ? null : at
    })
    const place = computed(() => {
      const e = shown.value
      if (!e?.panel || !panelBox.value) return null
      const p = ritualListPlace(e.panel, e.client, viewport.value)
      const font = config.ocrBadgeStyle.fontSize ?? config.fsBase
      const at = custom.value
      return {
        // 有門檻 / 有延後的 → 最下面各多一行說明。拖到別處也照預設位置的高度分欄,拖曳時內容才不會重排
        rows: ritualListRows(p.top, viewport.value.h - font * 1.5 * (Number(config.ritualMin.value > 0) + Number(deferred.value > 0)), font),
        box: at
          ? { left: `${at.left}px`, top: `${at.top}px`, transformOrigin: '0 0' }
          : { ...(p.left != null ? { left: `${p.left}px` } : { right: `${p.right}px` }), top: `${p.top}px`, transformOrigin: p.left != null ? '0 0' : '100% 0' },
        maxWidth: at ? viewport.value.w - 8 : p.maxWidth
      }
    })
    const listShown = computed(() => {
      if (!list.value.length && !hidden.value.size && !deferred.value) return false
      const panel = panelBox.value
      const covers = custom.value && panel && ritualListCover({ ...custom.value, ...size.value }, { ...panel, top: panel.top - panel.h * HEADER, h: panel.h * (1 + HEADER) }) > 0
      return !(shown.value?.peek && covers && !props.interactive)
    })

    let grab = { dx: 0, dy: 0, id: -1 }
    function onDown (e: PointerEvent) {
      if (!props.interactive || e.button !== 0) return
      const el = e.currentTarget as HTMLElement
      const r = el.getBoundingClientRect()
      grab = { dx: e.clientX - r.left, dy: e.clientY - r.top, id: e.pointerId }
      dragging.value = true
      try { el.setPointerCapture?.(e.pointerId) } catch { /* 合成事件沒有對應的指標 */ }
      e.preventDefault()
      e.stopPropagation()
    }
    function onMove (e: PointerEvent) {
      if (!dragging.value || e.pointerId !== grab.id) return
      const v = viewport.value
      draft.value = overlayPlace({ x: (e.clientX - grab.dx) / Math.max(1, v.w), y: (e.clientY - grab.dy) / Math.max(1, v.h) }, v, size.value, { left: 0, top: 0 })
    }
    function onUp (e: PointerEvent) {
      if (!dragging.value || e.pointerId !== grab.id) return
      if (draft.value) {
        config.ritualListPos = overlayPosOf(draft.value, viewport.value, size.value)
        console.log(`[ritual] 清單移到 ${config.ritualListPos.x}, ${config.ritualListPos.y}`)
      }
      dragging.value = false
      draft.value = null
    }
    // 選單收起(不可互動)或清單不見了 → 中止拖曳、不寫設定
    watch(() => props.interactive && listShown.value, (on) => { if (!on) { dragging.value = false; draft.value = null } })
    const hhmm = (ms: number) => new Date(ms).toTimeString().slice(0, 5)
    /** 有任何一個用交易所價 → 固定寫時段(使用者 2026-12-19 裁定:一定要看得出不是即時價格) */
    const cxNote = computed(() => {
      const start = cx.hour.value?.start
      if (start == null || !list.value.some(r => r.lines.some(l => l.prices.some(p => p.source === 'exchange')))) return null
      return { from: hhmm(start), to: hhmm(start + CX_HOUR_MS) }
    })
    const styleVars = computed(() => badgeStyleVars(config.ocrBadgeStyle, 'rune'))

    /** 清單太寬(件數多又字大)→ 整張等比例縮小,欄位不互疊 */
    const listScale = shallowRef(1)
    /** 量目前的清單;回傳有沒有變。offsetWidth / Height 不含 transform → 縮小後再量也是原本的大小 */
    function measure (): boolean {
      const el = listEl.value
      if (!el || !place.value || !(el.offsetWidth > 0)) return false
      const scale = dragging.value ? listScale.value : Math.min(1, Math.max(0.4, place.value.maxWidth / el.offsetWidth))
      const w = el.offsetWidth * scale; const h = el.offsetHeight * scale
      if (scale === listScale.value && w === size.value.w && h === size.value.h) return false
      listScale.value = scale
      size.value = { w, h }
      return true
    }

    const { layer, report } = useScanLayer<RitualScanEvent>({
      source: 'ritual',
      subscribe: cb => Host.onRitualScanResult?.(cb) ?? (() => {}),
      handleEvent: onScan,
      drawn: [listShown, listScale, list, hidden, deferred, place, cxNote, styleVars, labelLang],
      showing: () => shown.value != null,
      beforeAck: measure,
      onFontsLoaded: () => { if (!measure()) report() }
    })
    // DOM 更新後、paint 前重量
    watch([listEl, list, hidden, place, cxNote, styleVars, labelLang, () => config.fsBase, () => config.uiLanguage], () => { measure() }, { flush: 'post' })

    const onResize = () => { viewport.value = { w: window.innerWidth, h: window.innerHeight } }
    onMounted(() => { window.addEventListener('resize', onResize) })
    onUnmounted(() => {
      window.removeEventListener('resize', onResize)
      overlayLayers.ritual = false
    })
    watch(loadedGame, (g) => { if (g !== 'poe2') shown.value = null })
    // 重讀(peek)時仍算有內容:overlay 視窗不要跟著閃
    watch(() => shown.value != null, (v) => { overlayLayers.ritual = v }, { immediate: true })

    return { t, config, layer, listEl, shown, listShown, listScale, list, hidden, deferred, place, cxNote, unit, tag, styleVars, dragging, onDown, onMove, onUp }
  }
})
</script>

<style>
/* 字體 / 顏色沿用符文徽章(RuneshapePrices.vue 的 .rs-layer 與 --badge-*) */
.rt-layer .rt-tag { opacity: 0.75; }
.rt-layer .rt-price .rt-tag { margin-right: 0.25em; }
.rt-layer .rt-sep { opacity: 0.6; }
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
/* 懸浮選單開著才接受滑鼠 → 可拖曳;其他時候跟整層一樣穿透 */
.rt-layer .rt-list.movable { pointer-events: auto; cursor: grab; outline: 1px dashed var(--accent); outline-offset: 2px; touch-action: none; user-select: none; }
.rt-layer .rt-list.movable.dragging { cursor: grabbing; }
/* 重讀中:舊內容先變淡,不整個消失(會閃) */
.rt-layer .rt-list.stale { opacity: 0.45; }
.rt-layer .rt-row { min-width: 0; padding: 1px 0.25em; border-radius: 3px; }
.rt-layer .rt-row.hovered { background: var(--surface-3-c); }
.rt-layer .rt-name { max-width: 16em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rt-layer .rt-only { color: var(--ink-1); font-size: var(--badge-fs-xs, var(--fs-xs)); }
.rt-layer .rt-cols { display: flex; align-items: baseline; gap: 0.35em; white-space: nowrap; }
.rt-layer .rt-price { flex: none; color: var(--badge-mid, var(--ink-0)); font-weight: var(--badge-weight-strong, 600); }
.rt-layer .rt-price.rt-low { color: var(--badge-low, var(--ink-2)); }
.rt-layer .rt-price.rt-high { color: var(--badge-high, var(--gold)); }
.rt-layer .rt-lc { margin-left: 0.15em; color: var(--warn); }
.rt-layer .rt-more { font-size: var(--badge-fs-xs, var(--fs-xs)); color: var(--ink-2); }
.rt-layer .rt-name .rt-more { margin-left: 0.5em; }
</style>
