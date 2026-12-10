/**
 * 輿圖專案存檔、匯出檔與分享碼(2026-12-09,移植 PobTools `atlas_persist.cpp`)。
 * - 存檔 `{format:"pobtools-atlas-builds", version, active, builds:[…]}`,格式與 PobTools 相同(可互相搬檔)。
 *   舊格式 `{version, alloc}` 讀成一個名為「預設」的專案。
 * - 匯出檔 `{format:"pobtools-atlas-build", version, name, alloc, …}`;分享碼 = `PTAT1|` + base64(匯出 JSON)。
 * - 本專案不移植「收益」:`profit` / `scarabs`(3.30 已移除)/ `mapPrice` / `cost` / `plannedMaps` 原樣保留
 *   (`passthrough`),跟 PobTools 互傳時不會被洗掉。
 */

export interface ThreadSlot { id: string, count: number }
export interface AstrolabePlacement { region: string, id: string }

export interface AtlasBuildEntry {
  name: string
  /** GGG 節點 id(不含起點) */
  alloc: number[]
  notes: string
  threads: ThreadSlot[]
  ritualVessels: number
  targets: number[]
  blocked: number[]
  /** 節點 id → effect id */
  variants: Record<number, number>
  astrolabes: AstrolabePlacement[]
  mapId: string
  /** 0 = 未指定、99 = 傳奇圖 */
  mapTier: number
  /** 本專案沒有 UI 的欄位,原樣保留(profit / scarabs 在專案內、mapPrice / cost / plannedMaps 只在存檔) */
  passthrough: Record<string, unknown>
}

export interface AtlasBuildFile {
  version: string
  active: number
  builds: AtlasBuildEntry[]
}

/** 專案內原樣保留的欄位(匯出檔 / 分享碼也帶) */
const EXTRA_PASSTHROUGH = ['scarabs', 'profit'] as const
/** 只在存檔保留的欄位 */
const FILE_PASSTHROUGH = ['mapPrice', 'cost', 'plannedMaps'] as const

export const ATLAS_DEFAULT_BUILD_NAME = '預設'
export const ATLAS_NEW_BUILD_NAME = '新專案'

export function emptyBuild (name = ATLAS_DEFAULT_BUILD_NAME): AtlasBuildEntry {
  return { name, alloc: [], notes: '', threads: [], ritualVessels: 0, targets: [], blocked: [], variants: {}, astrolabes: [], mapId: '', mapTier: 0, passthrough: {} }
}

export function emptyBuildFile (): AtlasBuildFile {
  return { version: '', active: 0, builds: [emptyBuild()] }
}

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)

function intArray (v: unknown): number[] {
  return Array.isArray(v) ? v.filter(isInt) : []
}

function parseExtras (obj: any, e: AtlasBuildEntry): void {
  e.notes = typeof obj.notes === 'string' ? obj.notes : ''
  e.threads = []
  if (Array.isArray(obj.threads)) {
    for (const t of obj.threads) {
      if (t == null || typeof t !== 'object' || typeof t.id !== 'string' || !t.id) continue
      e.threads.push({ id: t.id, count: isInt(t.n) ? t.n : 1 })
    }
  }
  e.ritualVessels = isInt(obj.vessels) ? obj.vessels : 0
  e.targets = intArray(obj.targets)
  e.blocked = intArray(obj.blocked)
  e.variants = {}
  if (obj.variants && typeof obj.variants === 'object' && !Array.isArray(obj.variants)) {
    for (const [k, v] of Object.entries(obj.variants)) {
      if (/^-?\d+$/.test(k) && isInt(v)) e.variants[Number(k)] = v
    }
  }
  e.astrolabes = []
  if (obj.astrolabes && typeof obj.astrolabes === 'object' && !Array.isArray(obj.astrolabes)) {
    for (const [k, v] of Object.entries(obj.astrolabes)) if (k && typeof v === 'string') e.astrolabes.push({ region: k, id: v })
  }
  e.mapId = typeof obj.map === 'string' ? obj.map : ''
  e.mapTier = isInt(obj.mapTier) ? obj.mapTier : 0
  for (const k of EXTRA_PASSTHROUGH) if (obj[k] !== undefined) e.passthrough[k] = obj[k]
}

function writeExtras (obj: Record<string, unknown>, e: AtlasBuildEntry): void {
  if (e.notes) obj.notes = e.notes
  if (e.passthrough.scarabs !== undefined) obj.scarabs = e.passthrough.scarabs
  if (e.threads.length) obj.threads = e.threads.map(t => ({ id: t.id, n: t.count }))
  if (e.ritualVessels > 0) obj.vessels = e.ritualVessels
  if (e.targets.length) obj.targets = [...e.targets]
  if (e.blocked.length) obj.blocked = [...e.blocked]
  const vk = Object.keys(e.variants)
  if (vk.length) {
    const v: Record<string, number> = {}
    for (const k of vk.map(Number).sort((a, b) => a - b)) v[String(k)] = e.variants[k]
    obj.variants = v
  }
  if (e.astrolabes.length) {
    const a: Record<string, string> = {}
    for (const p of e.astrolabes) if (p.region && p.id && !(p.region in a)) a[p.region] = p.id
    if (Object.keys(a).length) obj.astrolabes = a
  }
  if (e.mapId) obj.map = e.mapId
  if (e.mapTier > 0) obj.mapTier = e.mapTier
  if (e.passthrough.profit !== undefined) obj.profit = e.passthrough.profit
}

/** 解析存檔;格式不對回 null */
export function parseBuildFile (text: string): AtlasBuildFile | null {
  let doc: any
  try { doc = JSON.parse(text) } catch { return null }
  if (doc == null || typeof doc !== 'object') return null
  if (Array.isArray(doc.builds)) {
    const builds: AtlasBuildEntry[] = []
    for (const b of doc.builds) {
      if (b == null || typeof b !== 'object' || !Array.isArray(b.alloc)) return null
      const e = emptyBuild(typeof b.name === 'string' && b.name ? b.name : ATLAS_DEFAULT_BUILD_NAME)
      e.alloc = intArray(b.alloc)
      parseExtras(b, e)
      for (const k of FILE_PASSTHROUGH) if (b[k] !== undefined) e.passthrough[k] = b[k]
      builds.push(e)
    }
    if (!builds.length) return null
    const f: AtlasBuildFile = { version: typeof doc.version === 'string' ? doc.version : '', active: isInt(doc.active) ? doc.active : 0, builds }
    clampActive(f)
    return f
  }
  if (Array.isArray(doc.alloc)) {
    const e = emptyBuild()
    e.alloc = intArray(doc.alloc)
    parseExtras(doc, e)
    return { version: typeof doc.version === 'string' ? doc.version : '', active: 0, builds: [e] }
  }
  return null
}

export function serializeBuildFile (f: AtlasBuildFile): string {
  return JSON.stringify({
    format: 'pobtools-atlas-builds',
    version: f.version,
    active: f.active,
    builds: f.builds.map(b => {
      const e: Record<string, unknown> = { name: b.name, alloc: [...b.alloc] }
      writeExtras(e, b)
      for (const k of FILE_PASSTHROUGH) if (b.passthrough[k] !== undefined) e[k] = b.passthrough[k]
      return e
    })
  })
}

function clampActive (f: AtlasBuildFile): void {
  if (!f.builds.length) f.builds.push(emptyBuild())
  if (f.active < 0) f.active = 0
  if (f.active >= f.builds.length) f.active = f.builds.length - 1
}

export function activeBuild (f: AtlasBuildFile): AtlasBuildEntry {
  clampActive(f)
  return f.builds[f.active]
}

export function uniqueBuildName (f: AtlasBuildFile, want: string): string {
  const taken = (n: string) => f.builds.some(b => b.name === n)
  if (!taken(want)) return want
  for (let i = 2; i < 1000; i++) {
    const cand = `${want} (${i})`
    if (!taken(cand)) return cand
  }
  return want
}

/** 新增空專案,回傳索引 */
export function addBuild (f: AtlasBuildFile, name = ''): number {
  f.builds.push(emptyBuild(uniqueBuildName(f, name || ATLAS_NEW_BUILD_NAME)))
  return f.builds.length - 1
}

export function cloneBuild (b: AtlasBuildEntry): AtlasBuildEntry {
  return JSON.parse(JSON.stringify(b))
}

export function duplicateBuild (f: AtlasBuildFile, idx: number): number {
  if (idx < 0 || idx >= f.builds.length) return -1
  const copy = cloneBuild(f.builds[idx])
  copy.name = uniqueBuildName(f, copy.name + '（複製）')
  f.builds.push(copy)
  return f.builds.length - 1
}

/** 最後一個專案不能刪 */
export function removeBuild (f: AtlasBuildFile, idx: number): boolean {
  if (idx < 0 || idx >= f.builds.length || f.builds.length <= 1) return false
  f.builds.splice(idx, 1)
  if (f.active >= f.builds.length) f.active = f.builds.length - 1
  else if (f.active > idx) f.active--
  return true
}

export function exportBuildJson (b: AtlasBuildEntry, treeVersion: string): string {
  const doc: Record<string, unknown> = { format: 'pobtools-atlas-build', version: treeVersion, name: b.name, alloc: [...b.alloc] }
  writeExtras(doc, b)
  return JSON.stringify(doc)
}

export type ParseResult = { ok: true, build: AtlasBuildEntry } | { ok: false, err: string }

export function parseExportJson (text: string): ParseResult {
  let doc: any
  try { doc = JSON.parse(text) } catch (e) { return { ok: false, err: 'JSON 解析失敗: ' + (e as Error).message } }
  const fmt = doc != null && typeof doc === 'object' && typeof doc.format === 'string' ? doc.format : ''
  if (fmt !== 'pobtools-atlas-build') {
    if (fmt === 'pobtools-atlas-builds') return { ok: false, err: '這是完整存檔而不是單一專案的匯出檔' }
    return { ok: false, err: '不是 PobTools 輿圖專案匯出檔（format 欄位不符）' }
  }
  if (!Array.isArray(doc.alloc)) return { ok: false, err: '匯出檔缺少 alloc 陣列' }
  const e = emptyBuild(typeof doc.name === 'string' && doc.name ? doc.name : '匯入的專案')
  e.alloc = intArray(doc.alloc)
  parseExtras(doc, e)
  return { ok: true, build: e }
}

const SHARE_PREFIX = 'PTAT1|'

function utf8ToBase64 (s: string): string {
  const bytes = new TextEncoder().encode(s)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

function base64ToUtf8 (b64: string): string | null {
  try {
    const bin = atob(b64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch { return null }
}

export function buildShareCode (b: AtlasBuildEntry, treeVersion: string): string {
  return SHARE_PREFIX + utf8ToBase64(exportBuildJson(b, treeVersion))
}

export function parseShareCode (code: string): ParseResult {
  const s = code.replace(/[ \t\r\n]/g, '')
  if (!s.startsWith(SHARE_PREFIX)) return { ok: false, err: '不是 PobTools 輿圖分享碼（缺少 PTAT1 前綴）' }
  const json = base64ToUtf8(s.slice(SHARE_PREFIX.length))
  if (json == null) return { ok: false, err: '分享碼的 base64 內容無法解碼' }
  return parseExportJson(json)
}

/** 面板記憶:右側欄寬(CSS px,0 = 預設)與目前分頁 */
export interface AtlasUiState { panelW: number, tab: string, showZh: boolean }

export function parseAtlasUiState (text: string | null): AtlasUiState {
  const out: AtlasUiState = { panelW: 0, tab: 'build', showZh: true }
  if (!text) return out
  try {
    const j = JSON.parse(text)
    if (typeof j.panelW === 'number' && j.panelW >= 0) out.panelW = Math.round(j.panelW)
    if (typeof j.tab === 'string') out.tab = j.tab
    if (typeof j.showZh === 'boolean') out.showZh = j.showZh
  } catch {}
  return out
}
