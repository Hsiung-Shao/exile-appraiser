// 章節助手:每個角色各一份進度與待辦(2026-12-23,使用者:「任務給的獎勵是根據不同角色來計算的,不能混在一起」)。
// Client.txt 沒有「目前是哪個角色」,但有兩件可靠的事(使用者兩代記錄 625 次登入驗證,沒有一次混到兩隻):
//   1. 換角色一定先回登入 / 選角畫面 → 一次登入(`area.login`)之後的事件都屬於同一個角色;
//   2. 自己升級 / 死亡的訊息有角色名。
// 所以:登入時先猜(起點 = 新角色;否則最後去過那個城鎮 / 藏身處的、最近玩的那個),等到有名字才確定;
// 猜錯 = 這次登入的事件整段改算給正確的角色,猜錯的那個還原成登入前的樣子。
// 零依賴:main 與 renderer 都能 import。
import { indexOfRef, routeArea, NEW_CHARACTER_AREA, type FlatStep, type GuideData, type StepRef } from './guide'
import { createTodoFolder, type GuideLogEvent, type TodoFolder, type TodoItem } from './todo'

export interface GuideChar {
  /** 第一次看到這個角色的時間 */
  id: string
  /** 還沒升級 / 死亡過 = null */
  name: string | null
  /** 記錄裡的職業 / 昇華名 */
  cls: string | null
  level: number | null
  /** 還沒離開過起點區 */
  fresh: boolean
  /** 走到哪一步(null = 還沒進過路線上的區域) */
  step: StepRef | null
  /** 最後去過的城鎮與藏身處(登入會回到其中一個:PoE1 = 城鎮、PoE2 = 上次所在);猜角色用 */
  town: string | null
  hideout: string | null
  /** 最後一次有動靜的時間 */
  at: string
  auto: string[]
  /** 手動覆寫(優先於自動) */
  manual: Record<string, boolean>
}

/** 玩家動手的那一刻:`pos` = 當時算到 Client.txt 的位置;沒在讀記錄(遊戲沒開、瀏覽器預覽)= null,改用時間 */
export interface GuideMark { at: string, pos: number | null }

/** 目前這次登入:重開程式時從這裡重讀,之後才發現認錯角色也能還原 */
export interface GuideOpen {
  id: string
  /** 登入那一行在 Client.txt 的位置;`head` = 檔案第一行的時間(認是不是同一個檔) */
  pos: number
  head: string
  /** 這次登入才建立的角色 */
  created: boolean
  /** 這次登入中玩家自己調過進度(`reset` = 最近一次從頭開始):重讀時這之前的不再算,從 `base` 接著 */
  op: GuideMark & { step: StepRef | null, reset: GuideMark | null, base: GuideChar } | null
  /** 已經看到名字,確定是這個角色 */
  sure: boolean
  /** 登入前的樣子(認錯時還原) */
  before: GuideChar
}

export interface TodoSave {
  /** 資料版本(`todoRev`);不同 = 打勾清掉、從記錄重算 */
  rev: string
  cur: string | null
  chars: GuideChar[]
  open: GuideOpen | null
}

/** 最多留幾個角色(最久沒玩的先丟) */
export const GUIDE_CHARS_MAX = 12
export const emptyTodo = (): TodoSave => ({ rev: '', cur: null, chars: [], open: null })

export const newChar = (id: string, o: Partial<GuideChar> = {}): GuideChar =>
  ({ id, name: null, cls: null, level: null, fresh: false, step: null, town: null, hideout: null, at: id, auto: [], manual: {}, ...o })

export const curChar = (s: TodoSave): GuideChar | null => s.chars.find(c => c.id === s.cur) ?? null
export const todoDone = (c: GuideChar | null, key: string): boolean => c ? c.manual[key] ?? c.auto.includes(key) : false

const KEY_RE = /^\d{1,2}:\d{1,3}:\d{1,2}$/
const str = (x: unknown, max = 60): string | null => typeof x === 'string' && x.length > 0 && x.length <= max ? x : null
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' ? x : {}) as Record<string, unknown>

function normMark (v: unknown): GuideMark | null {
  const o = obj(v)
  const at = str(o.at)
  return at == null ? null : { at, pos: Number.isInteger(o.pos) ? o.pos as number : null }
}

function normStep (v: unknown): StepRef | null {
  const st = obj(v)
  return Number.isInteger(st.act) && Number.isInteger(st.i) ? { act: st.act as number, i: st.i as number } : null
}

function normChar (v: unknown): GuideChar | null {
  const o = obj(v)
  const id = str(o.id)
  if (id == null) return null
  return {
    id,
    name: str(o.name),
    cls: str(o.cls),
    level: Number.isInteger(o.level) && (o.level as number) >= 1 && (o.level as number) <= 100 ? o.level as number : null,
    fresh: o.fresh === true,
    step: normStep(o.step),
    town: str(o.town),
    hideout: str(o.hideout),
    at: str(o.at) ?? id,
    auto: Array.isArray(o.auto) ? o.auto.filter((k): k is string => typeof k === 'string' && KEY_RE.test(k)) : [],
    manual: Object.fromEntries(Object.entries(obj(o.manual)).filter((e): e is [string, boolean] => KEY_RE.test(e[0]) && typeof e[1] === 'boolean'))
  }
}

export function normTodo (v: unknown): TodoSave {
  const o = obj(v)
  const chars = (Array.isArray(o.chars) ? o.chars : []).map(normChar).filter((c): c is GuideChar => c != null).slice(0, GUIDE_CHARS_MAX)
  const p = obj(o.open)
  const before = normChar(p.before)
  const m = obj(p.op)
  const base = normChar(m.base)
  const mark = normMark(m)
  const op = base && mark ? { ...mark, step: normStep(m.step), reset: normMark(m.reset), base } : null
  const open = before && chars.some(c => c.id === p.id) && Number.isInteger(p.pos) && typeof p.head === 'string'
    ? { id: p.id as string, pos: p.pos as number, head: p.head.slice(0, 40), created: p.created === true, op, sure: p.sure === true, before }
    : null
  return { rev: str(o.rev) ?? '', cur: chars.some(c => c.id === o.cur) ? o.cur as string : null, chars, open }
}

const copy = (c: GuideChar): GuideChar => ({ ...c, auto: [...c.auto], manual: { ...c.manual } })
const copyOpen = (o: GuideOpen): GuideOpen => ({ ...o, op: o.op && { ...o.op, reset: o.op.reset && { ...o.op.reset }, base: copy(o.op.base) }, before: copy(o.before) })
/** 劇情區域屬於第幾章;不是劇情區 = null */
const actOf = (area: string): number | null => Number(/^(?:[12]_|G)(\d+)_/.exec(area)?.[1] ?? 0) || null

export interface CharTracker {
  readonly cur: GuideChar | null
  /** 目前角色走到的步驟 */
  readonly ptr: number | null
  apply: (e: GuideLogEvent) => void
  /** 上次登入重放完了,接下來是新的事件 */
  replayed: () => void
  /** 玩家在畫面上選角色;正在玩(`live`)而且還沒確認是誰 → 這次登入整段改算給它,否則只是看,遊戲有動靜就回到正在玩的那隻 */
  pick: (id: string, live: boolean) => void
  /** 玩家自己跳進度;`now` 之前的事件不再重算 */
  move: (ptr: number, now: string) => void
  /** 目前角色從頭開始:進度與打勾清掉 */
  reset: (now: string) => void
  toggle: (keys: string[], on: boolean, now: string) => void
  save: (rev: string) => TodoSave
}

/**
 * `save` 裡已經有這次登入的結果 → 傳 `resume: true` = 先還原到登入前,再由呼叫端重放那次登入之後的事件。
 * `head` = 目前這個 Client.txt 的第一行時間;`first` = 一個角色都還不認得時,第一個角色沿用的進度(舊版只有一份進度)。
 */
export function createCharTracker (g: GuideData, steps: FlatStep[], items: TodoItem[], s: TodoSave, opts: { resume: boolean, head: string, first?: StepRef | null }): CharTracker {
  const start = g.startArea ?? NEW_CHARACTER_AREA
  let chars = s.chars.map(copy)
  let open = s.open && copyOpen(s.open)
  let cur: GuideChar | null = chars.find(c => c.id === (opts.resume && open ? open.id : s.cur)) ?? null
  /** 這次登入到目前為止的事件(認錯角色時重放) */
  let events: GuideLogEvent[] = []
  /** 還在重放上次登入(`resume` 之後、`replayed()` 之前) */
  let replaying = opts.resume && s.open != null
  let lastPos: number | null = null
  const until = (e: GuideLogEvent, m: GuideMark) => m.pos != null ? e.pos <= m.pos : e.at <= m.at
  let folder: TodoFolder | null = null

  const refOf = (ptr: number | null): StepRef | null => ptr == null ? null : { act: steps[ptr].act, i: steps[ptr].i }
  const load = (c: GuideChar | null) => {
    cur = c
    folder = c && createTodoFolder(g, steps, items, { done: c.auto, ptr: c.step && indexOfRef(steps, c.step) })
  }
  const flush = () => {
    if (!cur || !folder) return
    cur.auto = [...folder.state.done]
    cur.step = refOf(folder.state.ptr)
  }
  if (opts.resume && open && cur) {
    Object.assign(cur, copy(open.op?.base ?? open.before), { id: cur.id, manual: cur.manual })
  }
  load(cur)

  /** 套用一件屬於目前角色的事 */
  const feed = (e: GuideLogEvent) => {
    if (!cur || !folder) return
    cur.at = e.at
    if (e.k === 'area') {
      const area = routeArea(g, e.area)
      if (e.virtual) { /* 還沒真的進去 */ } else if (/hideout/i.test(area)) cur.hideout = area
      else if (/town/i.test(area)) cur.town = area
      if (area !== start) cur.fresh = false
    }
    folder.apply(e)
  }

  const login = (e: GuideLogEvent & { k: 'area' }) => {
    flush()
    const area = routeArea(g, e.area)
    const recent = [...chars].sort((a, b) => a.at < b.at ? 1 : a.at > b.at ? -1 : 0)
    let c: GuideChar | undefined
    // 起點:剛才那隻還沒離開過起點 = 接著玩,否則是新角色
    if (area === start) c = recent[0]?.fresh ? recent[0] : undefined
    else {
      // 登入會回到最後的城鎮 / 藏身處;對不上時取最近玩的,但還沒走到那一章的不可能
      const act = actOf(area)
      c = recent.find(x => x.town === area || x.hideout === area) ??
        recent.find(x => act == null || x.step == null || x.step.act >= act)
    }
    const created = c == null
    if (!c) {
      c = newChar(uniqueId(e.at), area === start ? { fresh: true, level: 1, step: refOf(0) } : { step: chars.length ? null : opts.first ?? null })
      chars.push(c)
    }
    load(c)
    events = []
    open = { id: c.id, pos: e.login ?? 0, head: opts.head, created, op: null, sure: false, before: copy(c) }
  }
  const uniqueId = (at: string): string => {
    let id = at
    for (let n = 2; chars.some(c => c.id === id); n++) id = `${at} #${n}`
    return id
  }

  /** 這次登入其實是 `to`:原本那隻還原成登入前,這次登入的事件、玩家調的進度、手動打的勾都改算給 `to` */
  const reassign = (to: GuideChar) => {
    if (!cur || to === cur) return
    flush()
    const from = cur
    const was = open?.before.manual ?? from.manual
    const moved = [...new Set([...Object.keys(was), ...Object.keys(from.manual)])]
      .filter(k => was[k] !== from.manual[k]).map(k => [k, todoDone(from, k)] as const)
    if (open?.created) chars = chars.filter(c => c !== from)
    else if (open) Object.assign(from, copy(open.before), { id: from.id })
    const before = copy(to)
    load(to)
    const op = open?.op ?? null
    let left = events
    const upTo = (m: GuideMark) => {
      const n = left.findIndex(e => !until(e, m))
      for (const e of n === -1 ? left : left.slice(0, n)) feed(e)
      left = n === -1 ? [] : left.slice(n)
    }
    if (op) {
      if (op.reset) {
        upTo(op.reset)
        Object.assign(to, { auto: [], manual: {}, step: refOf(0) })
        load(to)
      }
      upTo(op)
      if (op.step) folder!.moveTo(indexOfRef(steps, op.step))
      flush()
    }
    if (open) open = { ...open, id: to.id, created: false, op: op && { ...op, base: copy(to) }, before }
    for (const e of left) feed(e)
    flush()
    for (const [k, on] of moved) mark(to, k, on)
  }
  const mark = (c: GuideChar, k: string, on: boolean) => {
    if (c.auto.includes(k) === on) delete c.manual[k]
    else c.manual[k] = on
  }

  const identify = (name: string, lv: { cls: string, level: number } | null) => {
    if (!cur) return
    if (cur.name !== name) {
      const other = chars.find(c => c !== cur && c.name === name)
      // 起點開始、剛升 2 級 = 新角色(舊的同名角色已經刪掉了)
      const isNew = cur.name == null && lv?.level === 2 && (open?.created || cur.fresh)
      if (other && !isNew) reassign(other)
      else if (cur.name == null || isNew) {
        if (other) chars = chars.filter(c => c !== other)
        cur.name = name
      } else if (lv) {
        // 沒看過的名字:這次登入是另一隻(記錄裡沒有它的起點)
        const first = events.find(e => e.k === 'area')
        const fresh = first?.k === 'area' && routeArea(g, first.area) === start
        const c = newChar(uniqueId(events[0]?.at ?? cur.at), { name, ...(fresh ? { fresh, step: refOf(0) } : {}) })
        chars.push(c)
        reassign(c)
        if (open) open.created = true
      }
    }
    if (open && cur?.name === name) open.sure = true
    if (lv && cur) { cur.cls = lv.cls; cur.level = lv.level }
  }

  /** 正在看的不是這次登入的角色 */
  const viewing = (): boolean => open != null && cur != null && open.id !== cur.id && chars.some(c => c.id === open!.id)

  const apply = (e: GuideLogEvent): void => {
    lastPos = e.pos
    if (replaying && open?.op && until(e, open.op)) {
      // 已經算在 base 裡;留著,之後才發現認錯角色時要重放。人在哪一區仍要跟上
      if (e.k !== 'level' && e.k !== 'name') events.push(e)
      if (e.k === 'area' && !e.virtual) folder?.place(e.area)
      return
    }
    if (viewing()) { flush(); load(chars.find(c => c.id === open!.id) ?? cur) }
    if (e.k === 'area' && (e.login != null || !cur)) {
      // 重讀這次登入的第一行 = 已經知道是誰,不用再猜
      if (!(replaying && cur && open && open.head === opts.head && open.pos === e.login)) login(e)
    }
    if (e.k === 'level') { identify(e.name, e); if (cur) cur.at = e.at } else if (e.k === 'name') identify(e.name, null)
    else if (cur) { events.push(e); feed(e) }
  }

  /** 玩家動過手 → 重讀時之前的不再算 */
  const settle = (at: string, reset: boolean) => {
    flush()
    if (viewing() || !cur || open?.id !== cur.id) return
    const mark = { at, pos: lastPos }
    open = { ...open, op: { ...mark, step: cur.step, reset: reset ? mark : open.op?.reset ?? null, base: copy(cur) } }
  }

  return {
    get cur () { flush(); return cur },
    get ptr () { return folder?.state.ptr ?? null },
    apply,
    replayed: () => { replaying = false },
    pick: (id, live) => {
      const to = chars.find(c => c.id === id)
      if (!to || to === cur) return
      flush()
      if (live && open && !open.sure && cur && !viewing()) reassign(to)
      else load(to)
    },
    move: (ptr, now) => {
      if (!cur) { const c = newChar(uniqueId(now)); chars.push(c); load(c) }
      folder?.moveTo(ptr)
      settle(now, false)
    },
    reset: (now) => {
      if (!cur) return
      Object.assign(cur, { auto: [], manual: {}, step: refOf(0) })
      load(cur)
      settle(now, true)
    },
    toggle: (keys, on, now) => {
      if (!cur) { const c = newChar(uniqueId(now)); chars.push(c); load(c) }
      flush()
      const c = cur!
      for (const k of keys) mark(c, k, on)
    },
    save: (rev) => {
      flush()
      if (chars.length > GUIDE_CHARS_MAX) {
        const pin = (c: GuideChar) => Number(c === cur || c.id === open?.id)
        chars = [...chars].sort((a, b) => pin(b) - pin(a) || (a.at < b.at ? 1 : -1)).slice(0, GUIDE_CHARS_MAX)
      }
      return { rev, cur: cur?.id ?? null, chars: chars.map(copy), open: open && copyOpen(open) }
    }
  }
}

/** 從頭重掃記錄之後,把原本存的併進來:同一個角色(同名 / 同一次建立)保留手動打的勾;記錄裡已經沒有的角色照留 */
export function mergeScan (scan: TodoSave, old: TodoSave): TodoSave {
  const same = scan.rev === old.rev
  const chars = scan.chars.map(copy)
  const patch = (c: GuideChar, o: GuideChar) => {
    if (same) {
      c.auto = [...new Set([...c.auto, ...o.auto])]
      c.manual = { ...o.manual }
    }
    c.step ??= o.step
  }
  for (const o of old.chars) {
    const c = chars.find(x => x.id === o.id || (x.name != null && x.name === o.name))
    if (c) patch(c, o)
    else chars.push(same ? copy(o) : { ...copy(o), auto: [], manual: {} })
  }
  const open = scan.open && copyOpen(scan.open)
  const c = open && chars.find(x => x.id === open.id)
  const o = c && old.chars.find(x => x.id === c.id || (x.name != null && x.name === c.name))
  if (open && o) patch(open.before, o)
  chars.sort((a, b) => a.at < b.at ? 1 : a.at > b.at ? -1 : 0)
  // 很久以前、認不出名字也沒有進度的登入不留(玩家手動用過的留著)
  const useful = chars.filter(x => x.name != null || x.fresh || x.auto.length > 0 || Object.keys(x.manual).length > 0 || x.id === (scan.cur ?? old.cur))
  return { rev: scan.rev, cur: scan.cur ?? (useful.some(x => x.id === old.cur) ? old.cur : null), chars: useful.slice(0, GUIDE_CHARS_MAX), open }
}
