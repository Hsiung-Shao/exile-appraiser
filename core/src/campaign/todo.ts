// 章節助手待辦的自動打勾(2026-12-23,使用者:「預設自動勾選,然後手動為輔」)。
// Client.txt 的事件 → 哪些待辦做完了。只憑證據打勾:沒有訊號的待辦留給手動,不因為「走過去了」就算完成。
// 訊號(待辦的 `d`,出現任一個就算完成):
//   area:<區域 id>   進入該區(這件事做完才進得去)
//   line:<代號>      NPC / 頭目台詞
//   points           獲得天賦點(訊息不帶任務名 → 依目前走到哪裡配對,見 claim)
//   stat:<種類>      「<角色>已獲得 …」
//   craft            工藝配方已解鎖
//   xp               「你已獲得經驗值」
// Client.txt 沒有「目前是哪個角色」:換角色玩時,進入第 1 章起點 = 新的一輪,舊角色的進度不保留。
// 零依賴:main(esbuild)與 renderer 都能 import。
import { blockEnd, blockStart, locate, routeArea, stepKey, NEW_CHARACTER_AREA, type FlatStep, type GuideData, type GuideText } from './guide'

export type GuideStat = 'cold' | 'fire' | 'lightning' | 'life' | 'spirit' | 'mana' | 'draught' | 'xp'
/** `pos` = 這一行結尾在 Client.txt 的位元組位置;`at` = 行首的時間 */
export type GuideLogEvent = { pos: number, at: string } & (
  | { k: 'area', area: string }
  | { k: 'points', set: boolean }
  | { k: 'stat', stat: GuideStat }
  | { k: 'craft' }
  | { k: 'quest', name: string }
  | { k: 'line', text: string }
  | { k: 'level', name: string, cls: string, level: number }
)

// 句型 = GGPK backenderrors(ReceivedPassivePoint*、ReceivedWeaponSpecialisationPoint*、ReceivedStatBonusWithName)/ clientstrings
// (PassiveInfoQuest:`/passives` 的逐條清單);都錨在系統訊息的 `] : `(說話者欄是空的),玩家聊天不會中。
const SYSTEM_RE = /^[^[]*\[INFO Client \d+\] : (.*?)\s*$/
const SPEECH_RE = /^[^[]*\[INFO Client \d+\] ([^:#$%&@<]{1,40}): (.*?)\s*$/
const POINTS_RE = /^(?:你得到了 \d+ 點(武器套裝)?天賦點數。|You have received (?:a|\d+) (Weapon Set )?Passive Skill Points?\.)$/
const BONUS_RE = /^\S+ ?(?:已獲得 ?(.+)。|has received (.+)\.)$/
const QUEST_RE = /^\(\+([1-9]\d*) (?:從|from) (.+)\)$/
const CRAFT_RE = /^(?:工藝配方已解鎖|Crafting Recipe Unlocked)[。.!]?$/i
const STATS: Array<[GuideStat, RegExp]> = [
  ['xp', /^(?:經驗值|Experience)$/i],
  ['spirit', /精魂|Spirit/],
  ['cold', /冰冷抗性|Cold Resistance/],
  ['fire', /火焰抗性|Fire Resistance/],
  ['lightning', /閃電抗性|Lightning Resistance/],
  ['life', /最大生命|maximum Life/i],
  ['mana', /最大魔力|maximum Mana/i],
  // 劇毒藥劑(第 3 章)三選一,各種寫法只看關鍵字
  ['draught', /門檻|Threshold|異常狀態|Ailment|緩速|Slow|魔力回復|Mana Regeneration|護符|Charm/i]
]

/** 台詞比對用:去空白(台詞裡的 `<i>{…}` 標記遊戲會原樣寫進記錄,不用另外處理) */
export const normLine = (s: string): string => s.replace(/\s+/g, '')

/** 角色拿到的永久加成 → 種類;輿圖 / 創生之樹天賦點等其他獎勵 = null */
export function statOf (bonus: string): GuideStat | null {
  if (/天賦點|技能點|Passive/i.test(bonus)) return null
  return STATS.find(([, re]) => re.test(bonus))?.[0] ?? null
}

/** 一行 Client.txt → 事件(不含區域 / 升級行,那兩種用 speedrun/client-log.ts);`isLine` = 是不是要找的台詞(正規化後) */
export function parseTodoLine (line: string, isLine: (text: string) => boolean):
  { k: 'points', set: boolean } | { k: 'stat', stat: GuideStat } | { k: 'craft' } | { k: 'quest', name: string } | { k: 'line', text: string } | null {
  const sys = SYSTEM_RE.exec(line)?.[1]
  if (sys != null) {
    let m
    if ((m = POINTS_RE.exec(sys))) return { k: 'points', set: !!(m[1] ?? m[2]) }
    if ((m = QUEST_RE.exec(sys))) return { k: 'quest', name: m[2] }
    if (CRAFT_RE.test(sys)) return { k: 'craft' }
    if ((m = BONUS_RE.exec(sys))) {
      const stat = statOf(m[1] ?? m[2])
      return stat && { k: 'stat', stat }
    }
    return null
  }
  const text = SPEECH_RE.exec(line)?.[2]
  if (!text) return null
  const t = normLine(text)
  return isLine(t) ? { k: 'line', text: t } : null
}

export interface TodoItem {
  /** `章:步:第幾項` */
  key: string
  /** 在過濾後步驟裡的位置 */
  idx: number
  /** 待辦短句;null = 用步驟本身的文字(PoE1) */
  text: GuideText | null
  k?: 'perm' | 'opt'
  d: string[]
  /** 給天賦點的任務 id(`/passives` 逐條清單對得上) */
  quest?: string
}

/**
 * 路線 → 待辦。PoE2 用攻略整理的短句;PoE1 的步驟本來就短,一步一項,訊號由路線推出:
 * 區域塊的最後一步 = 走到下一區、交給天賦點的任務 = 天賦點訊息、拿工藝配方 = 解鎖訊息。
 */
export function todoItems (g: GuideData, steps: FlatStep[]): TodoItem[] {
  const out: TodoItem[] = []
  // 同一個任務交付兩次(沙瀑女王:中途先交一次)= 最後一次才給天賦點
  const lastTurnIn = new Map<string, number>()
  steps.forEach((s, idx) => { if (s.step.q) lastTurnIn.set(s.step.q.id, idx) })
  steps.forEach((s, idx) => {
    const { step } = s
    if (g.game === 'poe2') {
      step.todo?.forEach((t, n) => out.push({ key: `${stepKey(s)}:${n}`, idx, text: t, k: t.k, d: t.d ?? [] }))
      return
    }
    const item: TodoItem = { key: `${stepKey(s)}:0`, idx, text: null, d: [...(step.d ?? [])] }
    if (step.q && g.quests[step.q.id]?.skill && lastTurnIn.get(step.q.id) === idx) {
      item.k = 'perm'
      item.quest = step.q.id
      item.d = ['points']
    } else if (/\{crafting\}/.test(step.t)) item.d.push('craft')
    else if (!step.q) {
      const next = steps[idx + 1]?.step.area
      if (next && next !== step.area) item.d.push(`area:${next}`)
    }
    out.push(item)
  })
  return out
}

/** 資料改版(步驟 / 待辦增減)→ 舊的打勾紀錄對不上,換掉。只看結構:改錯字、換介面語言(簡中換字)不清掉玩家勾的 */
export function todoRev (g: GuideData): string {
  let h = 5381
  for (const a of g.acts) for (const s of a.steps) for (const c of `${a.act}${s.area}${s.todo?.length ?? 0}|`) h = (h * 33 ^ c.codePointAt(0)!) >>> 0
  return h.toString(36)
}

export interface TodoFold {
  done: Set<string>
  /** 記錄顯示目前走到的步驟(還沒進過路線上的區域 = null) */
  ptr: number | null
  /** 這一輪從哪裡開始(進入起點那一行的時間);null = 記錄裡沒看到起點,`done` 只是一部分 */
  run: string | null
  level: { name: string, cls: string, level: number } | null
}

/** 天賦點 / 加成的訊息在使用獎勵書時才出現:地圖(終局)裡的不算劇情獎勵,城鎮與藏身處算 */
const inCampaign = (area: string) => /^(?:[12]_\d|[GP]\d|G_Endgame_Town)|hideout/i.test(area)

export interface TodoFoldOptions {
  /** 只算這個時間之後的打勾(使用者按過「從第 1 章開始」) */
  after?: string | null
  /** 記錄裡看不到起點時從這裡接下去(設定檔存的進度) */
  seed?: { done: readonly string[], ptr: number }
  /** 玩家自己跳過進度(選單 / 上一區 / 下一區):這個時間之後從 `ptr` 算起 */
  jump?: { at: string, ptr: number } | null
}
export interface TodoFolder {
  state: TodoFold
  apply: (e: GuideLogEvent) => void
  /** 對齊小卡目前的位置 */
  moveTo: (ptr: number) => void
  /** 回讀完:套用還沒用到的跳轉,併進同一輪先前已經打的勾 */
  settle: (done: Iterable<string>) => void
}

/** 依序套用事件;`state` 會跟著更新 */
export function createTodoFolder (g: GuideData, steps: FlatStep[], items: TodoItem[], opts: TodoFoldOptions = {}): TodoFolder {
  const after = opts.after ?? null
  const start = g.startArea ?? NEW_CHARACTER_AREA
  const st: TodoFold = { done: new Set(opts.seed?.done), ptr: opts.seed?.ptr ?? null, run: null, level: null }
  const byLine = new Map<string, string[]>()
  for (const [id, t] of Object.entries(g.lines ?? {})) {
    for (const s of [t.en, t.zh]) if (s) byLine.set(normLine(s), [...(byLine.get(normLine(s)) ?? []), `line:${id}`])
  }
  let area = start
  /** 人在路線上離記錄位置很遠的地方(換別的角色玩、跳著玩)→ 獎勵不配對,免得勾到前面的 */
  let lost = false
  let jump = opts.jump ?? null
  const isLost = (): boolean => {
    if (st.ptr == null || !inCampaign(area) || /hideout/i.test(area)) return lost
    if (locate(steps, st.ptr, area) != null) return false
    const act = area === 'G_Endgame_Town' ? steps.at(-1)?.act : /_town$/i.test(area) ? Number(/^(?:[12]_|[GP])(\d+)_/.exec(area)?.[1]) : null
    return act == null || Math.abs(act - steps[st.ptr].act) > 1
  }
  const moveTo = (ptr: number) => { st.ptr = ptr; lost = false; lost = isLost() }
  let pair: { at: string, set: boolean } | null = null
  const tick = (it: TodoItem, at: string) => { if (after == null || at > after) st.done.add(it.key) }
  /** 沒帶任務名的獎勵:目前這一區還沒完成的優先,否則往回找最近走過的 */
  const claim = (sig: string, at: string) => {
    if (st.ptr == null || lost || !inCampaign(area)) return
    const from = blockStart(steps, st.ptr)
    const to = blockEnd(steps, from)
    const open = items.filter(it => it.idx <= to && it.d.includes(sig) && !claimed.has(it.key))
    const it = open.find(x => x.idx >= from) ?? open.at(-1)
    if (it) { claimed.add(it.key); tick(it, at) }
  }
  /** 配對用過的(`after` 之前的也要記,之後的獎勵才不會配到前面) */
  const claimed = new Set<string>(opts.seed?.done)
  const apply = (e: GuideLogEvent): void => {
    if (jump && e.at > jump.at) { moveTo(jump.ptr); jump = null }
    switch (e.k) {
      case 'area': {
        area = routeArea(g, e.area)
        if (area === start) {
          st.done.clear()
          claimed.clear()
          st.ptr = 0
          st.run = e.at
          lost = false
          break
        }
        const at = st.ptr == null ? steps.findIndex(s => s.step.area === area) : locate(steps, st.ptr, area)
        if (st.ptr != null) {
          // 進入這一區之前的步驟:目前這塊,加上往前走時跳過的(沒回城直接走、章節交界同一區分成兩塊)
          const passed = Math.max(blockEnd(steps, blockStart(steps, st.ptr)), (at ?? 0) - 1)
          for (const it of items) {
            if (it.idx > passed) break
            if (it.d.some(d => d.startsWith('area:') && routeArea(g, d.slice(5)) === area)) tick(it, e.at)
          }
        }
        if (at != null && at >= 0) st.ptr = at
        lost = isLost()
        break
      }
      case 'points':
        // PoE2 一次給「天賦點 + 武器套裝天賦點」兩行,算一次
        if (pair && pair.at === e.at && pair.set !== e.set) { pair = null; break }
        pair = { at: e.at, set: e.set }
        claim('points', e.at)
        break
      case 'stat':
        claim(e.stat === 'xp' ? 'xp' : `stat:${e.stat}`, e.at)
        break
      case 'craft': {
        if (st.ptr == null) break
        const from = blockStart(steps, st.ptr)
        const to = blockEnd(steps, from)
        for (const it of items) if (it.idx >= from && it.idx <= to && it.d.includes('craft')) tick(it, e.at)
        break
      }
      case 'quest':
        for (const it of items) {
          const q = it.quest ? g.quests[it.quest] : null
          if (q && (q.zh === e.name || q.en === e.name)) { claimed.add(it.key); tick(it, e.at) }
        }
        break
      case 'line': {
        const ids = byLine.get(e.text)
        if (ids) for (const it of items) if (it.d.some(d => ids.includes(d))) tick(it, e.at)
        break
      }
      case 'level':
        st.level = { name: e.name, cls: e.cls, level: e.level }
        break
    }
  }
  return {
    state: st,
    apply,
    moveTo,
    settle: (done) => {
      if (jump) { moveTo(jump.ptr); jump = null }
      for (const k of done) { st.done.add(k); claimed.add(k) }
    }
  }
}

export function foldTodo (g: GuideData, steps: FlatStep[], items: TodoItem[], events: readonly GuideLogEvent[], opts: TodoFoldOptions = {}): TodoFold {
  const f = createTodoFolder(g, steps, items, opts)
  for (const e of events) f.apply(e)
  return f.state
}

/** 自動判斷的台詞(正規化,兩語),給 main 過濾:其他對話與聊天不離開 main */
export function todoLineTexts (g: GuideData): string[] {
  return [...new Set(Object.values(g.lines ?? {}).flatMap(t => [t.en, t.zh]).filter((s): s is string => !!s).map(normLine))]
}

// ---- 存檔 ----
export interface TodoSave {
  /** 資料版本(`todoRev`);不同 = 清掉 */
  rev: string
  /** 這一輪的起點(`TodoFold.run`);換一輪 = 手動的也清掉 */
  run: string | null
  /** 只算這個時間之後的(按過「從第 1 章開始」) */
  after: string | null
  auto: string[]
  /** 手動覆寫(優先於自動) */
  manual: Record<string, boolean>
  /** 玩家最近一次自己跳進度(時間、章、步) */
  jump: { at: string, act: number, i: number } | null
}
export const emptyTodo = (): TodoSave => ({ rev: '', run: null, after: null, auto: [], manual: {}, jump: null })

const KEY_RE = /^\d{1,2}:\d{1,3}:\d{1,2}$/
export function normTodo (v: unknown): TodoSave {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const str = (x: unknown) => typeof x === 'string' && x.length <= 40 ? x : null
  const j = (o.jump && typeof o.jump === 'object' ? o.jump : {}) as Record<string, unknown>
  const manual = o.manual && typeof o.manual === 'object' ? Object.entries(o.manual) : []
  return {
    rev: str(o.rev) ?? '',
    run: str(o.run),
    after: str(o.after),
    auto: Array.isArray(o.auto) ? o.auto.filter((k): k is string => typeof k === 'string' && KEY_RE.test(k)) : [],
    manual: Object.fromEntries(manual.filter((e): e is [string, boolean] => KEY_RE.test(e[0]) && typeof e[1] === 'boolean')),
    jump: str(j.at) && Number.isInteger(j.act) && Number.isInteger(j.i) ? { at: j.at as string, act: j.act as number, i: j.i as number } : null
  }
}

/** 存檔 + 重算結果 → 新存檔。看到起點 = 結果完整,直接換掉;沒看到(記錄被刪短)= 併進原本的 */
export function mergeTodo (save: TodoSave, fold: TodoFold, rev: string): TodoSave {
  const base = save.rev === rev ? save : { ...emptyTodo(), rev, after: save.after, jump: save.jump }
  if (fold.run == null) return { ...base, auto: [...new Set([...base.auto, ...fold.done])] }
  return { ...base, run: fold.run, auto: [...fold.done], manual: base.run === fold.run || base.run == null ? base.manual : {} }
}

export const todoDone = (save: TodoSave, key: string): boolean => save.manual[key] ?? save.auto.includes(key)

/** 手動切換;切回跟自動判斷一樣就拿掉覆寫 */
export function toggleTodo (save: TodoSave, keys: string[], on: boolean): TodoSave {
  const manual = { ...save.manual }
  for (const k of keys) {
    if (save.auto.includes(k) === on) delete manual[k]
    else manual[k] = on
  }
  return { ...save, manual }
}
