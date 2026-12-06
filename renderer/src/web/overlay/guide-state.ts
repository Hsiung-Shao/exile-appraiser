/**
 * 章節助手狀態(2026-12-06,只 PoE1):路線資料(`./data/poe1/campaign/guide.json`)+ 進度。
 * - Client.txt 進入區域(`game-area`)→ `guideArea`:在路線附近找同區域的塊,找到就存進度;找不到 = 不在路線上(畫面標出來,不動進度)。
 * - 升級訊息(`game-level`)→ `guideLevel`:括號裡的職業 / 昇華名 → 基礎職業(`clsAuto` 開著才改)。
 * - 熱鍵 / 小卡按鈕 → `guideAction('prev' | 'next')`。
 * - 進入「絕望岩灘」(`1_1_1`)= 新角色 → 進度回第 1 步、自動判斷的職業清掉(等第一次升級再判斷)。
 * 資料第一次開啟才載入,之後常駐。不送任何輸入。
 */
import { computed, shallowRef, watch } from 'vue'
import { AppConfig } from '../Config'
import {
  blockEnd, blockStart, classOf, flattenGuide, gemPlan, indexOfRef, locate, nextBlock, nextStop, parsePobXml, pobCodeBytes, prevBlock, NEW_CHARACTER_AREA,
  type FlatStep, type GuideData, type GuideLang
} from '../../../../core/src/campaign/guide'
import { allPlanGems, currentStage, nextStage, type LevelingPlan } from '../../../../core/src/campaign/plan'

export const guideData = shallowRef<GuideData | null>(null)
/** 最近一次進入的區域不在路線附近(區域 id;null = 在路線上 / 還沒進過) */
export const guideOffRoute = shallowRef<string | null>(null)
let loading: Promise<GuideData | null> | null = null

export function loadGuideData (): Promise<GuideData | null> {
  if (guideData.value) return Promise.resolve(guideData.value)
  if (loading) return loading
  loading = (async () => {
    try {
      const res = await fetch('./data/poe1/campaign/guide.json')
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const g = await res.json() as GuideData
      guideData.value = g
      console.log(`[guide] 路線載入:${g.acts.reduce((n, a) => n + a.steps.length, 0)} 步(${g.source.route})`)
      return g
    } catch (e) {
      console.error('[guide] 路線載入失敗', e)
      return null
    } finally {
      loading = null
    }
  })()
  return loading
}

/** 章節助手的文字語言 = 遊戲客戶端語言(名稱要跟遊戲畫面一致;不是繁中就用英文) */
export function guideLang (): GuideLang {
  return AppConfig().language === 'cmn-Hant' ? 'cmn-Hant' : 'en'
}

export function guideActive (): boolean {
  const c = AppConfig()
  return c.game === 'poe1' && c.overlayMode && c.campaignGuide.enabled
}

/** 依目前設定過濾後的步驟 */
export const guideSteps = computed<FlatStep[]>(() => {
  const g = guideData.value
  const c = AppConfig().campaignGuide
  return g ? flattenGuide(g, { leagueStart: c.leagueStart, bandit: c.bandit, library: c.library }) : []
})

/** 寶石計畫(PoB 匯入的寶石 × 路線 × 職業;沒匯入 = null) */
export const guideGemPlan = computed(() => {
  const g = guideData.value
  const c = AppConfig().campaignGuide
  // 寶石來源 = 使用中流派計畫用到的寶石(階段順序)+ PoB 匯入的
  const plan = guidePlan.value
  const gems = [...new Set([...(plan ? allPlanGems(plan) : []), ...c.gems])]
  return g && gems.length ? gemPlan(g, guideSteps.value, c.cls, gems) : null
})

/** 使用中的拓荒流派計畫 */
export const guidePlan = computed<LevelingPlan | null>(() => {
  const c = AppConfig().campaignGuide
  return c.plans[c.activePlan] ?? null
})

/** 目前 / 下一個階段(索引;-1 = 沒有) */
export const guidePlanStage = computed(() => {
  const plan = guidePlan.value
  if (!plan) return null
  const steps = guideSteps.value
  const level = AppConfig().campaignGuide.charLevel
  return { cur: currentStage(plan, steps, guidePointer.value, level), next: nextStage(plan, steps, guidePointer.value, level) }
})


/** PoB 分享碼 → 寶石計畫(只讀分享碼本身,不上網;pobb.in 等網址不支援) */
export async function importPobCode (code: string): Promise<{ ok: true, count: number } | { ok: false, reason: 'format' | 'empty' }> {
  const bytes = pobCodeBytes(code)
  if (!bytes) return { ok: false, reason: 'format' }
  let xml: string
  try {
    const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'))
    xml = await new Response(stream).text()
  } catch { return { ok: false, reason: 'format' } }
  const pob = parsePobXml(xml)
  if (!pob) return { ok: false, reason: 'format' }
  if (!pob.gems.length) return { ok: false, reason: 'empty' }
  const c = AppConfig().campaignGuide
  c.gems = pob.gems.slice(0, 200)
  c.pobClass = pob.ascendancy ?? pob.cls
  // 還不知道職業 → 用 PoB 的(升級訊息之後會照 clsAuto 更新)
  const g = guideData.value
  if (!c.cls && pob.cls && (!g || g.classes[pob.cls])) c.cls = pob.cls
  console.log(`[guide] 匯入 PoB:${pob.cls ?? '?'} / ${pob.ascendancy ?? '-'},${pob.gems.length} 顆寶石`)
  return { ok: true, count: pob.gems.length }
}

/** 目前區域塊的起點(依設定裡的進度) */
export const guidePointer = computed(() => indexOfRef(guideSteps.value, AppConfig().campaignGuide.step))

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
  const c = AppConfig().campaignGuide
  if (c.step?.act === s.act && c.step.i === s.i) return
  c.step = { act: s.act, i: s.i }
}

export function guideArea (area: string): void {
  if (!guideActive()) return
  const steps = guideSteps.value
  if (!steps.length) return
  if (area === NEW_CHARACTER_AREA) {
    const c = AppConfig().campaignGuide
    guideOffRoute.value = null
    if (guidePointer.value !== 0 || c.step != null) console.log('[guide] 進入絕望岩灘 = 新角色,從第 1 步開始')
    c.step = null
    c.charLevel = 1
    c.planSeen = null
    if (c.clsAuto) { c.cls = null; c.charName = null }
    return
  }
  const at = locate(steps, guidePointer.value, area)
  if (at == null) {
    guideOffRoute.value = area
    console.log(`[guide] ${area} 不在路線附近,維持進度`)
    return
  }
  guideOffRoute.value = null
  if (at !== guidePointer.value) console.log(`[guide] 進入 ${area} → 第 ${steps[at].act} 章第 ${steps[at].i} 步`)
  setPointer(at)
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

export function guideAction (a: 'prev' | 'next'): void {
  if (!guideActive()) return
  const steps = guideSteps.value
  if (!steps.length) return
  guideOffRoute.value = null
  setPointer(a === 'next' ? nextBlock(steps, guidePointer.value) : prevBlock(steps, guidePointer.value))
}

/** 跳到某一章的開頭(小卡章節選單) */
export function guideJumpAct (act: number): void {
  const steps = guideSteps.value
  const i = steps.findIndex(s => s.act === act)
  if (i === -1) return
  guideOffRoute.value = null
  setPointer(i)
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
