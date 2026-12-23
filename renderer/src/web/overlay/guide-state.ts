/**
 * 章節助手狀態(2026-12-06):路線資料(`./data/<遊戲>/campaign/guide.json`;PoE2 2026-12-06 起)+ 進度(兩代各存一份)。
 * - Client.txt 進入區域(guide-todo.ts)→ `guideArea`:在路線附近找同區域的塊,找到就存進度;找不到 = 不在路線上(畫面標出來,不動進度)。
 * - 認出目前角色(guide-todo.ts)→ `guideCharacter`:括號裡的職業 / 昇華名 → 基礎職業(`clsAuto` 開著才改)。
 * - 熱鍵 / 小卡按鈕 → `guideAction('prev' | 'next' | 'toggle')`(toggle = 小卡縮成一行 / 展開)。
 * - 待辦自動打勾在 `guide-todo.ts`。
 * - 進入起點(PoE1「絕望岩灘」`1_1_1`、PoE2 資料的 `startArea`)= 新角色 → 進度回第 1 步、自動判斷的職業清掉(等第一次升級再判斷)。
 * - PoE2:同名區域的劇情前後版本經 `areaAlias` 併成一個;城鎮(`towns`)不在路線附近時不標「不在路線上」;寶石計畫(在哪拿)不用(任務獎勵資料只有 PoE1)。
 *   2026-12-11 起 PoE2 也有流派計畫(`poe2Plans` / `poe2ActivePlan`,寶石資料取自 PoB2 + GGPK)。
 * 資料第一次開啟才載入,之後常駐。不送任何輸入。
 * 簡中介面 + PoE2:攻略文字(步驟、提示、區域 / 章節 / 頭目名)依 `src/i18n/cmn-Hans.guide.poe2.json`(繁中原文 → 簡中)換掉再交給畫面;
 * 寶石名(`gems`)不換(跟遊戲內搜尋一致);對照表沒有的句子照原文。PoE1 不換。
 */
import { computed, shallowRef, watch } from 'vue'
import { AppConfig } from '../Config'
import {
  blockEnd, blockStart, classOf, flattenGuide, gemPlan, indexOfRef, locate, nextBlock, nextStop, prevBlock, routeArea, NEW_CHARACTER_AREA,
  type FlatStep, type GuideData, type GuideLang, type StepRef
} from '../../../../core/src/campaign/guide'
import type { CampaignGuideConfig } from './guide-config'
import { allPlanGems, currentStage, nextStage, type LevelingPlan } from '../../../../core/src/campaign/plan'
import { poe2Maps, type CampaignMaps, type Poe2MapData } from '../../../../core/src/campaign/map'

export const guideData = shallowRef<GuideData | null>(null)
type GuideGame = 'poe1' | 'poe2'
const dataGame = (g: GuideData | null) => g?.game ?? 'poe1'
/** 最近一次進入的區域不在路線附近(區域 id;null = 在路線上 / 還沒進過) */
export const guideOffRoute = shallowRef<string | null>(null)
let loading: Promise<GuideData | null> | null = null

let loadingFor: GuideGame | null = null
let loadToken: symbol | null = null
/** 換字之前的原始資料(切介面語言時重新套用) */
let rawGuide: GuideData | null = null

type HansDict = Record<string, string>
let hansDict: Promise<HansDict> | null = null
function loadHansDict (): Promise<HansDict> {
  hansDict ??= import('../../i18n/cmn-Hans.guide.poe2.json').then(m => m.default as HansDict)
  return hansDict
}

/**
 * 依對照表換掉攻略文字:`zh`、步驟 `t`,以及只有中文的 `en`(= `zh`,PoE2 攻略原文沒有英文);`gems` / `gemLabels` 不換。
 */
export function localizeGuide (g: GuideData, dict: HansDict): GuideData {
  const tr = (s: unknown) => typeof s === 'string' ? (dict[s] ?? s) : s
  const walk = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(walk)
    if (!x || typeof x !== 'object') return x
    const o = x as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(o)) {
      if (k === 'zh' || k === 't') out[k] = tr(v)
      else if (k === 'en' && v === o.zh) out[k] = tr(v)
      else out[k] = walk(v)
    }
    return out
  }
  const out: Record<string, unknown> = {}
  // `lines` = 比對 Client.txt 用的台詞原文,不能換字
  for (const [k, v] of Object.entries(g)) out[k] = k === 'gems' || k === 'gemLabels' || k === 'lines' ? v : walk(v)
  return out as unknown as GuideData
}

/** 原始資料 → 畫面用的資料(簡中介面 + PoE2 才換字) */
async function displayGuide (g: GuideData): Promise<GuideData> {
  if (dataGame(g) !== 'poe2' || AppConfig().uiLanguage !== 'cmn-Hans') return g
  try {
    return localizeGuide(g, await loadHansDict())
  } catch (e) {
    console.error('[guide] 簡中攻略對照表載入失敗', e)
    return g
  }
}

export function loadGuideData (): Promise<GuideData | null> {
  const game: GuideGame = AppConfig().game === 'poe2' ? 'poe2' : 'poe1'
  if (guideData.value && dataGame(guideData.value) === game) return Promise.resolve(guideData.value)
  if (loading && loadingFor === game) return loading
  loadingFor = game
  const token = Symbol(game)
  loadToken = token
  const p: Promise<GuideData | null> = (async () => {
    try {
      const res = await fetch(`./data/${game}/campaign/guide.json`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const g = await res.json() as GuideData
      // 載入途中換了遊戲 → 丟掉
      if (loadingFor !== game) return null
      rawGuide = g
      const shown = await displayGuide(g)
      if (loadingFor !== game) return null
      guideData.value = shown
      console.log(`[guide] 路線載入:${g.acts.reduce((n, a) => n + a.steps.length, 0)} 步(${g.source.route})`)
      return shown
    } catch (e) {
      console.error('[guide] 路線載入失敗', e)
      return null
    } finally {
      if (loadToken === token) { loading = null; loadingFor = null }
    }
  })()
  loading = p
  return p
}

/** 章節地圖:PoE1(2026-12-09)= 世界面板底圖 + 節點;PoE2(2026-12-23)= 遊戲世界地圖 + 節點。各自 data/<遊戲>/campaign/maps/pins.json */
const rawMaps = { poe1: shallowRef<CampaignMaps | null>(null), poe2: shallowRef<Poe2MapData | null>(null) }
/** 目前路線那個遊戲的地圖(PoE2 的名稱 / 頭目取自路線資料 → 換介面語言會跟著換) */
export const campaignMaps = computed<CampaignMaps | null>(() => {
  const g = guideData.value
  if (dataGame(g) !== 'poe2') return rawMaps.poe1.value
  return g && rawMaps.poe2.value ? poe2Maps(rawMaps.poe2.value, g) : null
})
const mapsLoading: Record<GuideGame, Promise<boolean> | null> = { poe1: null, poe2: null }
/** 載入目前遊戲的地圖;成功(或已載入)= true */
export function loadCampaignMaps (): Promise<boolean> {
  const game: GuideGame = AppConfig().game === 'poe2' ? 'poe2' : 'poe1'
  if (rawMaps[game].value) return Promise.resolve(true)
  return mapsLoading[game] ??= (async () => {
    try {
      const res = await fetch(`./data/${game}/campaign/maps/pins.json`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      rawMaps[game].value = await res.json()
      return true
    } catch (e) {
      console.error('[guide] 章節地圖載入失敗', e)
      return false
    } finally { mapsLoading[game] = null }
  })()
}
export function mapImageUrl (img: string): string {
  return `./data/${dataGame(guideData.value) === 'poe2' ? 'poe2' : 'poe1'}/campaign/maps/${img}`
}

/** 目前遊戲的進度(PoE1 `step`、PoE2 `poe2Step`) */
export function guideProgress (c: CampaignGuideConfig = AppConfig().campaignGuide): StepRef | null {
  return AppConfig().game === 'poe2' ? c.poe2Step : c.step
}
export function setGuideProgress (v: StepRef | null): void {
  const c = AppConfig().campaignGuide
  if (AppConfig().game === 'poe2') c.poe2Step = v
  else c.step = v
}

/** 目前載入的是 PoE2 路線(畫面藏起 PoE1 才有的項目:盜賊 / 職業獎勵 / 流派計畫 / 寶石) */
export function isPoe2Guide (): boolean {
  return dataGame(guideData.value) === 'poe2'
}

/** 章節助手的文字語言 = 遊戲客戶端語言(名稱要跟遊戲畫面一致;不是繁中就用英文) */
export function guideLang (): GuideLang {
  return AppConfig().language === 'cmn-Hant' ? 'cmn-Hant' : 'en'
}

export function guideActive (): boolean {
  const c = AppConfig()
  return (c.game === 'poe1' || c.game === 'poe2') && c.overlayMode && c.campaignGuide.enabled
}

/** 依目前設定過濾後的步驟 */
export const guideSteps = computed<FlatStep[]>(() => {
  const g = guideData.value
  const c = AppConfig().campaignGuide
  // 資料還是另一款遊戲的(換遊戲後重新載入前)= 沒有步驟
  if (g && dataGame(g) !== (AppConfig().game === 'poe2' ? 'poe2' : 'poe1')) return []
  return g ? flattenGuide(g, { leagueStart: c.leagueStart, bandit: c.bandit, library: c.library }) : []
})

/** 目前遊戲的流派計畫清單(PoE1 `plans`、PoE2 `poe2Plans`;設定頁編輯器與小卡共用) */
export function guidePlans (c: CampaignGuideConfig = AppConfig().campaignGuide): LevelingPlan[] {
  return AppConfig().game === 'poe2' ? c.poe2Plans : c.plans
}
/** 目前遊戲使用中的計畫索引;-1 = 不用 */
export function guideActivePlan (c: CampaignGuideConfig = AppConfig().campaignGuide): number {
  return AppConfig().game === 'poe2' ? c.poe2ActivePlan : c.activePlan
}
export function setGuideActivePlan (i: number): void {
  const c = AppConfig().campaignGuide
  if (AppConfig().game === 'poe2') c.poe2ActivePlan = i
  else c.activePlan = i
}

/** 寶石計畫(使用中流派計畫的寶石 × 路線 × 職業;沒有計畫 / 沒有寶石 = null)。PoE2 沒有任務獎勵資料 = null */
export const guideGemPlan = computed(() => {
  const g = guideData.value
  const c = AppConfig().campaignGuide
  if (AppConfig().game === 'poe2') return null
  // 寶石來源 = 使用中流派計畫用到的寶石(階段順序;2026-12-06 使用者裁定拿掉 PoB 匯入)
  const plan = guidePlan.value
  const gems = plan ? allPlanGems(plan) : []
  return g && gems.length ? gemPlan(g, guideSteps.value, c.cls, gems) : null
})

/** 使用中的拓荒流派計畫 */
export const guidePlan = computed<LevelingPlan | null>(() => {
  const c = AppConfig().campaignGuide
  return guidePlans(c)[guideActivePlan(c)] ?? null
})

/** 目前 / 下一個階段(索引;-1 = 沒有) */
export const guidePlanStage = computed(() => {
  const plan = guidePlan.value
  if (!plan) return null
  const steps = guideSteps.value
  const level = AppConfig().campaignGuide.charLevel
  return { cur: currentStage(plan, steps, guidePointer.value, level), next: nextStage(plan, steps, guidePointer.value, level) }
})



/** 目前區域塊的起點(依設定裡的進度) */
export const guidePointer = computed(() => indexOfRef(guideSteps.value, guideProgress()))

/** 目前區域塊:起點到終點 */
export const guideBlock = computed(() => {
  const steps = guideSteps.value
  if (!steps.length) return []
  const start = blockStart(steps, guidePointer.value)
  return steps.slice(start, blockEnd(steps, start) + 1)
})

/** 下一站(目前區域塊之後第一個換了區域的塊) */
export const guideNextStop = computed(() => nextStop(guideSteps.value, guidePointer.value))

function setPointer (i: number): void {
  const s = guideSteps.value[i]
  if (!s) return
  const cur = guideProgress()
  if (cur?.act === s.act && cur.i === s.i) return
  setGuideProgress({ act: s.act, i: s.i })
}

/** 進入區域;`ptr` = 目前角色走到的步驟(guide-todo.ts 算好的,小卡跟著它) */
export function guideArea (raw: string, ptr?: number | null): void {
  if (!guideActive()) return
  const g = guideData.value
  const steps = guideSteps.value
  if (!g || !steps.length) return
  const area = routeArea(g, raw)
  const at = ptr === undefined ? locate(steps, guidePointer.value, area) : ptr != null && steps[ptr]?.step.area === area ? ptr : null
  if (at == null && g.towns?.includes(area)) {
    // 回城鎮(PoE2 路線不列回城鎮的步驟):不動進度、也不標「不在路線上」
    guideOffRoute.value = null
    return
  }
  if (at == null) {
    guideOffRoute.value = area
    console.log(`[guide] ${area} 不在路線附近,維持進度`)
    return
  }
  guideOffRoute.value = null
  if (at !== guidePointer.value || guideProgress() == null) console.log(`[guide] 進入 ${area} → 第 ${steps[at].act} 章第 ${steps[at].i} 步`)
  setPointer(at)
}

/** 目前角色的進度、等級、職業 → 小卡;`changed` = 換成另一個角色(換技能提示重來) */
export function guideCharacter (e: { name: string | null, cls: string | null, level: number | null, step: StepRef | null }, changed: boolean): void {
  const c = AppConfig().campaignGuide
  guideOffRoute.value = null
  setGuideProgress(e.step)
  c.charLevel = e.level
  if (changed) {
    c.planSeen = null
    if (c.clsAuto) c.cls = null
  }
  c.charName = e.name
  if (e.name != null && e.cls != null && e.level != null) guideLevel({ name: e.name, cls: e.cls, level: e.level })
}

export function guideLevel (e: { name: string, cls: string, level: number }): void {
  const g = guideData.value
  const c = AppConfig().campaignGuide
  if (!g || !guideActive()) return
  if (c.charName !== e.name) c.charName = e.name
  if (c.charLevel !== e.level) c.charLevel = e.level
  if (!c.clsAuto) return
  const base = classOf(g, e.cls)
  if (base && base !== c.cls) {
    c.cls = base
    console.log(`[guide] 職業 ${e.cls} → ${base}`)
  }
}

/** 玩家自己跳進度(熱鍵 / 選單)的次數 → guide-todo.ts 對齊自動打勾的位置 */
export const guideUserMoves = shallowRef(0)

export function guideAction (a: 'prev' | 'next' | 'toggle'): void {
  if (!guideActive()) return
  if (a === 'toggle') {
    const c = AppConfig().campaignGuide
    c.collapsed = !c.collapsed
    return
  }
  const steps = guideSteps.value
  if (!steps.length) return
  guideOffRoute.value = null
  setPointer(a === 'next' ? nextBlock(steps, guidePointer.value) : prevBlock(steps, guidePointer.value))
  guideUserMoves.value++
}

/** 跳到某一章的開頭(小卡章節選單) */
export function guideJumpAct (act: number): void {
  const steps = guideSteps.value
  const i = steps.findIndex(s => s.act === act)
  if (i === -1) return
  guideOffRoute.value = null
  setPointer(i)
  guideUserMoves.value++
}

/** 跳到路線上第 i 步所在的區域塊(設定頁「跳到」選單) */
export function guideJumpStep (i: number): void {
  const steps = guideSteps.value
  if (!steps[i]) return
  guideOffRoute.value = null
  setPointer(blockStart(steps, i))
  guideUserMoves.value++
}

// (放在檔尾:watch 一建立就會讀 guidePointer 等上面定義的 computed)
/** 換技能提示:目前階段換成沒提示過的 → 記下這時的區域塊,在這一塊裡一直顯示,離開這一塊就收起 */
export const guideStageBanner = shallowRef<{ key: string, pointer: number } | null>(null)
const stageKey = () => {
  const plan = guidePlan.value
  const st = guidePlanStage.value
  return plan && st && st.cur >= 0 ? `${plan.name}|${plan.stages[st.cur].id}` : null
}
// planSeen 也要看:新角色清掉它時 key / 區域塊可能都沒變
watch([stageKey, () => guidePointer.value, () => AppConfig().campaignGuide.planSeen], ([key, pointer]) => {
  const c = AppConfig().campaignGuide
  const b = guideStageBanner.value
  if (b && (b.key !== key || b.pointer !== pointer)) guideStageBanner.value = null
  if (key && key !== c.planSeen && guideActive()) {
    c.planSeen = key
    guideStageBanner.value = { key, pointer }
    console.log(`[guide] 換技能:${key}`)
  }
})

// 換遊戲(視窗模式 / 瀏覽器預覽不重新啟動)→ 章節助手開著就換資料
watch(() => AppConfig().game, () => { if (guideActive()) void loadGuideData() })

// 換介面語言 → 已載入的路線重新套用簡中對照(只有 PoE2 會變)
watch(() => AppConfig().uiLanguage, async () => {
  const raw = rawGuide
  if (!raw || guideData.value == null || dataGame(guideData.value) !== dataGame(raw)) return
  const shown = await displayGuide(raw)
  if (rawGuide === raw) guideData.value = shown
})
