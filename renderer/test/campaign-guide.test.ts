// 2026-12-06 章節助手(只 PoE1):設定正規化、host-config、分頁 / 熱鍵、進度狀態、接線與兩語字串。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { AppConfig, _roundTripForTest, hostConfigOf } from '../src/web/Config'
import { defaultGuideConfig, normGuideConfig } from '../src/web/overlay/guide-config'
import { guidePlanStage, guideStageBanner } from '../src/web/overlay/guide-state'
import { guideAction, guideArea, guideBlock, guideData, guideGemPlan, guideJumpAct, guideLevel, guideNextStop, guideOffRoute, guidePointer, guideSteps, importPobCode } from '../src/web/overlay/guide-state'
import zlib from 'node:zlib'
import { isTabVisible, resolveSettingsTab } from '../src/web/settings/settings-tabs'
import type { GuideData } from '../../core/src/campaign/guide'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8')

describe('設定', () => {
  it('G1 預設關;壞值逐欄回預設;字串裁切', () => {
    expect(normGuideConfig(undefined)).toEqual(defaultGuideConfig())
    expect(defaultGuideConfig().enabled).toBe(false)
    const n = normGuideConfig({ enabled: true, bandit: 'nope', step: { act: 11, i: 0 }, cls: '  Witch ', clsAuto: 'x', pos: { x: 0.5, y: 0.2 } })
    expect(n.enabled).toBe(true)
    expect(n.bandit).toBe('kill')
    expect(n.step).toBeNull()
    expect(n.cls).toBe('Witch')
    expect(n.clsAuto).toBe(true)
    expect(normGuideConfig({ step: { act: 3, i: 12 }, bandit: 'oak' })).toMatchObject({ step: { act: 3, i: 12 }, bandit: 'oak' })
    expect(defaultGuideConfig()).toMatchObject({ colored: true, nextStop: true })
    expect(normGuideConfig({ colored: false, nextStop: 'x' })).toMatchObject({ colored: false, nextStop: true })
    expect(defaultGuideConfig()).toMatchObject({ dirHints: true, gems: [], pobClass: null })
    expect(normGuideConfig({ gems: ['Gems/SkillGemFireball', 'Gems/SkillGemFireball', 'bad path', 3], dirHints: false }))
      .toMatchObject({ gems: ['Gems/SkillGemFireball'], dirHints: false })
  })
  it('G2 設定檔往返;host-config 只在 PoE1 開著時 campaignGuide = true', () => {
    const raw = JSON.stringify({ campaignGuide: { enabled: true, bandit: 'alira', step: { act: 2, i: 5 } }, hotkeyGuideNext: 'Ctrl + ]' })
    const { config, serialized } = _roundTripForTest(raw)
    expect(config.campaignGuide).toMatchObject({ enabled: true, bandit: 'alira', step: { act: 2, i: 5 } })
    expect(JSON.parse(serialized).campaignGuide.bandit).toBe('alira')
    const c = { ...config, game: 'poe1' as const }
    expect(hostConfigOf(c).campaignGuide).toBe(true)
    expect(hostConfigOf(c).hotkeyGuideNext).toBe('Ctrl + ]')
    expect(hostConfigOf({ ...c, game: 'poe2' }).campaignGuide).toBe(false)
    expect(hostConfigOf({ ...c, campaignGuide: { ...c.campaignGuide, enabled: false } }).campaignGuide).toBe(false)
  })
  it('G3 分頁只在 PoE1;PoE2 指定 guide → 計時器頁', () => {
    expect(isTabVisible('guide', 'poe1')).toBe(true)
    expect(isTabVisible('guide', 'poe2')).toBe(false)
    expect(resolveSettingsTab('guide', 'poe1')).toBe('guide')
    expect(resolveSettingsTab('guide', 'poe2')).toBe('timer')
  })
})

describe('進度狀態(真資料)', () => {
  const data = JSON.parse(read('data/poe1/campaign/guide.json')) as GuideData

  it('S1 進入區域 → 跟著路線;路線外 → 標出來、不動進度;熱鍵上一區 / 下一區;跳章', () => {
    const c = AppConfig()
    c.game = 'poe1'
    c.overlayMode = true
    c.campaignGuide = { ...defaultGuideConfig(), enabled: true }
    guideData.value = data
    expect(guidePointer.value).toBe(0)
    const steps = guideSteps.value
    const second = guideBlock.value.length
    guideArea(steps[second].step.area)
    expect(guidePointer.value).toBe(second)
    expect(c.campaignGuide.step).toEqual({ act: steps[second].act, i: steps[second].i })

    guideArea('MapWorldsBogus')
    expect(guideOffRoute.value).toBe('MapWorldsBogus')
    expect(guidePointer.value).toBe(second)

    guideAction('prev')
    expect(guidePointer.value).toBe(0)
    expect(guideOffRoute.value).toBeNull()
    guideAction('next')
    expect(guidePointer.value).toBe(second)

    guideJumpAct(4)
    expect(guideBlock.value[0].act).toBe(4)
  })
  it('S4 新角色:進入絕望岩灘 → 回第 1 步、自動判斷的職業清掉;下一站跟著進度', () => {
    const c = AppConfig()
    guideJumpAct(3)
    c.campaignGuide.cls = 'Witch'
    c.campaignGuide.charName = 'Old'
    guideArea('1_1_1')
    expect(c.campaignGuide.step).toBeNull()
    expect(guidePointer.value).toBe(0)
    expect(c.campaignGuide.cls).toBeNull()
    expect(c.campaignGuide.charName).toBeNull()
    expect(guideNextStop.value?.area).toBe('1_1_town')
    // 手動選的職業(關掉自動判斷)不清
    c.campaignGuide.clsAuto = false
    c.campaignGuide.cls = 'Ranger'
    guideArea('1_1_1')
    expect(c.campaignGuide.cls).toBe('Ranger')
    c.campaignGuide.clsAuto = true
  })
  it('S5 PoB 分享碼匯入 → 寶石計畫;職業未知時用 PoB 的;壞碼回原因', async () => {
    const c = AppConfig()
    c.campaignGuide = { ...defaultGuideConfig(), enabled: true }
    c.game = 'poe1'
    const xml = '<PathOfBuilding><Build className="Witch" ascendClassName="Necromancer"/><Skills><Gem gemId="Metadata/Items/Gems/SkillGemRaiseZombie"/><Gem gemId="Metadata/Items/Gems/SupportGemArcaneSurge"/></Skills></PathOfBuilding>'
    const code = zlib.deflateSync(Buffer.from(xml)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_')
    expect(await importPobCode(code)).toEqual({ ok: true, count: 2 })
    expect(c.campaignGuide).toMatchObject({ cls: 'Witch', pobClass: 'Necromancer', gems: ['Gems/SkillGemRaiseZombie', 'Gems/SupportGemArcaneSurge'] })
    const plan = guideGemPlan.value!
    expect([...plan.steps.values()][0]).toEqual({ take: ['Gems/SkillGemRaiseZombie'], buy: [{ npc: 'Nessa', gems: ['Gems/SupportGemArcaneSurge'] }] })
    expect(await importPobCode('https://pobb.in/abc')).toEqual({ ok: false, reason: 'format' })
    c.campaignGuide = defaultGuideConfig()
    expect(guideGemPlan.value).toBeNull()
  })
  it('S6 流派計畫:等級 / 區域到了換階段、只提示一次、離開區域塊收起;寶石計畫含計畫的寶石', async () => {
    const { nextTick } = await import('vue')
    const c = AppConfig()
    c.game = 'poe1'
    c.campaignGuide = { ...defaultGuideConfig(), enabled: true, cls: 'Witch' }
    c.campaignGuide.plans = normGuideConfig({ plans: [{ name: 'P', stages: [
      { id: 'a', links: [{ gems: ['Gems/SkillGemFireball'] }] },
      { id: 'b', at: { level: 4 }, links: [{ gems: ['Gems/SkillGemFireball', 'Gems/SupportGemArcaneSurge'] }], notes: [{ text: '買秘能', warn: true }] }
    ] }], activePlan: 0 }).plans
    c.campaignGuide.activePlan = 0
    await nextTick()
    expect(guidePlanStage.value).toEqual({ cur: 0, next: 1 })
    expect(guideGemPlan.value).not.toBeNull()
    guideArea('1_1_1') // 新角色:等級回 1、提示記錄清掉
    await nextTick()
    expect(c.campaignGuide.charLevel).toBe(1)
    guideLevel({ name: 'Me', cls: 'Witch', level: 4 })
    await nextTick()
    expect(guidePlanStage.value?.cur).toBe(1)
    expect(guideStageBanner.value?.key).toBe('P|b')
    expect(c.campaignGuide.planSeen).toBe('P|b')
    guideAction('next')
    await nextTick()
    expect(guideStageBanner.value).toBeNull()
    guideAction('prev')
    await nextTick()
    expect(guideStageBanner.value).toBeNull() // 已提示過不再跳
    expect(_roundTripForTest(JSON.stringify({ campaignGuide: c.campaignGuide })).config.campaignGuide.plans[0].stages[1].notes[0].text).toBe('買秘能')
    c.campaignGuide = defaultGuideConfig()
  })
  it('S2 PoE2 / 關閉時不動', () => {
    const c = AppConfig()
    c.campaignGuide.step = null
    c.game = 'poe2'
    guideAction('next')
    expect(c.campaignGuide.step).toBeNull()
    c.game = 'poe1'
    c.campaignGuide.enabled = false
    guideAction('next')
    expect(c.campaignGuide.step).toBeNull()
    c.campaignGuide.enabled = true
  })
  it('S3 升級訊息 → 職業(昇華名也認);關掉自動判斷就不改', () => {
    const c = AppConfig()
    c.campaignGuide.cls = null
    guideLevel({ name: 'Me', cls: '死靈師', level: 2 })
    expect(c.campaignGuide.cls).toBe('Witch')
    expect(c.campaignGuide.charName).toBe('Me')
    c.campaignGuide.clsAuto = false
    guideLevel({ name: 'Me', cls: 'Juggernaut', level: 3 })
    expect(c.campaignGuide.cls).toBe('Witch')
    c.campaignGuide = defaultGuideConfig()
  })
})

describe('接線與字串', () => {
  it('W1 App.vue:小卡、區域 / 升級 / 熱鍵事件', () => {
    const app = read('renderer/src/web/App.vue')
    expect(app).toMatch(/<guide-card v-if="isOverlay"/)
    expect(app).toContain('guideArea(')
    expect(app).toContain('Host.onGameLevel(guideLevel)')
    expect(app).toContain('Host.onGuideAction(guideAction)')
    const card = read('renderer/src/web/overlay/GuideCard.vue')
    expect(card).toContain('overlayLayers.guide')
    expect(card).toContain("'guide'")
    // 寶石計畫與方向提示:複製只寫剪貼簿;方向提示可關
    expect(card).toContain('guideGemPlan')
    expect(card).toContain('navigator.clipboard.writeText')
    expect(card).toMatch(/c\.dirHints \?/)
    expect(card).toContain('guideStageBanner')
    expect(read('renderer/src/web/settings/GuidePlanEditor.vue')).toMatch(/encodePlan[\s\S]*decodePlan|decodePlan[\s\S]*encodePlan/)
    const tab = read('renderer/src/web/settings/tabs/Guide.vue')
    expect(tab).toContain('<guide-plan-editor')
    // 2026-12-06 重新設計:狀態卡 + 四個子分頁
    expect(tab).toContain('data-setting="guide-view"')
    for (const v of ['route', 'card', 'plan', 'gems']) expect(tab).toContain(`data-view="${v}"`.replace('data-view="plan"', 'guide-plan-editor'))
    expect(read('renderer/src/web/settings/tabState.ts')).toContain('guideView')
    expect(tab).toContain('importPobCode')
    expect(tab).toContain('data-setting="guide-dir-hints"')
  })
  it('W2 兩語 ppz.guide.* 鍵相同', () => {
    const zh = JSON.parse(read('renderer/src/i18n/cmn-Hant.json')).ppz
    const en = JSON.parse(read('renderer/src/i18n/en.json')).ppz
    expect(Object.keys(zh.guide).sort()).toEqual(Object.keys(en.guide).sort())
    expect(Object.keys(zh.guide.plan).sort()).toEqual(Object.keys(en.guide.plan).sort())
    for (const v of [zh, en]) {
      expect(v.tab_guide).toBeTruthy()
      expect(v.tab_lead.guide).toBeTruthy()
      expect(v.hk.guide_prev && v.hk.guide_next && v.hk_group.guide).toBeTruthy()
    }
  })
  it('W3 資料來源授權:exile-leveling MIT 檔在 LICENSES/、NOTICE 有列', () => {
    expect(read('LICENSES/exile-leveling.MIT')).toContain('MIT')
    expect(read('NOTICE.md')).toContain('exile-leveling')
  })
})
