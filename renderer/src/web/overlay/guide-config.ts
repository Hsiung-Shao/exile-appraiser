/**
 * 章節助手設定(2026-12-06):`config.campaignGuide`。PoE1 / PoE2 共用一份,只有進度分開(`step` = PoE1、`poe2Step` = PoE2)。
 * 相對路徑匯入(renderer vitest 不載別名)。
 */
import { REWARD_KINDS, type Bandit, type RewardKind, type StepRef } from '../../../../core/src/campaign/guide'
import { emptyTodo, normTodo, type TodoSave } from '../../../../core/src/campaign/chars'
import { normPlan, PLAN_LIMITS, type LevelingPlan } from '../../../../core/src/campaign/plan'
import { normOverlayPos, type OverlayPos } from './float-menu-geom'

export interface CampaignGuideConfig {
  /** 預設關(新功能;開了才讀 Client.txt) */
  enabled: boolean
  /** 2026-12-23 小卡內容:`simple` = 這一區的待辦清單 + 建議等級、`full` = 完整步驟與說明(給不熟的人) */
  mode: 'simple' | 'full'
  /** 小卡縮成一行(熱鍵 `hotkeyGuideToggle` / 小卡上的按鈕) */
  collapsed: boolean
  /** 每個角色各一份的進度與待辦打勾(兩代分開;core campaign/chars.ts) */
  todo: { poe1: TodoSave, poe2: TodoSave }
  /** 開季路線(exile-leveling `LEAGUE_START`:多拿幾個傳送點與支線) */
  leagueStart: boolean
  /** 盜賊任務選擇(預設全殺 = 多一點天賦) */
  bandit: Bandit
  /** 第 3 章去圖書館(`LIBRARY`) */
  library: boolean
  /** 顯示社群英文提示(`#sub`;只有英文) */
  hints: boolean
  /** 顯示任務獎勵(天賦點 / 寶石) */
  rewards: boolean
  /** 要顯示的獎勵類型(2026-12-09 劇情指南;`rewards` 關 = 全部不顯示) */
  rewardKinds: RewardKind[]
  /** 小卡顯示迷你地圖(2026-12-09,PoE1 世界面板底圖 + 目前 / 下一站節點) */
  miniMap: boolean
  /** 名稱分色(要殺的紅、要拿的綠、傳送點藍、任務金、下一站橘);關 = 單色 */
  colored: boolean
  /** 顯示下一站 */
  nextStop: boolean
  /** 帶方向(箭頭)的社群提示:地圖佈局隨機,方向只是常見情況(使用者 2026-12-06);關 = 不顯示 */
  dirHints: boolean
  /** 拓荒流派計畫(2026-12-06,實況主自己編、分享碼 / 匯出檔交換);最多 20 份 */
  plans: LevelingPlan[]
  /** 使用中的計畫索引;-1 = 不用 */
  activePlan: number
  /** 2026-12-11 PoE2 的流派計畫(寶石 key 與 PoE1 不同,分開存);最多 20 份 */
  poe2Plans: LevelingPlan[]
  /** PoE2 使用中的計畫索引;-1 = 不用 */
  poe2ActivePlan: number
  /** 2026-12-11 小卡顯示區域等級 / 建議等級(資料有才顯示;目前只有 PoE2 第 1–4 章) */
  areaLevel: boolean
  /** 小卡顯示目前階段的技能配置(關 = 只在換技能時顯示) */
  planShowCurrent: boolean
  /** 角色等級(Client.txt 升級訊息;新角色回 1) */
  charLevel: number | null
  /** 已經提示過的階段(`計畫名|階段 id`;同一個不重複跳換技能提示) */
  planSeen: string | null
  /** 小卡字級(px,10–40;2026-12-06 使用者回報字太小,預設 16) */
  fontSize: number
  /** 小卡位置(overlay 比例;懸浮選單開著時拖曳)。null = 畫面右上 */
  pos: OverlayPos | null
  /** 目前角色的進度(該章原始步驟序號;換設定不變)—— PoE1 */
  step: StepRef | null
  /** PoE2 的進度(2026-12-06;與 PoE1 分開存,切遊戲不互相覆蓋) */
  poe2Step: StepRef | null
  /** 職業(英文基礎職業名;null = 還不知道) */
  cls: string | null
  /** 從 Client.txt 升級訊息自動判斷職業(關掉 = 只用手動選的) */
  clsAuto: boolean
  /** 最近一次升級訊息的角色名(畫面顯示用) */
  charName: string | null
}

export const GUIDE_FONT_MIN = 10
export const GUIDE_FONT_MAX = 40
export const GUIDE_FONT_DEFAULT = 16

export const GUIDE_BANDITS: readonly Bandit[] = ['kill', 'alira', 'kraityn', 'oak']

export function defaultGuideConfig (): CampaignGuideConfig {
  return { enabled: false, mode: 'full', collapsed: false, todo: { poe1: emptyTodo(), poe2: emptyTodo() }, leagueStart: true, bandit: 'kill', library: false, hints: true, rewards: true, rewardKinds: [...REWARD_KINDS], miniMap: true, colored: true, nextStop: true, dirHints: true, plans: [], activePlan: -1, poe2Plans: [], poe2ActivePlan: -1, areaLevel: true, planShowCurrent: true, charLevel: null, planSeen: null, fontSize: GUIDE_FONT_DEFAULT, pos: null, step: null, poe2Step: null, cls: null, clsAuto: true, charName: null }
}

function normStep (v: unknown): StepRef | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const act = Number(o.act); const i = Number(o.i)
  return Number.isInteger(act) && act >= 1 && act <= 10 && Number.isInteger(i) && i >= 0 ? { act, i } : null
}

/** 設定檔 → 設定(沒有 / 壞值逐欄回預設) */
export function normGuideConfig (v: unknown): CampaignGuideConfig {
  const d = defaultGuideConfig()
  if (!v || typeof v !== 'object') return d
  const o = v as Record<string, unknown>
  const bool = (k: keyof CampaignGuideConfig, def: boolean) => typeof o[k] === 'boolean' ? o[k] as boolean : def
  const str = (k: keyof CampaignGuideConfig) => typeof o[k] === 'string' && (o[k] as string).trim() ? (o[k] as string).trim().slice(0, 64) : null
  const out: CampaignGuideConfig = {
    enabled: bool('enabled', d.enabled),
    mode: o.mode === 'simple' ? 'simple' : 'full',
    collapsed: bool('collapsed', d.collapsed),
    todo: { poe1: normTodo((o.todo as Record<string, unknown> | undefined)?.poe1), poe2: normTodo((o.todo as Record<string, unknown> | undefined)?.poe2) },
    leagueStart: bool('leagueStart', d.leagueStart),
    bandit: GUIDE_BANDITS.includes(o.bandit as Bandit) ? o.bandit as Bandit : d.bandit,
    library: bool('library', d.library),
    hints: bool('hints', d.hints),
    rewards: bool('rewards', d.rewards),
    rewardKinds: Array.isArray(o.rewardKinds) ? REWARD_KINDS.filter(k => (o.rewardKinds as unknown[]).includes(k)) : d.rewardKinds,
    miniMap: bool('miniMap', d.miniMap),
    colored: bool('colored', d.colored),
    nextStop: bool('nextStop', d.nextStop),
    dirHints: bool('dirHints', d.dirHints),
    plans: (Array.isArray(o.plans) ? o.plans : []).slice(0, PLAN_LIMITS.plans).map(normPlan).filter((x): x is LevelingPlan => x != null),
    activePlan: -1,
    poe2Plans: (Array.isArray(o.poe2Plans) ? o.poe2Plans : []).slice(0, PLAN_LIMITS.plans).map(normPlan).filter((x): x is LevelingPlan => x != null).map(p => ({ ...p, game: 'poe2' as const })),
    poe2ActivePlan: -1,
    areaLevel: bool('areaLevel', d.areaLevel),
    planShowCurrent: bool('planShowCurrent', d.planShowCurrent),
    charLevel: Number.isInteger(o.charLevel) && (o.charLevel as number) >= 1 && (o.charLevel as number) <= 100 ? o.charLevel as number : null,
    planSeen: typeof o.planSeen === 'string' ? o.planSeen.slice(0, 120) : null,
    fontSize: typeof o.fontSize === 'number' && Number.isFinite(o.fontSize) ? Math.min(GUIDE_FONT_MAX, Math.max(GUIDE_FONT_MIN, Math.round(o.fontSize))) : d.fontSize,
    pos: normOverlayPos(o.pos),
    step: normStep(o.step),
    poe2Step: normStep(o.poe2Step),
    cls: str('cls'),
    clsAuto: bool('clsAuto', d.clsAuto),
    charName: str('charName')
  }
  const idx = (v: unknown, n: number) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < n ? v as number : -1
  out.activePlan = idx(o.activePlan, out.plans.length)
  out.poe2ActivePlan = idx(o.poe2ActivePlan, out.poe2Plans.length)
  return out
}
