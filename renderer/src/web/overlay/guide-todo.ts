/**
 * 章節助手待辦打勾(2026-12-23,使用者:「預設自動勾選,然後手動為輔」、「不同角色不能混在一起」)。
 * 打勾規則在 core `campaign/todo.ts`,認角色與各角色的存檔在 `campaign/chars.ts`;這裡只負責接 Client.txt、存設定、把目前角色的進度給小卡。
 * - 開著時向 main 回讀:第一次從頭掃(建立每個角色),之後從上次登入那一行接續;程式沒開時的進度因此補得上。
 * - 手動點的優先於自動。
 */
import { computed, watch } from 'vue'
import { AppConfig } from '../Config'
import { Host } from '../background/IPC'
import { NEW_CHARACTER_AREA } from '../../../../core/src/campaign/guide'
import { todoItems, todoLineTexts, todoRev, type GuideLogEvent, type TodoItem } from '../../../../core/src/campaign/todo'
import { createCharTracker, curChar, emptyTodo, mergeScan, todoDone, type CharTracker, type GuideChar, type TodoSave } from '../../../../core/src/campaign/chars'
import { guideActive, guideArea, guideBlock, guideCharacter, guideData, guideLevel, guidePointer, guideProgress, guideSteps, guideUserMoves, setGuideProgress } from './guide-state'

const slot = () => AppConfig().game === 'poe2' ? 'poe2' as const : 'poe1' as const
const saved = (): TodoSave => AppConfig().campaignGuide.todo[slot()]

export const guideTodoItems = computed<TodoItem[]>(() => {
  const g = guideData.value
  return g ? todoItems(g, guideSteps.value) : []
})
const rev = computed(() => guideData.value ? todoRev(guideData.value) : '')

/** 這款遊戲記得的角色(最近玩的在前) */
export const guideChars = computed<GuideChar[]>(() => [...saved().chars].sort((a, b) => a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
export const guideChar = computed<GuideChar | null>(() => curChar(saved()))

export interface TodoView extends TodoItem { done: boolean }
/** 目前這一區的待辦(目前角色) */
export const guideBlockTodos = computed<TodoView[]>(() => {
  const n = guideBlock.value.length
  const from = guidePointer.value
  const c = saved().rev === rev.value ? guideChar.value : null
  return guideTodoItems.value.filter(it => it.idx >= from && it.idx < from + n).map(it => ({ ...it, done: todoDone(c, it.key) }))
})

let tracker: CharTracker | null = null
/** tracker 是哪一代的:換遊戲時設定先變、資料後到,不能把一代的角色寫進另一代 */
let trackerGame: 'poe1' | 'poe2' | null = null
/** 正在接遊戲記錄(回讀成功) */
let live = false
/** 已經算到 Client.txt 的哪個位置 */
let upTo = 0
/** 回讀停在登入畫面 → 下一個區域當成登入 */
let atLogin = false
/** 回讀期間收到的新事件、玩家的操作(回讀完照順序補上)、另一端(瀏覽器預覽)是否改過存檔 */
let waiting: GuideLogEvent[] | null = null
let queued: Array<(t: CharTracker) => void> = []
let dirty = false
let token = 0
/** 小卡目前顯示的角色 */
let shownId: string | null = null
let shownInfo = ''

const now = (): string => {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

const usable = (): boolean => tracker != null && trackerGame === slot()

function store (): void {
  if (!tracker || !usable()) return
  const next = tracker.save(rev.value)
  const all = AppConfig().campaignGuide.todo
  if (JSON.stringify(all[slot()]) !== JSON.stringify(next)) all[slot()] = next
}

/** 目前角色 → 小卡:換了角色(或 `force`)= 進度一起換;同一個角色只更新升級 */
function show (force = false): void {
  const c = tracker?.cur
  if (!tracker || !c || !usable()) return
  const info = `${c.name}|${c.cls}|${c.level}`
  const changed = c.id !== shownId
  if (!changed && !force) {
    if (info !== shownInfo && c.name != null && c.cls != null && c.level != null) guideLevel({ name: c.name, cls: c.cls, level: c.level })
    shownInfo = info
    return
  }
  const s = tracker.ptr == null ? null : guideSteps.value[tracker.ptr]
  // 不知道走到哪(只看過藏身處):同一個角色 / 第一次認出來的就沿用原本顯示的
  const step = s ? { act: s.act, i: s.i } : changed && shownId != null ? null : guideProgress()
  if (changed) console.log(`[guide] 目前角色:${c.level ? `等級 ${c.level}` : '等級未知'}、${step ? `第 ${step.act} 章` : '進度未知'}`)
  guideCharacter({ name: c.name, cls: c.cls, level: c.level, step }, changed)
  shownId = c.id
  shownInfo = info
}

function setTracker (s: TodoSave, resume: boolean, head: string): CharTracker {
  trackerGame = slot()
  return tracker = newTracker(s, resume, head)
}
function newTracker (s: TodoSave, resume: boolean, head: string): CharTracker {
  return createCharTracker(guideData.value!, guideSteps.value, guideTodoItems.value, s, { resume, head, first: guideProgress() })
}

/** 資料改版:打勾等下次讀得到記錄時重算,這裡只換版本(手動的對不上了,一起清掉) */
function current (s: TodoSave): TodoSave {
  return s.rev === rev.value || !s.rev ? s : { ...s, open: null, chars: s.chars.map(c => ({ ...c, auto: [], manual: {} })) }
}

/** 路線資料是目前這一代的(換遊戲時資料晚一步到) */
const dataReady = (): boolean => guideData.value != null && (guideData.value.game ?? 'poe1') === slot() && guideSteps.value.length > 0

/** 回讀 → 重算。遊戲沒開(沒有記錄可讀)= 看存檔 */
export async function syncGuideLog (): Promise<void> {
  const g = guideData.value
  if (!guideActive() || !g || !dataReady()) return
  const mine = ++token
  const old = saved().rev === rev.value ? saved() : { ...saved(), open: null }
  waiting = []
  dirty = false
  const seenPos = live ? upTo : -1
  let r: Awaited<ReturnType<typeof Host.readGuideLog>> = null
  try {
    r = await Host.readGuideLog({
      start: g.startArea ?? NEW_CHARACTER_AREA,
      lines: todoLineTexts(g),
      names: old.chars.flatMap(c => c.name ?? []),
      from: old.open && { pos: old.open.pos, head: old.open.head }
    })
  } catch (e) {
    console.warn('[guide] 回讀 Client.txt 失敗', e)
  }
  // 回讀期間換了遊戲 / 關掉 / 有更新的一次:這次的結果不能用
  if (mine !== token || !guideActive() || !dataReady() || guideData.value !== g) return
  // 另一端在這段時間改了存檔 → 以新的為準重來
  if (dirty) return await syncGuideLog()
  live = r != null
  shownId = saved().cur
  let t: CharTracker
  if (!r) {
    t = setTracker(current(old), false, '')
    upTo = 0
    atLogin = false
  } else {
    // 從記錄認出來過的角色,最後看到的時間
    const seen = old.rev === rev.value ? old.chars.filter(c => c.name ?? c.town ?? c.hideout).map(c => c.at).sort().at(-1) : null
    if (r.full && seen != null) {
      // 換了檔案 / 被清空:存檔的角色接著算,只看新的
      t = setTracker({ ...old, open: null }, false, r.head)
      for (const e of r.events) if (e.at > seen) t.apply(e)
    } else if (r.full) {
      const scan = newTracker(emptyTodo(), false, r.head)
      for (const e of r.events) scan.apply(e)
      const merged = mergeScan(scan.save(rev.value), old)
      // 最後一次登入再重放一次:之後才發現認錯角色時還原得了
      const from = r.events.findIndex(e => e.k === 'area' && e.login != null && e.login === merged.open?.pos)
      t = setTracker(merged, from !== -1, r.head)
      if (from !== -1) for (const e of r.events.slice(from)) t.apply(e)
      t.replayed()
    } else {
      t = setTracker(old, true, r.head)
      for (const e of r.events) t.apply(e)
      t.replayed()
      // 正在看另一隻(瀏覽器預覽選的)而遊戲沒有新動靜 → 繼續看那隻
      if (old.cur != null && (r.events.at(-1)?.pos ?? 0) <= seenPos) t.pick(old.cur, true)
    }
    upTo = r.upTo
    atLogin = r.atLogin
    console.log(`[guide] 記錄裡的角色:${t.save('').chars.length} 個`)
  }
  for (const op of queued) op(t)
  queued = []
  // 第一次用、記錄裡認不出角色:沿用小卡原本的進度
  if (t.cur) {
    show(true)
    const last = r?.events.findLast(e => e.k === 'area' && !e.virtual)
    if (last?.k === 'area' && t.cur.id === t.save('').open?.id) guideArea(last.area, t.ptr)
  }
  // 回讀期間收到的新事件要排在最後,小卡才不會被回讀到的舊區域拉回去
  const late = waiting ?? []
  waiting = null
  for (const e of late) if (e.pos > upTo) feed(e)
  store()
}

function feed (e: GuideLogEvent): void {
  if (!tracker) return
  upTo = e.pos
  if (e.k === 'area' && !e.virtual && atLogin) {
    atLogin = false
    if (e.login == null) e = { ...e, login: e.from ?? e.pos }
  }
  tracker.apply(e)
  show()
  if (e.k === 'area' && !e.virtual) guideArea(e.area, tracker.ptr)
}

/** main 送來的新事件 */
export function guideLogEvent (e: GuideLogEvent): void {
  if (waiting) { waiting.push(e); return }
  if (!live || !usable() || !guideActive() || e.pos <= upTo) return
  feed(e)
  store()
}

/** 玩家的操作:馬上做給畫面看;回讀中的話,讀完再對新的結果做一次 */
function act (op: (t: CharTracker) => void): void {
  if (!dataReady()) return
  if (!usable()) setTracker(current(saved()), false, '')
  op(tracker!)
  if (waiting) queued.push(op)
  store()
}

export function setGuideTodo (keys: string[], on: boolean): void {
  const at = now()
  const ptr = guidePointer.value
  act((t) => {
    const fresh = !t.cur
    t.toggle(keys, on, at)
    if (fresh) t.move(ptr, at)
  })
}

/** 玩家在小卡 / 設定頁選角色 */
export function pickGuideChar (id: string): void {
  act((t) => { t.pick(id, live) })
  show()
}

/** 「從第 1 章開始」:目前角色的進度與打勾都清掉;其他角色不動 */
export function resetGuide (): void {
  const at = now()
  if (!dataReady()) { setGuideProgress(null); return }
  act((t) => {
    if (!t.cur) t.move(0, at)
    t.reset(at)
  })
  show(true)
}

// 玩家自己跳進度 → 目前角色從那裡接著算
watch(guideUserMoves, () => {
  const at = now()
  const ptr = guidePointer.value
  act((t) => { t.move(ptr, at) })
}, { flush: 'sync' })

// 另一端(瀏覽器預覽 ↔ 遊戲內視窗)改了存檔:以對方的為準,不可拿這邊的舊狀態寫回去
watch(saved, (s) => {
  if (!tracker || !usable()) { if (waiting) dirty = true; return }
  const own = tracker.save(rev.value)
  if (JSON.stringify(s) === JSON.stringify(own)) return
  if (waiting) { dirty = true; return }
  if (!live) {
    // 沒在讀記錄的一端:照單全收(小卡的進度 / 等級在同一份設定裡,對方已經寫好)
    const c = setTracker(current(s), false, '').cur
    shownId = c?.id ?? null
    shownInfo = c ? `${c.name}|${c.cls}|${c.level}` : ''
  } else if (s.cur != null && JSON.stringify({ ...s, cur: null }) === JSON.stringify({ ...own, cur: null })) pickGuideChar(s.cur)
  else void syncGuideLog()
})

// 開啟功能 / 資料載好 / 換遊戲或路線選項(步驟變了)→ 重算。只看值:預覽端改別的設定會換掉整個 campaignGuide 物件,不必重讀
const options = computed(() => {
  const c = AppConfig().campaignGuide
  return JSON.stringify([guideActive(), slot(), guideSteps.value.length > 0, c.leagueStart, c.bandit, c.library])
})
watch([options, guideData], () => {
  token++
  tracker = null
  live = false
  waiting = null
  queued = []
  void syncGuideLog()
}, { immediate: true })
