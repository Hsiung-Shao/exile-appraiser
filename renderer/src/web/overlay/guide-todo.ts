/**
 * 章節助手待辦打勾(2026-12-23,使用者:「預設自動勾選,然後手動為輔」)。判斷規則在 core `campaign/todo.ts`。
 * - 開著時向 main 回讀 Client.txt 這一輪(最近一次進入第 1 章起點之後)的事件,之後逐筆接新的;程式沒開時的進度因此補得上。
 * - 回讀失敗 / 記錄裡沒有起點 = 從設定檔存的繼續加,不清掉。
 * - 手動點的優先於自動;換一輪(新角色)一起清掉。
 */
import { computed, watch } from 'vue'
import { AppConfig } from '../Config'
import { Host } from '../background/IPC'
import { NEW_CHARACTER_AREA } from '../../../../core/src/campaign/guide'
import {
  createTodoFolder, emptyTodo, mergeTodo, todoDone, todoItems, todoLineTexts, todoRev, toggleTodo,
  type GuideLogEvent, type TodoItem, type TodoSave
} from '../../../../core/src/campaign/todo'
import { guideActive, guideBlock, guideData, guideLevel, guidePointer, guideSteps, setGuideProgress } from './guide-state'

const slot = () => AppConfig().game === 'poe2' ? 'poe2' as const : 'poe1' as const
const save = (): TodoSave => AppConfig().campaignGuide.todo[slot()]
const setSave = (v: TodoSave) => { AppConfig().campaignGuide.todo[slot()] = v }

export const guideTodoItems = computed<TodoItem[]>(() => {
  const g = guideData.value
  return g ? todoItems(g, guideSteps.value) : []
})
const rev = computed(() => guideData.value ? todoRev(guideData.value) : '')

export interface TodoView extends TodoItem { done: boolean }
const view = (it: TodoItem): TodoView => ({ ...it, done: save().rev === rev.value && todoDone(save(), it.key) })

/** 目前這一區的待辦 */
export const guideBlockTodos = computed<TodoView[]>(() => {
  const n = guideBlock.value.length
  const from = guidePointer.value
  return guideTodoItems.value.filter(it => it.idx >= from && it.idx < from + n).map(view)
})

export function setGuideTodo (keys: string[], on: boolean): void {
  const s = save()
  setSave(toggleTodo(s.rev === rev.value ? s : { ...emptyTodo(), rev: rev.value, after: s.after }, keys, on))
}

let folder: ReturnType<typeof createTodoFolder> | null = null
/** 已經算到 Client.txt 的哪個位置 */
let upTo = 0
/** 回讀期間收到的新事件 */
let waiting: GuideLogEvent[] | null = null
let token = 0

function store (): void {
  if (!folder) return
  const cur = save()
  const next = mergeTodo(cur, folder.state, rev.value)
  if (cur.rev === next.rev && cur.run === next.run && cur.auto.length === next.auto.length && next.auto.every(k => cur.auto.includes(k))) return
  setSave(next)
}

/** 回讀 → 重算。遊戲沒開(沒有記錄可讀)= 只接之後的新事件 */
export async function syncGuideLog (): Promise<void> {
  const g = guideData.value
  const steps = guideSteps.value
  if (!guideActive() || !g || !steps.length) return
  const mine = ++token
  waiting = []
  let r: Awaited<ReturnType<typeof Host.readGuideLog>> = null
  try {
    r = await Host.readGuideLog({ start: g.startArea ?? NEW_CHARACTER_AREA, lines: todoLineTexts(g) })
  } catch (e) {
    console.warn('[guide] 回讀 Client.txt 失敗', e)
  }
  if (mine !== token) return
  const s = save()
  folder = createTodoFolder(g, steps, guideTodoItems.value, { after: s.after, seed: { done: s.rev === rev.value ? s.auto : [], ptr: guidePointer.value } })
  for (const e of r?.events ?? []) folder.apply(e)
  upTo = r?.upTo ?? 0
  const { run, ptr, level } = folder.state
  // 程式沒開時走過的進度:換了一輪、或記錄走得比較前面才動(使用者往前調過的不拉回來)
  if (run != null && ptr != null && (s.after == null || run > s.after) && (s.run !== run || ptr > guidePointer.value)) {
    setGuideProgress({ act: steps[ptr].act, i: steps[ptr].i })
  }
  if (run != null && level) guideLevel(level)
  store()
  if (r) console.log(`[guide] 自動打勾:${folder.state.done.size} / ${guideTodoItems.value.length} 項`)
  const late = waiting ?? []
  waiting = null
  for (const e of late) guideLogEvent(e)
}

/** main 送來的新事件 */
export function guideLogEvent (e: GuideLogEvent): void {
  if (waiting) { waiting.push(e); return }
  if (!folder || !guideActive() || e.pos <= upTo) return
  upTo = e.pos
  folder.apply(e)
  store()
}

/** 「從第 1 章開始」:進度與打勾都清掉;之前的記錄不再算 */
export function resetGuide (): void {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  setGuideProgress(null)
  setSave({ ...emptyTodo(), rev: rev.value, after: `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` })
  void syncGuideLog()
}

// 開啟功能 / 資料載好 / 換路線設定(步驟變了)→ 重算
watch(() => [guideActive(), guideSteps.value] as const, ([on, steps]) => {
  folder = null
  if (on && steps.length) void syncGuideLog()
}, { immediate: true })
