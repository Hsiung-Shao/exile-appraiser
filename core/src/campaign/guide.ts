// 章節助手(2026-12-06):PoE1 劇情路線的純函式。資料 = data/poe1/campaign/guide.json(scripts/sync-campaign-guide.mjs 產生)。
// - 路線依設定(開季 / 盜賊選擇 / 圖書館)過濾成一串步驟;每步帶「做這步時人在哪個區域」(`area`)。
// - 進度 = 目前區域塊的第一步;Client.txt 進入區域 → `locate` 往後(找不到再往前)找同區域的塊。
// - 進度以 `{act, i}`(該章原始步驟序號)存,換設定後序號不變。
// 零依賴:main(esbuild)與 renderer 都能 import。

export interface GuideText { en: string, zh: string | null }
/** 步驟參數的名稱種類(小卡分色;沒有 = 一般字色) */
export type ParamKind = 'kill' | 'area' | 'waypoint' | 'item' | 'quest' | 'trial'
export interface GuideParam extends GuideText { k?: ParamKind }
export interface GuideStep { area: string, cond?: string[], t: string, p: GuideParam[], q?: { id: string, offer?: string }, sub?: GuideText[] }
export interface GuideQuest extends GuideText {
  act: number
  skill?: number
  respec?: number
  stats?: Array<{ en: string, zh: string }>
  /** 獎勵選項 id → 職業(英文基礎職業名)→ 物品 key */
  offers?: Record<string, Record<string, string[]>>
}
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
  acts: Array<{ act: number, steps: GuideStep[] }>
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
export function stepParts (g: GuideData, step: GuideStep, lang: GuideLang): Array<{ text: string, k?: ParamKind }> {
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

/** Client.txt 升級行的職業名(昇華名也行)→ 英文基礎職業名 */
export function classOf (g: GuideData, name: string): string | null {
  return g.classByName[name.trim()] ?? null
}
