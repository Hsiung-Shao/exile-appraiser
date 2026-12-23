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
import { guideActive, guideBlock, guideData, guideLevel, guideOffRoute, guidePointer, guideProgress, guideSteps, guideUserMoves, setGuideProgress } from './guide-state'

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

const now = (): string => {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

/** 回讀 → 重算。遊戲沒開(沒有記錄可讀)= 只接之後的新事件 */
export async function syncGuideLog (): Promise<void> {
  const g = guideData.value
  if (!guideActive() || !g || !guideSteps.value.length) return
  const mine = ++token
  const game = slot()
  waiting = []
  let r: Awaited<ReturnType<typeof Host.readGuideLog>> = null
  try {
    r = await Host.readGuideLog({ start: g.startArea ?? NEW_CHARACTER_AREA, lines: todoLineTexts(g) })
  } catch (e) {
    console.warn('[guide] 回讀 Client.txt 失敗', e)
  }
  // 回讀期間換了遊戲 / 關掉 / 有更新的一次:這次的結果不能用
  if (mine !== token || !guideActive() || slot() !== game || guideData.value !== g) return
  const steps = guideSteps.value
  const s = save()
  const jumpTo = s.jump ? steps.findIndex(x => x.act === s.jump!.act && x.i === s.jump!.i) : -1
  folder = createTodoFolder(g, steps, guideTodoItems.value, {
    after: s.after,
    seed: { done: s.rev === rev.value ? s.auto : [], ptr: guidePointer.value },
    jump: jumpTo === -1 ? null : { at: s.jump!.at, ptr: jumpTo }
  })
  for (const e of r?.events ?? []) folder.apply(e)
  // 沒有起點 = 這次什麼都沒讀到,回讀期間收到的全部要算
  upTo = folder.state.run != null ? r!.upTo : 0
  for (const e of waiting ?? []) if (e.pos > upTo) { upTo = e.pos; folder.apply(e) }
  waiting = null
  const { run, level } = folder.state
  // 同一輪先前打過的勾留著(換別的角色玩時,重算的位置可能比當時差)
  folder.settle(run != null && s.run === run && s.rev === rev.value ? s.auto : [])
  const ptr = folder.state.ptr
  // 程式沒開時走過的進度:換了一輪、或記錄走得比較前面才動小卡(第一次用、已經有進度的不當成換一輪)
  if (run != null && ptr != null && (s.after == null || run > s.after) && ((s.run != null && s.run !== run) || ptr > guidePointer.value)) {
    setGuideProgress({ act: steps[ptr].act, i: steps[ptr].i })
    guideOffRoute.value = null
  }
  folder.moveTo(guidePointer.value)
  if (run != null && level) guideLevel(level)
  store()
  if (r) console.log(`[guide] 自動打勾:${folder.state.done.size} / ${guideTodoItems.value.length} 項`)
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
  setGuideProgress(null)
  setSave({ ...emptyTodo(), rev: rev.value, after: now() })
  void syncGuideLog()
}

// 玩家自己跳進度 → 自動打勾從那裡接著算,並記下時間供下次回讀
watch(guideUserMoves, () => {
  const p = guideProgress()
  if (!p) return
  setSave({ ...save(), jump: { at: now(), act: p.act, i: p.i } })
  folder?.moveTo(guidePointer.value)
}, { flush: 'sync' })

// 開啟功能 / 資料載好 / 換遊戲或路線選項(步驟變了)→ 重算。只看值:預覽端改別的設定會換掉整個 campaignGuide 物件,不必重讀
const options = computed(() => {
  const c = AppConfig().campaignGuide
  return JSON.stringify([guideActive(), slot(), guideSteps.value.length > 0, c.leagueStart, c.bandit, c.library])
})
watch([options, guideData], () => {
  token++
  folder = null
  waiting = null
  void syncGuideLog()
}, { immediate: true })
