// 章節助手(2026-12-06):PoE1 劇情路線的純函式。資料 = data/poe1/campaign/guide.json(scripts/sync-campaign-guide.mjs 產生)。
// - 路線依設定(開季 / 盜賊選擇 / 圖書館)過濾成一串步驟;每步帶「做這步時人在哪個區域」(`area`)。
// - 進度 = 目前區域塊的第一步;Client.txt 進入區域 → `locate` 往後(找不到再往前)找同區域的塊。
// - 進度以 `{act, i}`(該章原始步驟序號)存,換設定後序號不變。
// 零依賴:main(esbuild)與 renderer 都能 import。

export interface GuideText { en: string, zh: string | null }
/** 步驟參數的名稱種類(小卡分色;沒有 = 一般字色)。`passive` / `spirit` / `gem` = PoE2 攻略原文裡的天賦點 / 精魂 / 技能·輔助寶石 */
export type ParamKind = 'kill' | 'area' | 'waypoint' | 'item' | 'quest' | 'trial' | 'passive' | 'spirit' | 'gem'
export interface GuideParam extends GuideText { k?: ParamKind }
/** `warn` = 警告(PoE2 攻略的「別選錯」這類,小卡以警告色顯示) */
/** 一行文字:句型 + 參數 */
export interface GuideLine { t: string, p: GuideParam[] }
export interface GuideStep {
  area: string
  cond?: string[]
  t: string
  p: GuideParam[]
  q?: { id: string, offer?: string }
  /** 條列項目(PoE2 route.txt 的 `*` 行:要選一個 / 要找齊幾樣);一項一行、一律顯示 */
  list?: GuideLine[]
  sub?: (GuideText & { dir?: true })[]
  warn?: true
  /** 待辦短句(PoE2;簡易版的清單與打勾,todo.ts) */
  todo?: GuideTodo[]
  /** 這一步的完成訊號(PoE1 頭目;PoE1 的步驟本身就是待辦) */
  d?: string[]
}
/** 待辦短句:`k` = 永久獎勵 / 可選;`r` = 「做什麼：獎勵」冒號後面那段的種類(上色);`d` = 完成訊號(todo.ts),沒有 = 只能手動打勾 */
export interface GuideTodo extends GuideText { k?: 'perm' | 'opt', r?: ParamKind, d?: string[] }
export interface GuideQuest extends GuideText {
  act: number
  skill?: number
  respec?: number
  stats?: Array<{ en: string, zh: string }>
  /** 獎勵選項 id → 職業(英文基礎職業名)→ 物品 key */
  offers?: Record<string, Record<string, string[]>>
  /** 寶石計畫:獎勵選項 id → 交付後可向商人買的寶石 key → NPC(英文,`npcs` 的鍵)與限定職業(沒有 = 所有職業) */
  vendor?: Record<string, Record<string, { npc: string, cls?: string[] }>>
}
/** `alt` = 變異寶石的原本寶石 key(帝王迷宮的神聖之泉變異;需求等級 / 顏色照原本寶石) */
export interface GuideGem extends GuideText { lv: number, attr?: 'str' | 'dex' | 'int', support?: true, alt?: string }
export interface GuideData {
  schema: number
  source: { route: string, ggpk: string }
  conditions: string[]
  templates: Record<string, { en: string, zh: string }>
  classes: Record<string, GuideText>
  /** Client.txt 升級行括號裡的名稱(基礎職業 / 昇華,中英)→ 英文基礎職業名 */
  classByName: Record<string, string>
  areas: Record<string, GuideText>
  quests: Record<string, GuideQuest>
  items: Record<string, GuideText & { gem: boolean }>
  /** 寶石計畫:寶石 key(`Gems/…` = GGPK 底材 Id 去掉 `Metadata/Items/`)→ 名稱 / 需求等級 */
  gems: Record<string, GuideGem>
  /** 變異寶石用的遊戲字串(GGPK clientstrings):「變異」「神聖之泉」 */
  gemLabels?: { transfigured: GuideText, divineFont: GuideText }
  npcs: Record<string, GuideText>
  acts: Array<{ act: number, steps: GuideStep[] }>
  /** 完成訊號 `line:<代號>` 的台詞(GGPK npctextaudio) */
  lines?: Record<string, GuideText>
  /** 2026-12-06 PoE2(data/poe2/campaign/guide.json,scripts/sync-campaign-guide-poe2.mjs):沒有 = PoE1 */
  game?: 'poe1' | 'poe2'
  /** 新角色起點(進入這一區 = 從頭開始);沒有 = PoE1 的 NEW_CHARACTER_AREA */
  startArea?: string
  /** 城鎮:不在路線附近時也不標「不在路線上」(PoE2 路線不列回城鎮的步驟) */
  towns?: string[]
  /** 同名區域的劇情前後版本 → 路線用的 id(GGPK 同英文名) */
  areaAlias?: Record<string, string>
  /** 章名(GGPK);沒有 = 介面字串「第 N 章」 */
  actNames?: Record<string, GuideText>
  /** 2026-12-11 PoE2:區域等級 / 最低等級 / 建議等級(使用者提供的試算表,第 1–4 章;1.0 起其餘路線區域只有 GGPK 區域等級);2026-12-23 起 PoE1 也有(只有區域等級);沒有 = 不顯示 */
  areaLevels?: Record<string, AreaLevel>
  /** 2026-12-11 PoE2:區域資訊(GGPK mappins / worldareas:傳送點 / 頭目 / 世界地圖說明);小卡地名懸停小視窗用 */
  areaInfo?: Record<string, AreaInfo>
}

/** 區域資訊(小卡地名懸停小視窗) */
export interface AreaInfo { wp?: true, bosses?: GuideText[], flavour?: GuideText }

/** 區域資訊(同名劇情前後版本經 `areaAlias` 也找得到);沒有 = null */
export function areaInfoOf (g: GuideData | null | undefined, area: string): AreaInfo | null {
  if (!g?.areaInfo) return null
  return g.areaInfo[area] ?? g.areaInfo[g.areaAlias?.[area] ?? ''] ?? null
}

/**
 * 步驟文字裡的區域參數(`k: 'area'`,只有名稱)→ 區域 id。同名的區域不只一個(劇情前後兩版)時,
 * 取路線上這一步之後最先到達的那個,往後找不到再往前找;都不在路線上 = 第一個同名的。找不到 = null。
 */
export function areaParamId (g: GuideData, steps: FlatStep[], idx: number, p: GuideText): string | null {
  const ids = Object.keys(g.areas).filter(id => g.areas[id].en === p.en)
  if (ids.length <= 1) return ids[0] ?? null
  for (let j = idx + 1; j < steps.length; j++) if (ids.includes(steps[j].step.area)) return steps[j].step.area
  for (let j = Math.min(idx, steps.length - 1); j >= 0; j--) if (ids.includes(steps[j].step.area)) return steps[j].step.area
  return ids[0]
}

export interface AreaLevel { lv: number, min?: number, rec?: number }

/** 區域的等級資料(同名劇情前後版本經 `areaAlias` 也找得到);沒有 = null */
export function areaLevel (g: GuideData | null | undefined, area: string): AreaLevel | null {
  if (!g?.areaLevels) return null
  return g.areaLevels[area] ?? g.areaLevels[g.areaAlias?.[area] ?? ''] ?? null
}

/** 角色等級相對建議等級:低於最低等級 = 'low'、低於建議 = 'under'、其餘 / 不知道 = 'ok' */
export function levelTone (lv: AreaLevel | null, charLevel: number | null): 'low' | 'under' | 'ok' {
  if (!lv || charLevel == null) return 'ok'
  if (lv.min != null && charLevel < lv.min) return 'low'
  if (lv.rec != null && charLevel < lv.rec) return 'under'
  return 'ok'
}

export type GuideLang = 'en' | 'cmn-Hant'
export type Bandit = 'kill' | 'alira' | 'kraityn' | 'oak'
export interface GuideOptions { leagueStart: boolean, bandit: Bandit, library: boolean }
export interface StepRef { act: number, i: number }
export interface FlatStep extends StepRef { step: GuideStep }

/** 設定 → 路線的 #ifdef 名稱 */
export function guideDefines (o: GuideOptions): Set<string> {
  const s = new Set<string>()
  if (o.leagueStart) s.add('LEAGUE_START')
  if (o.library) s.add('LIBRARY')
  s.add(`BANDIT_${o.bandit.toUpperCase()}`)
  return s
}

/** 一步的條件(巢狀 #ifdef 全部成立) */
export function stepActive (step: GuideStep, defs: Set<string>): boolean {
  return (step.cond ?? []).every(c => c.startsWith('!') ? !defs.has(c.slice(1)) : defs.has(c))
}

export function flattenGuide (g: GuideData, o: GuideOptions): FlatStep[] {
  const defs = guideDefines(o)
  const out: FlatStep[] = []
  for (const a of g.acts) a.steps.forEach((step, i) => { if (stepActive(step, defs)) out.push({ act: a.act, i, step }) })
  return out
}

export function indexOfRef (steps: FlatStep[], ref: StepRef | null | undefined): number {
  if (!ref) return 0
  const exact = steps.findIndex(s => s.act === ref.act && s.i === ref.i)
  if (exact !== -1) return blockStart(steps, exact)
  // 那一步在目前設定下被過濾掉 → 同章裡下一個還在的步驟
  const next = steps.findIndex(s => s.act > ref.act || (s.act === ref.act && s.i > ref.i))
  return next === -1 ? Math.max(0, steps.length - 1) : blockStart(steps, next)
}

/** 區域塊:連續、同一個 area 的步驟 */
export function blockStart (steps: FlatStep[], i: number): number {
  if (i <= 0 || i >= steps.length) return Math.max(0, Math.min(i, steps.length - 1))
  const { act, step: { area } } = steps[i]
  // 同區域、同一章才算同一塊(章節開頭常沿用上一章最後的區域)
  while (i > 0 && steps[i - 1].step.area === area && steps[i - 1].act === act) i--
  return i
}
export function blockEnd (steps: FlatStep[], start: number): number {
  const area = steps[start]?.step.area
  const act = steps[start]?.act
  let i = start
  while (i + 1 < steps.length && steps[i + 1].step.area === area && steps[i + 1].act === act) i++
  return i
}

export const LOCATE_FORWARD = 80
export const LOCATE_BACKWARD = 40

/**
 * 進入區域 → 新的塊起點;不在路線附近 = null(維持原進度、畫面標「不在路線上」)。
 * 先往後找(照路線走),再往前找(回頭補做),都限在 LOCATE_* 步以內,避免跳到下一次經過同一個城鎮。
 */
export function locate (steps: FlatStep[], pointer: number, area: string): number | null {
  if (!steps.length) return null
  const cur = blockStart(steps, pointer)
  if (steps[cur].step.area === area) return cur
  const end = blockEnd(steps, cur)
  for (let i = end + 1; i < steps.length && i <= end + LOCATE_FORWARD; i++) {
    if (steps[i].step.area === area) return blockStart(steps, i)
  }
  for (let i = cur - 1; i >= 0 && i >= cur - LOCATE_BACKWARD; i--) {
    if (steps[i].step.area === area) return blockStart(steps, i)
  }
  return null
}

/** 路線上每個區域塊的起點(設定頁「跳到」選單用);同一章重複經過的區域 n = 第幾次(從 1 起) */
export function routeBlocks (steps: FlatStep[]): Array<{ start: number, act: number, area: string, n: number }> {
  const out: Array<{ start: number, act: number, area: string, n: number }> = []
  const seen = new Map<string, number>()
  for (let i = 0; i < steps.length; i = blockEnd(steps, i) + 1) {
    const { act, step: { area } } = steps[i]
    const k = `${act}|${area}`
    const n = (seen.get(k) ?? 0) + 1
    seen.set(k, n)
    out.push({ start: i, act, area, n })
  }
  return out
}

export function nextBlock (steps: FlatStep[], pointer: number): number {
  const end = blockEnd(steps, blockStart(steps, pointer))
  return end + 1 < steps.length ? end + 1 : blockStart(steps, pointer)
}
export function prevBlock (steps: FlatStep[], pointer: number): number {
  const cur = blockStart(steps, pointer)
  return cur > 0 ? blockStart(steps, cur - 1) : 0
}

export function pickText (t: GuideText, lang: GuideLang): string {
  return lang === 'cmn-Hant' ? (t.zh ?? t.en) : t.en
}

/** 章名(資料有 GGPK 章名就用;沒有 = null,畫面用介面字串「第 N 章」) */
export function actName (g: GuideData | null | undefined, act: number, lang: GuideLang): string | null {
  const a = g?.actNames?.[act]
  return a ? pickText(a, lang) : null
}

/** Client.txt 的區域 id → 路線用的 id(同名區域的劇情前後版本併成一個) */
export function routeArea (g: GuideData, area: string): string {
  return g.areaAlias?.[area] ?? area
}

export function areaLabel (g: GuideData, area: string, lang: GuideLang): string {
  const a = g.areas[area]
  return a ? pickText(a, lang) : area
}

/** 一步的文字(句型 = 本專案介面字串、token = GGPK 名稱) */
export function stepText (g: GuideData, step: GuideStep, lang: GuideLang): string {
  const tpl = g.templates[step.t]
  const base = tpl ? (lang === 'cmn-Hant' ? tpl.zh : tpl.en) : step.t
  return base.replace(/\{(\d+)\}/g, (_, n: string) => {
    const p = step.p[Number(n)]
    return p ? pickText(p, lang) : ''
  })
}

/** 一步的文字切成段落:句型文字(沒有 k)與名稱(帶種類,小卡依種類上色)。串起來 = `stepText` */
export function stepParts (g: GuideData, step: GuideLine, lang: GuideLang): Array<{ text: string, k?: ParamKind }> {
  const tpl = g.templates[step.t]
  const base = tpl ? (lang === 'cmn-Hant' ? tpl.zh : tpl.en) : step.t
  const out: Array<{ text: string, k?: ParamKind }> = []
  let last = 0
  for (const m of base.matchAll(/\{(\d+)\}/g)) {
    if (m.index > last) out.push({ text: base.slice(last, m.index) })
    const p = step.p[Number(m[1])]
    if (p) out.push(p.k ? { text: pickText(p, lang), k: p.k } : { text: pickText(p, lang) })
    last = m.index + m[0].length
  }
  if (last < base.length) out.push({ text: base.slice(last) })
  return out
}

/** 一步底下的條列項目,每項切成段落(同 `stepParts`);沒有 = 空 */
export function stepList (g: GuideData, step: GuideStep, lang: GuideLang): Array<Array<{ text: string, k?: ParamKind }>> {
  return (step.list ?? []).map(x => stepParts(g, x, lang))
}

/**
 * 下一站:目前區域塊之後第一個「換了區域」的塊的區域(章節交界的「前往下一章」塊沿用同一區 → 跳過)。
 * 已經是最後一塊 = null。
 */
export function nextStop (steps: FlatStep[], i: number): { area: string, act: number } | null {
  if (!steps.length) return null
  const cur = steps[blockStart(steps, i)].step.area
  for (let j = blockEnd(steps, blockStart(steps, i)) + 1; j < steps.length; j++) {
    if (steps[j].step.area !== cur) return { area: steps[j].step.area, act: steps[j].act }
  }
  return null
}

/** 新角色:進入第 1 章起點(Client.txt 進入「絕望岩灘」)= 從頭開始 */
export const NEW_CHARACTER_AREA = '1_1_1'

export interface QuestReward {
  skill: number
  respec: number
  stats: string[]
  /** null = 不知道職業;[] = 這個職業沒有物品獎勵 */
  items: Array<{ name: string, gem: boolean }> | null
}

/** 交付任務的獎勵:天賦點 / 洗點 / 屬性 / 依職業的寶石(有指定獎勵選項只算那個) */
export function questReward (g: GuideData, q: { id: string, offer?: string }, cls: string | null, lang: GuideLang): QuestReward | null {
  const quest = g.quests[q.id]
  if (!quest) return null
  const stats = (quest.stats ?? []).map(s => lang === 'cmn-Hant' ? s.zh : s.en)
  let items: QuestReward['items'] = null
  if (cls) {
    const keys: string[] = []
    for (const [offer, byClass] of Object.entries(quest.offers ?? {})) {
      if (q.offer && offer !== q.offer) continue
      for (const k of byClass[cls] ?? []) if (!keys.includes(k)) keys.push(k)
    }
    items = keys.map(k => g.items[k]).filter(Boolean).map(it => ({ name: pickText(it, lang), gem: it.gem }))
  }
  const r: QuestReward = { skill: quest.skill ?? 0, respec: quest.respec ?? 0, stats, items }
  return r.skill || r.respec || r.stats.length || (items?.length ?? 0) || quest.offers ? r : null
}

/** 獎勵類型(2026-12-09 設定「要顯示的獎勵類型」):天賦點 / 洗點 / 屬性(盜賊)/ 物品與寶石 */
export type RewardKind = 'skill' | 'respec' | 'stats' | 'items'
export const REWARD_KINDS: readonly RewardKind[] = ['skill', 'respec', 'stats', 'items']

/**
 * 只留選了的類型;全部都被濾掉 = null。`hasOffers` = 這個任務有物品獎勵可選
 * (`items === null`「還不知道職業」只在有物品獎勵時才算一項)。
 */
export function filterReward (r: QuestReward | null, kinds: readonly RewardKind[], hasOffers: boolean): QuestReward | null {
  if (!r) return null
  const out: QuestReward = {
    skill: kinds.includes('skill') ? r.skill : 0,
    respec: kinds.includes('respec') ? r.respec : 0,
    stats: kinds.includes('stats') ? r.stats : [],
    items: kinds.includes('items') ? r.items : []
  }
  return out.skill || out.respec || out.stats.length || (out.items === null && hasOffers) || out.items?.length ? out : null
}

/** Client.txt 升級行的職業名(昇華名也行)→ 英文基礎職業名 */
export function classOf (g: GuideData, name: string): string | null {
  return g.classByName[name.trim()] ?? null
}

// ---- 寶石計畫(2026-12-06,參考 PoeAreaHint 的做法):流派計畫用到的寶石 → 路線上每顆在哪一步拿 ----

export interface GemPlanStep {
  /** 這步交任務時選的獎勵寶石(每個獎勵選項最多一顆) */
  take: string[]
  /** 交完任務向商人買的寶石,依 NPC 分組 */
  buy: Array<{ npc: string, gems: string[] }>
}
export interface GemPlan {
  /** 鍵 = `${act}:${i}`(同 StepRef) */
  steps: Map<string, GemPlanStep>
  /** 路線上拿不到(這個職業沒得選也買不到、或資料沒有)的寶石 key */
  missing: string[]
  /** 變異寶石:先照上面拿到原本那顆,再到神聖之泉變異(依計畫順序) */
  transfigure: Array<{ gem: string, from: string }>
}

export const stepKey = (r: StepRef) => `${r.act}:${r.i}`

/**
 * 依路線順序走交任務的步驟:每個獎勵選項從還沒拿到的寶石裡挑清單順序最前面的一顆當獎勵,
 * 其餘在最早能買的那一步買(同一步先選獎勵再買)。同一個任務選項只算第一次出現。
 */
export function gemPlan (g: GuideData, steps: FlatStep[], cls: string | null, wanted: string[]): GemPlan {
  // 變異寶石 → 改拿原本那顆(已經要拿就不重複),另外記下要變異
  const transfigure: GemPlan['transfigure'] = []
  const gems: string[] = []
  for (const k of wanted) {
    const from = g.gems[k]?.alt
    if (from) transfigure.push({ gem: k, from })
    const need = from ?? k
    if (!gems.includes(need)) gems.push(need)
  }
  const left = gems.filter(k => g.gems[k])
  const out: GemPlan = { steps: new Map(), missing: [], transfigure }
  if (!cls) { out.missing = [...gems]; return out }
  const seen = new Set<string>()
  for (const fs of steps) {
    const q = fs.step.q
    const quest = q && g.quests[q.id]
    if (!q || !quest) continue
    const offers = [...new Set([...Object.keys(quest.offers ?? {}), ...Object.keys(quest.vendor ?? {})])]
      .filter(o => !q.offer || o === q.offer)
      .filter(o => !seen.has(`${q.id}/${o}`))
    if (!offers.length) continue
    const rec: GemPlanStep = { take: [], buy: [] }
    for (const o of offers) {
      seen.add(`${q.id}/${o}`)
      const choices = quest.offers?.[o]?.[cls] ?? []
      const pick = left.find(k => choices.includes(k))
      if (pick) { rec.take.push(pick); left.splice(left.indexOf(pick), 1) }
    }
    for (const o of offers) {
      for (const [k, v] of Object.entries(quest.vendor?.[o] ?? {})) {
        if (!left.includes(k) || (v.cls && !v.cls.includes(cls))) continue
        left.splice(left.indexOf(k), 1)
        let grp = rec.buy.find(b => b.npc === v.npc)
        if (!grp) rec.buy.push(grp = { npc: v.npc, gems: [] })
        grp.gems.push(k)
      }
    }
    for (const b of rec.buy) b.gems.sort((a, c) => gems.indexOf(a) - gems.indexOf(c))
    if (rec.take.length || rec.buy.length) out.steps.set(stepKey(fs), rec)
  }
  out.missing = [...left, ...gems.filter(k => !g.gems[k])]
  return out
}

/** 商人搜尋框用的字串:名稱以 `|` 串成正則、整段加引號,每段不超過 max 字(預設 50,遊戲搜尋框上限) */
export function gemSearchStrings (names: string[], max = 50): string[] {
  const out: string[] = []
  let cur: string[] = []
  const wrap = (xs: string[]) => `"${xs.join('|')}"`
  for (const raw of names) {
    const n = raw.replace(/"/g, '').trim()
    if (!n) continue
    if (cur.length && wrap([...cur, n]).length > max) { out.push(wrap(cur)); cur = [] }
    cur.push(n)
  }
  if (cur.length) out.push(wrap(cur))
  return out
}

export function gemLabel (g: GuideData, key: string, lang: GuideLang): string {
  const gem = g.gems[key]
  return gem ? pickText(gem, lang) : key.replace(/^Gems\/(SkillGem|SupportGem)?/, '')
}
