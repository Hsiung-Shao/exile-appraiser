// 2026-12-06 章節助手(PoE1;PoE2 同日加入,見「PoE2 路線」):設定正規化、host-config、分頁 / 熱鍵、進度狀態、接線與兩語字串。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { AppConfig, _roundTripForTest, hostConfigOf } from '../src/web/Config'
import { defaultGuideConfig, normGuideConfig } from '../src/web/overlay/guide-config'
import { guideActivePlan, guidePlan, guidePlans, guidePlanStage, guideProgress, guideStageBanner, isPoe2Guide, localizeGuide, setGuideActivePlan, setGuideProgress } from '../src/web/overlay/guide-state'
import { guideAction, guideArea, guideCharacter, guideBlock, guideData, guideGemPlan, guideJumpAct, guideJumpStep, guideLevel, guideNextStop, guideOffRoute, guidePointer, guideSteps } from '../src/web/overlay/guide-state'
import { isTabVisible, resolveSettingsTab, SETTINGS_TABS } from '../src/web/settings/settings-tabs'
import { actName, areaLevel, levelTone, routeArea, stepList, stepParts, stepText, type GuideData, type GuideTodo } from '../../core/src/campaign/guide'
import { todoParts } from '../../core/src/campaign/todo'
import { decodePlan, encodePlan, emptyPlan, planGame } from '../../core/src/campaign/plan'
import { filterGems, pickerGems } from '../src/web/settings/gem-picker'
import { hotkeyTable } from '../src/web/settings/hotkey-table'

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
    expect(defaultGuideConfig()).toMatchObject({ dirHints: true })
    expect(defaultGuideConfig()).not.toHaveProperty('gems')
    expect(normGuideConfig({ dirHints: false })).toMatchObject({ dirHints: false })
  })
  it('G2 設定檔往返;host-config 開著時 campaignGuide = true(2026-12-06 起兩代都是)', () => {
    const raw = JSON.stringify({ campaignGuide: { enabled: true, bandit: 'alira', step: { act: 2, i: 5 } }, hotkeyGuideNext: 'Ctrl + ]' })
    const { config, serialized } = _roundTripForTest(raw)
    expect(config.campaignGuide).toMatchObject({ enabled: true, bandit: 'alira', step: { act: 2, i: 5 } })
    expect(JSON.parse(serialized).campaignGuide.bandit).toBe('alira')
    const c = { ...config, game: 'poe1' as const }
    expect(hostConfigOf(c).campaignGuide).toBe(true)
    expect(hostConfigOf(c).hotkeyGuideNext).toBe('Ctrl + ]')
    expect(hostConfigOf({ ...c, game: 'poe2' }).campaignGuide).toBe(true)
    expect(hostConfigOf({ ...c, campaignGuide: { ...c.campaignGuide, enabled: false } }).campaignGuide).toBe(false)
  })
  it('G3 分頁與熱鍵兩代都有(2026-12-06 PoE2 加入)', () => {
    expect(isTabVisible('guide', 'poe1')).toBe(true)
    expect(isTabVisible('guide', 'poe2')).toBe(true)
    expect(resolveSettingsTab('guide', 'poe2')).toBe('guide')
    // 2026-12-07 使用者:先以 beta 合併 → 選單與頁首標 Beta(只有章節助手)
    // 2026-12-15 過濾器同步(分支開發中)也標 Beta
    expect(SETTINGS_TABS.filter(x => x.beta).map(x => x.id)).toEqual(['guide', 'filter'])
    const sw = read('renderer/src/web/settings/SettingsWindow.vue')
    expect(sw).toContain('v-if="tb.beta"')
    expect(sw).toContain('v-if="isBeta"')
    for (const f of ['cmn-Hant', 'en']) expect(JSON.parse(read(`renderer/src/i18n/${f}.json`)).ppz.beta, f).toBe('Beta')
    for (const game of ['poe1', 'poe2'] as const) {
      expect(hotkeyTable({ ...AppConfig(), game }, { overlay: true }).some(x => x.id === 'guide'), game).toBe(true)
    }
  })
  it('G4 進度兩代分開存:poe2Step 往返、壞值回 null', () => {
    expect(normGuideConfig({ step: { act: 2, i: 1 }, poe2Step: { act: 5, i: 3 } })).toMatchObject({ step: { act: 2, i: 1 }, poe2Step: { act: 5, i: 3 } })
    expect(normGuideConfig({ poe2Step: { act: 0, i: 1 } }).poe2Step).toBeNull()
    expect(defaultGuideConfig().poe2Step).toBeNull()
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

    // 設定頁「跳到」:任一步 → 那一步所在區域塊的起點
    guideArea('MapWorldsBogus')
    const mid = second + 1 < steps.length && steps[second + 1].step.area === steps[second].step.area ? second + 1 : second
    guideJumpStep(mid)
    expect(guidePointer.value).toBe(second)
    expect(guideOffRoute.value).toBeNull()
  })
  it('S4 換成另一個角色:進度、等級一起換,自動判斷的職業清掉;下一站跟著進度', () => {
    const c = AppConfig()
    guideJumpAct(3)
    c.campaignGuide.cls = 'Witch'
    c.campaignGuide.charName = 'Old'
    guideCharacter({ name: null, cls: null, level: 1, step: { act: 1, i: 0 } }, true)
    expect(guidePointer.value).toBe(0)
    expect(c.campaignGuide.cls).toBeNull()
    expect(c.campaignGuide.charName).toBeNull()
    expect(guideNextStop.value?.area).toBe('1_1_town')
    // 手動選的職業(關掉自動判斷)不清
    c.campaignGuide.clsAuto = false
    c.campaignGuide.cls = 'Ranger'
    guideCharacter({ name: null, cls: null, level: 1, step: { act: 1, i: 0 } }, true)
    expect(c.campaignGuide.cls).toBe('Ranger')
    c.campaignGuide.clsAuto = true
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
    guideCharacter({ name: null, cls: null, level: 1, step: null }, true) // 新角色:等級回 1、提示記錄清掉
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
  it('S2 關閉時不動;載入的是另一代的資料時沒有步驟', () => {
    const c = AppConfig()
    c.campaignGuide.step = null
    c.game = 'poe2'
    expect(guideSteps.value).toEqual([]) // guideData 還是 PoE1 的
    guideAction('next')
    expect(c.campaignGuide.step).toBeNull()
    expect(c.campaignGuide.poe2Step).toBeNull()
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
    expect(app).toContain('Host.onGuideLog(guideLogEvent)')
    expect(app).toContain('Host.onGuideAction(guideAction)')
    const card = read('renderer/src/web/overlay/GuideCard.vue')
    expect(card).toContain('overlayLayers.guide')
    expect(card).toContain("'guide'")
    // 寶石計畫與方向提示:複製只寫剪貼簿;方向提示可關
    expect(card).toContain('guideGemPlan')
    expect(card).toContain('navigator.clipboard.writeText')
    expect(card).toMatch(/c\.dirHints \?/)
    expect(card).toContain('guideStageBanner')
    // 2026-12-06 使用者要求:技能以串法為單位顯示;變異寶石提示神聖之泉
    expect(card).toContain('gd-link-head')
    expect(card).toContain('gd-link-main')
    expect(card).toContain('gd-link-sup')
    expect(card).toContain('data-guide="plan-transfig"')
    expect(read('renderer/src/web/settings/tabs/Guide.vue')).toContain('data-guide="gem-transfig"')
    expect(read('renderer/src/web/settings/GuidePlanEditor.vue')).toMatch(/encodePlan[\s\S]*decodePlan|decodePlan[\s\S]*encodePlan/)
    const tab = read('renderer/src/web/settings/tabs/Guide.vue')
    expect(tab).toContain('<guide-plan-editor')
    // 2026-12-06 重新設計:狀態卡 + 四個子分頁
    expect(tab).toContain('data-setting="guide-view"')
    for (const v of ['route', 'card', 'plan', 'gems']) expect(tab).toContain(`data-view="${v}"`.replace('data-view="plan"', 'guide-plan-editor'))
    expect(read('renderer/src/web/settings/tabState.ts')).toContain('guideView')
    expect(tab).not.toMatch(/pob/i) // 2026-12-06 使用者裁定拿掉 PoB 匯入
    expect(tab).toContain('data-setting="guide-dir-hints"')
    // 2026-12-06 設定頁操作:進度可直接上一區 / 下一區 / 選章節區域;流派計畫觸發點可取目前進度
    expect(tab).toContain('data-setting="guide-jump"')
    expect(tab).toContain('guideJumpStep(')
    expect(tab).toMatch(/guideAction\('prev'\)[\s\S]*guideAction\('next'\)/)
    expect(read('renderer/src/web/settings/GuidePlanEditor.vue')).toContain('data-action="stage-use-current"')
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

describe('劇情指南與迷你地圖(2026-12-09)', () => {
  it('G1 設定:獎勵類型預設全選、壞值濾掉、照固定順序;迷你地圖預設開', () => {
    expect(defaultGuideConfig().rewardKinds).toEqual(['skill', 'respec', 'stats', 'items'])
    expect(defaultGuideConfig().miniMap).toBe(true)
    expect(normGuideConfig({ rewardKinds: ['items', 'nope', 'skill'] }).rewardKinds).toEqual(['skill', 'items'])
    expect(normGuideConfig({ rewardKinds: [] }).rewardKinds).toEqual([])
    expect(normGuideConfig({ rewardKinds: 'x' }).rewardKinds).toEqual(['skill', 'respec', 'stats', 'items'])
    expect(normGuideConfig({ miniMap: false }).miniMap).toBe(false)
  })
  it('G2 接線:劇情指南是第一個子分頁;小卡迷你地圖與獎勵類型', () => {
    const tab = read('renderer/src/web/settings/tabs/Guide.vue')
    expect(tab).toContain('<guide-map-view')
    expect(tab).toMatch(/\['map', 'route', 'card', 'plan', 'gems'\]/)
    expect(read('renderer/src/web/settings/tabState.ts')).toMatch(/guideView = shallowRef<[^>]+>\('map'\)/)
    const view = read('renderer/src/web/settings/GuideMapView.vue')
    expect(view).toContain('data-setting="guide-mini-map"')
    expect(view).toContain('data-setting="guide-reward-kinds"')
    expect(view).toContain('filterReward(')
    expect(view).toContain('guideJumpStep(')
    const card = read('renderer/src/web/overlay/GuideCard.vue')
    expect(card).toContain('data-guide="mini-map"')
    expect(card).toContain('config.campaignGuide.miniMap')
    expect(card).toContain('filterReward(')
    // 地圖只讀本機資料檔,不上網
    expect(read('renderer/src/web/overlay/guide-state.ts')).toContain('`./data/${game}/campaign/maps/pins.json`')
    // PoE2(2026-12-23):劇情指南也是第一個子分頁
    expect(tab).toMatch(/\['map', 'card', 'plan'\]/)
  })
  it('G4 地圖跟著目前路線的遊戲;底圖各讀各的資料夾;PoE2 的名稱取自畫面用的路線資料(簡中換字後也跟著換)', async () => {
    const { campaignMaps, loadCampaignMaps, mapImageUrl } = await import('../src/web/overlay/guide-state')
    const realFetch = globalThis.fetch
    const c = AppConfig(); const before = { game: c.game, data: guideData.value }
    const load = (g: string) => JSON.parse(read(`data/${g}/campaign/guide.json`)) as GuideData
    globalThis.fetch = (async (u: string) => ({ ok: true, json: async () => JSON.parse(read(u.replace('./', ''))) })) as unknown as typeof fetch
    try {
      const g2 = load('poe2')
      c.game = 'poe2'; guideData.value = g2
      expect(await loadCampaignMaps()).toBe(true)
      const name = () => campaignMaps.value!.acts[1].pins.find(p => p.id === 'G1_2')!.name.zh
      const url = () => mapImageUrl(campaignMaps.value!.acts[1].img)
      expect([url(), name()]).toEqual(['./data/poe2/campaign/maps/act1.webp', '皆伐'])
      guideData.value = localizeGuide(g2, { 皆伐: '换字' })
      expect(name()).toBe('换字')
      c.game = 'poe1'; guideData.value = load('poe1')
      await loadCampaignMaps()
      expect(url()).toBe('./data/poe1/campaign/maps/act1.webp')
    } finally { globalThis.fetch = realFetch; c.game = before.game; guideData.value = before.data }
  })
  it('G3 兩語 ppz.guide.map / reward_kind 鍵相同', () => {
    const zh = JSON.parse(read('renderer/src/i18n/cmn-Hant.json')).ppz.guide
    const en = JSON.parse(read('renderer/src/i18n/en.json')).ppz.guide
    expect(Object.keys(zh.map).sort()).toEqual(Object.keys(en.map).sort())
    expect(Object.keys(zh.reward_kind).sort()).toEqual(['items', 'respec', 'skill', 'stats'])
    expect(Object.keys(en.reward_kind).sort()).toEqual(['items', 'respec', 'skill', 'stats'])
  })
})

describe('PoE2 路線(真資料 data/poe2/campaign/guide.json)', () => {
  const d2 = JSON.parse(read('data/poe2/campaign/guide.json')) as GuideData
  const d1 = JSON.parse(read('data/poe1/campaign/guide.json')) as GuideData

  it('P1 資料:六章(1.0 起沒有間章),區域 / 章名取自 GGPK(繁中都有),每步有文字、步驟區域都查得到', () => {
    expect(d2.game).toBe('poe2')
    expect(d2.acts.map(a => a.act)).toEqual([1, 2, 3, 4, 5, 6])
    expect(actName(d2, 1, 'cmn-Hant')).toBe('第一章')
    expect(actName(d2, 5, 'cmn-Hant')).toBe('第五章')
    expect(actName(d2, 6, 'en')).toBe('Act 6')
    // 1.0 拿掉的間章區域不能再出現
    expect(Object.keys(d2.areas).filter(a => /^P\d_/.test(a))).toEqual([])
    expect(d2.acts.flatMap(a => a.steps.map(s => s.area)).filter(a => !a.startsWith(`G`))).toEqual([])
    expect(d2.acts.find(a => a.act === 5)!.steps[0].area).toBe('G5_1')
    expect(d2.acts.find(a => a.act === 6)!.steps.at(-1)!.area).toBe('G6_6_2')
    expect(read('renderer/src/web/overlay/GuideCard.vue')).toContain('<div v-if="s.parts.some(x => x.text)" class="gd-text"')
    expect(read('renderer/src/web/overlay/GuideCard.vue')).toContain(`<div v-else class="gd-text gd-none" data-guide="no-guide">{{ t('ppz.guide.no_guide') }}</div>`)
    expect(actName(d1, 1, 'cmn-Hant')).toBeNull() // PoE1 用介面字串「第 N 章」
    for (const a of d2.acts) {
      for (const s of a.steps) {
        expect(d2.areas[s.area]?.zh, s.area).toBeTruthy()
        // 第 5、6 章 2026-12-23 補上攻略(原本留空)
        expect(stepText(d2, s, 'cmn-Hant').length, s.area).toBeGreaterThan(1)
        expect(stepText(d2, s, 'en')).toBe(stepText(d2, s, 'cmn-Hant'))
      }
    }
    // 第 5、6 章的永久獎勵都在支線上,漏了要回頭拿 → 一定要列出來
    const late = d2.acts.filter(a => a.act >= 5).flatMap(a => a.steps.map(s => stepText(d2, s, 'cmn-Hant')))
    // 四個獎勵 + 逸樂之窟的兩個入口(神主莊園側門、地窖迴廊)各提一次
    expect(late.filter(t => /2 點武器套裝天賦點/.test(t))).toHaveLength(6)
    expect(d2.acts.flatMap(a => a.steps).filter(s => s.todo?.some(t => /逸樂之窟.*：2 點武器套裝天賦點/.test(t.zh))).map(s => s.area)).toEqual(['G5_10', 'G5_12'])
    expect(late.some(t => t.includes('精魂 +40')) && late.some(t => t.includes('最大生命 +5%'))).toBe(true)
    // 城鎮不放進路線:中途回城時小卡會跳回那一塊
    expect(d2.acts.flatMap(a => a.steps).some(s => d2.towns!.includes(s.area))).toBe(false)
    expect(d2.classes).toMatchObject({ Duelist: { zh: '決鬥者' }, Shadow: { zh: '暗影刺客' } })
    // PoE1 3.30 新寶石:任務獎勵裡有,寶石計畫也要選得到
    expect(d1.gems!['Gems/SkillGemArcaneLink']).toMatchObject({ zh: '連結：秘能', lv: 34, attr: 'int' })
    expect(d1.quests.a4q2.vendor!.a4q2['Gems/SkillGemArcaneLink'].cls).toEqual(['Marauder', 'Duelist', 'Templar'])
    expect(d2.areas.G2_1.zh).toBe('瓦斯提里郊區')
    expect(d2.areas.G4_3_2.zh).toBe('吟謠洞窟')
    expect(d2.startArea).toBe('G1_1')
    expect(d2.towns).toContain('G1_town')
    expect(routeArea(d2, 'G2_3a')).toBe('G2_3')
    expect(routeArea(d2, 'G4_11_1b')).toBe('G4_11_1a')
    expect(routeArea(d2, 'G1_2')).toBe('G1_2')
    // 攻略原文的區域寫法不同的,來源檔已改成 GGPK 寫法
    const all = d2.acts.flatMap(a => a.steps.flatMap(s => [s.t, ...(s.sub ?? []).map(x => x.zh ?? '')])).join('\n')
    for (const old of ['瓦西提里', '哈拉尼', '泰坦山谷', '吟遊洞窟', '悉妮寇拉', '庫來亞', '庫阿西亞', '叛逃之路', '斯克瑪']) expect(all).not.toContain(old)
    expect(d2.acts.some(a => a.steps.some(s => s.warn))).toBe(true)
  })

  it('P4 分色:天賦點 / 精魂 / 技能·輔助寶石切成帶種類的參數,串回來 = 原文;紅寶石這類不算', () => {
    const all = d2.acts.flatMap(a => a.steps)
    const kinds = new Set(all.flatMap(s => s.p.map(p => p.k)))
    expect([...kinds].sort()).toEqual(['gem', 'passive', 'spirit'])
    for (const s of all) {
      const text = stepText(d2, s, 'cmn-Hant')
      expect(text, s.t).not.toMatch(/[{}]/)
      const parts = stepParts(d2, s, 'cmn-Hant')
      expect(parts.map(x => x.text).join('')).toBe(text)
      // 沒標到的部分不能再出現這幾個詞(漏標)
      const plain = parts.filter(x => !x.k).map(x => x.text).join('|')
      expect(plain, text).not.toMatch(/天賦點|精魂|技能寶石|輔助寶石/)
    }
    const s1 = all.find(s => stepText(d2, s, 'cmn-Hant').includes('2 點天賦點'))!
    expect(stepParts(d2, s1, 'cmn-Hant').find(x => x.k === 'passive')?.text).toBe('2 點天賦點')
    const ruby = all.find(s => stepText(d2, s, 'cmn-Hant').includes('紅寶石'))!
    expect(stepParts(d2, ruby, 'cmn-Hant').some(x => x.k && x.text.includes('紅寶石'))).toBe(false)
    const card = read('renderer/src/web/overlay/GuideCard.vue')
    for (const k of ['passive', 'spirit', 'gem']) expect(card).toContain(`.gd .k-${k}`)
    expect(read('renderer/src/web/settings/tabs/Guide.vue')).toContain('<label class="chk"><input v-model="g.colored"')
  })

  it('P5 要選一個 / 要找齊幾樣的用條列(route.txt 的 `*`),不寫成一句;簡中對照也有', () => {
    const all = d2.acts.flatMap(a => a.steps)
    const dict = JSON.parse(read('renderer/src/i18n/cmn-Hans.guide.poe2.json')) as Record<string, string>
    expect(all.filter(s => s.list).length).toBeGreaterThanOrEqual(12)
    for (const s of all) {
      const text = stepText(d2, s, 'cmn-Hant')
      const list = stepList(d2, s, 'cmn-Hant').map(l => l.map(x => x.text).join(''))
      // 「…：」結尾 = 底下一定有條列;有條列的那一步一定以「：」帶出來
      expect(text.endsWith('：'), text).toBe(list.length > 0)
      expect(text, text).not.toMatch(/選一：.|(?:確認|需要|找齊)[^：。]*：.*、/)
      if (!list.length) continue
      expect(list.length, text).toBeGreaterThan(1)
      for (const x of [s.t, ...s.list!.map(l => l.t)]) if (x !== '{0}') expect(dict[x], x).toBeTruthy()
    }
    const spirit = all.find(s => s.list?.some(l => l.p.some(p => p.k === 'spirit')))!
    expect(stepList(d2, spirit, 'cmn-Hant').flat().find(x => x.k === 'spirit')?.text).toBe('精魂 +40')
  })

  it('P6 簡易版的待辦:獎勵(「：」後面)帶種類才會上色;沒有冒號的不能藏獎勵;簡中換字後照樣切得開', () => {
    const dict = JSON.parse(read('renderer/src/i18n/cmn-Hans.guide.poe2.json')) as Record<string, string>
    const steps = d2.acts.flatMap(a => a.steps.map((step, i) => ({ act: a.act, i, step })))
    const parts = (text: GuideTodo) => todoParts(d2, steps, { key: '', idx: 0, text, d: [] }, 'cmn-Hant')
    const todos = steps.flatMap(s => s.step.todo ?? [])
    for (const x of todos) {
      expect(parts(x).map(p => p.text).join('')).toBe(x.zh)
      expect(x.zh!.includes('：'), x.zh!).toBe(x.r != null)
      if (!x.r) expect(x.zh).not.toMatch(/天賦點|精魂|技能寶石|輔助寶石|抗性 \+|最大(生命|魔力)/)
      if (x.k === 'perm') expect(x.r, x.zh!).toBeTruthy()
      if (x.r && dict[x.zh!]) expect(parts({ ...x, zh: dict[x.zh!], en: dict[x.zh!] })[1].text.length, x.zh!).toBeGreaterThan(0)
    }
    // 輔助寶石都寫等級(2026-12-23 使用者要求),等級 = GGPK 1.0.0.5「Uncut Support Gem (Level N)」掉落等級對該區等級
    for (const x of todos) expect(x.zh).not.toMatch(/(?<!\d 等)(技能|輔助)寶石/)
    const supportLevel = (lv: number) => [1, 16, 33, 45, 55].filter(n => lv >= n).length
    let seen = 0
    for (const s of steps) {
      for (const text of [stepText(d2, s.step, 'cmn-Hant'), ...(s.step.todo ?? []).map(x => x.zh!)]) {
        for (const m of text.matchAll(/(?:(\d) 等)?輔助寶石/g)) {
          expect(Number(m[1]), text).toBe(supportLevel(areaLevel(d2, s.step.area)!.lv))
          seen++
        }
      }
    }
    expect(seen).toBe(14)
    // 簡中:步驟句的鍵是「…{0}…」樣板 + 參數各一條,寫整句對不到
    for (const { step } of steps) {
      for (const line of [step, ...(step.list ?? [])]) {
        if (!line.p.some(x => x.k === 'gem')) continue
        for (const key of [line.t, ...line.p.map(x => x.zh!)]) expect(dict[key], key).toBeTruthy()
      }
      for (const x of step.todo ?? []) if (x.r === 'gem') expect(dict[x.zh!], x.zh!).toBeTruthy()
    }
    const kindOf = (zh: string) => parts(todos.find(x => x.zh === zh)!)[1]
    expect(kindOf('鴉鈴：2 點天賦點')).toEqual({ text: '2 點天賦點', k: 'passive' })
    expect(kindOf('迷霧之王：精魂 +30')).toEqual({ text: '精魂 +30', k: 'spirit' })
    expect(kindOf('豺狼首領：5 等技能寶石')).toEqual({ text: '5 等技能寶石', k: 'gem' })
    expect(kindOf('處刑官，回家領獎：5 等技能寶石')).toEqual({ text: '5 等技能寶石', k: 'gem' })
    expect(kindOf('寒冰女巫：冰冷抗性 +10%')).toEqual({ text: '冰冷抗性 +10%', k: 'item' })
  })

  it('P2 進度:跟著區域走、同名區域併成一個、回城鎮不標「不在路線上」、起點 = 新角色;進度與 PoE1 分開', () => {
    const c = AppConfig()
    c.game = 'poe2'
    c.overlayMode = true
    c.campaignGuide = { ...defaultGuideConfig(), enabled: true, step: { act: 3, i: 4 } }
    guideData.value = d2
    expect(isPoe2Guide()).toBe(true)
    expect(guidePlan.value).toBeNull() // PoE2 還沒有計畫(2026-12-11 起 PoE2 計畫存在 poe2Plans)
    expect(guidePointer.value).toBe(0)
    guideArea('G1_2')
    expect(guideBlock.value[0].step.area).toBe('G1_2')
    expect(c.campaignGuide.poe2Step).toEqual(guideProgress())
    expect(c.campaignGuide.step).toEqual({ act: 3, i: 4 }) // PoE1 進度不動
    guideArea('G1_town')
    expect(guideOffRoute.value).toBeNull()
    expect(guideBlock.value[0].step.area).toBe('G1_2')
    guideArea('G1_3'); guideArea('G1_4'); guideArea('G1_5')
    guideArea('G1_4') // 回葛瑞爾林(路線第二次經過)
    const back = guideBlock.value[0]
    expect(back.step.area).toBe('G1_4')
    expect(stepText(d2, back.step, 'cmn-Hant')).toContain('黑衣幽魂')
    guideJumpAct(2)
    guideArea('G2_3a')
    expect(guideBlock.value[0].step.area).toBe('G2_3')
    setGuideProgress({ act: 5, i: 0 })
    expect(guideBlock.value[0].step.area).toBe('G5_1') // 1.0 第五章(原本是間章)
    c.game = 'poe1'
    expect(guideProgress()).toEqual({ act: 3, i: 4 })
    c.campaignGuide = defaultGuideConfig()
    guideData.value = d1
  })

  it('P3 接線:小卡章名 / 警告 / PoE2 藏職業列;設定頁 PoE2 藏 PoE1 才有的項目;Client.txt 與熱鍵不再限 PoE1', () => {
    const card = read('renderer/src/web/overlay/GuideCard.vue')
    expect(card).toContain('actText(act)')
    expect(card).toContain('data-warn')
    expect(card).toContain('v-if="!poe2 && !simple" class="gd-foot"')
    const tab = read('renderer/src/web/settings/tabs/Guide.vue')
    expect(tab).toContain('resetGuide()')
    expect(tab).toContain("source_poe2")
    // 2026-12-11:PoE2 子分頁只列小卡外觀 / 流派計畫
    expect(tab).toMatch(/poe2\.value \? \['map', 'card', 'plan'\] as const/)
    // PoE2 預覽跟著目前進度(2026-12-07 使用者要求),不是固定範例
    expect(tab).toMatch(/const sample2 = computed\(\(\) => \{[\s\S]*?guideBlock\.value[\s\S]*?guideNextStop\.value/)
    const state = read('renderer/src/web/overlay/guide-state.ts')
    expect(state).toContain('./data/${game}/campaign/guide.json')
    expect(read('main/src/main.ts')).not.toMatch(/campaignGuide === true && cfg\.game === 'poe1'/)
    expect(read('main/src/shortcut-actions.ts')).not.toMatch(/campaignGuide === true && cfg\.game === 'poe1'/)
    for (const f of ['cmn-Hant', 'en']) expect(JSON.parse(read(`renderer/src/i18n/${f}.json`)).ppz.guide.source_poe2, f).toBeTruthy()
  })

  it('P5 區域等級(2026-12-11 使用者提供的試算表):第 1–4 章路線上的區域都有等級;同名前後版本也查得到;城鎮沒有建議等級', () => {
    const lv = d2.areaLevels!
    expect(lv).toBeTruthy()
    // 第 1–4 章路線上試算表沒有建議等級的(資料更新時看過再改)
    const noRec = d2.acts.filter(a => a.act <= 4).flatMap(a => a.steps.map(s => s.area)).filter(a => !d2.towns!.includes(a) && areaLevel(d2, a)?.rec == null)
    expect([...new Set(noRec)]).toEqual(['G2_11', 'G4_4_3', 'G4_13']) // 無畏隊的軌跡、掠奪者之角:試算表沒列;祖靈的試煉:沒有建議等級
    expect(lv.G1_1).toEqual({ lv: 1, min: 1, rec: 1 })
    expect(lv.G2_13).toEqual({ lv: 22, min: 18, rec: 19 }) // 試算表寫「絲克馬試煉」,GGPK 是「絲克瑪試煉」
    expect(areaLevel(d2, 'G2_3a')).toEqual(areaLevel(d2, 'G2_3'))
    expect(lv.G1_town).toEqual({ lv: 15 })
    expect(lv.G4_4_3).toEqual({ lv: 52 }) // 祖靈的試煉:試算表沒有建議等級
    expect(areaLevel(d1, '1_1_2')).toEqual({ lv: 2 }) // 2026-12-23 起 PoE1 有區域等級(GGPK),沒有建議 / 最低等級
    expect(areaLevel(d1, '1_1_town')).toBeNull()
    // 角色等級對建議 / 最低
    expect(levelTone(lv.G1_8, null)).toBe('ok')
    expect(levelTone(lv.G1_8, 5)).toBe('low') // 最低 6
    expect(levelTone(lv.G1_8, 6)).toBe('under') // 建議 7
    expect(levelTone(lv.G1_8, 7)).toBe('ok')
    // 1.0:試算表沒有的路線區域(無畏隊的軌跡、第 5、6 章)只有 GGPK 區域等級
    const all = d2.acts.flatMap(a => a.steps.map(s => s.area)).filter(a => !d2.towns!.includes(a))
    expect(all.filter(a => !areaLevel(d2, a))).toEqual([])
    expect(lv.G2_11).toEqual({ lv: 30 })
    expect(lv.G5_1).toEqual({ lv: 54 })
    expect(lv.G6_6_2).toEqual({ lv: 64 })
    expect(levelTone(lv.G5_1, 1)).toBe('ok')
  })

  it('P6 PoE2 流派計畫:寶石資料(顏色 / 輔助 / 階級)、清單與使用中與 PoE1 分開、換階段、分享碼帶遊戲', async () => {
    const { nextTick } = await import('vue')
    const gems = Object.entries(d2.gems)
    expect(gems.length).toBeGreaterThan(900)
    expect(gems.every(([k, g]) => /^Gems\/\w+$/.test(k) && g.zh && g.en)).toBe(true)
    expect(d2.gems['Gems/SkillGemIceNova']).toMatchObject({ en: 'Ice Nova', zh: '冰霜新星', attr: 'int' })
    expect(gems.filter(([, g]) => g.support).length).toBeGreaterThan(400)
    expect(gems.some(([k]) => /PlayerDefault/.test(k))).toBe(false)
    expect(Object.keys(d2.classes)).toEqual(['Warrior', 'Ranger', 'Huntress', 'Mercenary', 'Sorceress', 'Witch', 'Monk', 'Druid', 'Duelist', 'Shadow'])
    // 寶石選單:搜得到中文名
    const pk = pickerGems(d2)
    expect(filterGems(pk.gems, { q: '冰霜新星', kind: 'skill', attr: 'all', taken: [] }, 'cmn-Hant').rows[0].key).toBe('Gems/SkillGemIceNova')

    const c = AppConfig()
    c.game = 'poe2'
    c.overlayMode = true
    c.campaignGuide = { ...defaultGuideConfig(), enabled: true }
    c.campaignGuide.plans = [emptyPlan('P1 計畫')]
    c.campaignGuide.activePlan = 0
    c.campaignGuide.poe2Plans = normGuideConfig({ poe2Plans: [{ name: 'Q', stages: [
      { id: 'a', links: [{ gems: ['Gems/SkillGemIceNova'] }] },
      { id: 'b', at: { area: 'G1_4' }, links: [{ gems: ['Gems/SkillGemIceNova', 'Gems/SkillGemArc'] }] }
    ] }], poe2ActivePlan: 0 }).poe2Plans
    setGuideActivePlan(0)
    guideData.value = d2
    setGuideProgress(null)
    await nextTick()
    expect(guidePlans()).toBe(c.campaignGuide.poe2Plans)
    expect(guidePlan.value?.name).toBe('Q')
    expect(planGame(guidePlan.value!)).toBe('poe2')
    expect(guidePlanStage.value).toEqual({ cur: 0, next: 1 })
    guideArea('G1_2'); guideArea('G1_3'); guideArea('G1_4')
    await nextTick()
    expect(guidePlanStage.value?.cur).toBe(1)
    expect(guideStageBanner.value?.key).toBe('Q|b')
    expect(guideGemPlan.value).toBeNull() // PoE2 沒有任務獎勵資料
    // 設定往返:兩代清單 / 使用中各自保存
    const back = _roundTripForTest(JSON.stringify({ campaignGuide: c.campaignGuide })).config.campaignGuide
    expect(back.poe2Plans[0].stages[1].links[0].gems).toEqual(['Gems/SkillGemIceNova', 'Gems/SkillGemArc'])
    expect(back.poe2ActivePlan).toBe(0)
    expect(back.plans[0].name).toBe('P1 計畫')
    expect(normGuideConfig({ poe2Plans: [], poe2ActivePlan: 3 }).poe2ActivePlan).toBe(-1)
    // 換回 PoE1:清單換成 PoE1 的
    c.game = 'poe1'
    expect(guidePlans()).toBe(c.campaignGuide.plans)
    expect(guideActivePlan()).toBe(0)
    // 分享碼帶遊戲(舊碼沒有 = PoE1)
    const code = await encodePlan(back.poe2Plans[0])
    expect(planGame((await decodePlan(code))!)).toBe('poe2')
    expect(planGame((await decodePlan(await encodePlan(emptyPlan('x'))))!)).toBe('poe1')
    c.campaignGuide = defaultGuideConfig()
    guideData.value = d1
  })

  it('P7 接線:編輯器依遊戲取清單、匯入另一代提示;小卡區域等級列;選單階級顯示', () => {
    const ed = read('renderer/src/web/settings/GuidePlanEditor.vue')
    expect(ed).toContain('guidePlans(g.value)')
    expect(ed).toContain('setGuideActivePlan(')
    expect(ed).toContain("ppz.guide.plan.wrong_game")
    expect(ed).not.toMatch(/g\.value\.plans|g\.value\.activePlan/)
    expect(read('renderer/src/web/settings/GemPicker.vue')).toContain("ppz.guide.plan.tier")
    const card = read('renderer/src/web/overlay/GuideCard.vue')
    expect(card).toContain('data-guide="area-level"')
    expect(card).toContain('levelTone(')
    for (const f of ['cmn-Hant', 'en']) {
      const j = JSON.parse(read(`renderer/src/i18n/${f}.json`)).ppz
      for (const k of ['area_level', 'rec_level', 'min_level', 'rec_short', 'show_area_level']) expect(j.guide[k], `${f} ${k}`).toBeTruthy()
      expect(j.guide.plan.tier, f).toBeTruthy()
      expect(j.guide.plan.wrong_game, f).toBeTruthy()
    }
  })
})

describe('地名懸停小視窗(2026-12-11,1 / 2 代)', () => {
  const poe1 = JSON.parse(read('data/poe1/campaign/guide.json')) as GuideData
  const poe2 = JSON.parse(read('data/poe2/campaign/guide.json')) as GuideData
  it('H1 PoE2 區域資訊(GGPK mappins):路線上的區域都有;皆伐有傳送點 + 貝伊拉 + 說明;頭目只取沒打的那列', async () => {
    const { areaInfoOf } = await import('../../core/src/campaign/guide')
    const route = new Set(poe2.acts.flatMap(a => a.steps.map(s => s.area)))
    expect([...route].filter(a => !areaInfoOf(poe2, a))).toEqual([])
    const c = areaInfoOf(poe2, 'G1_2')!
    expect(c.wp).toBe(true)
    expect(c.bosses).toEqual([{ en: 'Beira of the Rotten Pack', zh: '腐敗獸群．貝伊拉' }])
    expect(c.flavour?.zh).toMatch(/[㐀-鿿]/)
    expect(areaInfoOf(poe2, 'G1_1')?.wp).toBeUndefined()
    expect(areaInfoOf(poe2, 'G1_8')?.bosses?.map(b => b.en)).toEqual(['Draven, the Eternal Praetor']) // 1.0 征服者支線「鮮血儀式」不算頭目
    // 1.0 起頭目取 worldareas(血條上的名字);mappins 的頭目節點是地點名(第五章「宴會廳」)
    expect(areaInfoOf(poe2, 'G5_11')?.bosses).toEqual([{ en: 'Siro, the Tortured Beast', zh: '受折磨的野獸．席洛' }])
    expect(areaInfoOf(poe2, 'G1_12')?.bosses?.map(b => b.zh)).toEqual(['迷霧之王']) // worldareas 沒有 → 退回 mappins
    expect(areaInfoOf(poe2, 'G6_6_2')?.bosses?.map(b => b.zh)).toEqual(['巨獸'])
    expect(areaInfoOf(poe1, '1_1_2')).toBeNull()
  })
  it('H2 PoE1「➞ 前往 X」的區域參數對到區域 id:同名的前後兩版取路線上接下來先到的', async () => {
    const { areaParamId } = await import('../../core/src/campaign/guide')
    const steps = poe1.acts.flatMap(a => a.steps.map((step, i) => ({ act: a.act, i, step })))
    // 每個區域參數都對得到、而且名稱相同(頭目房這類不在區域表的子區域沒有 = 不加底線)
    const known = new Set(Object.values(poe1.areas).map(a => a.en))
    let n = 0
    steps.forEach((s, idx) => {
      for (const p of s.step.p.filter(p => p.k === 'area' && known.has(p.en))) {
        const id = areaParamId(poe1, steps, idx, p)
        expect(id, `${s.act}-${s.i} ${p.en}`).toBeTruthy()
        expect(poe1.areas[id!].en).toBe(p.en)
        n++
      }
    })
    expect(n).toBeGreaterThan(100)
    // 獅眼守望第 1 章與第 6 章各一個:第 6 章的步驟要對到第 6 章那個
    const dupe = Object.keys(poe1.areas).filter(id => poe1.areas[id].en === "Lioneye's Watch")
    expect(dupe.length).toBeGreaterThan(1)
    const i6 = steps.findIndex(s => s.act === 6 && s.step.p.some(p => p.en === "Lioneye's Watch"))
    if (i6 >= 0) {
      const id = areaParamId(poe1, steps, i6, { en: "Lioneye's Watch", zh: null })!
      expect(steps.slice(i6 + 1).some(s => s.step.area === id && s.act === 6)).toBe(true)
    }
  })
  it('H3 擺放:小卡左邊放得下放左邊、否則右邊;上緣對齊地名、夾在畫面內', async () => {
    const { peekPlace } = await import('../src/web/overlay/area-peek')
    const view = { w: 1920, h: 1080 }
    expect(peekPlace({ top: 300 }, { left: 1500, right: 1800 }, { w: 300, h: 200 }, view)).toEqual({ left: 1192, top: 300 })
    expect(peekPlace({ top: 300 }, { left: 100, right: 400 }, { w: 300, h: 200 }, view)).toEqual({ left: 408, top: 300 })
    expect(peekPlace({ top: 1000 }, { left: 1500, right: 1800 }, { w: 300, h: 200 }, view).top).toBe(872)
    expect(peekPlace({ top: -20 }, { left: 1500, right: 1800 }, { w: 300, h: 200 }, view).top).toBe(8)
  })
  it('H4 接線:步驟的區域參數與下一站加底線、只在可互動時掛小視窗;兩代一律載入地圖;兩語字串', () => {
    const card = read('renderer/src/web/overlay/GuideCard.vue')
    expect(card).toMatch(/'gd-place': x\.area/)
    expect(card).toMatch(/data-guide="next-place"/)
    expect(card).toMatch(/<area-peek v-if="peek && interactive"/)
    expect(card).toMatch(/watch\(\(\) => active\.value && config\.game, \(on\) => \{ if \(on\) void loadCampaignMaps\(\) \}/)
    const peek = read('renderer/src/web/overlay/AreaPeek.vue')
    expect(peek).toMatch(/pointer-events: none/)
    for (const f of ['cmn-Hant', 'en', 'cmn-Hans']) {
      const j = JSON.parse(read(`renderer/src/i18n/${f}.json`)).ppz
      expect(j.guide.peek.waypoint, f).toBeTruthy()
      expect(j.guide.peek.boss, f).toBeTruthy()
    }
  })
})
