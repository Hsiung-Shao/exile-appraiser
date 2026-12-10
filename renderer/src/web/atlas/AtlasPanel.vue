<!--
  輿圖策略頁(2026-12-09,移植 PobTools `atlas_planner.cpp` 的 Render,不含收益與賽季匯入 / 更新):
  頂端 = 標題 + 專案選單 + 模式(配點 / 規劃 / 版本比較)+ 壓縮 / 分享碼 + 更多選單;狀態列 = 機制標示 + 操作提示 + 點數;
  左 = AtlasCanvas,右 = 可拖寬的側邊欄(配點:點數、搜尋、專案設定、機制、加成統計、節點清單;比較:差異清單)。
-->
<template>
  <div class="atlas-panel" data-atlas="panel">
    <div v-if="phase === 'loading' || phase === 'idle'" class="atlas-msg">{{ t('ppz.atlas.loading') }}</div>
    <div v-else-if="phase === 'error'" class="atlas-msg">
      <p>{{ t('ppz.atlas.load_failed', { error: loadError }) }}</p>
      <button class="btn sm" @click="load(true)">{{ t('ppz.atlas.retry') }}</button>
    </div>
    <template v-else>
      <!-- 頂端 -->
      <div class="atlas-top">
        <b class="atlas-title">{{ t('ppz.atlas.title') }}</b>
        <select class="select sm atlas-build" :value="file.active" :disabled="mode === 'plan'" data-atlas="build-select" @change="switchBuild(+($event.target as HTMLSelectElement).value)">
          <option v-for="(b, i) in file.builds" :key="i" :value="i">{{ b.name }}</option>
        </select>
        <div class="seg" data-atlas="mode">
          <button :class="{ on: mode === 'alloc' }" @click="setMode('alloc')">{{ t('ppz.atlas.mode_alloc') }}</button>
          <button :class="{ on: mode === 'plan' }" :disabled="mode === 'compare'" @click="setMode('plan')">{{ t('ppz.atlas.mode_plan') }}</button>
          <button :class="{ on: mode === 'compare' }" :disabled="mode === 'plan'" @click="setMode('compare')">{{ t('ppz.atlas.mode_compare') }}</button>
        </div>
        <span class="grow" />
        <button v-if="mode === 'plan'" class="btn primary sm" data-action="atlas-plan-end" @click="askPlanExit = true">{{ t('ppz.atlas.plan_end') }}</button>
        <button class="btn sm" :disabled="!canCompress" data-action="atlas-compress" @click="compress">{{ t('ppz.atlas.compress') }}</button>
        <button class="btn sm" :disabled="mode === 'plan'" data-action="atlas-share" @click="copyShare">{{ t('ppz.atlas.export_share') }}</button>
        <div class="atlas-more">
          <button class="btn ghost sm" data-action="atlas-more" @click="moreOpen = !moreOpen">⋯</button>
          <div v-if="moreOpen" class="atlas-menu" role="menu" @click="moreOpen = false">
            <button :disabled="mode === 'plan'" @click="openDlg('new')">{{ t('ppz.atlas.m_new') }}</button>
            <button @click="openDlg('rename')">{{ t('ppz.atlas.m_rename') }}</button>
            <button :disabled="mode === 'plan'" @click="duplicateActive">{{ t('ppz.atlas.m_dup') }}</button>
            <button :disabled="mode === 'plan' || file.builds.length <= 1" @click="openDlg('delete')">{{ t('ppz.atlas.m_delete') }}</button>
            <hr>
            <button :disabled="mode === 'plan'" @click="pickFile">{{ t('ppz.atlas.m_import_json') }}</button>
            <button :disabled="mode === 'plan'" @click="importClipboard">{{ t('ppz.atlas.m_import_clip') }}</button>
            <button @click="exportFile">{{ t('ppz.atlas.m_export_json') }}</button>
            <button :disabled="mode === 'plan'" @click="copyShare">{{ t('ppz.atlas.m_copy_share') }}</button>
            <hr>
            <button :disabled="!canCompress" @click="compress">{{ t('ppz.atlas.compress') }}</button>
            <button :disabled="mode !== 'alloc'" @click="openDlg('reset')">{{ t('ppz.atlas.m_reset') }}</button>
            <button @click="setShowZh(!ui.showZh)">{{ t(ui.showZh ? 'ppz.atlas.m_show_en' : 'ppz.atlas.m_show_zh') }}</button>
          </div>
        </div>
        <input ref="fileInput" type="file" accept=".json,application/json" hidden @change="onFile">
      </div>
      <!-- 狀態列 -->
      <div class="atlas-status">
        <span v-if="mechDef" class="atlas-pill" data-atlas="mech-pill">
          {{ t('ppz.atlas.mech_pill', { name: ui.showZh ? mechDef.zh : mechDef.en, n: mechNodes, c: mechClusters }) }}
          <button class="btn ghost sm" @click="mechSel = ''">{{ t('ppz.atlas.clear') }}</button>
        </span>
        <span class="dim small grow">{{ mode === 'plan' ? t('ppz.atlas.hint_plan') : mode === 'compare' ? t('ppz.atlas.hint_compare') : t('ppz.atlas.hint_alloc') }}</span>
        <span v-if="status" class="small atlas-status-msg" data-atlas="status">{{ status }}</span>
        <span class="small">{{ t('ppz.atlas.used', { n: points.used, total: points.total }) }}</span>
      </div>
      <p v-if="notice" class="atlas-notice small" data-atlas="notice">{{ notice }} <button class="btn ghost sm" @click="notice = ''">✕</button></p>
      <p v-if="saveError" class="atlas-notice bad small">{{ t('ppz.atlas.save_failed', { error: saveError }) }}</p>

      <div ref="body" class="atlas-body" :style="{ gridTemplateColumns: `minmax(0,1fr) 6px ${sideW}px` }">
        <atlas-canvas />
        <div class="atlas-split" data-atlas="splitter" @pointerdown="startDrag" />
        <aside class="atlas-side" data-atlas="side">
          <!-- 版本比較 -->
          <template v-if="mode === 'compare'">
            <div class="atlas-row">
              <b>{{ t('ppz.atlas.compare_title') }}</b><span class="grow" />
              <button class="btn ghost sm" :disabled="!diff" @click="swapCompare">{{ t('ppz.atlas.swap') }}</button>
            </div>
            <p v-if="diffError" class="dim">{{ diffError === 'one' ? t('ppz.atlas.compare_one') : t('ppz.atlas.compare_failed', { error: diffError }) }}</p>
            <p v-else-if="!diff" class="dim">{{ t('ppz.atlas.loading') }}</p>
            <template v-else>
              <div class="dim small">{{ diff.oldVer }} → {{ diff.newVer }}</div>
              <div class="atlas-row small">
                <span class="good">{{ t('ppz.atlas.n_added', { n: diff.added.length }) }}</span>
                <span class="bad">{{ t('ppz.atlas.n_removed', { n: diff.removed.length }) }}</span>
                <span class="warn">{{ t('ppz.atlas.n_modified', { n: diff.modified.length }) }}</span>
              </div>
              <input v-model="diffQuery" class="input sm" type="search" :placeholder="t('ppz.atlas.diff_search')">
              <details v-for="sec in diffSections" :key="sec.key" class="atlas-sec" open :data-atlas-diff="sec.key">
                <summary><span class="h" :class="sec.cls">{{ sec.title }}</span></summary>
                <div v-for="n in sec.list" :key="n.id" class="atlas-diff">
                  <button class="atlas-li" :class="sec.cls" :disabled="!canFocusId(n.id)" @click="focusId(n.id)">{{ sec.prefix }}{{ diffLabel(n) || '?' }}</button>
                  <div v-if="n.nameChanged" class="dim small">{{ t('ppz.atlas.renamed_from', { name: ui.showZh && n.nameOldZh ? n.nameOldZh : n.nameOld }) }}</div>
                  <template v-if="sec.key === 'modified'">
                    <div v-for="(d, i) in n.stats" :key="i" class="small" :class="d.kind === 'added' ? 'good' : d.kind === 'removed' ? 'bad' : 'warn'">
                      {{ d.kind === 'added' ? '+ ' : d.kind === 'removed' ? '− ' : '~ ' }}{{ deltaText(d) }}
                    </div>
                  </template>
                  <template v-else>
                    <div v-for="(s, i) in (sec.key === 'added' ? n.statsNew : n.statsOld)" :key="i" class="stat small">{{ strip(statText(s)) }}</div>
                  </template>
                </div>
              </details>
            </template>
          </template>

          <!-- 配點 / 規劃 -->
          <template v-else>
            <div class="atlas-card" data-atlas="points">
              <div class="dim small">{{ t('ppz.atlas.points_title') }}</div>
              <div class="atlas-big"><b>{{ points.used }}</b> <span class="dim">/ {{ points.total }}</span>
                <span v-if="points.targets > exactCap" class="warn small"> {{ t('ppz.atlas.approx') }}</span></div>
              <div class="atlas-bar"><div :style="{ width: Math.min(100, points.total ? points.used / points.total * 100 : 0) + '%' }" /></div>
              <div class="dim small">{{ t('ppz.atlas.points_split', { a: points.targets, b: Math.max(0, points.used - points.targets) }) }}{{ undoValid ? t('ppz.atlas.points_undo') : '' }}</div>
            </div>
            <input v-model="search" class="input sm" type="search" :placeholder="t('ppz.atlas.search')" data-atlas="search">
            <div v-if="search.trim()" class="atlas-sec-flat">
              <div class="atlas-row"><b>{{ t('ppz.atlas.search_unalloc') }}</b><span class="grow" /><span class="dim small">{{ unallocHits.length ? t('ppz.atlas.n_locate', { n: unallocHits.length }) : '' }}</span></div>
              <p v-if="!unallocHits.length" class="dim small">{{ t('ppz.atlas.search_none') }}</p>
              <button v-for="i in unallocHits.slice(0, 60)" :key="i" class="atlas-li" :class="kindCls(i)" @click="centerOn(i)">{{ nodeName(i) || '?' }}</button>
            </div>
            <atlas-strategy />
            <details class="atlas-sec" data-atlas-sec="mechanics">
              <summary><span class="h">{{ t('ppz.atlas.mech_title') }}</span><span v-if="mechDef" class="note">{{ ui.showZh ? mechDef.zh : mechDef.en }}</span></summary>
              <p v-if="!mechRows.length" class="dim small">{{ t('ppz.atlas.mech_none') }}</p>
              <template v-else>
                <p class="dim small">{{ t('ppz.atlas.mech_hint') }}</p>
                <button v-for="r in mechRows" :key="r.id" class="atlas-li row" :class="{ on: r.id === mechSel }" :data-mech="r.id" @click="toggleMech(r.id)">
                  <span class="grow">{{ ui.showZh ? r.zh : r.en }}</span><span class="dim num">{{ r.n }}</span>
                </button>
                <p v-if="mechUnassigned" class="dim small">{{ t('ppz.atlas.mech_unassigned', { n: mechUnassigned }) }}</p>
              </template>
            </details>
            <template v-if="points.used === 0">
              <div class="atlas-empty">
                <b>{{ t('ppz.atlas.empty_title') }}</b>
                <p class="dim small">{{ t('ppz.atlas.empty_body') }}</p>
              </div>
            </template>
            <template v-else>
              <details class="atlas-sec" open data-atlas-sec="stats">
                <summary><span class="h">{{ t('ppz.atlas.stats_title') }}</span><span class="note">{{ t('ppz.atlas.stats_note') }}</span></summary>
                <p v-if="!shownStats.length" class="dim small">{{ t('ppz.atlas.stats_none') }}</p>
                <div v-for="g in shownStats" :key="g.key + g.kind" class="atlas-stat" :class="g.kind">
                  <span v-if="g.kind === 'multi' && g.count > 1" class="dim num">{{ g.count }}×</span>
                  {{ strip(ui.showZh ? g.dispZh : g.dispEn) }}
                </div>
              </details>
              <details class="atlas-sec" open data-atlas-sec="nodes">
                <summary><span class="h">{{ t('ppz.atlas.nodes_title') }}</span><span class="note">{{ t('ppz.atlas.nodes_note') }}</span></summary>
                <template v-for="(g, gi) in nodeGroups" :key="gi">
                  <div v-if="g.length" class="atlas-group">
                    <div class="dim small">{{ t(GROUP_KEYS[gi]) }} {{ groupCount(g) }}</div>
                    <button v-for="i in filterGroup(g)" :key="i" class="atlas-li" :class="kindCls(i)" :title="nodeTip(i)" @click="centerOn(i)">
                      {{ nodeName(i) || '?' }}<span v-if="tree!.nodes[i].variants.length && tree!.nodes[i].variant < 0" class="warn small"> {{ t('ppz.atlas.variant_unpicked') }}</span>
                    </button>
                  </div>
                </template>
              </details>
            </template>
          </template>
        </aside>
      </div>
    </template>

    <!-- 對話框 -->
    <div v-if="dlg || askPlanExit" class="atlas-modal" data-atlas="dialog" @pointerdown.self="closeDlg">
      <div class="atlas-dlg">
        <template v-if="askPlanExit">
          <b>{{ t('ppz.atlas.plan_exit_title') }}</b>
          <p class="small pre">{{ t('ppz.atlas.plan_exit_body', { n: points.used, want: planCounts.want, avoid: planCounts.avoid, old: planCounts.old }) }}</p>
          <div class="atlas-row end">
            <button class="btn ghost sm" @click="askPlanExit = false">{{ t('ppz.atlas.plan_continue') }}</button>
            <button class="btn sm" data-action="atlas-plan-discard" @click="endPlan(false)">{{ t('ppz.atlas.plan_discard') }}</button>
            <button class="btn primary sm" data-action="atlas-plan-keep" @click="endPlan(true)">{{ t('ppz.atlas.plan_keep') }}</button>
          </div>
        </template>
        <template v-else-if="dlg === 'new' || dlg === 'rename'">
          <b>{{ t(dlg === 'new' ? 'ppz.atlas.m_new' : 'ppz.atlas.m_rename') }}</b>
          <input ref="nameInput" v-model="dlgName" class="input sm" maxlength="60" @keydown.enter="confirmDlg">
          <div class="atlas-row end">
            <button class="btn ghost sm" @click="closeDlg">{{ t('ppz.atlas.cancel') }}</button>
            <button class="btn primary sm" :disabled="!dlgName.trim()" @click="confirmDlg">{{ t('ppz.atlas.ok') }}</button>
          </div>
        </template>
        <template v-else>
          <b>{{ t(dlg === 'delete' ? 'ppz.atlas.delete_title' : 'ppz.atlas.reset_title') }}</b>
          <p class="small">{{ t(dlg === 'delete' ? 'ppz.atlas.delete_body' : 'ppz.atlas.reset_body') }}</p>
          <div class="atlas-row end">
            <button class="btn ghost sm" @click="closeDlg">{{ t('ppz.atlas.cancel') }}</button>
            <button class="btn danger sm" @click="confirmDlg">{{ t(dlg === 'delete' ? 'ppz.atlas.delete' : 'ppz.atlas.reset') }}</button>
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, nextTick, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  ATLAS_KEYSTONE, ATLAS_NEW_BUILD_NAME, ATLAS_NOTABLE, ATLAS_WORMHOLE, atlasMechanicById, stripStatMarkup,
  type AtlasNodeDiff, type AtlasStatDelta
} from '@exile-appraiser/core/atlas'
import AtlasCanvas from './AtlasCanvas.vue'
import AtlasStrategy from './AtlasStrategy.vue'
import { useAtlasStore } from './store'

const GROUP_KEYS = ['ppz.atlas.g_keystone', 'ppz.atlas.g_wormhole', 'ppz.atlas.g_notable', 'ppz.atlas.g_small']
type Dlg = '' | 'new' | 'rename' | 'delete' | 'reset'

export default defineComponent({
  components: { AtlasCanvas, AtlasStrategy },
  setup () {
    const { t } = useI18n()
    const s = useAtlasStore()
    const body = shallowRef<HTMLElement | null>(null)
    const fileInput = shallowRef<HTMLInputElement | null>(null)
    const nameInput = shallowRef<HTMLInputElement | null>(null)
    const moreOpen = shallowRef(false)
    const dlg = shallowRef<Dlg>('')
    const dlgName = shallowRef('')
    const diffQuery = shallowRef('')
    const bodyW = shallowRef(1000)

    onMounted(() => { void s.load() })
    // body 在 v-else 裡:資料載好才出現
    let ro: ResizeObserver | null = null
    watch(body, el => {
      ro?.disconnect()
      ro = null
      if (!el) return
      bodyW.value = el.clientWidth || bodyW.value
      ro = new ResizeObserver(() => { bodyW.value = el.clientWidth || bodyW.value })
      ro.observe(el)
    })
    onBeforeUnmount(() => { ro?.disconnect() })

    // ---------- 側邊欄寬 ----------
    const sideW = computed(() => {
      const w = bodyW.value
      const want = s.ui.panelW > 0 ? s.ui.panelW : w * 0.35
      return Math.round(Math.max(Math.min(320, w * 0.6), Math.min(want, w * 0.6)))
    })
    function startDrag (e: PointerEvent) {
      const el = e.currentTarget as HTMLElement
      el.setPointerCapture(e.pointerId)
      const x0 = e.clientX; const w0 = sideW.value
      const move = (ev: PointerEvent) => { s.ui.panelW = Math.max(320, Math.min(bodyW.value * 0.6, w0 - (ev.clientX - x0))) }
      const up = () => {
        el.removeEventListener('pointermove', move)
        el.removeEventListener('pointerup', up)
        s.setPanelW(s.ui.panelW)
      }
      el.addEventListener('pointermove', move)
      el.addEventListener('pointerup', up)
    }

    // ---------- 對話框 / 選單 ----------
    function openDlg (d: Dlg) {
      dlg.value = d
      dlgName.value = d === 'new' ? ATLAS_NEW_BUILD_NAME : d === 'rename' ? s.active.value.name : ''
      if (d === 'new' || d === 'rename') void nextTick(() => nameInput.value?.select())
    }
    function closeDlg () { dlg.value = ''; s.askPlanExit.value = false }
    function confirmDlg () {
      const d = dlg.value
      if ((d === 'new' || d === 'rename') && !dlgName.value.trim()) return
      if (d === 'new') s.newBuild(dlgName.value)
      else if (d === 'rename') s.renameBuild(dlgName.value)
      else if (d === 'delete') s.deleteActive()
      else if (d === 'reset') s.resetAlloc()
      dlg.value = ''
    }

    async function copyShare () {
      try {
        await navigator.clipboard.writeText(s.shareCode())
        s.status.value = t('ppz.atlas.share_copied')
      } catch { s.status.value = t('ppz.atlas.clip_failed') }
    }
    async function importClipboard () {
      let text = ''
      try { text = await navigator.clipboard.readText() } catch { s.status.value = t('ppz.atlas.clip_failed'); return }
      const err = s.importText(text)
      s.status.value = err ? t('ppz.atlas.import_failed', { error: err }) : ''
    }
    function pickFile () { fileInput.value?.click() }
    async function onFile (e: Event) {
      const el = e.target as HTMLInputElement
      const f = el.files?.[0]
      el.value = ''
      if (!f) return
      const err = s.importText(await f.text())
      s.status.value = err ? t('ppz.atlas.import_failed', { error: err }) : ''
    }
    function exportFile () {
      const blob = new Blob([s.exportJson()], { type: 'application/json' })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `${s.active.value.name.replace(/[\\/:*?"<>|]+/g, '_') || 'atlas'}.json`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    }

    // ---------- 機制 ----------
    const mechDef = computed(() => s.mechSel.value ? atlasMechanicById(s.mechSel.value) ?? null : null)
    const mechNodes = computed(() => s.mechIdx.value.nodes.find(e => e.id === s.mechSel.value)?.idx.length ?? 0)
    const mechClusters = computed(() => s.mechIdx.value.masteries.get(s.mechSel.value)?.length ?? 0)
    const mechRows = computed(() => s.mechIdx.value.nodes.flatMap(e => {
      const d = atlasMechanicById(e.id)
      return d ? [{ id: e.id, en: d.en, zh: d.zh, n: e.idx.length }] : []
    }))
    const mechUnassigned = computed(() => s.mechMap.value?.unassigned ?? 0)

    // ---------- 清單 ----------
    const strip = stripStatMarkup
    const kindCls = (i: number) => {
      const k = s.tree.value?.nodes[i].kind
      return k === ATLAS_KEYSTONE ? 'keystone' : k === ATLAS_NOTABLE ? 'notable' : k === ATLAS_WORMHOLE ? 'wormhole' : ''
    }
    const hitSet = computed(() => new Set(s.searchHits.value))
    const unallocHits = computed(() => {
      void s.rev.value
      const tr = s.tree.value
      return tr ? s.searchHits.value.filter(i => !tr.nodes[i].alloc) : []
    })
    const filterGroup = (g: number[]) => s.search.value.trim() ? g.filter(i => hitSet.value.has(i)) : g
    const groupCount = (g: number[]) => s.search.value.trim() ? `${filterGroup(g).length}/${g.length}` : `${g.length}`
    const shownStats = computed(() => {
      const q = s.search.value.trim().toLowerCase()
      if (!q) return s.statGroups.value
      return s.statGroups.value.filter(g => g.searchKey.includes(q) || g.dispZh.toLowerCase().includes(q) || g.dispEn.toLowerCase().includes(q))
    })
    function nodeTip (i: number) {
      const n = s.tree.value!.nodes[i]
      const lines = n.stats.map(x => strip(s.statText(x)))
      if (n.variant >= 0 && n.variants[n.variant]) lines.push(...n.variants[n.variant].stats.map(x => '> ' + strip(s.statText(x))))
      return [s.nodeName(i), ...lines, t('ppz.atlas.click_locate')].join('\n')
    }

    // ---------- 規劃結束 ----------
    const planCounts = computed(() => {
      void s.rev.value
      const tr = s.tree.value
      const b = s.active.value
      return { want: tr?.targetIdx().length ?? 0, avoid: tr?.blockedIdx().length ?? 0, old: Math.max(0, b.alloc.length - 1) }
    })

    // ---------- 比較 ----------
    const diffLabel = (n: AtlasNodeDiff) => s.ui.showZh && n.nameZh ? n.nameZh : n.name
    const deltaText = (d: AtlasStatDelta) => {
      const zh = s.ui.showZh
      if (d.kind === 'changed') return `${strip(zh && d.zhOld ? d.zhOld : d.enOld)} → ${strip(zh && d.zh ? d.zh : d.en)}`
      return strip(zh && d.zh ? d.zh : d.en)
    }
    const canFocusId = (id: number) => (s.tree.value?.indexOfId(id) ?? -1) >= 0
    const focusId = (id: number) => { const i = s.tree.value?.indexOfId(id) ?? -1; if (i >= 0) s.centerOn(i) }
    const diffSections = computed(() => {
      const d = s.diff.value
      if (!d) return []
      const q = diffQuery.value.trim().toLowerCase()
      const match = (n: AtlasNodeDiff) => !q || n.name.toLowerCase().includes(q) || n.nameZh.toLowerCase().includes(q) ||
        n.stats.some(x => x.en.toLowerCase().includes(q) || x.zh.toLowerCase().includes(q)) ||
        [...n.statsNew, ...n.statsOld].some(x => x.toLowerCase().includes(q))
      return [
        { key: 'added', title: t('ppz.atlas.sec_added', { n: d.added.length }), list: d.added.filter(match), cls: 'good', prefix: '+ ' },
        { key: 'removed', title: t('ppz.atlas.sec_removed', { n: d.removed.length }), list: d.removed.filter(match), cls: 'bad', prefix: '− ' },
        { key: 'modified', title: t('ppz.atlas.sec_modified', { n: d.modified.length }), list: d.modified.filter(match), cls: 'warn', prefix: '~ ' }
      ].filter(x => x.list.length || !q)
    })

    return {
      t, ...s, body, fileInput, nameInput, moreOpen, dlg, dlgName, diffQuery, sideW, startDrag, openDlg, closeDlg, confirmDlg,
      copyShare, importClipboard, pickFile, onFile, exportFile, mechDef, mechNodes, mechClusters, mechRows, mechUnassigned,
      strip, kindCls, unallocHits, filterGroup, groupCount, shownStats, nodeTip, planCounts, diffLabel, deltaText, canFocusId,
      focusId, diffSections, GROUP_KEYS
    }
  }
})
</script>

<style>
.atlas-panel {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  font-size: var(--fs-sm);
  color: var(--ink-0);
  background: var(--surface-0);
}
.atlas-panel .grow { flex: 1; }
.atlas-panel .dim { color: var(--ink-2); }
.atlas-panel .small { font-size: var(--fs-xs); }
.atlas-panel .num { font-variant-numeric: tabular-nums; }
.atlas-panel .good { color: var(--ok); }
.atlas-panel .bad { color: var(--bad); }
.atlas-panel .warn { color: var(--warn); }
.atlas-panel .accent { color: #a5b4fc; }
.atlas-panel .stat { color: #a5b4fc; }
.atlas-panel .keystone { color: #d973d9; }
.atlas-panel .notable { color: #f2cc66; }
.atlas-panel .wormhole { color: #8cccf2; }
.atlas-panel .pre { white-space: pre-line; }
.atlas-msg { padding: 2em; }
.atlas-top, .atlas-status {
  display: flex;
  align-items: center;
  gap: 0.5em;
  padding: 0.45em 0.7em;
  border-bottom: 1px solid var(--edge-0);
  background: var(--surface-1);
}
.atlas-status { padding: 0.3em 0.7em; }
.atlas-title { font-size: var(--fs-md, 1.1em); }
.atlas-build { max-width: 14em; }
.atlas-pill { display: inline-flex; align-items: center; gap: 0.4em; color: #f2cc66; }
.atlas-status-msg { color: var(--ink-1); }
.atlas-notice { margin: 0; padding: 0.3em 0.7em; background: var(--surface-2); border-bottom: 1px solid var(--edge-0); }
.atlas-more { position: relative; }
.atlas-menu {
  position: absolute;
  right: 0;
  top: 100%;
  z-index: 20;
  min-width: 15em;
  display: flex;
  flex-direction: column;
  padding: 0.3em;
  border: 1px solid var(--edge-0);
  border-radius: var(--radius-m);
  background: var(--surface-2);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
}
.atlas-menu button { text-align: left; padding: 0.35em 0.6em; border-radius: 4px; }
.atlas-menu button:hover:not(:disabled) { background: var(--surface-3, var(--surface-1)); }
.atlas-menu button:disabled { opacity: 0.45; }
.atlas-menu hr { border: 0; border-top: 1px solid var(--edge-0); margin: 0.25em 0; }
.atlas-body { flex: 1; min-height: 0; display: grid; }
.atlas-split { cursor: col-resize; background: var(--edge-0); }
.atlas-split:hover { background: var(--accent); }
.atlas-side {
  min-height: 0;
  overflow: auto;
  padding: 0.6em 0.8em;
  display: flex;
  flex-direction: column;
  gap: 0.5em;
}
.atlas-card, .atlas-empty { padding: 0.6em 0.8em; border: 1px solid var(--edge-0); border-radius: var(--radius-m); background: var(--surface-1); }
.atlas-big { font-size: 1.6em; }
.atlas-bar { height: 0.35em; margin: 0.3em 0; border-radius: 1em; background: var(--surface-2); overflow: hidden; }
.atlas-bar > div { height: 100%; background: #74caf4; }
.atlas-sec { border-top: 1px solid var(--edge-0); padding-top: 0.4em; }
.atlas-sec > summary { cursor: pointer; display: flex; gap: 0.6em; align-items: baseline; list-style: none; padding: 0.15em 0; }
.atlas-sec > summary::before { content: '▸'; color: var(--ink-2); }
.atlas-sec[open] > summary::before { content: '▾'; }
.atlas-sec > summary .h { font-weight: 600; }
.atlas-sec > summary .note { color: var(--ink-2); font-size: var(--fs-xs); margin-left: auto; text-align: right; }
.atlas-sec > :not(summary) { margin-top: 0.3em; }
.atlas-row { display: flex; align-items: center; gap: 0.5em; flex-wrap: wrap; }
.atlas-row.end { justify-content: flex-end; }
.atlas-li {
  display: block;
  width: 100%;
  text-align: left;
  padding: 0.2em 0.45em;
  border-radius: 4px;
}
.atlas-li.row { display: flex; gap: 0.5em; }
.atlas-li:hover:not(:disabled) { background: var(--surface-2); }
.atlas-li.on { background: var(--surface-2); color: #f2cc66; }
.atlas-group { margin-bottom: 0.4em; }
.atlas-stat { padding: 0.1em 0; color: #74caf4; }
.atlas-stat.boolean { color: var(--ink-1); }
.atlas-stat.multi { color: var(--ink-0); }
.atlas-diff { margin-bottom: 0.35em; }
.atlas-strategy { display: flex; flex-direction: column; gap: 0.5em; }
.atlas-map-cur { padding: 0.2em 0; }
.atlas-map-cur .tier { color: #74caf4; }
.atlas-pop { padding: 0.5em; border: 1px solid var(--edge-0); border-radius: var(--radius-m); background: var(--surface-1); display: flex; flex-direction: column; gap: 0.35em; }
.atlas-pop.row { flex-direction: row; }
.atlas-list { max-height: 18em; overflow: auto; }
.atlas-slots { display: grid; grid-template-columns: 1fr 1fr; gap: 0.35em; }
.atlas-slot { display: flex; flex-direction: column; align-items: flex-start; padding: 0.35em 0.5em; border: 1px dashed var(--edge-0); border-radius: var(--radius-m); text-align: left; }
.atlas-slot.filled { border-style: solid; background: var(--surface-1); }
.atlas-slot .slot-name { color: #a5b4fc; }
.atlas-astro { padding: 0.2em 0; }
.atlas-n { width: 4em; }
.atlas-add { width: 100%; }
.atlas-notes { width: 100%; min-height: 6em; resize: vertical; }
.atlas-pick-btn { text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.atlas-modal { position: absolute; inset: 0; z-index: 30; display: flex; align-items: center; justify-content: center; background: rgba(0, 0, 0, 0.45); }
.atlas-dlg { width: min(28em, 90%); padding: 1em 1.2em; border-radius: var(--radius-m); background: var(--surface-2); border: 1px solid var(--edge-0); display: flex; flex-direction: column; gap: 0.7em; }
</style>
