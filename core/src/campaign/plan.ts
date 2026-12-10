// 拓荒流派計畫(2026-12-06,使用者要求:讓實況主自己編「哪裡換哪些技能 + 備註」,做成分享碼 / 匯出檔給觀眾用)。
// - 計畫 = 一串階段;每階段有觸發點(到某區域 / 角色到某等級,兩者都設 = 都達到才算)、幾組技能連結、備註。
// - 目前階段 = 依清單順序最後一個已達到觸發點的階段(沒有觸發點的階段 = 一開始就算達到)。
// - 分享碼 = `EAPLAN1:` + base64url(gzip(JSON));匯出檔 = 同一份 JSON(縮排),匯入兩種都收。
// 零依賴(CompressionStream / atob / btoa 是瀏覽器與 Node 18+ 的全域)。

import type { FlatStep } from './guide'

export interface PlanTrigger {
  /** 路線上的區域 id(到了這一區或更後面就算達到);null = 不看區域 */
  area: string | null
  /** 角色等級(Client.txt 升級訊息);null = 不看等級 */
  level: number | null
}
export interface PlanLink {
  /** 寶石 key(`Gems/…`,同 guide.json `gems`);第一顆通常是主技能 */
  gems: string[]
  /** 這組連結的說明(例如「主技能」「光環」);可空 */
  label: string
}
export interface PlanNote { text: string, warn: boolean }
export interface PlanStage {
  id: string
  title: string
  at: PlanTrigger
  links: PlanLink[]
  notes: PlanNote[]
}
export interface LevelingPlan {
  v: 1
  /** 2026-12-11:哪一代的計畫(寶石 key 兩代不同);沒有 = PoE1(舊計畫 / 舊分享碼) */
  game?: 'poe2'
  name: string
  author: string
  /** 英文基礎職業名(只是標示;null = 不限) */
  cls: string | null
  stages: PlanStage[]
}

export const PLAN_LIMITS = { name: 60, author: 40, title: 60, label: 30, note: 300, stages: 60, links: 10, gems: 7, notes: 8, plans: 20 }
export const PLAN_CODE_PREFIX = 'EAPLAN1:'

const str = (v: unknown, max: number) => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : ''
/** `Gems/<底材>` 或變異寶石 `Gems/Alt/<gemeffects Id>` */
const GEM_RE = /^Gems\/(?:Alt\/)?\w+$/
const AREA_RE = /^\w{1,40}$/

function normTrigger (v: unknown): PlanTrigger {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const area = typeof o.area === 'string' && AREA_RE.test(o.area) ? o.area : null
  const lv = Number(o.level)
  return { area, level: Number.isInteger(lv) && lv >= 1 && lv <= 100 ? lv : null }
}

function normStage (v: unknown, i: number, used: Set<string>): PlanStage | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  let id = typeof o.id === 'string' && /^[\w-]{1,24}$/.test(o.id) ? o.id : `s${i}`
  while (used.has(id)) id += '_'
  used.add(id)
  const links = (Array.isArray(o.links) ? o.links : []).slice(0, PLAN_LIMITS.links).map((l): PlanLink | null => {
    if (!l || typeof l !== 'object') return null
    const r = l as Record<string, unknown>
    const gems = [...new Set((Array.isArray(r.gems) ? r.gems : []).filter((x): x is string => typeof x === 'string' && GEM_RE.test(x)))].slice(0, PLAN_LIMITS.gems)
    return gems.length ? { gems, label: str(r.label, PLAN_LIMITS.label) } : null
  }).filter((x): x is PlanLink => x != null)
  const notes = (Array.isArray(o.notes) ? o.notes : []).slice(0, PLAN_LIMITS.notes).map((n): PlanNote | null => {
    const r = (n && typeof n === 'object' ? n : {}) as Record<string, unknown>
    const text = typeof n === 'string' ? str(n, PLAN_LIMITS.note) : str(r.text, PLAN_LIMITS.note)
    return text ? { text, warn: r.warn === true } : null
  }).filter((x): x is PlanNote => x != null)
  return { id, title: str(o.title, PLAN_LIMITS.title), at: normTrigger(o.at), links, notes }
}

/** 任意 JSON → 計畫(壞欄位丟掉、超過上限截斷);不是計畫 → null */
export function normPlan (v: unknown): LevelingPlan | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (!Array.isArray(o.stages)) return null
  const used = new Set<string>()
  const stages = o.stages.slice(0, PLAN_LIMITS.stages).map((s, i) => normStage(s, i, used)).filter((x): x is PlanStage => x != null)
  const cls = typeof o.cls === 'string' && /^\w{1,20}$/.test(o.cls) ? o.cls : null
  const p: LevelingPlan = { v: 1, name: str(o.name, PLAN_LIMITS.name) || 'Plan', author: str(o.author, PLAN_LIMITS.author), cls, stages }
  if (o.game === 'poe2') p.game = 'poe2'
  return p
}

export function emptyPlan (name: string, game: 'poe1' | 'poe2' = 'poe1'): LevelingPlan {
  const p: LevelingPlan = { v: 1, name, author: '', cls: null, stages: [] }
  if (game === 'poe2') p.game = 'poe2'
  return p
}

/** 計畫是哪一代的 */
export function planGame (p: LevelingPlan): 'poe1' | 'poe2' {
  return p.game === 'poe2' ? 'poe2' : 'poe1'
}

// ---- 分享碼 / 匯出檔 ----

function toB64Url (bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function fromB64Url (s: string): Uint8Array {
  const b = s.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b + '='.repeat((4 - b.length % 4) % 4))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}
async function pipe (bytes: Uint8Array, t: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const buf = await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(t)).arrayBuffer()
  return new Uint8Array(buf)
}

export async function encodePlan (p: LevelingPlan): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(p))
  return PLAN_CODE_PREFIX + toB64Url(await pipe(json, new CompressionStream('gzip')))
}

/** 匯出檔內容(縮排 JSON,可以直接用文字編輯器看) */
export function planFileText (p: LevelingPlan): string {
  return JSON.stringify({ kind: 'exile-appraiser-leveling-plan', ...p }, null, 2) + '\n'
}

/** 分享碼或匯出檔內容 → 計畫;看不懂 → null。碼的上限 256 KB、解壓上限 1 MB */
export async function decodePlan (text: string): Promise<LevelingPlan | null> {
  const s = text.trim()
  if (!s || s.length > 256 * 1024) return null
  try {
    if (s.startsWith('{')) return normPlan(JSON.parse(s))
    const body = s.startsWith(PLAN_CODE_PREFIX) ? s.slice(PLAN_CODE_PREFIX.length) : s
    if (/[^A-Za-z0-9_\-\s]/.test(body)) return null
    const raw = await pipe(fromB64Url(body.replace(/\s+/g, '')), new DecompressionStream('gzip'))
    if (raw.length > 1024 * 1024) return null
    return normPlan(JSON.parse(new TextDecoder().decode(raw)))
  } catch { return null }
}

// ---- 拓荒時的階段判斷 ----

/** 區域在路線上第一次出現的位置;不在路線上 = -1 */
export function areaPosition (steps: FlatStep[], area: string): number {
  return steps.findIndex(s => s.step.area === area)
}

export function triggerReached (steps: FlatStep[], pointer: number, level: number | null, t: PlanTrigger): boolean {
  if (t.area) {
    const pos = areaPosition(steps, t.area)
    if (pos === -1 || pointer < pos) return false
  }
  if (t.level != null && (level == null || level < t.level)) return false
  return true
}

/** 目前階段索引(清單順序最後一個達到的);一個都沒達到 = -1 */
export function currentStage (plan: LevelingPlan, steps: FlatStep[], pointer: number, level: number | null): number {
  let cur = -1
  plan.stages.forEach((s, i) => { if (triggerReached(steps, pointer, level, s.at)) cur = i })
  return cur
}

/** 下一個還沒達到的階段(清單順序在目前之後) */
export function nextStage (plan: LevelingPlan, steps: FlatStep[], pointer: number, level: number | null): number {
  const cur = currentStage(plan, steps, pointer, level)
  for (let i = cur + 1; i < plan.stages.length; i++) if (!triggerReached(steps, pointer, level, plan.stages[i].at)) return i
  return -1
}

export function planGems (stage: PlanStage | undefined): string[] {
  return stage ? [...new Set(stage.links.flatMap(l => l.gems))] : []
}

/** 換到這個階段:相對上一階段新增 / 拿掉的寶石 */
export function stageDiff (plan: LevelingPlan, i: number): { add: string[], remove: string[] } {
  const now = planGems(plan.stages[i])
  const before = planGems(plan.stages[i - 1])
  return { add: now.filter(k => !before.includes(k)), remove: before.filter(k => !now.includes(k)) }
}

/** 整份計畫用到的寶石(依階段順序;給寶石計畫算「去哪裡拿」) */
export function allPlanGems (plan: LevelingPlan): string[] {
  return [...new Set(plan.stages.flatMap(s => planGems(s)))]
}

/** 依觸發點排序(區域在路線上的位置,其次等級;沒有觸發點的排最前面);穩定排序 */
export function sortStages (plan: LevelingPlan, steps: FlatStep[]): PlanStage[] {
  const key = (s: PlanStage) => [s.at.area ? Math.max(0, areaPosition(steps, s.at.area)) : -1, s.at.level ?? 0]
  return plan.stages.map((s, i) => ({ s, i, k: key(s) }))
    .sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.i - b.i)
    .map(x => x.s)
}
