// 章節助手待辦的自動打勾(2026-12-23,使用者:「預設自動勾選,然後手動為輔」)。
// Client.txt 的事件 → 哪些待辦做完了。只憑證據打勾:沒有訊號的待辦留給手動,不因為「走過去了」就算完成。
// 訊號(待辦的 `d`,出現任一個就算完成):
//   area:<區域 id>   進入該區(這件事做完才進得去)
//   been:<區域 id>   進過該區就算,不管走到哪一步(同一張支線圖有兩個入口:逸樂之窟從側門打過,後面那個入口的待辦也算完成)
//   line:<代號>      NPC / 頭目台詞
//   here:<代號>      同上,但人要在這個待辦的區域(同一句在好幾區都可能出現:第四章武器部件的台詞照「第幾個」、不分島)
//   points           獲得天賦點(訊息不帶任務名 → 依目前走到哪裡配對,見 claim)
//   stat:<種類>      「<角色>已獲得 …」
//   craft            工藝配方已解鎖
//   xp               「你已獲得經驗值」
// 這個檔只管「一個角色」的一串事件;是哪個角色、各角色的存檔在 chars.ts。
// 零依賴:main(esbuild)與 renderer 都能 import。
import { blockEnd, blockStart, locate, pickText, routeArea, stepKey, stepParts, NEW_CHARACTER_AREA, type FlatStep, type GuideData, type GuideLang, type GuideTodo, type ParamKind } from './guide'

export type GuideStat = 'cold' | 'fire' | 'lightning' | 'life' | 'spirit' | 'mana' | 'draught' | 'xp'
/**
 * `pos` = 這一行結尾在 Client.txt 的位元組位置;`at` = 行首的時間。
 * `area.from` = 這一行開頭的位置;`login` = 從登入 / 選角畫面進來的第一個區域(可能換了角色),值同 `from`;
 * `virtual` = 還沒真的進去(PoE1 基塔弗訊息),只用來打勾。
 * `level` / `name` 只有自己的角色(main 判斷過;附近玩家的不送出)。
 */
export type GuideLogEvent = { pos: number, at: string } & (
  | { k: 'area', area: string, from?: number, login?: number, virtual?: true }
  | { k: 'name', name: string }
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
  text: GuideTodo | null
  k?: 'perm' | 'opt'
  d: string[]
  /** 給天賦點的任務 id(`/passives` 逐條清單對得上) */
  quest?: string
}

/** 待辦的文字切段:短句的獎勵(「：」後面)帶種類;沒有短句(PoE1)= 步驟本身。簡易版清單與設定頁預覽共用 */
export function todoParts (g: GuideData, steps: FlatStep[], it: TodoItem, lang: GuideLang): Array<{ text: string, k?: ParamKind }> {
  if (!it.text) return stepParts(g, steps[it.idx].step, lang)
  const s = pickText(it.text, lang)
  const i = it.text.r ? s.indexOf('：') + 1 : 0
  return i > 0 ? [{ text: s.slice(0, i) }, { text: s.slice(i), k: it.text.r }] : [{ text: s }]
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
  /** 目前走到的步驟(還沒進過路線上的區域 = null) */
  ptr: number | null
}

/** 天賦點 / 加成的訊息在使用獎勵書時才出現:地圖(終局)裡的不算劇情獎勵,城鎮與藏身處算 */
const inCampaign = (area: string) => /^(?:[12]_\d|[GP]\d|G_Endgame_Town)|hideout/i.test(area)

export interface TodoSeed { done: readonly string[], ptr: number | null }
export interface TodoFolder {
  state: TodoFold
  apply: (e: GuideLogEvent) => void
  /** 玩家自己跳進度 */
  moveTo: (ptr: number) => void
  /** 只更新人在哪一區(不打勾、不動進度) */
  place: (area: string) => void
}

/** 一個角色:依序套用事件;`state` 會跟著更新 */
export function createTodoFolder (g: GuideData, steps: FlatStep[], items: TodoItem[], seed: TodoSeed = { done: [], ptr: null }): TodoFolder {
  const start = g.startArea ?? NEW_CHARACTER_AREA
  const st: TodoFold = { done: new Set(seed.done), ptr: seed.ptr }
  const byLine = new Map<string, string[]>()
  for (const [id, t] of Object.entries(g.lines ?? {})) {
    for (const s of [t.en, t.zh]) if (s) byLine.set(normLine(s), [...(byLine.get(normLine(s)) ?? []), id])
  }
  let area = start
  /** 人在路線上離記錄位置很遠的地方(跳著玩、角色還沒認出來)→ 獎勵不配對,免得勾到前面的 */
  let lost = false
  const isLost = (): boolean => {
    if (st.ptr == null || !inCampaign(area) || /hideout/i.test(area)) return lost
    if (locate(steps, st.ptr, area) != null) return false
    const act = area === 'G_Endgame_Town' ? steps.at(-1)?.act : /_town$/i.test(area) ? Number(/^(?:[12]_|[GP])(\d+)_/.exec(area)?.[1]) : null
    return act == null || Math.abs(act - steps[st.ptr].act) > 1
  }
  const moveTo = (ptr: number) => { st.ptr = ptr; lost = false; lost = isLost() }
  const place = (a: string) => { area = routeArea(g, a); lost = false; lost = isLost() }
  let pair: { at: string, set: boolean } | null = null
  const tick = (it: TodoItem) => { st.done.add(it.key) }
  /** 沒帶任務名的獎勵:目前這一區還沒完成的優先,否則往回找最近走過的 */
  const claim = (sig: string) => {
    if (st.ptr == null || lost || !inCampaign(area)) return
    const from = blockStart(steps, st.ptr)
    const to = blockEnd(steps, from)
    const open = items.filter(it => it.idx <= to && it.d.includes(sig) && !st.done.has(it.key))
    const it = open.find(x => x.idx >= from) ?? open.at(-1)
    if (it) tick(it)
  }
  const apply = (e: GuideLogEvent): void => {
    switch (e.k) {
      case 'area': {
        const was = area
        area = routeArea(g, e.area)
        const at = st.ptr == null ? steps.findIndex(s => s.step.area === area) : locate(steps, st.ptr, area)
        for (const it of items) if (it.d.some(d => d.startsWith('been:') && routeArea(g, d.slice(5)) === area)) tick(it)
        if (st.ptr != null) {
          // 進入這一區之前的步驟:目前這塊,加上往前走時跳過的(沒回城直接走、章節交界同一區分成兩塊)
          const passed = Math.max(blockEnd(steps, blockStart(steps, st.ptr)), (at ?? 0) - 1)
          for (const it of items) {
            if (it.idx > passed) break
            if (it.d.some(d => d.startsWith('area:') && routeArea(g, d.slice(5)) === area)) tick(it)
          }
        }
        if (e.virtual) { area = was; break }
        if (at != null && at >= 0) st.ptr = at
        lost = isLost()
        break
      }
      case 'points':
        // PoE2 一次給「天賦點 + 武器套裝天賦點」兩行,算一次
        if (pair && pair.at === e.at && pair.set !== e.set) { pair = null; break }
        pair = { at: e.at, set: e.set }
        claim('points')
        break
      case 'stat':
        claim(e.stat === 'xp' ? 'xp' : `stat:${e.stat}`)
        break
      case 'craft': {
        if (st.ptr == null) break
        const from = blockStart(steps, st.ptr)
        const to = blockEnd(steps, from)
        for (const it of items) if (it.idx >= from && it.idx <= to && it.d.includes('craft')) tick(it)
        break
      }
      case 'quest':
        for (const it of items) {
          const q = it.quest ? g.quests[it.quest] : null
          if (q && (q.zh === e.name || q.en === e.name)) tick(it)
        }
        break
      case 'line': {
        const ids = byLine.get(e.text)
        if (!ids) break
        for (const it of items) {
          if (it.d.some(d => ids.includes(d.slice(5)) && (d.startsWith('line:') || (d.startsWith('here:') && steps[it.idx].step.area === area)))) tick(it)
        }
        break
      }
    }
  }
  return { state: st, apply, moveTo, place }
}

export function foldTodo (g: GuideData, steps: FlatStep[], items: TodoItem[], events: readonly GuideLogEvent[], seed?: TodoSeed): TodoFold {
  const f = createTodoFolder(g, steps, items, seed)
  for (const e of events) f.apply(e)
  return f.state
}

/** 自動判斷的台詞(正規化,兩語),給 main 過濾:其他對話與聊天不離開 main */
export function todoLineTexts (g: GuideData): string[] {
  return [...new Set(Object.values(g.lines ?? {}).flatMap(t => [t.en, t.zh]).filter((s): s is string => !!s).map(normLine))]
}
