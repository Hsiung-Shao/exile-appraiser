<!--
  2026-11-30:懸浮選單「物價追蹤」區(使用者要求,畫在 FloatMenu.vue 的 .fm-list 裡,自動辨識之後、正則書籤之前)。
  移植自 cxloi/Exiled-Exchange-2 `feature/stash-search-hyperlink`(e7d07d6)的 `renderer/src/web/price-track/PriceTrackPanel.vue`
  與 `PriceSparkline.vue`(Exiled Exchange 2,MIT);資料邏輯在 price-track.ts,共用狀態在 use-price-track.ts。
  2026-12-02 改版(使用者裁定,設計稿 https://claude.ai/artifact/EihfcGALJHRkyQdN8qRRAv):
  - `mode="compact"`(「全部」膠囊):只列釘選(圖示 / 名稱 + 副標 / 灰色走勢 / 價格 + 漲跌),標題列 = 資料時間、更新、「管理 ›」(開設定 › 物價追蹤);
    `priceTrack.enabled`(設定頁「在懸浮選單顯示」)關 = 整區不畫;搜尋只篩釘選。
  - `mode="full"`(「物價」膠囊):原本的完整瀏覽(釘選 / 最貴、分類、單位、開關),清單改虛擬捲動 ——
    原本一次畫 144 列 × 走勢圖,切到「最貴」/ 打開時畫面停 0.6–1 秒(程式只花 20–30 ms,是繪製)。
  - 每列名稱是倉庫搜尋連結(走正則書籤同一條 `regex-paste`);「更新」才 `queuePricesFetch`,叫出選單不上網。
-->
<template>
  <section v-if="!compact || compactVisible" class="fm-group" :class="{ 'fm-track-box': compact }" data-group="price" :data-mode="mode">
    <!-- 精簡:只列釘選 -->
    <template v-if="compact">
      <div class="fm-grp">
        <span>{{ t('ppz.track.title') }}</span>
        <span v-if="snap" class="fm-track-age" data-menu="track-age">{{ ageText }}</span>
        <span class="fm-fill" />
        <button type="button" class="fm-track-icon" :class="{ spin: loading }" :disabled="!ninja.target.value || loading"
          :aria-label="t('ppz.track.refresh')" :title="t('ppz.track.refresh')" data-action="track-refresh" @click="refresh">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>
        </button>
        <button type="button" class="fm-link" data-action="track-manage" @click="emit('manage')">{{ t('ppz.track.manage') }} ›</button>
      </div>
      <template v-if="!entries.length">
        <p class="fm-hint" data-menu="track-empty">{{ t('ppz.track.compact_empty') }}</p>
        <button type="button" class="fm-track-act" data-action="track-pick" @click="emit('manage')">{{ t('ppz.track.pick') }}</button>
      </template>
      <template v-else-if="!snap">
        <p class="fm-hint" data-menu="track-none">{{ t('ppz.track.none') }} · {{ t(config.realm === 'tw' ? 'ppz.track.none_tw' : 'ppz.track.none_sub') }}</p>
        <button v-if="ninja.target.value" type="button" class="fm-track-act" data-action="track-fetch" :disabled="loading" @click="refresh">{{ t('ppz.track.fetch') }}</button>
      </template>
      <div v-else class="fm-track-pins" data-menu="track-rows" :style="{ maxHeight: `${track.menuRows * 3}em` }">
        <div v-for="r in compactRows" :key="r.key" class="fm-track-pinrow" data-menu="track-row" :data-key="r.key">
          <span class="fm-ic"><img v-if="r.icon" :src="r.icon" alt="" loading="lazy" @error="($event.target as HTMLImageElement).style.visibility = 'hidden'"><template v-else>?</template></span>
          <span class="fm-main">
            <button type="button" class="fm-track-name one" :disabled="running" :title="r.name"
              data-menu="track-name" data-action="track-stash-search" @click="onStash(r)">{{ r.name }}</button>
            <span class="fm-sub">{{ variantOf(r) || groupLabel(r.group) }}</span>
          </span>
          <span class="fm-track-spark mute" data-menu="track-spark">
            <price-sparkline v-if="trendOf(r).points.length" :points="trendOf(r).points" :draw-min="trendOf(r).drawMin" :draw-max="trendOf(r).drawMax" tone="const" />
          </span>
          <span class="fm-track-price">
            <span v-if="priceOf(r.chaos)" class="fm-value num" :class="{ low: r.lowConfidence }"
              data-menu="track-price">{{ priceOf(r.chaos)!.text }}<img class="fm-cur" :src="priceOf(r.chaos)!.icon" alt=""></span>
            <span v-else class="fm-sub" data-menu="track-price">{{ t('ppz.track.no_price') }}</span>
            <span class="fm-track-chg fm-delta num" :data-tone="trendOf(r).tone" data-menu="track-change">{{ trendOf(r).change != null ? changeText(trendOf(r).change!) : '' }}</span>
          </span>
        </div>
      </div>
    </template>

    <!-- 完整:釘選 / 最貴、分類、單位、開關(虛擬捲動) -->
    <template v-else>
      <div class="fm-grp">
        <span>{{ t('ppz.track.title') }}</span>
        <span v-if="snap && enabled" class="fm-track-age" data-menu="track-age">{{ ageText }}</span>
        <span class="fm-fill" />
        <button type="button" class="fm-track-btn" :class="{ spin: loading }" :disabled="!enabled || !ninja.target.value || loading"
          :aria-label="t('ppz.track.refresh')" data-action="track-refresh" @click="refresh">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>
        </button>
        <button type="button" role="switch" class="fm-track-sw" :class="{ on: enabled }" :aria-checked="enabled ? 'true' : 'false'"
          :aria-label="t(enabled ? 'ppz.track.disable' : 'ppz.track.enable')"
          data-action="track-toggle" @click="toggleEnabled"><span class="fm-track-sw-knob" aria-hidden="true" /></button>
      </div>

      <p v-if="!enabled" class="fm-hint" data-menu="track-off">{{ t('ppz.track.off_hint') }}</p>
      <template v-else>
        <div class="fm-track-bar" data-menu="track-tabs">
          <span v-if="!searching" class="fm-seg" role="group" :aria-label="t('ppz.track.tabs')">
            <button type="button" :class="{ on: tab === 'pinned' }" :aria-pressed="tab === 'pinned' ? 'true' : 'false'" data-track-tab="pinned"
              @click="setTab('pinned')">{{ t('ppz.track.tab_pinned') }} <span class="num">{{ entries.length }}</span></button>
            <button type="button" :class="{ on: tab === 'top' }" :aria-pressed="tab === 'top' ? 'true' : 'false'" data-track-tab="top"
              @click="setTab('top')">{{ t('ppz.track.tab_top') }}</button>
          </span>
          <select v-if="searching || tab === 'top'" class="fm-track-select" data-menu="track-group" :value="groupValue"
            :aria-label="t('ppz.track.group')" @change="setGroup(($event.target as HTMLSelectElement).value)">
            <option value="all">{{ t('ppz.track.group_all') }}</option>
            <option v-for="g in groups" :key="g" :value="g">{{ groupLabel(g) }}</option>
          </select>
        </div>
        <div class="fm-track-bar" data-menu="track-units">
          <span class="fm-seg fm-track-units" role="group">
            <button v-for="u in units" :key="u" type="button" :class="{ on: unit === u }" :aria-pressed="unit === u ? 'true' : 'false'"
              :aria-label="t(`ppz.track.unit_${u}`)" :data-track-unit="u" @click="track.unit = u">
              <img v-if="u !== 'auto'" :src="currencyIcon(game, UNIT_ICON[u])" alt="">
              <template v-else>{{ t('ppz.track.unit_auto') }}</template>
            </button>
          </span>
        </div>

        <p v-if="!snap" class="fm-hint" data-menu="track-none">
          {{ t('ppz.track.none') }} · {{ t(config.realm === 'tw' ? 'ppz.track.none_tw' : 'ppz.track.none_sub') }}
        </p>

        <div ref="scroller" class="fm-track-rows" data-menu="track-rows" :data-count="shown.length" @scroll="onScroll">
          <div class="fm-track-spacer" :style="{ height: `${shown.length * rowH}px` }">
            <div v-for="w in windowRows" :key="w.r.key" class="fm-track-row" data-menu="track-row" :data-key="w.r.key"
              :style="{ top: `${w.pos * rowH}px`, height: `${rowH}px` }">
              <div class="fm-track-hit">
                <span class="fm-ic"><img v-if="w.r.icon" :src="w.r.icon" alt="" loading="lazy" @error="($event.target as HTMLImageElement).style.visibility = 'hidden'"><template v-else>?</template></span>
                <span class="fm-main">
                  <button type="button" class="fm-track-name" :class="{ one: !!w.sub }" :disabled="running" :title="w.r.name"
                    data-menu="track-name" data-action="track-stash-search" @click="onStash(w.r)">{{ w.r.name }}</button>
                  <span v-if="w.sub" class="fm-sub">{{ w.sub }}</span>
                </span>
                <span class="fm-track-price">
                  <span v-if="w.price" class="fm-value num" :class="{ low: w.r.lowConfidence }"
                    data-menu="track-price">{{ w.price.text }}<img class="fm-cur" :src="w.price.icon" alt=""></span>
                  <span v-else class="fm-sub" data-menu="track-price">{{ t('ppz.track.no_price') }}</span>
                </span>
                <span class="fm-track-change fm-delta num" :data-tone="w.trend.tone" data-menu="track-change">{{ w.trend.change != null ? changeText(w.trend.change) : '' }}</span>
                <span class="fm-track-spark" data-menu="track-spark">
                  <price-sparkline v-if="w.trend.points.length" :points="w.trend.points" :draw-min="w.trend.drawMin" :draw-max="w.trend.drawMax" :tone="w.trend.tone" />
                </span>
              </div>
              <button type="button" class="fm-track-pin" :class="{ on: pinned.has(w.r.key) }" :aria-pressed="pinned.has(w.r.key) ? 'true' : 'false'"
                :aria-label="t(pinned.has(w.r.key) ? 'ppz.track.unpin' : 'ppz.track.pin')"
                data-action="track-pin" @click="togglePinned(entries, w.r.key)">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 17v5" /><path d="M9 3h6l-1 6 4 4H6l4-4z" /></svg>
              </button>
            </div>
          </div>
          <p v-if="!shown.length" class="fm-empty" data-menu="track-empty">{{ emptyText }}</p>
          <p v-else-if="more > 0" class="fm-hint" data-menu="track-more">{{ t('ppz.track.more', { n: more }) }}</p>
        </div>
      </template>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue'
import PriceSparkline from '@/web/ui/PriceSparkline.vue'
import { rafThrottle, windowEndIdx, windowStartIdx } from '@/web/virtual-window'
import { floatMenuTrackGroup as trackGroup } from './float-menu-state'
import { searchTrackRows, togglePinned, topTrackRows, trackGroupsOf, type TrackRow, type TrackTrend } from './price-track'
import { UNIT_ICON, usePriceTrack } from './use-price-track'

const props = defineProps<{
  /** 選單搜尋框的字 */
  query: string
  /** compact = 「全部」膠囊(只列釘選);full = 「物價」膠囊(完整瀏覽) */
  mode: 'compact' | 'full'
}>()
const emit = defineEmits<{
  /** 搜尋中符合的筆數(沒在搜尋 = -1);選單用來決定「沒有符合」 */
  (e: 'matches', n: number): void
  (e: 'pasted'): void
  (e: 'notice', text: string): void
  /** 「管理 ›」:開設定 › 物價追蹤 */
  (e: 'manage'): void
}>()

const {
  t, config, ninja, game, track, enabled, entries, pinned, units, unit, snap, loading, allRows, pinnedRows, ageText,
  running, groupLabel, variantOf, changeText, priceOf, trendIn, refresh, stashSearch, currencyIcon
} = usePriceTrack()

const SEARCH_MAX = 30
/** 虛擬捲動:固定列高(em);名稱有副標時一行、沒有時最多兩行 */
const ROW_EM = 3
const OVERSCAN = 4
/** 量不到高度(還沒排版 / 測試)時先畫的列數 */
const FALLBACK_ROWS = 12

const compact = computed(() => props.mode === 'compact')
function toggleEnabled () {
  config.priceTrack.enabled = !config.priceTrack.enabled
  console.log(`[menu] 物價追蹤 → ${config.priceTrack.enabled ? '開' : '關'}`)
}

const searching = computed(() => props.query.trim() !== '')

/* ---------- 精簡(只列釘選) ---------- */
const compactRows = computed(() => searching.value ? searchTrackRows(pinnedRows.value, 'all', props.query, Infinity) : pinnedRows.value)
const compactVisible = computed(() => enabled.value && (!searching.value || compactRows.value.length > 0))
/** 走勢只算畫面上的列(精簡只有釘選) */
const compactTrends = computed(() => new Map(compactRows.value.map(r => [r.key, trendIn(r)])))
function trendOf (r: TrackRow): TrackTrend { return compactTrends.value.get(r.key) ?? trendIn(r) }

/* ---------- 完整(物價膠囊) ---------- */
const groups = computed(() => trackGroupsOf(game.value, allRows.value))
const groupValue = computed(() => trackGroup.value === 'all' || groups.value.includes(trackGroup.value) ? trackGroup.value : 'all')
/** 開始搜尋時分類跳回全部分類(使用者要求;搜尋中仍可再選分類縮小) */
watch(searching, (on, was) => { if (on && !was) trackGroup.value = 'all' }, { immediate: true })
/** 每次叫出選單:有釘選 → 釘選、沒有 → 最貴(不跨開啟記住) */
const trackTab = shallowRef<'pinned' | 'top'>(entries.value.length ? 'pinned' : 'top')
const tab = computed(() => trackTab.value)
const hits = computed(() => !compact.value && searching.value && enabled.value ? searchTrackRows(allRows.value, groupValue.value, props.query, Infinity) : [])
const shown = computed<TrackRow[]>(() => {
  if (compact.value) return []
  if (searching.value) return hits.value.slice(0, SEARCH_MAX)
  if (tab.value === 'pinned') return pinnedRows.value
  return topTrackRows(allRows.value, groupValue.value, track.value.limit)
})
const more = computed(() => searching.value ? hits.value.length - SEARCH_MAX : 0)

const emptyText = computed(() => {
  if (searching.value) return t('ppz.track.no_match', { q: props.query.trim() })
  if (tab.value === 'pinned') return t('ppz.track.empty_pinned')
  return snap.value ? t('ppz.track.empty_top') : t('ppz.track.none')
})

// 關閉時搜尋不列物價;精簡模式回報的是釘選裡符合的筆數
watch(() => !searching.value ? -1 : !enabled.value ? 0 : compact.value ? compactRows.value.length : hits.value.length,
  n => { emit('matches', n) }, { immediate: true })

function toTop () { scrollTop.value = 0; if (scroller.value) scroller.value.scrollTop = 0 }
function setTab (v: 'pinned' | 'top') { trackTab.value = v; toTop() }
function setGroup (v: string) { trackGroup.value = v; toTop() }
// 搜尋字改變 → 回到結果最前面(審查第 1 輪)
watch(() => props.query, toTop)

const scroller = shallowRef<HTMLElement | null>(null)
const scrollTop = shallowRef(0)
const viewH = shallowRef(0)
const rowH = shallowRef(39)
function measure () {
  const el = scroller.value
  if (!el) return
  // 捲動容器重建(切回「物價」膠囊 / 開關重開)時實際位置是 0,不能沿用舊值(審查第 1 輪)
  scrollTop.value = el.scrollTop || 0
  viewH.value = el.clientHeight || 0
  const fs = typeof getComputedStyle === 'function' ? parseFloat(getComputedStyle(el).fontSize) : 0
  if (fs > 0) rowH.value = Math.round(fs * ROW_EM)
}
const onScroll = rafThrottle(() => {
  scrollTop.value = scroller.value?.scrollTop ?? 0
  if (!viewH.value) measure()
})
const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : undefined
watch(scroller, (el, old) => { if (old) ro?.unobserve(old); if (el) { ro?.observe(el); measure() } })
onMounted(measure)
onBeforeUnmount(() => { ro?.disconnect(); onScroll.cancel() })

const startIdx = computed(() => windowStartIdx(scrollTop.value, rowH.value, OVERSCAN))
const endIdx = computed(() => viewH.value > 0
  ? windowEndIdx(scrollTop.value, viewH.value, rowH.value, OVERSCAN, shown.value.length)
  : Math.min(shown.value.length, FALLBACK_ROWS))
/** 只算 / 只畫看得到的列(價格、走勢都在這裡算一次) */
const windowRows = computed(() => shown.value.slice(startIdx.value, endIdx.value).map((r, i) => {
  const sub = variantOf(r)
  return { r, pos: startIdx.value + i, sub, price: priceOf(r.chaos), trend: trendIn(r) }
}))

async function onStash (r: TrackRow) {
  emit('notice', '')
  const o = await stashSearch(r)
  if (o.pasted) emit('pasted')
  else emit('notice', o.notice)
}
</script>

<style>
.fm-track-age { font-weight: 400; color: var(--ink-3); letter-spacing: 0; }
.fm-track-btn {
  font: inherit;
  font-weight: 700;
  min-width: 1.9em;
  height: 1.7em;
  padding: 0 0.4em;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--edge-1);
  border-radius: var(--radius-m);
  background: var(--surface-2);
  color: var(--ink-2);
  cursor: pointer;
}
.fm-track-btn:hover:not(:disabled) { color: var(--ink-0); }
.fm-track-btn:disabled { opacity: 0.45; cursor: default; }
.fm-track-btn.on { background: var(--gold); border-color: var(--gold); color: var(--surface-0-c); }
.fm-track-sw {
  position: relative;
  flex: none;
  width: 2.3em;
  height: 1.4em;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: var(--edge-2);
  cursor: pointer;
}
.fm-track-sw.on { background: var(--gold); }
.fm-track-sw-knob {
  position: absolute;
  top: 50%;
  left: 0.15em;
  width: 1.1em;
  height: 1.1em;
  border-radius: 50%;
  background: var(--surface-0);
  transform: translateY(-50%);
}
.fm-track-sw.on .fm-track-sw-knob { left: calc(100% - 1.25em); }
.fm-track-sw:focus-visible { outline: 1px solid var(--gold); outline-offset: 1px; }
.fm-track-btn svg { width: 1em; height: 1em; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.fm-track-btn.spin svg { animation: fm-track-spin 1s linear infinite; }
@keyframes fm-track-spin { to { transform: rotate(360deg); } }

.fm-track-bar { display: flex; align-items: center; gap: 0.45em; padding: 0 0.45em 0.35em; font-size: var(--fs-sm); }
.fm-track-select {
  font: inherit;
  margin-left: auto; /* 分類下拉靠右(使用者要求;搜尋中分頁鈕藏起時也靠右) */
  min-width: 0;
  max-width: 9em;
  height: 1.9em;
  padding: 0 0.3em;
  border: 1px solid var(--edge-1);
  border-radius: var(--radius-m);
  background: var(--surface-0);
  color: var(--ink-0);
}
.fm-track-units button { padding: 0 0.45em; display: inline-flex; align-items: center; }
.fm-track-units img { width: 1.3em; height: 1.3em; }

/* 清單自己捲動:最貴 / 搜尋可能很長,選單下面的書籤與工具不被推出畫面 */
.fm-track-rows { max-height: min(26em, 50vh); overflow-y: auto; position: relative; } /* 2026-12-02 使用者要求「物價」頁長一點但不要太長:約 8–9 列、最多半個畫面 */
/* 2026-12-02 虛擬捲動:列絕對定位在撐高的 spacer 裡,只畫看得到的列 */
.fm-track-spacer { position: relative; }
.fm-track-spacer > .fm-track-row { position: absolute; left: 0; right: 0; box-sizing: border-box; } /* 約 5 列(列高 2.7em);2026-11-30 使用者要求由 20em 降低 */
.fm-track-row { display: flex; align-items: center; gap: 0.2em; }
.fm-track-hit { flex: 1; min-width: 0; height: 100%; box-sizing: border-box; display: flex; align-items: center; gap: 0.55em; padding: 0.2em 0.45em; }
/* 列本身不可點(不做 hover 底色);只有名稱是倉庫搜尋連結 */
.fm-track-name {
  font: inherit;
  align-self: flex-start;
  max-width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ink-0);
  text-align: left;
  /* 名稱欄窄(價格 / 漲跌 / 走勢 / 圖釘佔掉大半),單行會只剩前兩三個字 → 最多兩行,還放不下才省略(完整名稱在 title) */
  line-height: 1.2;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
  cursor: pointer;
}
.fm-track-name:hover:not(:disabled) { color: var(--gold); text-decoration: underline; }
.fm-track-name:disabled { cursor: progress; }
.fm-track-hit .fm-ic { width: 2em; height: 2em; color: var(--ink-3); }
.fm-track-hit .fm-ic img { width: 1.7em; height: 1.7em; object-fit: contain; }
.fm-track-spark { flex: none; width: 3.4em; height: 1.5em; }
/* 漲跌 % 在價格右邊:固定寬度、小字、欄內置中(各列走勢圖對齊) */
.fm-track-change { flex: none; width: 4em; text-align: center; font-size: 0.72em; color: var(--ink-2); white-space: nowrap; }
.fm-track-price { flex: none; display: flex; flex-direction: column; align-items: flex-end; gap: 0.05em; }
.fm-track-price .fm-value { display: inline-flex; align-items: center; gap: 0.15em; }
.fm-track-price .fm-value.low { opacity: 0.6; }
.fm-track-price .fm-cur { width: 1.25em; height: 1.25em; }
.fm-track-pin {
  flex: none;
  width: 1.9em;
  height: 1.9em;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: var(--radius-m);
  background: transparent;
  color: var(--ink-3);
  cursor: pointer;
}
.fm-track-pin:hover { color: var(--ink-0); background: var(--surface-hover); }
.fm-track-pin.on { color: var(--gold); }
.fm-track-pin svg { width: 1.1em; height: 1.1em; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.fm-track-pin.on svg path:last-child { fill: currentColor; }
.fm-track-name.one { -webkit-line-clamp: 1; line-clamp: 1; overflow-wrap: normal; white-space: nowrap; display: block; text-overflow: ellipsis; }

/* 2026-12-02 精簡模式(「全部」膠囊):只列釘選,區塊加細框;價格下面一行是 7 天漲跌、走勢一律灰色 */
.fm-track-box { margin: 0.2em 0.6em 0.6em; padding: 0.3em 0.3em 0.2em; border: 1px solid var(--edge-1); border-radius: var(--radius-m); background: var(--surface-0); }
.fm-track-box > .fm-grp { padding-left: 0.3em; padding-right: 0.3em; }
.fm-track-icon {
  flex: none;
  width: 1.9em;
  height: 1.9em;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  border-radius: var(--radius-m);
  background: transparent;
  color: var(--ink-2);
  cursor: pointer;
}
.fm-track-icon:hover:not(:disabled) { color: var(--ink-0); background: var(--surface-hover); }
.fm-track-icon:disabled { opacity: 0.45; cursor: default; }
.fm-track-icon svg { width: 1.05em; height: 1.05em; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.fm-track-icon.spin svg { animation: fm-track-spin 1s linear infinite; }
.fm-track-pins { display: flex; flex-direction: column; overflow-y: auto; } /* 高度 = menuRows × 列高 3em,多的捲動 */
.fm-track-pinrow { flex: none; box-sizing: border-box; display: flex; align-items: center; gap: 0.6em; height: 3em; padding: 0.15em 0.3em; }
.fm-track-pinrow .fm-ic { width: 2em; height: 2em; color: var(--ink-3); }
.fm-track-pinrow .fm-ic img { width: 1.7em; height: 1.7em; object-fit: contain; }
.fm-track-pinrow .fm-sub { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fm-track-spark.mute { width: 3.2em; }
.fm-track-pinrow .fm-track-price { min-width: 5.5em; }
.fm-track-chg { font-size: 0.72em; color: var(--ink-2); white-space: nowrap; }
.fm-track-act {
  font: inherit;
  font-size: var(--fs-sm);
  align-self: flex-start;
  margin: 0 0.3em 0.4em;
  height: 2em;
  padding: 0 0.8em;
  border: 1px solid var(--edge-2);
  border-radius: var(--radius-m);
  background: transparent;
  color: var(--ink-0);
  cursor: pointer;
}
.fm-track-act:hover:not(:disabled) { background: var(--surface-hover); }
.fm-track-act:disabled { opacity: 0.45; cursor: default; }
</style>
