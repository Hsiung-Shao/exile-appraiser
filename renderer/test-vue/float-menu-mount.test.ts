/**
 * 懸浮選單真掛載(2026-10-08 起;2026-10-15 改 A 版指令面板,F6–F8):搜尋框聚焦、分組順序、篩選膠囊與搜尋、鍵盤、
 * 市況列(錄製快照 / 沒資料)、倉庫本頁價值佔位、辨識開關、正則書籤 PoE1 / PoE2、工具(設定 / 速查表 / 拆粉排行)、
 * 標題列聯盟切換與限流點。資料讀 repo、不連網、不送任何輸入(點擊 / 按鍵只呼叫元件的事件處理)。
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import { createNinjaClient, toSnapshot } from '@exile-appraiser/core/ninja'
import type { HttpFetch, HttpResponse } from '@exile-appraiser/core/http'
import { AppConfig, initConfig } from '../src/web/Config'
import { Host } from '../src/web/background/IPC'
import { useLeagues } from '../src/web/background/Leagues'
import { ensureStateLoaded, useRegexStore } from '../src/web/regex/store'
import FloatMenu from '../src/web/overlay/FloatMenu.vue'
import RateBoxes from '../src/web/overlay/RateBoxes.vue'
import { useRatePairs } from '../src/web/overlay/use-rate-pair'
import { floatMenuChip, floatMenuQuery, floatMenuSection, floatMenuSel, floatMenuTrackGroup } from '../src/web/overlay/float-menu-state'
import { usePoeninja } from '../src/web/background/Prices'
import { normPriceTrack } from '../src/web/overlay/price-track'
import { stashValue } from '../src/web/overlay/stash-value'
import { tradeSession } from '@poe1/trade/common'
import { mount, text, findAll, byAttr, focusedNode, type MiniNode } from './mini-dom'
const TEST_LEAGUE = 'Forbidden Rites'

const ROOT = path.resolve(__dirname, '../..')

function i18nPlugin () {
  const load = (lang: string) => ({
    ...JSON.parse(fs.readFileSync(path.join(ROOT, `data/poe2/${lang}/app_i18n.json`), 'utf8')),
    ...JSON.parse(fs.readFileSync(path.join(ROOT, `renderer/src/i18n/${lang}.json`), 'utf8'))
  })
  return createI18n({ legacy: false, locale: 'cmn-Hant', fallbackLocale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: load('en'), 'cmn-Hant': load('cmn-Hant') } })
}

const settle = async (ms = 30) => { for (let i = 0; i < 5; i++) { await nextTick(); await new Promise(r => setTimeout(r, ms)) } }
const byAction = (c: MiniNode, a: string) => findAll(c, byAttr('data-action', a))
const one = (c: MiniNode, name: string, value: string) => findAll(c, byAttr(name, value))[0]
function call (n: MiniNode | undefined, ev: string, arg: unknown = { preventDefault () {}, stopPropagation () {} }) {
  expect(n).toBeTruthy()
  const fn = n!.attrs[ev] as ((e: unknown) => void) | undefined
  expect(typeof fn, ev).toBe('function')
  fn!(arg)
}
const click = (n: MiniNode | undefined) => { call(n, 'onClick') }
const key = (c: MiniNode, k: string) => { call(one(c, 'data-menu', 'search'), 'onKeydown', { key: k, preventDefault () {}, stopPropagation () {} }) }
const groups = (c: MiniNode) => findAll(c, byAttr('data-group')).map(n => n.attrs['data-group'])
const selected = (c: MiniNode) => findAll(c, byAttr('data-sel', 'true')).map(n => n.attrs['data-item'])

function render () {
  const errors: unknown[] = []
  const warnings: string[] = []
  const events: string[] = []
  const Root = defineComponent({
    setup: () => () => h(FloatMenu, {
      settingsOpen: false,
      onClose: (r: string) => { events.push(`close:${r}`) },
      onSettings: () => { events.push('settings') },
      onOpenTab: (tab: string) => { events.push(`open-tab:${tab}`) }
    })
  })
  const { container, app } = mount(Root, [i18nPlugin()], (a) => {
    a.config.errorHandler = (err) => { errors.push(err) }
    a.config.warnHandler = (msg) => { warnings.push(msg) }
  })
  return { container, app, errors, warnings, events }
}
function reset () {
  floatMenuTrackGroup.value = 'all'
  floatMenuSection.value = ''
  floatMenuChip.value = 'all'
  floatMenuQuery.value = ''
  floatMenuSel.value = null
}

beforeAll(async () => {
  await initConfig()
  await ensureStateLoaded()
  // 市況列用:poe.ninja 快取先放好(錄製檔 → 快照;Host 純瀏覽器模式存記憶體),之後換到國際服 + 聯盟時讀快取
  const response = (body: string): HttpResponse => ({ ok: true, status: 200, headers: new Headers(), json: async () => JSON.parse(body), text: async () => body })
  const http: HttpFetch = async (url) => {
    const file = path.join(ROOT, 'core/test/recordings/ninja/poe2', 'exchange_' + new URL(url).searchParams.get('type') + '.json')
    return fs.existsSync(file) ? response(fs.readFileSync(file, 'utf8')) : { ...response('x'), ok: false, status: 404 }
  }
  const snap = toSnapshot(await createNinjaClient({ http, game: 'poe2', league: TEST_LEAGUE, sleep: async () => {}, now: () => 1 }).fetchAll({ exchange: ['Currency'], item: [] }))
  await Host.ninjaCacheSave('poe2', TEST_LEAGUE, JSON.stringify(snap))
  const store = useRegexStore()
  store.ui.bookmarks.splice(0, store.ui.bookmarks.length,
    { name: '地圖一', page: 'map_mods', game: 'poe2', mode: 'any', lang: 'zh', keys: [], alt: [], hotkey: 'F6' } as never,
    { name: '碑牌探險', page: 'map_mods', game: 'poe2', mode: 'any', lang: 'zh', keys: [], alt: [] } as never,
    { name: 'PoE1 書籤', page: 'map_mods', game: 'poe1', mode: 'any', lang: 'zh', keys: [], alt: [] } as never)
}, 120_000)

describe('F7 選單掛載(PoE2)', () => {
  it('搜尋框聚焦;分組順序 市況 → 倉庫 → 辨識 → 物價追蹤 → 書籤 → 工具;設定 emit settings、✕ emit close', async () => {
    reset()
    AppConfig().priceTrack.enabled = true // 2026-12-02:「全部」的物價追蹤區只在開著時畫
    const { container, errors, warnings, events, app } = render()
    await settle()
    AppConfig().priceTrack.enabled = false
    expect(errors).toEqual([])
    expect(warnings).toEqual([])
    // onMounted 沒 focus → 叫出選單後打字進不了搜尋框
    expect(focusedNode()).toBe(one(container, 'data-menu', 'search'))
    expect(groups(container)).toEqual(['market', 'stash', 'scan', 'price', 'bookmarks', 'tools'])
    const s = text(container)
    for (const w of ['流亡鑑價', '市況', '倉庫本頁價值', '自動辨識', '正則書籤', '工具', '設定', '速查表', '拆粉排行']) expect(s, w).toContain(w)
    // PoE2 倉庫本頁價值淡化並說明只在 PoE1 可用
    expect(one(container, 'data-menu', 'stash').attrs['data-disabled']).toBe('true')
    expect(text(one(container, 'data-menu', 'stash'))).toContain('只在 PoE1 碎片頁可用')
    click(byAction(container, 'menu-settings')[0])
    click(byAction(container, 'menu-close')[0])
    expect(events).toEqual(['settings', 'close:✕'])
    app.unmount()
  })

  it('拆粉排行 emit open-tab dust;前往正則 emit open-tab regex', async () => {
    reset()
    const { container, errors, events, app } = render()
    await settle()
    click(byAction(container, 'menu-dust')[0])
    click(byAction(container, 'menu-goto-regex')[0])
    expect(events).toEqual(['open-tab:dust', 'open-tab:regex'])
    expect(errors).toEqual([])
    app.unmount()
  })

  it('篩選膠囊與搜尋:書籤膠囊只剩書籤組;搜尋「碑牌」只剩那一列;沒有符合 → 提示', async () => {
    reset()
    const { container, errors, app } = render()
    await settle()
    click(one(container, 'data-chip', 'bookmark'))
    await settle()
    expect(groups(container)).toEqual(['bookmarks'])
    expect(one(container, 'data-chip', 'bookmark').attrs['aria-pressed']).toBe('true')
    call(one(container, 'data-menu', 'search'), 'onInput', { target: { value: '碑牌' } })
    await settle()
    expect(findAll(container, byAttr('data-menu', 'bm-item')).map(n => n.attrs['data-bm'])).toEqual(['碑牌探險'])
    call(one(container, 'data-menu', 'search'), 'onInput', { target: { value: 'zzz不存在' } })
    await settle()
    expect(findAll(container, byAttr('data-menu', 'no-match'))).toHaveLength(1)
    expect(errors).toEqual([])
    app.unmount()
  })

  it('鍵盤:↓ 從第一列往下、End 到最後(計時器歸零)、↑ 回拆粉排行、Enter 執行', async () => {
    reset()
    const { container, errors, events, app } = render()
    await settle()
    key(container, 'ArrowDown')
    await settle()
    expect(selected(container)).toEqual(['scan:revealAutoEnabled'])
    key(container, 'ArrowDown')
    await settle()
    expect(selected(container)).toEqual(['scan:runeshapeEnabled'])
    key(container, 'End')
    await settle()
    // 2026-11-09:計時器兩項在工具第二排,鍵盤順序 = 畫面順序
    expect(selected(container)).toEqual(['tool:timer-reset'])
    key(container, 'ArrowUp')
    key(container, 'ArrowUp')
    key(container, 'ArrowUp')
    await settle()
    expect(selected(container)).toEqual(['tool:dust'])
    key(container, 'Enter')
    expect(events).toEqual(['open-tab:dust'])
    expect(errors).toEqual([])
    app.unmount()
  })

  it('正則書籤:預設目前遊戲(PoE2),切 PoE1 改「點一下複製」;熱鍵顯示在列上', async () => {
    reset()
    const { container, errors, app } = render()
    await settle()
    let items = findAll(container, byAttr('data-menu', 'bm-item'))
    expect(items.map(n => n.attrs['data-bm'])).toEqual(['地圖一', '碑牌探險'])
    expect(text(items[0])).toContain('F6')
    expect(text(container)).toContain('目前遊戲 · 點一下貼進遊戲')
    click(one(container, 'data-game', 'poe1'))
    await settle()
    items = findAll(container, byAttr('data-menu', 'bm-item'))
    expect(items.map(n => n.attrs['data-bm'])).toEqual(['PoE1 書籤'])
    expect(text(container)).toContain('不是目前的遊戲 · 點一下複製')
    expect(errors).toEqual([])
    app.unmount()
  })

  it('速查表:工具列展開 → 內建 3.29 版縮圖;再點收起', async () => {
    reset()
    const { container, errors, app } = render()
    await settle()
    expect(findAll(container, byAttr('data-menu', 'sheet'))).toEqual([])
    click(byAction(container, 'menu-sheet')[0])
    await settle()
    expect(errors).toEqual([])
    expect(text(one(container, 'data-menu', 'sheet-name'))).toBe('內建 3.29 版')
    expect(byAction(container, 'sheet-remove')).toEqual([])
    const img = findAll(one(container, 'data-menu', 'sheet'), (n: MiniNode) => n.tag === 'img')[0]
    expect(String(img.attrs.src)).toMatch(/cheatsheets\/syndicate-3\.29\.webp$/)
    click(byAction(container, 'menu-sheet')[0])
    await settle()
    expect(findAll(container, byAttr('data-menu', 'sheet'))).toEqual([])
    app.unmount()
  })

  it('速查表多張:清單有匯入過的 → 內建 + 每張一顆切換鈕;點了換那張、點內建回內建(清單不變)', async () => {
    reset()
    const config = AppConfig()
    config.cheatSheets = ['a-0a1b2c3d.png', 'b-1a2b3c4d.webp']
    config.cheatSheet = 'a-0a1b2c3d.png'
    const { container, errors, app } = render()
    await settle()
    click(byAction(container, 'menu-sheet')[0])
    await settle()
    expect(errors).toEqual([])
    const tabs = () => findAll(one(container, 'data-menu', 'sheet-tabs'), byAttr('data-sheet'))
    expect(tabs().map(n => [text(n), n.attrs['aria-checked']])).toEqual([['內建 3.29 版', 'false'], ['a.png', 'true'], ['b.webp', 'false']])
    click(tabs()[2])
    await settle()
    expect(config.cheatSheet).toBe('b-1a2b3c4d.webp')
    expect(tabs().map(n => n.attrs['aria-checked'])).toEqual(['false', 'false', 'true'])
    click(tabs()[0])
    await settle()
    expect([config.cheatSheet, config.cheatSheets]).toEqual(['', ['a-0a1b2c3d.png', 'b-1a2b3c4d.webp']])
    config.cheatSheets = []
    app.unmount()
  })

  it('辨識開關依目前遊戲:PoE2 褻瀆 / 符文、PoE1 倉庫價格 / 格子名稱;點了寫入設定、標開 / 關', async () => {
    const config = AppConfig()
    const saved = { game: config.game, reveal: config.revealAutoEnabled, rune: config.runeshapeEnabled, stash: config.stashPricesEnabled, names: config.stashShowNames, qty: config.stashReadQuantity }
    try {
      config.game = 'poe2'
      config.runeshapeEnabled = false
      reset()
      let r = render()
      await settle()
      // 物價追蹤開關也是 role=switch → 只看辨識開關(data-toggle)
      let sw = findAll(r.container, byAttr('data-toggle'))
      expect(sw.map(n => n.attrs['data-toggle'])).toEqual(['revealAutoEnabled', 'runeshapeEnabled', 'ritualPricesEnabled'])
      expect(text(r.container)).toContain('自動辨識 · PoE2')
      expect(sw[1].attrs['aria-checked']).toBe('false')
      click(sw[1])
      await settle()
      expect(config.runeshapeEnabled).toBe(true)
      sw = findAll(r.container, byAttr('data-toggle'))
      expect(sw[1].attrs['aria-checked']).toBe('true')
      expect(text(sw[1])).toContain('開')
      r.app.unmount()

      config.game = 'poe1'
      config.stashShowNames = true
      config.stashReadQuantity = true
      r = render()
      await settle()
      sw = findAll(r.container, byAttr('data-toggle'))
      expect(sw.map(n => n.attrs['data-toggle'])).toEqual(['stashPricesEnabled', 'stashReadQuantity', 'stashShowNames'])
      expect(text(sw[1])).toContain('倉庫價值')
      expect(text(r.container)).toContain('自動辨識 · PoE1')
      // PoE1 倉庫本頁價值:疊層沒有資料 → 佔位
      expect(text(one(r.container, 'data-menu', 'stash'))).toContain('打開倉庫碎片頁後顯示')
      click(sw[1])
      await settle()
      expect(config.stashReadQuantity).toBe(false)
      click(sw[2])
      await settle()
      expect(config.stashShowNames).toBe(false)
      expect(r.errors).toEqual([])
      r.app.unmount()
    } finally {
      Object.assign(config, { game: saved.game, revealAutoEnabled: saved.reveal, runeshapeEnabled: saved.rune, stashPricesEnabled: saved.stash, stashShowNames: saved.names, stashReadQuantity: saved.qty })
    }
  })
})

describe('F6 市況列', () => {
  const ninjaRequests = () => ((globalThis as Record<string, unknown>).__requests as Array<{ url: string }>).filter(r => r.url.includes('poe.ninja'))

  it('台服(target null)→ 尚無資料 + 台服說明,不上網', async () => {
    const config = AppConfig()
    try {
      config.realm = 'tw'
      reset()
      const before = ninjaRequests().length
      const { container, errors, app } = render()
      await settle()
      const market = one(container, 'data-menu', 'market')
      expect(market.attrs['data-state']).toBe('none')
      expect(text(market)).toContain('尚無資料')
      expect(text(market)).toContain('台服沒有 poe.ninja 價格')
      expect(ninjaRequests().length).toBe(before)
      expect(errors).toEqual([])
      app.unmount()
    } finally {
      config.realm = 'intl'
    }
    // 原始碼守門:選單絕不觸發 poe.ninja 抓價(第 30.8 步閒置降耗)
    const src = fs.readFileSync(path.join(ROOT, 'renderer/src/web/overlay/FloatMenu.vue'), 'utf8')
    expect(src).not.toContain('queuePricesFetch')
    expect(src).not.toMatch(/\.load\(\s*true\s*\)/)
  })

  it('國際服有快取:1 神聖石 = 611 崇高石 + 走勢圖(崇高列反算 +25.3%);仍不上網', async () => {
    AppConfig().game = 'poe2'
    await useLeagues().load()
    await settle()
    reset()
    const before = ninjaRequests().length
    const { container, errors, app } = render()
    await settle(60)
    const market = one(container, 'data-menu', 'market')
    expect(market.attrs['data-state']).toBe('ok')
    expect(text(market)).toMatch(/1 神聖石 = 611 崇高石/)
    expect(findAll(market, byAttr('data-sparkline'))).toHaveLength(1)
    expect(text(market)).toContain('+25.3%')
    // 2026-12-19:點通貨名稱開選擇面板,選定就換、寫進設定、收起;選到另一邊的通貨 = 對調
    expect(findAll(container, byAttr('data-rate-picker'))).toHaveLength(0)
    click(byAction(market, 'rate-b')[0])
    await settle()
    click(findAll(container, byAttr('data-key', 'currency|Chaos Orb'))[0])
    await settle()
    expect(AppConfig().ratePairs.poe2).toEqual([{ a: 'currency|Divine Orb', b: 'currency|Chaos Orb' }])
    expect(AppConfig().ratePairs.poe1).toEqual([{ a: 'currency|Divine Orb', b: 'currency|Chaos Orb' }])
    expect(text(one(container, 'data-menu', 'market'))).toMatch(/1 神聖石 = 9\.6 混沌石/)
    expect(findAll(container, byAttr('data-rate-picker'))).toHaveLength(0)
    click(byAction(container, 'rate-a')[0])
    await settle()
    click(findAll(container, byAttr('data-key', 'currency|Chaos Orb'))[0])
    await settle()
    expect(text(one(container, 'data-menu', 'market'))).toMatch(/9\.6 混沌石 = 1 神聖石/)
    click(byAction(container, 'rate-a')[0])
    await settle()
    click(byAction(container, 'rate-reset')[0])
    await settle()
    expect(text(one(container, 'data-menu', 'market'))).toMatch(/1 神聖石 = 611 崇高石/)
    expect(ninjaRequests().length).toBe(before)
    // 查價面板的匯率列:最多三組、各自選、可移除;選單同一份
    const Boxes = defineComponent({ setup: () => { const state = useRatePairs(); return () => h(RateBoxes, { state }) } })
    const panel = mount(Boxes, [i18nPlugin()])
    const boxes = () => findAll(panel.container, byAttr('data-divine-rate'))
    expect(boxes()).toHaveLength(1)
    click(byAction(panel.container, 'rate-add')[0]); await settle()
    click(byAction(panel.container, 'rate-add')[0]); await settle()
    expect(boxes()).toHaveLength(3)
    expect(byAction(panel.container, 'rate-add')).toHaveLength(0)
    click(byAction(panel.container, 'rate-a')[1]); await settle()
    click(findAll(panel.container, byAttr('data-key', 'currency|Mirror of Kalandra'))[0]); await settle()
    expect(AppConfig().ratePairs.poe2.map(p => p.a)).toEqual(['currency|Divine Orb', 'currency|Mirror of Kalandra', 'currency|Chaos Orb'])
    expect(text(one(container, 'data-menu', 'market'))).toMatch(/1 神聖石 = 611 崇高石/)
    // 懸浮選單列出全部三組;滿了就沒有「新增匯率」
    expect(findAll(container, byAttr('data-menu', 'market'))).toHaveLength(3)
    expect(byAction(container, 'rate-add')).toHaveLength(0)
    click(byAction(panel.container, 'rate-a')[0]); await settle()
    click(byAction(panel.container, 'rate-remove')[0]); await settle()
    expect(boxes()).toHaveLength(2)
    expect(AppConfig().ratePairs.poe2[0].a).toBe('currency|Mirror of Kalandra')
    expect(findAll(panel.container, byAttr('data-rate-picker'))).toHaveLength(0)
    click(byAction(panel.container, 'rate-a')[0]); await settle()
    click(byAction(panel.container, 'rate-reset')[0]); await settle()
    expect(AppConfig().ratePairs.poe2).toEqual([{ a: 'currency|Divine Orb', b: 'currency|Exalted Orb' }])
    // 使用者回報「看不到在哪裡新增」:選單裡就能加
    expect(text(byAction(container, 'rate-add')[0])).toContain('新增匯率')
    click(byAction(container, 'rate-add')[0]); await settle()
    expect(findAll(container, byAttr('data-menu', 'market'))).toHaveLength(2)
    click(byAction(container, 'rate-a')[1]); await settle()
    click(byAction(container, 'rate-remove')[0]); await settle()
    expect(AppConfig().ratePairs.poe2).toHaveLength(1)
    panel.app.unmount()
    expect(errors).toEqual([])
    app.unmount()
  })
})

describe('F9 物價追蹤', () => {
  const ninjaRequests = () => ((globalThis as Record<string, unknown>).__requests as Array<{ url: string }>).filter(r => r.url.includes('poe.ninja'))
  const trackRows = (c: MiniNode) => findAll(c, byAttr('data-menu', 'track-row'))
  const keysOf = (c: MiniNode) => trackRows(c).map(n => n.attrs['data-key'] as string)
  const section = (c: MiniNode) => one(c, 'data-group', 'price')
  // 開關(設定頁「在懸浮選單顯示」)預設關;這組測試除了開關那條都在打開的狀態下跑
  let saved = ''
  beforeEach(async () => {
    saved = JSON.stringify(AppConfig().priceTrack)
    AppConfig().game = 'poe2'
    await useLeagues().load()
    await settle()
    AppConfig().priceTrack.enabled = true
    AppConfig().priceTrack.poe2.splice(0)
  })
  afterEach(() => { AppConfig().priceTrack = JSON.parse(saved) })
  const topKeys = () => Object.entries(usePoeninja().snapshot.value!.prices).filter(([, e]) => e.c > 0).sort((x, y) => y[1].c - x[1].c).map(([k]) => k)

  it('「全部」= 精簡:沒有釘選 → 一句說明 +「挑選物品」(開設定 › 物價追蹤);有釘選 → 只列釘選;沒有圖釘 / 分頁 / 單位;不上網', async () => {
    const config = AppConfig()
    reset()
    const before = ninjaRequests().length
    const { container, errors, events, app } = render()
    await settle(60)
    expect(section(container).attrs['data-mode']).toBe('compact')
    expect(findAll(container, byAttr('data-menu', 'track-empty'))).toHaveLength(1)
    click(byAction(container, 'track-pick')[0])
    click(byAction(container, 'track-manage')[0])
    expect(events).toEqual(['open-tab:track', 'open-tab:track'])
    const keys = topKeys()
    config.priceTrack.poe2.push({ key: keys[2] }, { key: keys[0] })
    await settle()
    expect(keysOf(container)).toEqual([keys[2], keys[0]])
    expect(byAction(container, 'track-pin')).toEqual([])
    expect(findAll(container, byAttr('data-track-tab'))).toEqual([])
    expect(findAll(container, byAttr('data-track-unit'))).toEqual([])
    // 每列:圖示 → 名稱 + 副標 → 灰色走勢 → 價格(下一行 7 天漲跌)
    const cells = trackRows(container)[0].children.map(n => String(n.attrs.class))
    expect(cells).toEqual(['fm-ic', 'fm-main', 'fm-track-spark mute', 'fm-track-price'])
    expect(findAll(trackRows(container)[0].children[3], byAttr('data-menu', 'track-change'))).toHaveLength(1)
    expect(findAll(trackRows(container)[0], byAttr('data-sparkline')).every(n => n.attrs['data-tone'] === 'const')).toBe(true)
    expect(ninjaRequests().length).toBe(before)
    expect(errors).toEqual([])
    app.unmount()
  })

  it('精簡:搜尋只篩釘選;沒有符合 → 這區不畫、選單顯示沒有符合;關閉 → 「全部」整區不畫', async () => {
    const config = AppConfig()
    config.priceTrack.poe2.push({ key: 'currency|Divine Orb' })
    reset()
    const { container, errors, app } = render()
    await settle(60)
    call(one(container, 'data-menu', 'search'), 'onInput', { target: { value: 'divine' } })
    await settle()
    expect(keysOf(container)).toEqual(['currency|Divine Orb'])
    call(one(container, 'data-menu', 'search'), 'onInput', { target: { value: 'zzz不存在' } })
    await settle()
    expect(groups(container)).not.toContain('price')
    expect(findAll(container, byAttr('data-menu', 'no-match'))).toHaveLength(1)
    call(one(container, 'data-menu', 'search'), 'onInput', { target: { value: '' } })
    config.priceTrack.enabled = false
    await settle()
    expect(groups(container)).not.toContain('price')
    expect(errors).toEqual([])
    app.unmount()
  })

  it('「物價」膠囊 = 完整:最貴依價格排、PoE2 四種單位;釘選 → 釘選分頁;再叫出停在釘選;取消釘選;虛擬捲動只畫一部分', async () => {
    const config = AppConfig()
    config.priceTrack.unit = 'chaos'
    reset()
    floatMenuChip.value = 'price'
    const before = ninjaRequests().length
    const { container, errors, app } = render()
    await settle(60)
    expect(section(container).attrs['data-mode']).toBe('full')
    expect(one(container, 'data-track-tab', 'top').attrs['aria-pressed']).toBe('true')
    const snap = usePoeninja().snapshot.value!
    const keys = keysOf(container)
    expect(keys.length).toBeGreaterThan(3)
    const chaos = keys.map(k => snap.prices[k].c)
    expect([...chaos].sort((a, b) => b - a)).toEqual(chaos)
    // 虛擬捲動:清單總數在 data-count,量不到高度時只畫前 12 列
    const total = Number(one(container, 'data-menu', 'track-rows').attrs['data-count'])
    expect(trackRows(container).length).toBe(Math.min(total, 12))
    expect(findAll(container, byAttr('data-track-unit')).map(n => n.attrs['data-track-unit'])).toEqual(['auto', 'exalted', 'chaos', 'div'])
    click(findAll(trackRows(container)[1], byAttr('data-action', 'track-pin'))[0])
    await settle()
    expect(config.priceTrack.poe2).toEqual([{ key: keys[1] }])
    click(one(container, 'data-track-tab', 'pinned'))
    await settle()
    expect(keysOf(container)).toEqual([keys[1]])
    // 每列順序:價格 → 漲跌 % → 走勢圖
    const hit = trackRows(container)[0].children.find(n => n.attrs.class === 'fm-track-hit')!
    const cells = hit.children.map(n => n.attrs.class)
    expect(cells.indexOf('fm-track-change fm-delta num')).toBe(cells.indexOf('fm-track-price') + 1)
    expect(cells.indexOf('fm-track-spark')).toBe(cells.indexOf('fm-track-change fm-delta num') + 1)
    app.unmount()
    const again = render()
    await settle(60)
    expect(one(again.container, 'data-track-tab', 'pinned').attrs['aria-pressed']).toBe('true')
    click(findAll(trackRows(again.container)[0], byAttr('data-action', 'track-pin'))[0])
    await settle()
    expect(config.priceTrack.poe2).toEqual([])
    expect(findAll(again.container, byAttr('data-menu', 'track-empty'))).toHaveLength(1)
    expect(ninjaRequests().length).toBe(before)
    expect(again.errors).toEqual([])
    again.app.unmount()
    expect(errors).toEqual([])
  })

  it('「物價」膠囊捲動後切到「全部」再切回 / 打字搜尋 → 清單回到最前面,不會整片空白(審查第 1 輪)', async () => {
    reset()
    floatMenuChip.value = 'price'
    const { container, errors, app } = render()
    await settle(60)
    const first = keysOf(container)
    expect(first.length).toBeGreaterThan(0)
    const scrollFar = () => {
      const sc = one(container, 'data-menu', 'track-rows') as MiniNode & { scrollTop?: number }
      sc.scrollTop = 5000
      call(sc, 'onScroll')
    }
    scrollFar()
    await settle()
    expect(keysOf(container)).not.toEqual(first)
    click(one(container, 'data-chip', 'all'))
    await settle()
    click(one(container, 'data-chip', 'price'))
    await settle()
    expect(keysOf(container)).toEqual(first)
    scrollFar()
    await settle()
    call(one(container, 'data-menu', 'search'), 'onInput', { target: { value: 'orb' } })
    await settle()
    expect(keysOf(container).length).toBeGreaterThan(0)
    expect(errors).toEqual([])
    app.unmount()
  })

  it('「物價」膠囊搜尋:開始搜尋時分類跳回全部;沒有符合顯示在這一區', async () => {
    reset()
    floatMenuChip.value = 'price'
    const { container, errors, app } = render()
    await settle(60)
    click(one(container, 'data-track-tab', 'top'))
    await settle()
    call(one(container, 'data-menu', 'track-group'), 'onChange', { target: { value: 'Runes' } })
    await settle()
    expect(floatMenuTrackGroup.value).toBe('Runes')
    call(one(container, 'data-menu', 'search'), 'onInput', { target: { value: 'divine' } })
    await settle()
    expect(floatMenuTrackGroup.value).toBe('all')
    expect(keysOf(container)).toContain('currency|Divine Orb')
    call(one(container, 'data-menu', 'search'), 'onInput', { target: { value: 'zzz不存在' } })
    await settle()
    expect(groups(container)).toEqual(['price'])
    expect(findAll(container, byAttr('data-menu', 'no-match'))).toEqual([])
    expect(text(one(container, 'data-menu', 'track-empty'))).toContain('zzz不存在')
    expect(errors).toEqual([])
    app.unmount()
  })

  it('走勢跟顯示單位換算:PoE2 神聖石以崇高石顯示,漲跌與市況列相同', async () => {
    const config = AppConfig()
    config.priceTrack.unit = 'exalted'
    config.priceTrack.poe2.push({ key: 'currency|Divine Orb' })
    reset()
    const { container, errors, app } = render()
    await settle(60)
    const row = trackRows(container).find(n => n.attrs['data-key'] === 'currency|Divine Orb')!
    const trackChange = text(findAll(row, byAttr('data-menu', 'track-change'))[0])
    const market = text(findAll(one(container, 'data-menu', 'market'), (n: MiniNode) => String(n.attrs.class ?? '').includes('fm-delta'))[0])
    expect(market).toBe('+25.3%')
    expect(trackChange).toBe(market)
    expect(errors).toEqual([])
    app.unmount()
  })

  it('開關預設關:「全部」不畫這區;「物價」膠囊顯示開關 + 提示,打開有清單', async () => {
    const config = AppConfig()
    config.priceTrack = normPriceTrack(undefined)
    expect(config.priceTrack.enabled).toBe(false)
    reset()
    const { container, errors, app } = render()
    await settle(60)
    expect(groups(container)).not.toContain('price')
    click(one(container, 'data-chip', 'price'))
    await settle()
    const sw = () => byAction(container, 'track-toggle')[0]
    expect(sw().attrs['aria-checked']).toBe('false')
    expect(findAll(container, byAttr('data-menu', 'track-off'))).toHaveLength(1)
    click(sw())
    await settle()
    expect(config.priceTrack.enabled).toBe(true)
    expect(keysOf(container).length).toBeGreaterThan(0)
    expect(errors).toEqual([])
    app.unmount()
  })

  it('點名稱 = 倉庫搜尋(純瀏覽器不能貼 → 提示);原始碼守門:只有共用的 refresh 會呼叫 queuePricesFetch', async () => {
    AppConfig().priceTrack.poe2.push({ key: 'currency|Divine Orb' })
    reset()
    const { container, errors, app } = render()
    await settle(60)
    click(findAll(trackRows(container)[0], byAttr('data-action', 'track-stash-search'))[0])
    await settle()
    expect(findAll(container, byAttr('data-menu', 'notice'))).toHaveLength(1)
    expect(errors).toEqual([])
    app.unmount()
    const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8')
    const shared = read('renderer/src/web/overlay/use-price-track.ts')
    expect(shared.match(/queuePricesFetch\(/g)).toHaveLength(1)
    expect(shared).toMatch(/function refresh \(\) \{[^}]*queuePricesFetch\(\)/)
    for (const f of ['renderer/src/web/overlay/FloatMenuPriceTrack.vue', 'renderer/src/web/settings/tabs/PriceTrack.vue', 'renderer/src/web/overlay/use-price-track.ts']) {
      expect(read(f), f).not.toMatch(/\.load\(/)
      if (!f.endsWith('use-price-track.ts')) expect(read(f), f).not.toMatch(/queuePricesFetch\(/)
    }
  })
})

describe('V12 倉庫本頁價值接上', () => {
  it('PoE1 有資料:顯示子頁 / 已讀 / 未讀與總價 C ≈ D;清掉 → 佔位;PoE2 一律淡化說明', async () => {
    const config = AppConfig()
    const saved = config.game
    try {
      config.game = 'poe1'
      stashValue.value = { subtab: 'general', totalChaos: 1234.4, divineRate: 200, known: 50, unknown: 3 }
      reset()
      let r = render()
      await settle()
      const row = one(r.container, 'data-menu', 'stash')
      expect(text(row)).toContain('一般 · 50 格已讀 · 3 格未讀')
      expect(text(one(r.container, 'data-menu', 'stash-value'))).toBe('1,234 C ≈ 6.2 D')
      stashValue.value = null
      await settle()
      expect(text(one(r.container, 'data-menu', 'stash'))).toContain('打開倉庫碎片頁後顯示')
      expect(findAll(r.container, byAttr('data-menu', 'stash-value'))).toEqual([])
      r.app.unmount()
      config.game = 'poe2'
      stashValue.value = { subtab: 'general', totalChaos: 10, divineRate: 200, known: 1, unknown: 0 }
      r = render()
      await settle()
      expect(text(one(r.container, 'data-menu', 'stash'))).toContain('只在 PoE1 碎片頁可用')
      expect(findAll(r.container, byAttr('data-menu', 'stash-value'))).toEqual([])
      expect(r.errors).toEqual([])
      r.app.unmount()
    } finally {
      config.game = saved
      stashValue.value = null
    }
  })

  it('H2 價值卡:PoE1 有「選單開著時可拖曳」提示與「還原位置」(沒存位置時停用、按下 = null);PoE2 沒有', async () => {
    const config = AppConfig()
    const saved = { game: config.game, card: config.stashValueCard }
    try {
      config.game = 'poe1'
      config.stashValueCard = null
      reset()
      let r = render()
      await settle()
      expect(text(one(r.container, 'data-menu', 'stash-card-hint'))).toContain('選單開著時可拖曳價值卡')
      const btn = () => one(r.container, 'data-action', 'menu-stash-card-reset')
      expect(btn().attrs.disabled).toBeTruthy()
      config.stashValueCard = { x: 0.3, y: 0.4 }
      await settle()
      expect(btn().attrs.disabled).toBeFalsy()
      click(btn())
      await settle()
      expect(config.stashValueCard).toBeNull()
      r.app.unmount()
      config.game = 'poe2'
      r = render()
      await settle()
      expect(findAll(r.container, byAttr('data-menu', 'stash-card-hint'))).toEqual([])
      expect(r.errors).toEqual([])
      r.app.unmount()
    } finally {
      config.game = saved.game
      config.stashValueCard = saved.card
    }
  })
})

describe('F8 聯盟切換與限流點', () => {
  it('換聯盟寫入設定 leagueId', async () => {
    const config = AppConfig()
    const saved = config.leagueId
    try {
      reset()
      const { container, errors, app } = render()
      await settle()
      const sel = one(container, 'data-menu', 'league')
      expect(sel.tag).toBe('select')
      call(sel, 'onChange', { target: { value: 'Standard' } })
      expect(config.leagueId).toBe('Standard')
      expect(errors).toEqual([])
      app.unmount()
    } finally {
      config.leagueId = saved
    }
  })

  it('429 等待中:限流點變 wait 並顯示秒數', async () => {
    reset()
    const { container, app } = render()
    await settle()
    expect(one(container, 'data-menu', 'rate').attrs['data-tone']).toBe('ok')
    Host.rateLimitWait.value = { seconds: 9, seq: Host.rateLimitWait.value.seq + 1 }
    await settle()
    const dot = one(container, 'data-menu', 'rate')
    expect(dot.attrs['data-tone']).toBe('wait')
    expect(text(dot)).toMatch(/[89]s/)
    Host.rateLimitWait.value = { seconds: 0, seq: Host.rateLimitWait.value.seq + 1 }
    app.unmount()
  })

  it('PoE1 交易站有請求在排隊:限流點變 busy', async () => {
    const config = AppConfig()
    const savedGame = config.game
    try {
      config.game = 'poe1'
      reset()
      const { container, app } = render()
      await settle()
      expect(one(container, 'data-menu', 'rate').attrs['data-tone']).toBe('ok')
      // 每條規則 1 / 5 秒:第一次借走額度、第二次排隊(5 秒後自己放行,不送任何請求)
      const rl = [...tradeSession(config.realm).limits.SEARCH][0]
      void rl.wait()
      void rl.wait()
      await settle()
      expect(one(container, 'data-menu', 'rate').attrs['data-tone']).toBe('busy')
      app.unmount()
    } finally {
      config.game = savedGame
    }
  })
})
