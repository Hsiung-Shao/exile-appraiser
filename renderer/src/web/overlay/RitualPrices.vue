<!--
  PoE2 祭祀面板(恩賜之物)的價格徽章(只在 overlay 掛)。main `ocr/ritual-scan.ts` 用圖示認出每件獎勵 → 這裡貼上價格(通貨交易所 / poe.ninja)。
  - 每件物品右下角一枚「編號|來源簡稱 價格」,單行、同一個字級,只顯示一個來源(設定 `ritualLabelSource`,那一邊沒有才用另一邊)。畫出來後量大小,會重疊就往上錯開(`spreadRitualBadges`)。簡稱與通貨用中文或英文(設定 `ritualUnitLang`)。游標停在某件上 → 只留那一件(不蓋住遊戲說明框)。
  - 字體 / 字級 / 顏色都跟「徽章外觀」(與符文徽章同一組)。有用到交易所價 → 清單下面固定寫時段與「非即時」。
  - 面板旁邊的清單:一件兩行,「編號|物品名稱」、下一行「通 價格|N 價格」(2026-12-29 使用者指定),只有 poe.ninja 有價格的標「僅 ninja」;停格時標出那一列。
  - 設定 `ritualMin`(最低顯示價值):沒到的標籤與清單都不顯示,清單最下面寫還有幾件沒顯示;編號不變。
  - `peek`(main 要重讀畫面)→ 徽章全部收起、清單變淡(清單不在獎勵格上,不影響讀取)。整層點擊穿透,不送任何輸入。
-->
<template>
  <div v-if="shown" ref="layer" class="rs-layer rt-layer pob-dark" data-ritual-layer :style="styleVars">
    <div v-for="(b, i) in badges" :key="b.key" class="rs-badge rt-badge" :class="b.price ? `ptier-${b.price.tier}` : 'rt-dim'"
      :data-ritual="b.refName" :data-status="b.status" :style="{ left: `${b.x}px`, top: `${b.y - (spread.dy[i] ?? 0)}px`, '--rt-scale': spread.scale }">
      <span>{{ b.no }}</span><span class="rt-sep">|</span>
      <template v-if="b.price"><span class="rt-tag">{{ tag(b.price.source) }}</span>{{ b.price.value }}<span class="rs-unit">{{ unit(b.price.unit) }}</span><span v-if="b.price.lowConfidence" class="rs-lc">?</span></template>
      <template v-else>{{ b.status === 'loading' ? '…' : t('ppz.runeshape.no_price') }}</template>
    </div>
    <div v-if="(list.length || hidden.size) && place" class="rt-list" :class="{ stale: shown.peek }" data-ritual-list :style="[place.box, { transform: `scale(${listScale})` }]">
      <div v-if="list.length" class="rt-grid" :style="{ gridTemplateRows: `repeat(${Math.min(place.rows, list.length)}, auto)` }">
      <div v-for="r in list" :key="r.key" class="rt-row" :class="{ hovered: r.hovered }" :data-ritual-row="r.no">
        <template v-for="(l, i) in r.lines" :key="i">
          <div class="rt-name"><template v-if="i === 0"><span>{{ r.no }}</span><span class="rt-sep">|</span></template>{{ l.name }}<span v-if="r.more && r.lines.length === 1" class="rt-more"> +{{ r.more }}</span></div>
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
import { layoutRitualBadges, ritualHidden, ritualList, ritualListPlace, ritualListRows, ritualPrices, ritualSourceTag, ritualUnit, spreadRitualBadges } from './ritual-view'
import { ritualLabelLang } from './ritual-config'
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
        cx: { hour: cx.hour.value, idsOf: cx.idsOf, pending: cx.target.value != null && !cx.hour.value && !cx.failed.value }
      })
    })
    const labelLang = computed(() => ritualLabelLang(config.ritualUnitLang, config.uiLanguage))
    const unit = (u: string) => ritualUnit(u, labelLang.value, config.uiLanguage === 'cmn-Hans')
    const tag = (s: RuneSource) => ritualSourceTag(s, labelLang.value)
    const nameOf = (refName: string, unique: boolean) =>
      config.uiLanguage === 'en' ? refName : itemByRef(unique ? 'UNIQUE' : 'ITEM', refName)?.name
    const hidden = computed(() => ritualHidden(shown.value?.rewards ?? [], prices.value, config.ritualLabelSource, config.ritualMin))
    const list = computed(() => {
      const e = shown.value
      if (!e) return []
      void dataGeneration.value
      return ritualList({ rewards: e.rewards, hidden: hidden.value, hover: e.hover, prices: prices.value, rows: place.value?.rows ?? 1, thresholds: config.runeshapeThresholds, nameOf })
    })
    const place = computed(() => {
      const e = shown.value
      if (!e?.panel || !(e.client.w > 0 && e.client.h > 0)) return null
      const p = ritualListPlace(e.panel, e.client, viewport.value)
      const font = config.ocrBadgeStyle.fontSize ?? config.fsBase
      return {
        // 有門檻 → 最下面多一行「還有幾件沒顯示」
        rows: ritualListRows(p.top, viewport.value.h - (config.ritualMin.value > 0 ? font * 1.5 : 0), font),
        box: { ...(p.left != null ? { left: `${p.left}px` } : { right: `${p.right}px` }), top: `${p.top}px`, transformOrigin: p.left != null ? '0 0' : '100% 0' },
        maxWidth: p.maxWidth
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
        hidden: hidden.value,
        hover: e.hover,
        peek: e.peek === true,
        client: e.client,
        viewport: viewport.value,
        prices: prices.value,
        source: config.ritualLabelSource,
        thresholds: config.runeshapeThresholds
      })
    })
    const styleVars = computed(() => badgeStyleVars(config.ocrBadgeStyle, 'rune'))

    /** 標籤的錯開量與縮放;要等畫出來才量得到大小(字體、字級、語言都會變) */
    const spread = shallowRef<{ scale: number, dy: number[] }>({ scale: 1, dy: [] })
    /** 清單太寬(件數多又字大)→ 整張等比例縮小,欄位不互疊 */
    const listScale = shallowRef(1)
    /** 量目前的標籤與清單重排;回傳有沒有變 */
    function respread (): boolean {
      const kids = Array.from(layer.value?.children ?? []) as HTMLElement[]
      const listW = kids.find(k => k.classList?.contains('rt-list'))?.offsetWidth ?? 0
      const ls = place.value && listW > place.value.maxWidth ? Math.max(0.4, place.value.maxWidth / listW) : 1
      const listChanged = ls !== listScale.value
      listScale.value = ls
      return spreadBadges(kids.filter(k => k.classList?.contains('rt-badge'))) || listChanged
    }
    function spreadBadges (els: HTMLElement[]): boolean {
      const bs = badges.value
      if (!bs.length || els.length !== bs.length || !(els[0].offsetWidth > 0)) return false
      // offsetWidth / Height 不含 transform → 縮小後再量也是原本的大小;量到的是整數 → 多留 1 px
      const next = spreadRitualBadges(bs.map((b, i) => ({ x: b.x, y: b.y, itemH: b.h, w: els[i].offsetWidth + 1, h: els[i].offsetHeight + 1 })))
      const old = spread.value
      if (next.scale === old.scale && next.dy.length === old.dy.length && next.dy.every((d, i) => d === old.dy[i])) return false
      spread.value = next
      return true
    }

    const { layer, report } = useScanLayer<RitualScanEvent>({
      source: 'ritual',
      subscribe: cb => Host.onRitualScanResult?.(cb) ?? (() => {}),
      handleEvent: onScan,
      drawn: [badges, spread, listScale, list, hidden, place, cxNote, styleVars, labelLang],
      showing: () => shown.value != null,
      beforeAck: respread,
      onFontsLoaded: () => { if (!respread()) report() }
    })
    // DOM 更新後、paint 前重排
    watch([layer, badges, list, hidden, place, styleVars, labelLang, () => config.fsBase, () => config.uiLanguage], () => { respread() }, { flush: 'post' })

    const onResize = () => { viewport.value = { w: window.innerWidth, h: window.innerHeight } }
    onMounted(() => { window.addEventListener('resize', onResize) })
    onUnmounted(() => {
      window.removeEventListener('resize', onResize)
      overlayLayers.ritual = false
    })
    watch(loadedGame, (g) => { if (g !== 'poe2') shown.value = null })
    // 重讀(peek)時仍算有內容:overlay 視窗不要跟著閃
    watch(() => shown.value != null, (v) => { overlayLayers.ritual = v }, { immediate: true })

    return { t, config, layer, shown, badges, spread, listScale, list, hidden, place, cxNote, unit, tag, styleVars }
  }
})
</script>

<style>
/* 外觀沿用符文徽章(RuneshapePrices.vue 的 .rs-layer / .rs-badge / ptier-*),這裡只改擺法 */
.rt-layer .rt-badge {
  z-index: 1;
  box-sizing: border-box;
  transform: translate(-100%, -100%) scale(var(--rt-scale, 1));
  transform-origin: 100% 100%;
  /* 盡量窄(一格的物品只有約 4 個字寬),放不下時往左長 */
  gap: 0.1em;
  padding: 0 2px;
  border-left-width: 2px;
  border-radius: 4px;
  font-weight: var(--badge-weight-strong, 600);
  line-height: 1.2;
}
.rt-layer .rt-badge .rs-unit, .rt-layer .rt-badge .rs-lc { margin: 0; font-size: inherit; font-weight: inherit; }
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
.rt-layer .rt-name { max-width: 16em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rt-layer .rt-only { color: var(--ink-1); font-size: var(--badge-fs-xs, var(--fs-xs)); }
.rt-layer .rt-cols { display: flex; align-items: baseline; gap: 0.35em; white-space: nowrap; }
.rt-layer .rt-price { flex: none; color: var(--badge-mid, var(--ink-0)); font-weight: var(--badge-weight-strong, 600); }
.rt-layer .rt-price.rt-low { color: var(--badge-low, var(--ink-2)); }
.rt-layer .rt-price.rt-high { color: var(--badge-high, var(--gold)); }
.rt-layer .rt-lc { margin-left: 0.15em; color: var(--warn); }
.rt-layer .rt-more { font-size: var(--badge-fs-xs, var(--fs-xs)); color: var(--ink-2); }
</style>
