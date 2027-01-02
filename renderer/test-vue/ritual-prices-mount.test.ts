/** PoE2 祭祀面板價格清單真掛載:事件 → 清單(假快照)、停格、重讀、拖曳、收起、overlay 顯示回報 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { beforeAll, expect, it } from 'vitest'
import { defineComponent, h, nextTick, ref, toRaw } from 'vue'
import { createI18n } from 'vue-i18n'
import type { RitualScanEvent } from '@ipc/types'
import { AppConfig, initConfig } from '../src/web/Config'
import { Host } from '../src/web/background/IPC'
import { usePoeninja } from '../src/web/background/Prices'
import { loadedGame } from '../src/web/games/active'
import { overlayLayers } from '../src/web/overlay/overlay-content'
import RitualPrices from '../src/web/overlay/RitualPrices.vue'
import RitualPricesSection from '../src/web/settings/RitualPricesSection.vue'
import * as Poe2 from '@poe2-entry'
import { nodeDataSource as poe2DataSource } from '../../poe2/src/assets/data/node-source'
import { byAttr, findAll, mount, text, type MiniNode } from './mini-dom'

const ROOT = path.resolve(__dirname, '../..')
const load = (l: string) => JSON.parse(fs.readFileSync(path.join(ROOT, `renderer/src/i18n/${l}.json`), 'utf8'))
let send: (e: RitualScanEvent) => void
const acks: Array<{ source: string, seq?: number }> = []

beforeAll(async () => {
  await initConfig()
  AppConfig().game = 'poe2'
  await Poe2.poe2Adapter.loadData(poe2DataSource(path.join(ROOT, 'data/poe2')), 'cmn-Hant')
  loadedGame.value = 'poe2'
  Host.onRitualScanResult = (cb) => { send = cb; return () => {} }
  Host.scanMask = (r) => { acks.push(r as typeof acks[number]) }
  const ninja = usePoeninja()
  ninja.queuePricesFetch = () => {}
  // 對外是唯讀的 → 寫進底下的 ref
  ;(toRaw(ninja.snapshot) as { value: unknown }).value = {
    game: 'poe2', prices: {
      'unique|Hiltless|Ultra Greatsword': { c: 4, lc: false }, 'currency|Omen of Greater Exaltation': { c: 200, lc: false }, 'currency|Omen of Sinistral Alchemy': { c: 10, lc: true }
    }, divineRate: 100, exaltedRate: 0.5
  }
})

const zh = () => createI18n({ legacy: false, locale: 'cmn-Hant', missingWarn: false, fallbackWarn: false, messages: { 'cmn-Hant': load('cmn-Hant') } })
const panel = { x: 756, y: 355, w: 842, h: 702 }

it('只有清單、物品上沒有標籤;由貴到便宜;停格標出、重讀變淡、關閉', async () => {
  const m = mount(RitualPrices, [zh()])
  const base: RitualScanEvent = {
    seq: 1, ts: 0, reason: 'show', client: { w: 2560, h: 1440 }, hover: null, panel,
    rewards: [
      { x: 760, y: 430, w: 140, h: 280, items: ['Hiltless'], unique: true },
      { x: 900, y: 920, w: 70, h: 70, items: ['Omen of Sinistral Alchemy', 'Omen of Greater Exaltation'], unique: false }
    ]
  }
  const rowNodes = () => findAll(m.container, byAttr('data-ritual-row'))
  const rows = () => rowNodes().map(text)
  const list = () => findAll(m.container, byAttr('data-ritual-list'))[0]
  send(base); await nextTick(); await nextTick()
  // 整層只有清單一個元素
  expect(findAll(m.container, byAttr('data-ritual-layer'))[0].children.filter(c => !c.tag.startsWith('#'))).toEqual([list()])
  // 預設跟著介面語言(繁中)
  expect(rows()).toEqual(['大幅提升之兆 2 選 1(圖示相同) N 2 神聖 左旋煉金之兆 N 20 崇高 ?', '長卷 N 8 崇高 僅 ninja'])
  AppConfig().ritualUnitLang = 'en'; await nextTick()
  expect(rows()).toEqual(['大幅提升之兆 2 選 1(圖示相同) N 2 div 左旋煉金之兆 N 20 ex ?', '長卷 N 8 ex 僅 ninja'])
  expect(overlayLayers.ritual).toBe(true)
  AppConfig().ritualUnitLang = 'zh'
  // 最低顯示價值:長卷 8 崇高不到 → 收起,寫還有幾件
  AppConfig().ritualMin = { value: 1, unit: 'div' }; await nextTick()
  expect(rows()).toHaveLength(1)
  const note = () => findAll(m.container, byAttr('data-ritual-hidden')).map(text)
  expect(note()).toEqual(['另有 1 件未達 1 神聖 或沒有價格'])
  AppConfig().ritualMin = { value: 50, unit: 'div' }; await nextTick()
  expect([rows().length, note()]).toEqual([0, ['另有 2 件未達 50 神聖 或沒有價格']])
  AppConfig().ritualMin = { value: 0, unit: 'ex' }
  // 已延後:不列價格,最下面寫幾件;全部都延後時也要有這行,不然像沒辨識到
  const off = () => findAll(m.container, byAttr('data-ritual-deferred')).map(text)
  expect(off()).toEqual([])
  send({ ...base, rewards: base.rewards.map(r => ({ ...r, deferred: true })) }); await nextTick(); await nextTick()
  expect([rows().length, off()]).toEqual([0, ['已延後 2 件,不列價格']])
  send({ ...base, seq: 2, hover: 0 }); await nextTick(); await nextTick()
  expect(rowNodes().map(n => String(n.attrs.class).includes('hovered'))).toEqual([false, true])
  send({ ...base, seq: 3, peek: true }); await nextTick(); await nextTick()
  expect(rows()).toHaveLength(2)
  expect(String(list().attrs.class)).toContain('stale')
  expect(overlayLayers.ritual).toBe(true)
  send({ ...base, seq: 4, reason: 'hide', rewards: [] }); await nextTick(); await nextTick()
  expect(overlayLayers.ritual).toBe(false)
  // 每個事件都要回報(main 等這個才擷取下一張)
  expect([...new Set(acks.filter(a => a.source === 'ritual' && a.seq != null).map(a => a.seq))]).toEqual([1, 2, 3, 4])
  m.app.unmount()
})

it('清單拖曳:選單開著才能拖、放開才存;蓋到獎勵格時重讀先收起;蓋住大半面板 → 回預設位置', async () => {
  const config = AppConfig()
  const interactive = ref(false)
  const m = mount(defineComponent({ render: () => h(RitualPrices, { interactive: interactive.value }) }), [zh()])
  const W = window.innerWidth; const H = window.innerHeight
  const ev0: RitualScanEvent = { seq: 20, ts: 0, reason: 'show', client: { w: W, h: H }, hover: null, panel: { x: W * 0.4, y: H * 0.2, w: W * 0.3, h: H * 0.5 }, rewards: [{ x: W * 0.4, y: H * 0.2, w: 40, h: 40, items: ['Hiltless'], unique: true }] }
  const list = () => findAll(m.container, byAttr('data-ritual-list'))[0] as MiniNode | undefined
  const st = () => Object.assign({}, ...[list()!.attrs.style].flat(3)) as Record<string, string>
  const tick = async () => { for (let i = 0; i < 4; i++) await nextTick() }
  // 沒有排版引擎:給清單固定大小
  let size = { w: 100, h: 50 }
  const sized = () => {
    const n = list()!
    Object.defineProperty(n, 'offsetWidth', { configurable: true, get: () => size.w })
    Object.defineProperty(n, 'offsetHeight', { configurable: true, get: () => size.h })
    Object.defineProperty(n, 'getBoundingClientRect', { configurable: true, value: () => ({ left: 10, top: 20, width: size.w, height: size.h }) })
    ;(n as unknown as Record<string, unknown>).setPointerCapture = () => {}
  }
  const fire = (k: string, x: number, y: number) => {
    const n = list()!
    ;(n.attrs[k] as ((e: unknown) => void) | undefined)?.({ button: 0, pointerId: 1, clientX: x, clientY: y, currentTarget: n, target: n, preventDefault () {}, stopPropagation () {} })
  }
  const drag = async (x: number, y: number) => { sized(); fire('onPointerdown', 15, 25); fire('onPointermove', x + 5, y + 5); await tick(); fire('onPointerup', x + 5, y + 5); await tick() }
  send(ev0); await tick(); sized()
  expect(st().right).toBeTruthy()
  await drag(300, 200)
  expect(config.ritualListPos).toBeNull()
  interactive.value = true; await tick()
  expect(String(list()!.attrs.class)).toContain('movable')
  sized(); fire('onPointerdown', 15, 25); fire('onPointermove', 305, 205); await tick()
  expect([st().left, st().top, config.ritualListPos]).toEqual(['300px', '200px', null])
  fire('onPointerup', 305, 205); await tick()
  expect(config.ritualListPos).toEqual({ x: expect.closeTo(300 / W, 3), y: expect.closeTo(200 / H, 3) })
  expect(st().left).toBe('300px')
  // 沒蓋到獎勵格:重讀只變淡
  await drag(5, 5)
  interactive.value = false; await tick()
  send({ ...ev0, seq: 21, peek: true }); await tick()
  expect(String(list()!.attrs.class)).toContain('stale')
  // 蓋到一部分:重讀時整張收起,讀完回來
  config.ritualListPos = { x: 0.42, y: 0.25 }; send({ ...ev0, seq: 22 }); await tick()
  expect(list()).toBeTruthy()
  send({ ...ev0, seq: 23, peek: true }); await tick()
  expect(list()).toBeUndefined()
  send({ ...ev0, seq: 24 }); await tick()
  expect(list()).toBeTruthy()
  // 蓋住超過一半 → 掃描會看不到面板,改用預設位置(設定留著:面板會左右移動)
  size = { w: W * 0.3, h: H * 0.5 }; config.ritualListPos = { x: 0.4, y: 0.2 }; await tick(); sized()
  send({ ...ev0, seq: 25, hover: 0 }); await tick(); send({ ...ev0, seq: 26 }); await tick()
  expect(st().right).toBeTruthy()
  expect(config.ritualListPos).not.toBeNull()
  config.ritualListPos = null
  m.app.unmount()
})

it('兩個來源都有價格:清單兩個都列;切中英', async () => {
  const rec = fs.readFileSync(path.join(ROOT, 'core/test/recordings/currency-exchange/poe2.json'), 'utf8')
  Host.proxy = (async () => new Response(rec, { status: 200 })) as typeof Host.proxy
  AppConfig().leagueId = 'Conquerors of Wraeclast'
  AppConfig().ritualUnitLang = 'en'
  const snap = (toRaw(usePoeninja().snapshot) as { value: { prices: Record<string, unknown> } }).value
  snap.prices['currency|Greater Chaos Orb'] = { c: 3, lc: false }
  const m = mount(RitualPrices, [zh()])
  const row = () => text(findAll(m.container, byAttr('data-ritual-row'))[0])
  send({
    seq: 9, ts: 0, reason: 'show', client: { w: 2560, h: 1440 }, hover: null, panel,
    rewards: [{ x: 760, y: 430, w: 70, h: 70, items: ['Greater Chaos Orb'], unique: false }]
  })
  await expect.poll(row).toMatch(/CX/)
  expect(row()).toMatch(/^高階混沌石 CX [\d.]+ ex \| N 6 ex$/)
  expect(findAll(m.container, byAttr('data-ritual-note'))).toHaveLength(1)
  AppConfig().ritualUnitLang = 'zh'; await nextTick()
  expect(row()).toMatch(/^高階混沌石 市 [\d.]+ 崇高 \| N 6 崇高$/)
  m.app.unmount()
})

it('台服(2026-12-30 使用者要求):只用台服通貨交易所的成交均價;傳奇與沒有成交的寫「無價格」,不拿國際服 poe.ninja 的價格來用', async () => {
  const rec = fs.readFileSync(path.join(ROOT, 'core/test/recordings/currency-exchange/poe2-tw.json'), 'utf8')
  const urls: string[] = []
  Host.proxy = (async (u: string) => { urls.push(u); return new Response(rec, { status: 200 }) }) as typeof Host.proxy
  const config = AppConfig()
  config.realm = 'tw'; config.leagueId = '瓦爾克拉斯征服者'; config.ritualUnitLang = 'zh'
  const m = mount(RitualPrices, [zh()])
  const rows = () => findAll(m.container, byAttr('data-ritual-row')).map(text)
  const one = (items: string[], unique = false) => ({ x: 760, y: 430, w: 70, h: 70, items, unique })
  send({
    seq: 30, ts: 0, reason: 'show', client: { w: 2560, h: 1440 }, hover: null, panel,
    // 這三件在測試用的 poe.ninja 快照裡都有價格
    rewards: [one(['Hiltless'], true), one(['Omen of Greater Exaltation']), one(['Divine Orb'])]
  })
  await expect.poll(rows).toEqual([expect.stringMatching(/^神聖石 市 1 神聖$/), '長卷 無價格', '大幅提升之兆 無價格'])
  const cx = urls.filter(u => u.includes('/currency-exchange/'))
  expect(cx.length).toBeGreaterThan(0)
  expect(cx.every(u => u.includes('webtw.poecdn.com'))).toBe(true)
  // 非即時的時段照樣要寫
  expect(findAll(m.container, byAttr('data-ritual-note'))).toHaveLength(1)
  config.realm = 'intl'
  m.app.unmount()
})

it('設定卡片:台服選項照常,多一句說明價格來源', async () => {
  const m = mount(RitualPricesSection, [zh()])
  const settings = () => findAll(m.container, n => String(n.attrs['data-setting'] ?? '').startsWith('ritual-')).map(n => n.attrs['data-setting'])
  AppConfig().realm = 'intl'; await nextTick()
  expect(settings()).not.toContain('ritual-tw')
  AppConfig().realm = 'tw'; await nextTick()
  expect(settings()).toEqual(expect.arrayContaining(['ritual-enabled', 'ritual-tw', 'ritual-min']))
  expect(text(m.container)).toContain('傳奇沒有價格來源')
  AppConfig().realm = 'intl'
  m.app.unmount()
})
