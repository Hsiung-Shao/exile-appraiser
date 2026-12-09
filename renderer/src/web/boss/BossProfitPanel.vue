<!--
  王戰收益(2026-12-09,移植 PobTools `boss_profit_ui.cpp`,版面照原作):設定 › 工具 › 王戰收益(只 PoE1)。
  - 頁籤「收益 / 說明」;工具列:聯盟(唯讀,沿用查價選的聯盟)· 價格狀態 · 神聖石匯率 · 重新整理價格;
    篩選 全部 / 普通 / Uber、不限 / 有 / 無門票、搜尋(中英文王名)。
  - 左:王清單(7 欄可排序,Shift + 點加次要排序;每小時 / 缺價欄沒有任何資料時隱藏),排序存 boss_profit_ui.json。
  - 右:選中的王:一場利潤大字、收益 / 門票 / ROI / 每小時,擊殺耗時、重置此王修改,掉落 / 門票分頁(掉率、單價可改,
    改過的換色、填 0 恢復預設;期望值下方是佔總額比例的細條,最大的一項用強調色)。
  - 底部一行提示。計算與排序在 @exile-appraiser/core/boss。
  與 PobTools 的差異:聯盟不另外選(同拆粉排行,沿用全域聯盟);設定檔在 userData 而不是 exe 旁。
-->
<template>
  <div class="boss-panel" data-panel="boss">
    <header class="boss-head">
      <div class="tabs boss-pages" role="tablist">
        <button class="tab" :class="{ on: page === 0 }" role="tab" :aria-selected="page === 0" data-boss-page="profit" @click="page = 0">{{ t('ppz.boss.page_profit') }}</button>
        <button class="tab" :class="{ on: page === 1 }" role="tab" :aria-selected="page === 1" data-boss-page="help" @click="page = 1">{{ t('ppz.boss.page_help') }}</button>
      </div>
    </header>

    <div v-if="game !== 'poe1'" class="strip warn" data-strip="boss-poe2">{{ t('ppz.boss.poe1_only') }}</div>
    <div v-else-if="realm === 'tw'" class="strip warn" data-strip="boss-tw">
      <span class="grow">{{ t('ppz.boss.tw_hint') }}</span>
      <button class="btn sm" @click="switchIntl">{{ t('ppz.switch_to_intl') }}</button>
    </div>
    <div v-else-if="!canPrice" class="strip" data-strip="boss-no-league">{{ t('ppz.boss.no_league') }}</div>
    <div v-if="saveError" class="strip bad" data-strip="boss-save-error">{{ t('ppz.boss.save_failed', { error: saveError }) }}</div>

    <!-- 說明頁 -->
    <div v-if="page === 1" class="boss-help" data-boss="help">
      <section v-for="sec in helpSections" :key="sec.key" class="card boss-help-card">
        <h3>{{ t(`ppz.boss.${sec.key}`) }}</h3>
        <p v-if="sec.para">{{ t(`ppz.boss.${sec.key}_1`) }}</p>
        <ul v-else>
          <li v-for="n in sec.n" :key="n">{{ t(`ppz.boss.${sec.key}_${n}`) }}</li>
        </ul>
        <p v-if="sec.key === 'h_limit' && db" class="dim">{{ t('ppz.boss.h_source', { source: db.source }) }}</p>
      </section>
    </div>

    <template v-else>
      <div class="boss-toolbar" data-boss="toolbar">
        <span class="dim">{{ t('ppz.boss.league') }}</span>
        <span class="boss-league" data-boss="league">{{ league || '—' }}</span>
        <span class="boss-pill" :class="status.tone" data-boss="status" :title="ninjaError || ''">{{ t(status.key) }}</span>
        <span v-if="rate" class="dim num" data-boss="rate">{{ t('ppz.boss.rate_value', { n: Math.round(rate) }) }}</span>
        <button class="btn sm" data-action="boss-refresh" :disabled="ninjaLoading || !canPrice" @click="refresh">⟳ {{ t('ppz.boss.refresh') }}</button>
      </div>
      <div class="boss-toolbar" data-boss="filters">
        <span class="seg" data-boss="kind">
          <button v-for="(k, i) in kindKeys" :key="k" :class="{ on: kindFilter === i }" @click="kindFilter = i">{{ t(`ppz.boss.${k}`) }}</button>
        </span>
        <span class="seg" data-boss="ticket">
          <button v-for="(k, i) in ticketKeys" :key="k" :class="{ on: ticketFilter === i }" @click="ticketFilter = i">{{ t(`ppz.boss.${k}`) }}</button>
        </span>
        <input v-model="search" class="input sm boss-search" type="search" :placeholder="t('ppz.boss.search_ph')" data-boss="search">
      </div>

      <div v-if="phase === 'loading' || phase === 'idle'" class="boss-state pulse">{{ t('ppz.boss.loading') }}</div>
      <div v-else-if="phase === 'error'" class="card bad boss-state">
        <span>{{ t('ppz.boss.load_failed', { error: loadError }) }}</span>
        <button class="btn sm" @click="load(true)">{{ t('Retry') }}</button>
      </div>
      <div v-else class="boss-main">
        <!-- 王清單 -->
        <div class="boss-list" data-boss="list">
          <table class="boss-table">
            <thead>
              <tr>
                <th v-for="c in listCols" :key="c.col" :class="{ num: c.col > 0, sorted: sortDir(c.col) !== 0 }" :title="t('ppz.boss.sort_tip')"
                  :data-col="c.col" @click="clickSort(c.col, $event)">
                  {{ t(`ppz.boss.${c.key}`) }}<span v-if="sortDir(c.col)" class="arrow">{{ sortDir(c.col) > 0 ? '▲' : '▼' }}<sup v-if="sortRank(c.col) > 0">{{ sortRank(c.col) + 1 }}</sup></span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in shownRows" :key="row.idx" :class="{ on: row.idx === selected }" :data-boss-row="row.vid" @click="selected = row.idx">
                <td class="name">{{ bossLabel(row) }}<span v-if="row.kind" class="dim kind">{{ kindLabel(row) }}</span></td>
                <td class="num" :class="profitTone(row.r)">{{ money(row.r.profit, true) }}</td>
                <td class="num" :class="row.r.hasRoi ? 'dim' : 'faint'">{{ row.r.hasRoi ? pct(row.r.roiPct) : '—' }}</td>
                <td class="num dim">{{ money(row.r.revenue) }}</td>
                <td class="num" :class="ticketTone(row.r)">{{ ticketText(row.r) }}</td>
                <td v-if="anyHour" class="num" :class="row.r.hasPerHour && !row.r.ticketIncomplete ? '' : 'faint'">{{ row.r.hasPerHour ? money(row.r.profitPerHour, true) : '—' }}</td>
                <td v-if="anyMissing" class="num" :class="row.r.ticketIncomplete ? 'warn' : 'faint'"
                  :title="missingCount(row.r) ? t(row.r.ticketIncomplete ? 'ppz.boss.missing_ticket_tip' : 'ppz.boss.missing_drop_tip') : undefined">
                  {{ missingCount(row.r) || '' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- 詳細 -->
        <div class="boss-detail" data-boss="detail">
          <p v-if="!sel" class="dim boss-state">{{ t('ppz.boss.pick_hint') }}</p>
          <template v-else>
            <h2 class="boss-h">{{ bossLabel(sel) }}</h2>
            <p v-if="subTitle" class="dim boss-sub">{{ subTitle }}</p>
            <div class="overline">{{ t(!sel.r.hasTicket ? 'ppz.boss.big_revenue' : sel.r.ticketIncomplete ? 'ppz.boss.big_profit_partial' : 'ppz.boss.big_profit') }}</div>
            <div class="boss-big num" :class="profitTone(sel.r)" data-boss="profit">{{ money(sel.r.profit, true) }}</div>
            <div class="boss-stats">
              <div><div class="overline">{{ t('ppz.boss.col_revenue') }}</div><div class="num">{{ money(sel.r.revenue) }}</div></div>
              <div><div class="overline">{{ t('ppz.boss.col_ticket') }}</div><div class="num" :class="ticketTone(sel.r, true)">{{ ticketText(sel.r) }}</div></div>
              <div><div class="overline">ROI</div><div class="num" :class="sel.r.hasRoi ? '' : 'faint'">{{ sel.r.hasRoi ? pct(sel.r.roiPct) : '—' }}</div></div>
              <div><div class="overline">{{ t('ppz.boss.col_hour') }}</div><div class="num" :class="sel.r.hasPerHour && !sel.r.ticketIncomplete ? '' : 'faint'">{{ sel.r.hasPerHour ? money(sel.r.profitPerHour, true) : '—' }}</div></div>
            </div>
            <div class="boss-kill">
              <span class="dim">{{ t('ppz.boss.kill_time') }}</span>
              <input class="input sm num boss-n" type="number" min="0" step="0.5" :value="killMinutes" data-boss="kill" @change="setKill(($event.target as HTMLInputElement).value)">
              <span class="dim">{{ t('ppz.boss.minutes') }}</span>
              <button class="btn ghost sm" data-action="boss-reset" @click="resetSel">↺ {{ t('ppz.boss.reset') }}</button>
            </div>
            <div class="tabs boss-dtabs" role="tablist">
              <button class="tab" :class="{ on: detailPage === 0 }" data-boss-tab="drops" @click="detailPage = 0">{{ t('ppz.boss.tab_drops', { n: sel.r.drops.length }) }}</button>
              <button class="tab" :class="{ on: detailPage === 1 }" data-boss-tab="tickets" @click="detailPage = 1">{{ t('ppz.boss.tab_tickets', { n: sel.r.tickets.length }) }}</button>
            </div>
            <p v-if="!lines.length" class="dim boss-state">{{ t(detailPage === 0 ? 'ppz.boss.no_drops' : 'ppz.boss.no_tickets') }}</p>
            <div v-else class="boss-lines">
              <table class="boss-table">
                <thead>
                  <tr>
                    <th>{{ t('ppz.boss.col_item') }}</th>
                    <th class="num w-rate">{{ t(detailPage === 0 ? 'ppz.boss.col_rate' : 'ppz.boss.col_qty') }}</th>
                    <th class="num w-unit">{{ t('ppz.boss.col_unit') }}</th>
                    <th class="num w-ev">{{ t(detailPage === 0 ? 'ppz.boss.col_ev' : 'ppz.boss.col_subtotal') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(l, i) in lines" :key="l.en" :data-boss-line="l.en">
                    <td class="name" :title="lineTip(l, i)">{{ itemName(l.en) }}</td>
                    <td class="num">
                      <input v-if="detailPage === 0" class="input sm num boss-n" :class="{ manual: l.rateManual }" type="number" min="0" max="100" step="0.01"
                        :value="l.ratePct > 0 ? l.ratePct.toFixed(2) : ''" :placeholder="t('ppz.boss.unknown')" :title="rateTip(l, i)"
                        data-boss="rate" @change="setRate(l, ($event.target as HTMLInputElement).value)">
                      <template v-else>{{ l.qty }}</template>
                    </td>
                    <td class="num">
                      <input class="input sm num boss-n" :class="{ manual: l.src === 'manual' }" type="number" min="0" step="0.1"
                        :value="l.src === 'none' ? '' : l.unit.toFixed(1)" placeholder="—" :title="l.src === 'manual' ? t('ppz.boss.price_manual_tip') : undefined"
                        data-boss="unit" @change="setPrice(l, ($event.target as HTMLInputElement).value)">
                    </td>
                    <td class="num ev">
                      <template v-if="detailPage === 0 && l.ratePct <= 0"><span class="dim">—</span></template>
                      <template v-else-if="l.src === 'none'"><span class="warn" :title="t('ppz.boss.no_price_tip')">{{ t('ppz.boss.no_price') }}</span></template>
                      <template v-else>
                        <span>{{ money(l.value) }}</span>
                        <span v-if="lineTotal > 0 && l.value > 0" class="share" :class="{ top: l.value === lineTop }"
                          :style="{ width: `max(2px, ${(l.value / lineTotal * 100).toFixed(2)}%)` }" />
                      </template>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
        </div>
      </div>
      <footer class="boss-foot dim">{{ t('ppz.boss.footer') }}</footer>
    </template>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { bossItemDisplayName, formatBossMoney, type BossLine, type BossResult } from '@exile-appraiser/core/boss'
import { AppConfig } from '@/web/Config'
import { usePoeninja } from '@/web/background/Prices'
import { useLeagues } from '@/web/background/Leagues'
import { BOSS_MAX_MINUTES, BOSS_MAX_PRICE, useBossStore, type BossRow } from './store'

const LIST_COLS = [
  { col: 0, key: 'col_boss' }, { col: 1, key: 'col_profit' }, { col: 2, key: 'col_roi' }, { col: 3, key: 'col_revenue' },
  { col: 4, key: 'col_ticket' }, { col: 5, key: 'col_hour' }, { col: 6, key: 'col_missing' }
]

export default defineComponent({
  setup () {
    const { t } = useI18n()
    const store = useBossStore()
    const ninja = usePoeninja()
    const leagues = useLeagues()
    const config = AppConfig()

    onMounted(() => {
      void store.load()
      ninja.queuePricesFetch()
    })

    const zhUi = computed(() => config.uiLanguage !== 'en')
    const canPrice = computed(() => config.game === 'poe1' && config.realm === 'intl' && Boolean(leagues.selected.value?.isPopular))
    const rate = computed(() => ninja.xchgRate.value)
    const money = (c: number, plus = false) => formatBossMoney(c, rate.value, plus)
    const pct = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(0)}%`

    const bossLabel = (r: BossRow) => zhUi.value ? (r.boss.zh || r.boss.en) : r.boss.en
    const kindLabel = (r: BossRow) => r.kind ? t(`ppz.boss.kind_${r.kind}`) : ''
    const rowName = (r: BossRow) => r.kind ? `${bossLabel(r)} · ${kindLabel(r)}` : bossLabel(r)
    const itemName = (en: string) => zhUi.value ? bossItemDisplayName(en, store.zhNames.value) : en

    const shownRows = computed(() => {
      const q = store.search.value.trim()
      const ql = q.toLowerCase()
      const list = store.rows.value.filter(r => {
        if (store.kindFilter.value === 1 && r.variant.uber) return false
        if (store.kindFilter.value === 2 && !r.variant.uber) return false
        if (store.ticketFilter.value === 1 && !r.variant.tickets.length) return false
        if (store.ticketFilter.value === 2 && r.variant.tickets.length) return false
        if (q && !`${r.boss.en} ${r.variant.name}`.toLowerCase().includes(ql) && !`${r.boss.zh} ${rowName(r)}`.includes(q)) return false
        return true
      })
      return store.sortRows(list, rowName)
    })
    // 欄位看全部列(不是篩選後的):搜尋時欄位不會忽隱忽現(同 PobTools)
    const anyHour = computed(() => store.rows.value.some(r => r.r.hasPerHour))
    const anyMissing = computed(() => store.rows.value.some(r => r.r.unpricedDrops > 0 || r.r.ticketIncomplete))
    const listCols = computed(() => LIST_COLS.filter(c => (c.col !== 5 || anyHour.value) && (c.col !== 6 || anyMissing.value)))

    const sortDir = (col: number) => {
      const e = store.ov.sort.find(c => Math.abs(c) - 1 === col)
      return e ? Math.sign(e) : 0
    }
    const sortRank = (col: number) => store.ov.sort.findIndex(c => Math.abs(c) - 1 === col)
    /** 點欄位:同欄再點換方向;Shift = 加次要排序(數字欄預設由大到小、王名由小到大,同 ImGui PreferSortDescending) */
    function clickSort (col: number, e: MouseEvent) {
      const first = (col === 0 ? 1 : -1) * (col + 1)
      const i = sortRank(col)
      let next: number[]
      if (e.shiftKey) {
        next = [...store.ov.sort]
        if (i >= 0) next[i] = -next[i]
        else next.push(first)
      } else {
        next = i === 0 && store.ov.sort.length === 1 ? [-store.ov.sort[0]] : [i >= 0 ? -store.ov.sort[i] : first]
      }
      store.ov.sort = next
      store.saveSoon()
    }

    const sel = computed(() => store.rows.value[store.selected.value] ?? null)
    const subTitle = computed(() => {
      const r = sel.value
      if (!r) return ''
      const en = zhUi.value && r.boss.zh ? r.boss.en : ''
      return [en, kindLabel(r)].filter(Boolean).join(' · ')
    })
    const lines = computed<BossLine[]>(() => sel.value ? (store.detailPage.value === 0 ? sel.value.r.drops : sel.value.r.tickets) : [])
    const lineTop = computed(() => Math.max(0, ...lines.value.map(l => l.value)))
    const lineTotal = computed(() => sel.value ? (store.detailPage.value === 0 ? sel.value.r.revenue : sel.value.r.ticketCost) : 0)
    const killMinutes = computed(() => {
      const s = sel.value ? store.ov.killSeconds[sel.value.vid] : undefined
      return s ? (s / 60).toFixed(1) : ''
    })

    function setKill (v: string) {
      const r = sel.value
      if (!r) return
      const m = Number(v)
      if (Number.isFinite(m) && m > 0 && m <= BOSS_MAX_MINUTES) store.ov.killSeconds[r.vid] = Math.round(m * 60)
      else delete store.ov.killSeconds[r.vid]
      store.saveSoon()
    }
    function setRate (l: BossLine, v: string) {
      const r = sel.value
      if (!r) return
      const n = v.trim() === '' ? 0 : Number(v)
      // 數字沒變(清空又打回原值)不算手動
      if (!l.rateManual && n === l.ratePct) return
      const key = `${r.vid}|${l.en}`
      if (Number.isFinite(n) && n > 0 && n <= 100) store.ov.rate[key] = n
      else delete store.ov.rate[key]
      store.saveSoon()
    }
    function setPrice (l: BossLine, v: string) {
      const n = v.trim() === '' ? 0 : Number(v)
      if (l.src !== 'manual' && n === l.unit) return
      if (Number.isFinite(n) && n > 0 && n <= BOSS_MAX_PRICE) store.ov.price[l.priceKey] = n
      else delete store.ov.price[l.priceKey]
      store.saveSoon()
    }
    function lineTip (l: BossLine, i: number) {
      if (store.detailPage.value !== 0) return l.en
      const note = sel.value?.variant.drops[i]?.note
      return note ? `${l.en}\n${note}` : l.en
    }
    function rateTip (l: BossLine, i: number) {
      if (l.rateManual) return t('ppz.boss.rate_manual_tip')
      if (l.ratePct <= 0) return t('ppz.boss.rate_unknown_tip')
      const text = sel.value?.variant.drops[i]?.rateText
      return text ? t('ppz.boss.rate_approx_tip', { text }) : undefined
    }

    const status = computed(() => {
      const err = ninja.lastError.value
      if (ninja.isLoading.value) return { key: 'ppz.boss.st_loading', tone: 'run' }
      if (err && !ninja.snapshot.value) return { key: 'ppz.boss.st_failed', tone: 'bad' }
      if (err) return { key: 'ppz.boss.st_stale', tone: 'warn' }
      if (ninja.snapshot.value) return { key: 'ppz.boss.st_ok', tone: 'ok' }
      return { key: 'ppz.boss.st_stale', tone: 'warn' }
    })

    return {
      t,
      db: store.db,
      phase: store.phase,
      loadError: store.loadError,
      saveError: store.saveError,
      load: store.load,
      page: store.page,
      kindFilter: store.kindFilter,
      ticketFilter: store.ticketFilter,
      search: store.search,
      selected: store.selected,
      detailPage: store.detailPage,
      kindKeys: ['kind_all', 'kind_normal', 'kind_uber'],
      ticketKeys: ['ticket_any', 'ticket_yes', 'ticket_no'],
      helpSections: [
        { key: 'h_what', para: true, n: 1 }, { key: 'h_use', n: 7 }, { key: 'h_math', n: 5 }, { key: 'h_skip', n: 4 }, { key: 'h_limit', n: 3 }
      ],
      game: computed(() => config.game),
      realm: computed(() => config.realm),
      league: computed(() => leagues.selected.value?.id ?? ''),
      canPrice,
      rate,
      status,
      ninjaLoading: ninja.isLoading,
      ninjaError: ninja.lastError,
      shownRows,
      listCols,
      anyHour,
      anyMissing,
      sortDir,
      sortRank,
      clickSort,
      sel,
      subTitle,
      lines,
      lineTop,
      lineTotal,
      killMinutes,
      money,
      pct,
      bossLabel,
      kindLabel,
      itemName,
      lineTip,
      rateTip,
      setKill,
      setRate,
      setPrice,
      profitTone: (r: BossResult) => r.ticketIncomplete || r.profit === 0 ? 'dim' : r.profit > 0 ? 'good' : 'bad',
      ticketTone: (r: BossResult, strong = false) => !r.hasTicket ? 'faint' : r.ticketIncomplete ? 'warn' : strong ? '' : 'dim',
      ticketText: (r: BossResult) => !r.hasTicket ? '—' : r.ticketIncomplete ? (r.ticketCost > 0 ? t('ppz.boss.at_least', { v: money(r.ticketCost) }) : t('ppz.boss.no_price')) : money(r.ticketCost),
      missingCount: (r: BossResult) => r.unpricedDrops + (r.ticketIncomplete ? 1 : 0),
      resetSel () { if (sel.value) store.resetVariant(sel.value) },
      refresh () { void ninja.load(true) },
      switchIntl () { config.realm = 'intl' }
    }
  }
})
</script>

<style>
.boss-panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
  gap: 0.5em;
  padding: 0.6em;
  background: var(--surface-0);
}
.boss-panel .grow { flex: 1; }
.boss-panel .dim { color: var(--ink-2); }
.boss-panel .faint { color: var(--ink-3); }
.boss-panel .good { color: var(--ok); }
.boss-panel .bad { color: var(--bad); }
.boss-panel .warn { color: var(--warn); }
.boss-panel .num { font-variant-numeric: tabular-nums; }
.boss-panel .boss-head { flex-shrink: 0; }
.boss-panel .boss-toolbar {
  flex-shrink: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5em 0.75em;
}
.boss-panel .boss-league { color: var(--ink-0); }
.boss-panel .boss-search { flex: 1; min-width: 10em; }
.boss-panel .boss-pill {
  padding: 0.1em 0.6em;
  border-radius: 999px;
  font-size: var(--fs-xs);
  border: 1px solid currentColor;
}
.boss-panel .boss-pill.ok { color: var(--ok); }
.boss-panel .boss-pill.run { color: var(--accent); }
.boss-panel .boss-pill.warn { color: var(--warn); }
.boss-panel .boss-pill.bad { color: var(--bad); }
.boss-panel .boss-state { padding: 1em; }
.boss-panel .boss-main {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
  gap: 0.75em;
}
.boss-panel .boss-list, .boss-panel .boss-lines {
  min-height: 0;
  overflow: auto;
  border: 1px solid var(--edge-0);
  border-radius: var(--radius-m);
}
.boss-panel .boss-table { width: 100%; border-collapse: collapse; }
.boss-panel .boss-table th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--surface-2);
  color: var(--ink-2);
  font-weight: normal;
  font-size: var(--fs-sm);
  text-align: left;
  padding: 0.35em 0.5em;
  white-space: nowrap;
  cursor: default;
  user-select: none;
}
.boss-panel .boss-list th { cursor: pointer; }
.boss-panel .boss-table th.sorted { color: var(--ink-0); }
.boss-panel .boss-table th .arrow { margin-left: 0.25em; font-size: 0.8em; }
.boss-panel .boss-table td {
  padding: 0.3em 0.5em;
  border-top: 1px solid var(--edge-0);
  white-space: nowrap;
}
.boss-panel .boss-table .num { text-align: right; }
.boss-panel .boss-list tbody tr { cursor: pointer; }
.boss-panel .boss-list tbody tr:hover { background: var(--surface-1); }
.boss-panel .boss-list tbody tr.on { background: var(--accent-soft); }
.boss-panel .boss-table td.name { white-space: normal; }
.boss-panel .boss-table .kind { margin-left: 0.5em; }
.boss-panel .boss-detail {
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 0.4em;
}
.boss-panel .boss-h { font-size: var(--fs-lg); color: var(--ink-0); margin: 0; }
.boss-panel .boss-sub { margin: 0; }
.boss-panel .overline { font-size: var(--fs-xs); color: var(--ink-2); text-transform: uppercase; letter-spacing: 0.04em; margin-top: 0.4em; }
.boss-panel .boss-big { font-size: 2em; font-weight: 600; line-height: 1.1; }
.boss-panel .boss-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0.5em; }
.boss-panel .boss-kill { display: flex; align-items: center; gap: 0.5em; margin-top: 0.4em; }
.boss-panel .boss-n { width: 6em; text-align: right; }
.boss-panel .boss-n.manual { color: var(--gold); }
.boss-panel .boss-lines { flex: 1; }
.boss-panel .boss-lines .w-rate { width: 6.5em; }
.boss-panel .boss-lines .w-unit { width: 7.5em; }
.boss-panel .boss-lines .w-ev { width: 8em; }
.boss-panel .boss-lines td.ev { position: relative; padding-bottom: 0.55em; }
.boss-panel .boss-lines .share {
  position: absolute;
  right: 0.5em;
  bottom: 0.2em;
  height: 2px;
  max-width: calc(100% - 1em);
  background: var(--edge-2);
}
.boss-panel .boss-lines .share.top { background: var(--accent); }
.boss-panel .boss-foot { flex-shrink: 0; font-size: var(--fs-xs); }
.boss-panel .boss-help { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 0.5em; }
.boss-panel .boss-help-card { max-width: 52em; padding: 0.75em 1em; }
.boss-panel .boss-help-card h3 { margin: 0 0 0.4em; font-size: var(--fs-md); color: var(--ink-0); }
.boss-panel .boss-help-card ul { margin: 0; padding-left: 1.2em; list-style: disc; }
.boss-panel .boss-help-card li, .boss-panel .boss-help-card p { margin: 0.2em 0; line-height: 1.5; }
@container settings-boss (max-width: 640px) {
  .boss-panel .boss-main { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) minmax(0, 1.2fr); }
}
</style>
