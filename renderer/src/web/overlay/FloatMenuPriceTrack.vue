<!--
  2026-11-30:懸浮選單「物價追蹤」區(使用者要求,畫在 FloatMenu.vue 的 .fm-list 裡,自動辨識之後、正則書籤之前)。
  移植自 cxloi/Exiled-Exchange-2 `feature/stash-search-hyperlink`(e7d07d6)的 `renderer/src/web/price-track/PriceTrackPanel.vue`
  與 `PriceSparkline.vue`(Exiled Exchange 2,MIT);資料邏輯在 price-track.ts,差異見該檔檔頭。介面改成選單樣式:
  - 標題列:資料時間、「更新」(使用者按了才 `queuePricesFetch`;叫出選單本身不上網,同市況列)、開關(`priceTrack.enabled`,
    關閉 = 只留標題列與一句提示,不建清單、搜尋不列物價)。
  - 工具列兩行:① 釘選 / 最貴(上游 tabs;搜尋中隱藏;叫出時有釘選就停在釘選)+ 分類下拉(上游 group chips);② 顯示單位(上游 DISPLAY_UNITS)。
  - 搜尋用選單上方的搜尋框(不另開一個);「物價」膠囊 = 只看這一區。開始搜尋時分類自動跳回全部分類。
  - 每列:列本身不可點;名稱是連結,點了 = 倉庫搜尋這個物品(上游 stash-search;走正則書籤同一條 `regex-paste`),尾端圖釘 = 釘選 / 取消。
  - 走勢與漲跌 % 換成這一列實際顯示的單位計價(price-track.ts `trackTrendIn`,與市況列同一套反算)。
  - 每列順序:圖示、名稱、價格、7 天漲跌 %(小字、欄內置中)、走勢圖、圖釘(使用者要求價格在走勢圖前面、漲跌在價格右邊)。上游的釘選合計 / 數量(showSum / showCount)使用者要求刪除。
  釘選與設定存 `config.priceTrack`(兩代各一份,poe.ninja 鍵);分類是模組狀態(float-menu-state.ts),分頁每次叫出重算。
-->
<template>
  <section v-if="visible" class="fm-group" data-group="price">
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

      <div class="fm-track-rows" data-menu="track-rows">
        <div v-for="r in shown" :key="r.key" class="fm-track-row" data-menu="track-row" :data-key="r.key">
          <div class="fm-track-hit">
            <span class="fm-ic"><img v-if="r.icon" :src="r.icon" alt="" loading="lazy" @error="($event.target as HTMLImageElement).style.visibility = 'hidden'"><template v-else>?</template></span>
            <span class="fm-main">
              <button type="button" class="fm-track-name" :disabled="running" :title="r.name"
                data-menu="track-name" data-action="track-stash-search" @click="stashSearch(r)">{{ r.name }}</button>
              <span v-if="variantOf(r)" class="fm-sub">{{ variantOf(r) }}</span>
            </span>
            <span class="fm-track-price">
              <span v-if="priceOf(r.chaos)" class="fm-value num" :class="{ low: r.lowConfidence }"
                data-menu="track-price">{{ priceOf(r.chaos)!.text }}<img class="fm-cur" :src="priceOf(r.chaos)!.icon" alt=""></span>
              <span v-else class="fm-sub" data-menu="track-price">{{ t('ppz.track.no_price') }}</span>
            </span>
            <span class="fm-track-change fm-delta num" :data-tone="trendOfRow(r).tone" data-menu="track-change">{{ trendOfRow(r).change != null ? changeText(trendOfRow(r).change!) : '' }}</span>
            <span class="fm-track-spark" data-menu="track-spark">
              <price-sparkline v-if="trendOfRow(r).points.length" :points="trendOfRow(r).points" :draw-min="trendOfRow(r).drawMin" :draw-max="trendOfRow(r).drawMax" :tone="trendOfRow(r).tone" />
            </span>
          </div>
          <button type="button" class="fm-track-pin" :class="{ on: pinned.has(r.key) }" :aria-pressed="pinned.has(r.key) ? 'true' : 'false'"
            :aria-label="t(pinned.has(r.key) ? 'ppz.track.unpin' : 'ppz.track.pin')"
            data-action="track-pin" @click="togglePinned(entries, r.key)">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 17v5" /><path d="M9 3h6l-1 6 4 4H6l4-4z" /></svg>
          </button>
        </div>
        <p v-if="!shown.length" class="fm-empty" data-menu="track-empty">{{ emptyText }}</p>
        <p v-else-if="more > 0" class="fm-hint" data-menu="track-more">{{ t('ppz.track.more', { n: more }) }}</p>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { NinjaGame, NinjaSnapshot } from '@exile-appraiser/core/ninja'
import { CLIENT_STRINGS, ITEM_BY_REF } from '@/assets/data'
import { itemByRef as poe2ItemByRef } from '@poe2-entry'
import { AppConfig } from '@/web/Config'
import { Host } from '@/web/background/IPC'
import { usePoeninja } from '@/web/background/Prices'
import { dataLanguage, loadedGame } from '@/web/games/active'
import { currencyIcon, type CurrencyIconKey } from '@/web/price-panel/currency-icon'
import { fmtAmount } from '@/web/price-panel/price-hero'
import { quickRunning } from '@/web/regex/quick'
import { quickNoticeKey, type QuickOutcome } from '@/web/regex/quick-geom'
import PriceSparkline from '@/web/ui/PriceSparkline.vue'
import { floatMenuTrackGroup as trackGroup } from './float-menu-state'
import {
  searchTrackRows, togglePinned, topTrackRows, trackAmount, trackGroupsOf, trackRowOf, trackRowsOf, trackTrendIn, unitFor,
  TRACK_UNITS, type TrackCurrency, type TrackLookup, type TrackRow, type TrackTrend, type TrackUnit
} from './price-track'

const props = defineProps<{
  /** 選單搜尋框的字 */
  query: string
  /** 「物價」膠囊:搜尋沒有結果也畫出這一區(顯示沒有符合) */
  only: boolean
}>()
const emit = defineEmits<{
  /** 搜尋中符合的筆數(沒在搜尋 = -1);選單用來決定「沒有符合」 */
  (e: 'matches', n: number): void
  (e: 'pasted'): void
  (e: 'notice', text: string): void
}>()

const { t, te } = useI18n()
const config = AppConfig()
const ninja = usePoeninja()
const running = quickRunning

const SEARCH_MAX = 30
const UNIT_ICON: Record<Exclude<TrackUnit, 'auto'>, CurrencyIconKey> = { chaos: 'chaos', div: 'divine', exalted: 'exa' }
const AUTO_ICON: Record<string, CurrencyIconKey> = { chaos: 'chaos', div: 'divine', exalted: 'exa' }

const game = computed<NinjaGame>(() => config.game)
const track = computed(() => config.priceTrack)
/** 2026-11-30 標題列開關:關閉 = 只留標題列(不建清單、不參與搜尋) */
const enabled = computed(() => config.priceTrack.enabled)
function toggleEnabled () {
  config.priceTrack.enabled = !config.priceTrack.enabled
  console.log(`[menu] 物價追蹤 → ${config.priceTrack.enabled ? '開' : '關'}`)
}
const entries = computed(() => config.priceTrack[game.value])
const pinned = computed(() => new Set(entries.value.map(e => e.key)))
const units = computed(() => TRACK_UNITS[game.value])
const unit = computed(() => unitFor(game.value, track.value.unit))

/** 與 findPriceByQuery 同條件:快照必須是目前目標(遊戲 + 聯盟) */
const snap = computed(() => {
  const s = ninja.snapshot.value as NinjaSnapshot | null
  const tg = ninja.target.value
  return s && tg && s.game === tg.game && s.league === tg.league ? s : null
})
const loading = computed(() => ninja.isLoading.value)

/** 名稱 / 圖示:目前載入的那一代資料集(換遊戲時資料載完才切 loadedGame) */
const lookup = computed<TrackLookup>(() => loadedGame.value === 'poe2'
  ? poe2ItemByRef
  : (ns, name) => {
      const b = ITEM_BY_REF(ns as 'ITEM', name)?.[0]
      return b ? { name: b.name, icon: b.icon } : undefined
    })
const tag = computed(() => `${loadedGame.value}|${dataLanguage.value ?? config.language}`)
/** PoE1 穢生傳奇的客戶端語言前綴:取自目前資料集 client_strings `FOULBORN_NAME`(`/^穢生 (.*)$/`) */
const foulborn = computed(() => {
  void tag.value
  const src = loadedGame.value === 'poe1' ? (CLIENT_STRINGS as { FOULBORN_NAME?: RegExp } | undefined)?.FOULBORN_NAME?.source : undefined
  return (src && /^\^(.+)\(\.\*\)\$$/.exec(src)?.[1]) || 'Foulborn '
})
/** 全部有價格的列:只在「最貴」/ 搜尋 / 分類清單用到時才建(computed 惰性求值;模組層級快取) */
const allRows = computed(() => trackRowsOf(snap.value, lookup.value, tag.value, foulborn.value))
const groups = computed(() => trackGroupsOf(game.value, allRows.value))
const groupValue = computed(() => trackGroup.value === 'all' || groups.value.includes(trackGroup.value) ? trackGroup.value : 'all')

const searching = computed(() => props.query.trim() !== '')
/** 開始搜尋時分類跳回全部分類(使用者要求;搜尋中仍可再選分類縮小) */
watch(searching, (on, was) => { if (on && !was) trackGroup.value = 'all' }, { immediate: true })
/** 每次叫出選單:有釘選 → 釘選、沒有 → 最貴(不跨開啟記住;開著時在最貴頁釘了東西也不跳頁) */
const trackTab = shallowRef<'pinned' | 'top'>(entries.value.length ? 'pinned' : 'top')
const tab = computed(() => trackTab.value)

const pinnedRows = computed<TrackRow[]>(() => {
  void tag.value
  const prices = snap.value?.prices
  return entries.value.map(e => trackRowOf(prices, e.key, lookup.value, foulborn.value)).filter((r): r is TrackRow => r != null)
})
const hits = computed(() => searching.value && enabled.value ? searchTrackRows(allRows.value, groupValue.value, props.query, Infinity) : [])
const shown = computed<TrackRow[]>(() => {
  if (searching.value) return hits.value.slice(0, SEARCH_MAX)
  if (tab.value === 'pinned') return pinnedRows.value
  return topTrackRows(allRows.value, groupValue.value, track.value.limit)
})
const more = computed(() => searching.value ? hits.value.length - SEARCH_MAX : 0)
const visible = computed(() => !searching.value || props.only || hits.value.length > 0)
// 關閉時搜尋不列物價(hits 為空 → 搜尋中這一區不畫,「物價」膠囊才畫標題列 + 已關閉提示)
watch(() => searching.value ? hits.value.length : -1, n => { emit('matches', n) }, { immediate: true })

const emptyText = computed(() => {
  if (searching.value) return t('ppz.track.no_match', { q: props.query.trim() })
  if (tab.value === 'pinned') return t('ppz.track.empty_pinned')
  return snap.value ? t('ppz.track.empty_top') : t('ppz.track.none')
})

const ageText = computed(() => {
  const at = ninja.lastFetchedAt.value
  if (!at) return ''
  const min = Math.floor((Date.now() - at) / 60_000)
  if (min < 1) return t('ppz.track.updated_now')
  if (min < 120) return t('ppz.track.updated_min', { n: min })
  return t('ppz.track.updated_hour', { n: Math.floor(min / 60) })
})

function setTab (v: 'pinned' | 'top') { trackTab.value = v }
function setGroup (v: string) { trackGroup.value = v }
function groupLabel (g: string): string {
  const k = `ppz.track.cat.${g}`
  return te(k) ? t(k) : g
}
function variantOf (r: TrackRow): string {
  const i = r.info
  const parts: string[] = []
  if (i.gem) {
    parts.push(t('ppz.track.gem_variant', { level: i.gem.level, quality: i.gem.quality }))
    if (i.gem.corrupted) parts.push(t('ppz.track.corrupted'))
  }
  if (r.baseName) parts.push(r.baseName)
  if (i.links6) parts.push('6L')
  if (i.tier) parts.push(`T${i.tier}`)
  return parts.join(' · ')
}
/** 同市況列(FloatMenu.vue `changeText`):一律一位小數 */
function changeText (n: number): string {
  return `${n > 0 ? '+' : ''}${n.toFixed(1)}%`
}
function priceOf (chaos: number): { text: string, icon: string, cur: TrackCurrency } | null {
  if (!(chaos > 0)) return null
  const u = unit.value
  if (u !== 'auto') {
    const a = trackAmount(chaos, u, { divineRate: ninja.xchgRate.value, exaltedRate: ninja.exaltedRate.value })
    if (a != null) return { text: fmtAmount(a, u), icon: currencyIcon(game.value, UNIT_ICON[u]), cur: u }
  }
  const v = ninja.autoCurrency(chaos)
  return { text: fmtAmount(v.min, v.currency), icon: currencyIcon(game.value, AUTO_ICON[v.currency] ?? 'chaos'), cur: v.currency }
}
/** 走勢跟著這一列實際顯示的單位換算(price-track.ts `trackTrendIn`;沒有價格 = poe.ninja 計價基準);畫面上的列各算一次 */
const trends = computed(() => {
  const prices = snap.value?.prices
  const base: TrackCurrency = game.value === 'poe2' ? 'div' : 'chaos'
  return new Map(shown.value.map(r => [r.key, trackTrendIn(game.value, prices, r.key, priceOf(r.chaos)?.cur ?? base)]))
})
function trendOfRow (r: TrackRow): TrackTrend {
  return trends.value.get(r.key) ?? trackTrendIn(game.value, undefined, r.key, 'chaos')
}

function refresh () {
  console.log('[menu] 物價追蹤:手動更新 poe.ninja 價格')
  ninja.queuePricesFetch()
}

/** 上游 stashSearch:名稱(客戶端語言)貼進倉庫搜尋;同正則書籤一樣一次一個、不能貼就只複製 */
async function stashSearch (r: TrackRow) {
  if (running.value) return
  running.value = true
  emit('notice', '')
  let o: QuickOutcome
  try {
    const res = Host.canRegexPaste ? await Host.regexPaste({ text: r.name, name: `物價追蹤 ${r.key}`, source: 'menu' }) : null
    if (res) {
      o = res.pasted ? { pasted: true, copied: true } : { pasted: false, copied: res.copied, reason: res.reason }
    } else {
      let copied = false
      try { await navigator.clipboard.writeText(r.name); copied = true } catch (e) { console.warn('[menu] 物價追蹤複製失敗', e) }
      o = { pasted: false, copied, reason: copied ? 'preview' : 'copy-failed' }
    }
  } catch (e) {
    console.error('[menu] 物價追蹤倉庫搜尋失敗', e)
    o = { pasted: false, copied: false, reason: 'copy-failed' }
  } finally {
    running.value = false
  }
  if (o.pasted) { emit('pasted'); return }
  const key = quickNoticeKey(o)
  emit('notice', key ? t(key) : '')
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
.fm-track-rows { max-height: 14em; overflow-y: auto; display: flex; flex-direction: column; } /* 約 5 列(列高 2.7em);2026-11-30 使用者要求由 20em 降低 */
.fm-track-row { display: flex; align-items: center; gap: 0.2em; }
.fm-track-hit { flex: 1; min-width: 0; min-height: 2.7em; display: flex; align-items: center; gap: 0.55em; padding: 0.2em 0.45em; }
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
</style>
