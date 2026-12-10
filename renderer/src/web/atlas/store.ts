/**
 * 輿圖策略(2026-12-09,移植 PobTools `atlas_planner.cpp`,不含收益)的狀態。
 * - 資料:`data/poe1/atlas/`(`scripts/sync-atlas-data.mjs` 同步):本季 3.30.0 樹 / 中文 / 機制 + 圖,
 *   3.29.1 只給版本比較(用到才載);星盤 / 綢帶 / 地圖目錄。
 * - 存檔:`userData/atlas_build_poe1.json`(PobTools 同格式,IPC `atlas-builds-load/save`)、
 *   `userData/atlas_ui.json`(面板寬 / 中英)。收益 / 聖甲蟲等沒有介面的欄位原樣保留(core persist `passthrough`)。
 * - 三種模式:配點(點節點走最短路)/ 規劃(沙盒,標想要 / 不要後自動求最少點,結束時決定保留與否)/ 版本比較(唯讀)。
 * 純邏輯都在 `@exile-appraiser/core/atlas`(有 vitest)。
 */
import { computed, reactive, shallowRef, triggerRef } from 'vue'
import {
  AtlasI18n, AtlasMapDb, AtlasTree, AstrolabeDb, StatAggregator, ThreadDb, activeBuild, addBuild, atlasInferTargets,
  atlasNodeSearchKeys, atlasPlanMinimal, atlasSearchNodes, backfillAtlasI18n, buildMechanicIndex, buildShareCode,
  computeAtlasTreeDiff, duplicateBuild, emptyBuildFile, exportBuildJson, nodeAggStats, parseAtlasMechanics,
  parseAtlasUiState, parseBuildFile, parseExportJson, parseShareCode, removeBuild, serializeBuildFile,
  threadSingleTypeFromStats, uniqueBuildName, ATLAS_EXACT_TARGET_CAP, ATLAS_START,
  type AtlasBuildEntry, type AtlasBuildFile, type AtlasMechanicIndex, type AtlasMechanicMap, type AtlasTreeDiff,
  type AtlasUiState, type StatAggGroup
} from '@exile-appraiser/core/atlas'
import { Host } from '@/web/background/IPC'

type Phase = 'idle' | 'loading' | 'ready' | 'error'
export type AtlasMode = 'alloc' | 'plan' | 'compare'

const BASE = './data/poe1/atlas/'

interface AtlasIndex { active: string, compareBase: string, versions: Array<{ tag: string, sprites: boolean }> }
interface Snapshot { alloc: number[], targets: number[], blocked: number[], variants: Record<number, number> }

const phase = shallowRef<Phase>('idle')
const loadError = shallowRef('')
const index = shallowRef<AtlasIndex | null>(null)
const tree = shallowRef<AtlasTree | null>(null)
const i18n = shallowRef<AtlasI18n | null>(null)
const mechMap = shallowRef<AtlasMechanicMap | null>(null)
const mechIdx = shallowRef<AtlasMechanicIndex>({ nodes: [], masteries: new Map() })
const astroDb = shallowRef<AstrolabeDb | null>(null)
const threadDb = shallowRef<ThreadDb | null>(null)
const mapDb = shallowRef<AtlasMapDb | null>(null)
const catalogError = shallowRef('')
const sprites = shallowRef<HTMLImageElement[]>([])
const file = shallowRef<AtlasBuildFile>(emptyBuildFile())
/** 樹 / 專案改變的版號(樹是一般物件,不做深層響應) */
const rev = shallowRef(0)
const mode = shallowRef<AtlasMode>('alloc')
const ui = reactive<AtlasUiState>({ panelW: 0, tab: '', showZh: true })
const status = shallowRef('')
/** 被拒的點擊(畫布中央紅框),值 = 時間戳 */
const rejectAt = shallowRef(0)
/** 頁面提示(開檔調整、匯入結果) */
const notice = shallowRef('')
const saveError = shallowRef('')
const mechSel = shallowRef('')
const search = shallowRef('')
/** 畫布要置中的節點(面板點列 → 畫布) */
const focusReq = shallowRef<{ idx: number, seq: number } | null>(null)
/** 多選一節點的選項框 */
const variantPick = shallowRef(-1)
const askPlanExit = shallowRef(false)
let undo: Snapshot | null = null
const undoValid = shallowRef(false)
let planSnapshot: Snapshot | null = null
let lastSaved = ''
let saveTimer: ReturnType<typeof setTimeout> | null = null
let uiTimer: ReturnType<typeof setTimeout> | null = null

// 版本比較(用到才載)
const compareTree = shallowRef<AtlasTree | null>(null)
const compareI18n = shallowRef<AtlasI18n | null>(null)
const diff = shallowRef<AtlasTreeDiff | null>(null)
const diffError = shallowRef('')
const diffSwap = shallowRef(false)

async function fetchText (url: string): Promise<string> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return await res.text()
}

function loadImage (url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`${url}: 圖片載入失敗`))
    img.src = url
  })
}

function bump () { rev.value++ }

function snapshot (t: AtlasTree): Snapshot {
  return { alloc: t.allocIds(), targets: t.targetIds(), blocked: t.blockedIds(), variants: t.variantIds() }
}

function restore (t: AtlasTree, s: Snapshot) {
  t.applyAllocIds(s.alloc)
  t.applyTargetIds(s.targets)
  t.applyBlockedIds(s.blocked)
  t.applyVariantIds(s.variants)
}

/** 把專案套到樹上;回傳被移除的節點數(舊版樹的節點) */
function applyBuild (t: AtlasTree, b: AtlasBuildEntry): number {
  const applied = t.applyAllocIds(b.alloc)
  t.applyBlockedIds(b.blocked)
  if (b.targets.length) t.applyTargetIds(b.targets)
  else t.applyTargetIds(atlasInferTargets(t).map(i => t.nodes[i].id))
  t.applyVariantIds(b.variants)
  return b.alloc.length - applied
}

/** 樹 → 目前專案(規劃模式不寫:沙盒) */
function captureBuild () {
  const t = tree.value
  if (!t || mode.value === 'plan') return
  const b = activeBuild(file.value)
  b.alloc = t.allocIds()
  b.targets = t.targetIds()
  b.blocked = t.blockedIds()
  b.variants = t.variantIds()
}

function saveSoon () {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => { saveTimer = null; void saveNow() }, 300)
}

async function saveNow () {
  if (tree.value) file.value.version = tree.value.version
  const text = serializeBuildFile(file.value)
  if (text === lastSaved) return
  try {
    await Host.atlasBuildsSave(text)
    lastSaved = text
    saveError.value = ''
  } catch (e) {
    saveError.value = e instanceof Error ? e.message : String(e)
    console.warn('[atlas] 存檔失敗', e)
  }
}

function saveUiSoon () {
  if (uiTimer) clearTimeout(uiTimer)
  uiTimer = setTimeout(() => {
    uiTimer = null
    Host.atlasUiSave(JSON.stringify({ panelW: ui.panelW, tab: ui.tab, showZh: ui.showZh }))
      .catch(e => console.warn('[atlas] 介面記憶存檔失敗', e))
  }, 400)
}

/** 樹改了(配點、選項):寫回專案、存檔、重算面板 */
function treeChanged () {
  captureBuild()
  if (mode.value !== 'plan') saveSoon()
  bump()
}

function sanitizeCatalogs (b: AtlasBuildEntry): string[] {
  const notes: string[] = []
  if (astroDb.value) {
    const r = astroDb.value.sanitize(b.astrolabes)
    if (r.note) { b.astrolabes = r.out; notes.push(r.note) }
  }
  if (mapDb.value && b.mapId) {
    const m = mapDb.value.sanitizeOne(b.mapId)
    if (m !== b.mapId) { b.mapId = m; notes.push('，主力地圖已不在本季輿圖上，已清除') }
  }
  return notes
}

let loading: Promise<void> | null = null
function load (force = false): Promise<void> {
  if (loading && !force) return loading
  if (phase.value === 'ready' && !force) return Promise.resolve()
  phase.value = 'loading'
  loadError.value = ''
  loading = (async () => {
    try {
      const idx = JSON.parse(await fetchText(BASE + 'index.json')) as AtlasIndex
      if (!idx?.active) throw new Error('index.json 沒有 active')
      index.value = idx
      const dir = `${BASE}versions/${idx.active}/`
      const [treeText, zhText, mechText] = await Promise.all([
        fetchText(dir + 'atlas_tree_poe1.json'),
        fetchText(dir + 'atlas_tree_zh.json').catch(() => null),
        fetchText(dir + 'atlas_mechanics.json').catch(() => null)
      ])
      const t = AtlasTree.parse(treeText)
      sprites.value = await Promise.all(t.sheets.map(s => loadImage(dir + s.file)))
      i18n.value = zhText ? AtlasI18n.parse(zhText) : null
      try { mechMap.value = mechText ? parseAtlasMechanics(mechText) : null } catch (e) { console.warn('[atlas] 機制分類載入失敗', e); mechMap.value = null }
      mechIdx.value = buildMechanicIndex(t, mechMap.value)
      // 目錄:載入失敗不擋樹,各面板顯示原因、已存的設定不動
      const errs: string[] = []
      const cat = async <T>(name: string, parse: (s: string) => T) => {
        try { return parse(await fetchText(BASE + name)) } catch (e) { errs.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); return null }
      }
      ;[astroDb.value, threadDb.value, mapDb.value] = await Promise.all([
        cat('astrolabes_poe1.json', s => AstrolabeDb.parse(s)),
        cat('threads_poe1.json', s => ThreadDb.parse(s)),
        cat('atlas_maps_poe1.json', s => AtlasMapDb.parse(s))
      ])
      catalogError.value = errs.join('\n')

      const [buildsText, uiText] = await Promise.all([
        Host.atlasBuildsLoad().catch(e => { console.warn('[atlas] 讀取專案失敗', e); return null }),
        Host.atlasUiLoad().catch(() => null)
      ])
      const st = parseAtlasUiState(uiText)
      ui.panelW = st.panelW
      ui.tab = st.tab
      ui.showZh = st.showZh
      const f = (buildsText ? parseBuildFile(buildsText) : null) ?? emptyBuildFile()
      lastSaved = buildsText ?? ''
      file.value = f
      tree.value = t
      const dropped = applyBuild(t, activeBuild(f))
      const notes = sanitizeCatalogs(activeBuild(f))
      notice.value = [dropped > 0 ? `這個配置存於舊版輿圖樹，${dropped} 個已不存在的節點已自動移除` : '', ...notes.map(n => n.replace(/^，/, ''))]
        .filter(Boolean).join('；')
      captureBuild()
      if (dropped > 0 || notes.length) saveSoon()
      phase.value = 'ready'
      bump()
    } catch (e) {
      loadError.value = e instanceof Error ? e.message : String(e)
      phase.value = 'error'
      console.warn('[atlas] 資料載入失敗', e)
    } finally {
      loading = null
    }
  })()
  return loading
}

// ---------------- 配點 ----------------

function flash (msg: string) {
  status.value = msg
  rejectAt.value = Date.now()
}

function rememberUndo () {
  if (tree.value) { undo = snapshot(tree.value); undoValid.value = true }
}

/** 配點模式點節點:沒配 → 最短路配到它;已配 → 連同依賴它的一起移除 */
function clickAlloc (idx: number) {
  const t = tree.value
  if (!t || mode.value !== 'alloc') return
  const n = t.nodes[idx]
  if (!n || n.kind === ATLAS_START) return
  if (n.alloc) {
    const lose = t.findRemoveSet(idx)
    rememberUndo()
    for (const v of lose) t.nodes[v].target = false
    t.remove(lose)
    status.value = `已移除 ${lose.length} 點`
    treeChanged()
    return
  }
  const add = t.findPathTo(idx)
  if (!add.length) { flash('無法從已配置的節點連到這裡'); return }
  const remain = t.totalPoints - t.usedPoints()
  if (add.length > remain) { flash(`點數不足：需要 ${add.length} 點，剩餘 ${remain} 點`); return }
  rememberUndo()
  t.alloc(add)
  n.target = true
  status.value = `已配置 ${add.length} 點 · 共 ${t.usedPoints()} 點`
  if (n.variants.length) variantPick.value = idx
  treeChanged()
}

/** 規劃模式:想要 → 不要 → 清除循環;右鍵(clear = true)清除。每次都重求最少點 */
function clickPlan (idx: number, clear = false) {
  const t = tree.value
  if (!t || mode.value !== 'plan') return
  const n = t.nodes[idx]
  if (!n || n.kind === ATLAS_START) return
  if (clear) {
    if (!n.target && !n.blocked) return
    n.target = n.blocked = false
    status.value = '已清除標記'
  } else if (!n.target && !n.blocked) { n.target = true; status.value = '標記為想要' } else if (n.target) { n.target = false; n.blocked = true; status.value = '標記為不要' } else { n.blocked = false; status.value = '已清除標記' }
  rememberUndo()
  const p = atlasPlanMinimal(t, t.targetIdx(), t.blockedIdx(), t.allocIdx())
  t.setAllocSet(p.nodes)
  if (p.unreachable.length) flash(`${status.value} · ${p.unreachable.length} 個想要的點被不要的點擋住，連不上`)
  else status.value += ` · 共 ${t.usedPoints()} 點${p.exact ? '' : '（近似解）'}`
  treeChanged()
}

function setVariant (idx: number, v: number) {
  const t = tree.value
  if (!t || mode.value === 'compare') return
  const n = t.nodes[idx]
  if (!n || !n.alloc || v < 0 || v >= n.variants.length || n.variant === v) return
  n.variant = v
  treeChanged()
}

function undoLast () {
  const t = tree.value
  if (!t || !undo || mode.value === 'compare') return
  restore(t, undo)
  undo = null
  undoValid.value = false
  status.value = '已復原'
  treeChanged()
}

const canCompress = computed(() => {
  void rev.value
  const t = tree.value
  return !!t && mode.value === 'alloc' && t.usedPoints() > 0
})

/** 壓縮到最少點:保留目標(沒有目標時推斷),中間繞路的小點改道 */
function compress () {
  const t = tree.value
  if (!t || !canCompress.value) return
  let targets = t.targetIdx()
  if (!targets.length) targets = atlasInferTargets(t)
  const before = t.usedPoints()
  const p = atlasPlanMinimal(t, targets, t.blockedIdx(), t.allocIdx())
  if (p.unreachable.length) { flash('有目標連不上起點，沒有壓縮'); return }
  if (p.points >= before) { status.value = `已經是最少點（${before} 點）`; return }
  rememberUndo()
  t.setAllocSet(p.nodes)
  for (const nd of t.nodes) nd.target = false
  for (const i of targets) t.nodes[i].target = true
  status.value = `已壓縮：${before} 點減為 ${p.points} 點（Ctrl+Z 可復原）${p.exact ? '' : '（近似解）'}`
  treeChanged()
}

function resetAlloc () {
  const t = tree.value
  if (!t || mode.value === 'compare') return
  rememberUndo()
  t.reset()
  status.value = '已清除所有配點'
  treeChanged()
}

// ---------------- 模式 ----------------

function setMode (m: AtlasMode) {
  const t = tree.value
  if (!t || m === mode.value) return
  if (mode.value === 'plan') { askPlanExit.value = true; return }
  if (m === 'plan') {
    planSnapshot = snapshot(t)
    undo = null
    undoValid.value = false
    mode.value = 'plan'
    status.value = ''
    bump()
    return
  }
  if (m === 'compare') void ensureCompare()
  mode.value = m
  bump()
}

/** 結束規劃:keep = 保留結果寫回專案;false = 回到進入規劃前的配置 */
function endPlan (keep: boolean) {
  const t = tree.value
  askPlanExit.value = false
  if (!t || mode.value !== 'plan') return
  if (!keep && planSnapshot) restore(t, planSnapshot)
  planSnapshot = null
  undo = null
  undoValid.value = false
  mode.value = 'alloc'
  status.value = keep ? '已保留規劃結果' : '已捨棄這次規劃'
  treeChanged()
}

// ---------------- 專案 ----------------

function switchBuild (i: number) {
  const t = tree.value
  if (!t || i === file.value.active || i < 0 || i >= file.value.builds.length || mode.value === 'plan') return
  captureBuild()
  file.value.active = i
  t.reset()
  const dropped = applyBuild(t, activeBuild(file.value))
  const notes = sanitizeCatalogs(activeBuild(file.value))
  notice.value = dropped > 0 ? `${dropped} 個已不存在的節點已自動移除` : notes.map(n => n.replace(/^，/, '')).join('；')
  undo = null
  undoValid.value = false
  treeChanged()
}

function newBuild (name: string) {
  if (mode.value === 'plan') return
  captureBuild()
  const i = addBuild(file.value, name.trim())
  file.value.active = -1
  switchBuild(i)
}

function renameBuild (name: string) {
  const n = name.trim()
  if (!n) return
  const b = activeBuild(file.value)
  if (b.name === n) return
  b.name = uniqueBuildName(file.value, n)
  saveSoon()
  bump()
}

function duplicateActive () {
  if (mode.value === 'plan') return
  captureBuild()
  const i = duplicateBuild(file.value, file.value.active)
  file.value.active = -1
  switchBuild(i)
}

function deleteActive () {
  if (mode.value === 'plan' || file.value.builds.length <= 1) return
  const i = file.value.active
  if (!removeBuild(file.value, i)) return
  file.value.active = -1
  switchBuild(Math.min(i, file.value.builds.length - 1))
}

/** 匯入一個專案(分享碼 / 匯出檔)成新專案並切過去 */
function importBuild (b: AtlasBuildEntry): void {
  if (mode.value === 'plan') return
  captureBuild()
  b.name = uniqueBuildName(file.value, b.name || '匯入的專案')
  file.value.builds.push(b)
  file.value.active = -1
  switchBuild(file.value.builds.length - 1)
  notice.value = `已匯入「${b.name}」` + (notice.value ? '；' + notice.value : '')
}

function importText (text: string): string | null {
  const s = text.trim()
  const r = s.startsWith('{') ? parseExportJson(s) : parseShareCode(s)
  if (!r.ok) return r.err
  importBuild(r.build)
  return null
}

function shareCode (): string {
  captureBuild()
  return buildShareCode(activeBuild(file.value), tree.value?.version ?? '')
}

function exportJson (): string {
  captureBuild()
  return exportBuildJson(activeBuild(file.value), tree.value?.version ?? '')
}

/** 星盤 / 綢帶 / 地圖 / 備註改了 */
function buildEdited () {
  saveSoon()
  bump()
}

function setShowZh (v: boolean) {
  ui.showZh = v
  saveUiSoon()
  bump()
}

function setPanelW (w: number) {
  ui.panelW = Math.round(w)
  saveUiSoon()
}

// ---------------- 版本比較 ----------------

async function ensureCompare () {
  const idx = index.value
  if (!idx || compareTree.value || diffError.value) { recomputeDiff(); return }
  if (!idx.compareBase || idx.compareBase === idx.active) { diffError.value = 'one'; return }
  try {
    const dir = `${BASE}versions/${idx.compareBase}/`
    const [tt, zt] = await Promise.all([fetchText(dir + 'atlas_tree_poe1.json'), fetchText(dir + 'atlas_tree_zh.json').catch(() => null)])
    compareTree.value = AtlasTree.parse(tt)
    compareI18n.value = zt ? AtlasI18n.parse(zt) : null
    // 新季中文缺的,從舊季同 id 同英文補(PobTools BackfillFrom)
    if (i18n.value && compareI18n.value && tree.value) backfillAtlasI18n(i18n.value, tree.value, compareI18n.value, compareTree.value)
  } catch (e) {
    diffError.value = e instanceof Error ? e.message : String(e)
  }
  recomputeDiff()
}

function recomputeDiff () {
  const a = compareTree.value; const b = tree.value; const idx = index.value
  if (!a || !b || !idx) { diff.value = null; return }
  const zh = ui.showZh
  diff.value = diffSwap.value
    ? computeAtlasTreeDiff(b, a, zh ? i18n.value : null, zh ? compareI18n.value : null, idx.active, idx.compareBase)
    : computeAtlasTreeDiff(a, b, zh ? compareI18n.value : null, zh ? i18n.value : null, idx.compareBase, idx.active)
}

function swapCompare () {
  diffSwap.value = !diffSwap.value
  recomputeDiff()
}

// ---------------- 面板衍生資料 ----------------

const zhOn = computed(() => ui.showZh && !!i18n.value)

const nodeName = (i: number): string => {
  const t = tree.value
  if (!t) return ''
  const n = t.nodes[i]
  return zhOn.value && i18n.value ? i18n.value.nodeName(n.id, n.name) : n.name
}
const statText = (s: string): string => zhOn.value && i18n.value ? i18n.value.statLine(s) : s

const searchKeys = computed(() => {
  void rev.value
  return tree.value ? atlasNodeSearchKeys(tree.value, i18n.value) : []
})
const searchHits = computed(() => atlasSearchNodes(searchKeys.value, search.value))

const statGroups = computed<StatAggGroup[]>(() => {
  void rev.value
  const t = tree.value
  if (!t) return []
  const agg = new StatAggregator()
  for (const n of t.nodes) {
    if (!n.alloc || n.kind === ATLAS_START) continue
    for (const s of nodeAggStats(n)) agg.add(s)
  }
  const z = i18n.value
  const groups = agg.build(zhOn.value && z ? (en: string) => z.aggLine(en) : null)
  const key = (g: StatAggGroup) => zhOn.value ? g.dispZh : g.dispEn
  return groups.slice().sort((a, b) => key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0)
})

/** 核心天賦 / 蟲洞 / 大點 / 小點(已配置,依英文名) */
const RANK: Record<number, number> = { 2: 0, 4: 1, 1: 2, 0: 3 }
const nodeGroups = computed<number[][]>(() => {
  void rev.value
  const t = tree.value
  const g: number[][] = [[], [], [], []]
  if (!t) return g
  t.nodes.forEach((n, i) => { if (n.alloc && n.kind !== ATLAS_START) g[RANK[n.kind] ?? 3].push(i) })
  for (const l of g) l.sort((a, b) => t.nodes[a].name < t.nodes[b].name ? -1 : t.nodes[a].name > t.nodes[b].name ? 1 : 0)
  return g
})

const points = computed(() => {
  void rev.value
  const t = tree.value
  if (!t) return { used: 0, total: 0, targets: 0 }
  return { used: t.usedPoints(), total: t.totalPoints, targets: t.targetIdx().length }
})

/** 已配的關鍵天賦「只能放一種綢帶」 */
const threadRules = computed(() => {
  void rev.value
  const t = tree.value
  const stats: string[] = []
  if (t) for (const n of t.nodes) if (n.alloc) stats.push(...nodeAggStats(n))
  return { singleTypeKeystone: threadSingleTypeFromStats(stats) }
})

function centerOn (idx: number) {
  focusReq.value = { idx, seq: (focusReq.value?.seq ?? 0) + 1 }
}

function toggleMech (id: string) {
  mechSel.value = mechSel.value === id ? '' : id
  if (!mechSel.value) return
  // 置中在離第一個叢集圖示最近的節點
  const t = tree.value
  const nodes = mechIdx.value.nodes.find(e => e.id === id)?.idx ?? []
  const m = mechIdx.value.masteries.get(id)?.[0]
  if (!t || !nodes.length) return
  let best = nodes[0]
  if (m != null) {
    const mx = t.masteries[m].x; const my = t.masteries[m].y
    let bd = Infinity
    for (const i of nodes) {
      const d = (t.nodes[i].x - mx) ** 2 + (t.nodes[i].y - my) ** 2
      if (d < bd) { bd = d; best = i }
    }
  }
  centerOn(best)
}

export function useAtlasStore () {
  return {
    phase, loadError, index, tree, i18n, mechMap, mechIdx, astroDb, threadDb, mapDb, catalogError, sprites, file, rev,
    mode, ui, status, rejectAt, notice, saveError, mechSel, search, focusReq, variantPick, askPlanExit, undoValid,
    compareTree, diff, diffError, diffSwap, zhOn, searchHits, statGroups, nodeGroups, points, threadRules, canCompress,
    exactCap: ATLAS_EXACT_TARGET_CAP,
    active: computed(() => { void rev.value; return activeBuild(file.value) }),
    load, clickAlloc, clickPlan, setVariant, undoLast, compress, resetAlloc, setMode, endPlan, switchBuild, newBuild,
    renameBuild, duplicateActive, deleteActive, importText, shareCode, exportJson, buildEdited, setShowZh, setPanelW,
    swapCompare, recomputeDiff, nodeName, statText, centerOn, toggleMech, saveNow,
    triggerTree: () => { if (tree.value) triggerRef(tree) }
  }
}
export type AtlasStore = ReturnType<typeof useAtlasStore>
