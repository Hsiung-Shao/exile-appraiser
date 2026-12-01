<!--
  設定 › 物價追蹤(2026-12-02,使用者要求;設計稿 https://claude.ai/artifact/EihfcGALJHRkyQdN8qRRAv「設定 › 物價追蹤」)。
  完整瀏覽 poe.ninja 快照(全部 / 已釘選、搜尋、分類、單位)+ 釘選管理;懸浮選單「全部」只列這裡釘選的物品。
  - 聯盟 = 全域設定的聯盟(快照目標 `usePoeninja().target`),這裡只顯示、連結到 遊戲與視窗 改。
  - 只讀快照;「更新」才 `queuePricesFetch`(use-price-track.ts `refresh`)。
  - 表格虛擬捲動(../../virtual-window.ts,同拆粉排行 / 記錄):列高依設定視窗有效字級(useSettingsFs)算成整數 px。
  SettingsWindow 在這一頁替 .settings-body 加 .fill(settings-tabs.ts `fill`):內容區不捲動、表格自己捲。
-->
<template>
  <div class="pt-page" data-setting="price-track">
    <section class="card pt-opts">
      <label class="pt-opt">
        <span>{{ t('ppz.track.show_in_menu') }}</span>
        <span class="scan-switch" :title="t('ppz.track.show_in_menu_note')"><input :checked="config.priceTrack.enabled" type="checkbox" role="switch"
          :aria-checked="config.priceTrack.enabled" data-setting="track-enabled" @change="config.priceTrack.enabled = ($event.target as HTMLInputElement).checked"><span class="scan-switch-track" aria-hidden="true"><span class="scan-switch-knob" /></span></span>
      </label>
      <div class="pt-opt">
        <span>{{ t('ppz.track.unit') }}</span>
        <div class="seg" data-setting="track-unit">
          <button v-for="u in units" :key="u" type="button" :class="{ on: unit === u }" :data-value="u" :aria-pressed="unit === u ? 'true' : 'false'"
            @click="config.priceTrack.unit = u">
            <img v-if="u !== 'auto'" class="pt-cur" :src="currencyIcon(game, UNIT_ICON[u])" alt="">{{ t(`ppz.track.unit_${u}`) }}
          </button>
        </div>
      </div>
      <label class="pt-opt">
        <span>{{ t('ppz.track.menu_rows') }}</span>
        <input type="number" class="input sm pt-num" min="1" :max="PRICE_TRACK_MENU_ROWS_MAX" :value="config.priceTrack.menuRows" data-setting="track-menu-rows"
          @change="setMenuRows($event.target as HTMLInputElement)">
      </label>
      <div class="pt-opt pt-league">
        <span class="pt-muted">{{ t('ppz.track.league') }}</span>
        <span data-setting="track-league">{{ config.leagueId || t('ppz.track.league_none') }}</span>
        <button type="button" class="pt-link" data-action="track-goto-game" @click="jumpToTab('track', 'game')">{{ t('ppz.track.league_change') }}</button>
      </div>
    </section>

    <div class="pt-bar">
      <div class="tabs" role="tablist">
        <button type="button" role="tab" class="tab" :class="{ on: view === 'all' }" :aria-selected="view === 'all' ? 'true' : 'false'"
          data-track-view="all" @click="setView('all')">{{ t('ppz.track.tab_all') }} <span class="num pt-muted">{{ allRows.length }}</span></button>
        <button type="button" role="tab" class="tab" :class="{ on: view === 'pinned' }" :aria-selected="view === 'pinned' ? 'true' : 'false'"
          data-track-view="pinned" @click="setView('pinned')">{{ t('ppz.track.tab_pinned') }} <span class="num pt-muted">{{ entries.length }}</span></button>
      </div>
      <span class="pt-fill" />
      <input :value="query" type="search" class="input sm pt-search" :placeholder="t('ppz.track.search')" :aria-label="t('ppz.track.search')" data-setting="track-search" @input="query = ($event.target as HTMLInputElement).value">
      <select class="select sm" :value="groupValue" :aria-label="t('ppz.track.group')" data-setting="track-group" @change="setGroup(($event.target as HTMLSelectElement).value)">
        <option value="all">{{ t('ppz.track.group_all') }}</option>
        <option v-for="g in groups" :key="g" :value="g">{{ groupLabel(g) }}</option>
      </select>
      <span v-if="snap" class="num pt-age" data-setting="track-age">{{ ageText }}</span>
      <button type="button" class="btn sm" :disabled="!ninja.target.value || loading" data-action="track-refresh" :title="t('ppz.track.refresh')" @click="refresh">{{ t('ppz.track.refresh_short') }}</button>
    </div>

    <p v-if="!snap" class="note" data-setting="track-none">{{ t('ppz.track.none') }} · {{ t(config.realm === 'tw' ? 'ppz.track.none_tw' : 'ppz.track.none_sub') }}</p>
    <p v-if="notice" class="note" data-setting="track-notice">{{ notice }}</p>

    <div class="pt-table" :style="{ '--pt-row': `${rowH}px` }">
      <div class="pt-row pt-head" aria-hidden="true">
        <span>{{ t('ppz.track.col_pin') }}</span><span>{{ t('ppz.track.col_item') }}</span><span>{{ t('ppz.track.col_group') }}</span>
        <span class="r">{{ t('ppz.track.col_price') }}</span><span class="r">{{ t('ppz.track.col_change') }}</span><span>{{ t('ppz.track.col_trend') }}</span>
      </div>
      <div ref="scroller" class="pt-rows" data-setting="track-rows" :data-count="list.length" @scroll="onScroll">
        <div class="pt-spacer" :style="{ height: `${list.length * rowH}px` }">
          <div v-for="w in windowRows" :key="w.r.key" class="pt-row" data-track-row :data-key="w.r.key" :style="{ top: `${w.pos * rowH}px` }">
            <button type="button" class="pt-pin" :class="{ on: w.on }" :aria-pressed="w.on ? 'true' : 'false'"
              :aria-label="t(w.on ? 'ppz.track.unpin' : 'ppz.track.pin')" data-action="track-pin" @click="togglePinned(entries, w.r.key)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 17v5" /><path d="M9 3h6l-1 6 4 4H6l4-4z" /></svg>
            </button>
            <span class="pt-item">
              <span class="pt-ic"><img v-if="w.r.icon" :src="w.r.icon" alt="" loading="lazy" @error="($event.target as HTMLImageElement).style.visibility = 'hidden'"></span>
              <span class="pt-names">
                <button type="button" class="pt-name" :title="w.r.name" :disabled="running" data-action="track-stash-search" @click="onStash(w.r)">{{ w.r.name }}</button>
                <span class="pt-sub">{{ w.sub }}</span>
              </span>
            </span>
            <span class="pt-muted pt-ell">{{ groupLabel(w.r.group) }}</span>
            <span class="r pt-price">
              <template v-if="w.price"><span class="num" :class="{ low: w.r.lowConfidence }">{{ w.price.text }}</span><img class="pt-cur" :src="w.price.icon" alt=""></template>
              <span v-else class="pt-muted">{{ t('ppz.track.no_price') }}</span>
            </span>
            <span class="r num pt-chg" :data-tone="w.trend.tone">{{ w.trend.change != null ? changeText(w.trend.change) : '—' }}</span>
            <span class="pt-spark">
              <price-sparkline v-if="w.trend.points.length" :points="w.trend.points" :draw-min="w.trend.drawMin" :draw-max="w.trend.drawMax" tone="const" />
            </span>
          </div>
        </div>
        <p v-if="!list.length" class="pt-empty" data-setting="track-empty">{{ emptyText }}</p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue'
import PriceSparkline from '@/web/ui/PriceSparkline.vue'
import { rafThrottle, windowEndIdx, windowStartIdx } from '@/web/virtual-window'
import { useSettingsFs } from '@/web/settings/settings-fs'
import { jumpToTab } from '@/web/settings/tabState'
import { normPriceTrack, searchTrackRows, togglePinned, trackGroupsOf, PRICE_TRACK_MENU_ROWS_MAX, type TrackRow } from '@/web/overlay/price-track'
import { UNIT_ICON, usePriceTrack } from '@/web/overlay/use-price-track'
import { trackPageView as view, trackPageGroup as group } from './price-track-page-state'

const {
  t, config, ninja, game, entries, pinned, units, unit, snap, loading, allRows, pinnedRows, ageText,
  running, groupLabel, variantOf, changeText, priceOf, trendIn, refresh, stashSearch, currencyIcon
} = usePriceTrack()

const OVERSCAN = 6
const query = shallowRef('')
const notice = shallowRef('')

const groups = computed(() => trackGroupsOf(game.value, allRows.value))
const groupValue = computed(() => group.value === 'all' || groups.value.includes(group.value) ? group.value : 'all')
/** 全部:依價格排(一份快照排一次) */
const sortedAll = computed(() => [...allRows.value].sort((a, b) => b.chaos - a.chaos))
const list = computed<TrackRow[]>(() => {
  const g = groupValue.value
  const base = view.value === 'pinned' ? pinnedRows.value : sortedAll.value
  if (query.value.trim()) {
    const hits = searchTrackRows(base, g, query.value, Infinity)
    // 已釘選維持釘選順序(searchTrackRows 依價格排)
    return view.value === 'pinned' ? base.filter(r => hits.includes(r)) : hits
  }
  return g === 'all' ? base : base.filter(r => r.group === g)
})
const emptyText = computed(() => {
  if (query.value.trim()) return t('ppz.track.no_match', { q: query.value.trim() })
  if (view.value === 'pinned') return t('ppz.track.empty_pinned_page')
  return snap.value ? t('ppz.track.empty_all') : t('ppz.track.none')
})

const settingsFs = useSettingsFs()
/** 兩行(名稱 + 副標):字級 × 2.8,釘死整數 px */
const rowH = computed(() => Math.round((settingsFs.fs.value || 13) * 2.8))
const scroller = shallowRef<HTMLElement | null>(null)
const scrollTop = shallowRef(0)
const viewH = shallowRef(0)
function measure () {
  const el = scroller.value
  if (!el) return
  viewH.value = el.clientHeight || 360
  scrollTop.value = el.scrollTop || 0
}
const onScroll = rafThrottle(measure)
let ro: ResizeObserver | null = null
watch(scroller, (el) => {
  ro?.disconnect()
  if (!el) return
  if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(measure); ro.observe(el) }
  measure()
})
onBeforeUnmount(() => { ro?.disconnect(); onScroll.cancel() })
function toTop () { scrollTop.value = 0; if (scroller.value) scroller.value.scrollTop = 0 }
watch([view, groupValue, query], toTop)

const startIdx = computed(() => windowStartIdx(scrollTop.value, rowH.value, OVERSCAN))
const endIdx = computed(() => windowEndIdx(scrollTop.value, viewH.value || 360, rowH.value, OVERSCAN, list.value.length))
/** 只算 / 只畫看得到的列 */
const windowRows = computed(() => list.value.slice(startIdx.value, endIdx.value).map((r, i) => ({
  r, pos: startIdx.value + i, on: pinned.value.has(r.key), sub: variantOf(r) || r.info.name, price: priceOf(r.chaos), trend: trendIn(r)
})))

function setView (v: 'all' | 'pinned') { view.value = v }
/** 選單「全部」看得到幾列:夾在 1 ~ 上限(同 normPriceTrack);空白 / 壞值回原值 */
function setMenuRows (el: HTMLInputElement) {
  const n = Number(el.value)
  if (el.value.trim() !== '' && Number.isFinite(n)) config.priceTrack.menuRows = normPriceTrack({ menuRows: n }).menuRows
  // 夾住後設定可能沒變,Vue 不會重寫 :value → 自己寫回(審查第 1 輪)
  el.value = String(config.priceTrack.menuRows)
}
function setGroup (v: string) { group.value = v }
async function onStash (r: TrackRow) {
  notice.value = ''
  const o = await stashSearch(r)
  notice.value = o.notice
}
</script>

<style>
.settings-panel .pt-page { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 0.75em; }
.settings-panel .pt-opts { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 0.75em 1.75em; }
.settings-panel .pt-opt { display: flex; align-items: center; gap: 0.6em; }
.settings-panel .pt-league { margin-left: auto; }
.settings-panel .pt-muted { color: var(--ink-2); }
.settings-panel .pt-link { font: inherit; font-size: var(--fs-sm); padding: 0; border: 0; background: transparent; color: var(--gold); cursor: pointer; }
.settings-panel .pt-link:hover { text-decoration: underline; }
.settings-panel .pt-cur { width: 1.2em; height: 1.2em; vertical-align: -0.25em; margin-right: 0.2em; }
.settings-panel .pt-bar { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 0.5em; }
.settings-panel .pt-fill { flex: 1; }
.settings-panel .pt-search { width: 14em; }
.settings-panel .pt-num { width: 4.5em; }
.settings-panel .pt-opts .seg button { display: inline-flex; align-items: center; white-space: nowrap; }
.settings-panel .pt-age { font-size: var(--fs-xs); color: var(--ink-3); }

.settings-panel .pt-table {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--edge-0);
  border-radius: var(--radius-m);
  overflow: hidden;
}
.settings-panel .pt-row {
  display: grid;
  grid-template-columns: 2.4em minmax(0, 1fr) 7em 8.5em 5em 5em;
  align-items: center;
  gap: 0.75em;
  padding: 0 0.75em;
  box-sizing: border-box;
  height: var(--pt-row);
  border-bottom: 1px solid var(--edge-0);
}
.settings-panel .pt-head { flex: none; height: 2.2em; font-size: var(--fs-xs); color: var(--ink-3); background: var(--surface-0); }
.settings-panel .pt-row .r { text-align: right; justify-self: end; }
.settings-panel .pt-rows { flex: 1; min-height: 0; overflow-y: auto; position: relative; }
.settings-panel .pt-spacer { position: relative; }
.settings-panel .pt-spacer > .pt-row { position: absolute; left: 0; right: 0; }
.settings-panel .pt-pin {
  width: 1.9em;
  height: 1.9em;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  border-radius: var(--radius-m);
  background: transparent;
  color: var(--ink-4);
  cursor: pointer;
}
.settings-panel .pt-pin:hover { color: var(--ink-0); background: var(--surface-hover); }
.settings-panel .pt-pin.on { color: var(--gold); }
.settings-panel .pt-pin svg { width: 1.1em; height: 1.1em; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.settings-panel .pt-pin.on svg path:last-child { fill: currentColor; }
.settings-panel .pt-item { display: flex; align-items: center; gap: 0.7em; min-width: 0; }
.settings-panel .pt-ic { flex: none; width: 1.9em; height: 1.9em; border-radius: var(--radius-s); background: var(--surface-3); display: flex; align-items: center; justify-content: center; }
.settings-panel .pt-ic img { width: 1.7em; height: 1.7em; object-fit: contain; }
.settings-panel .pt-names { min-width: 0; display: flex; flex-direction: column; }
.settings-panel .pt-name {
  font: inherit;
  max-width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ink-0);
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
}
.settings-panel .pt-name:hover:not(:disabled) { color: var(--gold); text-decoration: underline; }
.settings-panel .pt-sub, .settings-panel .pt-ell { font-size: var(--fs-xs); color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.settings-panel .pt-ell { font-size: var(--fs-sm); color: var(--ink-2); }
.settings-panel .pt-price { display: inline-flex; align-items: center; gap: 0.25em; font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
.settings-panel .pt-price .low { opacity: 0.6; }
.settings-panel .pt-chg { font-size: var(--fs-sm); color: var(--ink-2); font-family: var(--font-mono); }
.settings-panel .pt-chg[data-tone="up"] { color: var(--ok); }
.settings-panel .pt-chg[data-tone="down"] { color: var(--bad); }
.settings-panel .pt-spark { width: 4.5em; height: 1.4em; }
.settings-panel .pt-empty { margin: 1.5em; text-align: center; color: var(--ink-2); }
/* 窄:分類欄先收起 */
@container settings-window (max-width: 720px) {
  .settings-panel .pt-row { grid-template-columns: 2.4em minmax(0, 1fr) 8em 4.5em 4.5em; }
  .settings-panel .pt-row > :nth-child(3) { display: none; }
}
</style>
