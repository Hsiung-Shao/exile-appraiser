/**
 * 上架時間限制的標示與「查到 0 筆 → 改查任何時間」(2026-12-13,GitHub issue #111)。
 * 掛真的 CheckedItem,交易站用本檔的假回應(不連網);記憶本身的規則在 online-filter-memory-mount.test.ts。
 */
import { listingHint } from '../src/web/price-panel/listing-hint'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick, provide, ref } from 'vue'
import { createI18n } from 'vue-i18n'
import { initConfig, AppConfig } from '../src/web/Config'
import { Host } from '../src/web/background/IPC'
import { defaultOnlineFilterMemory, listedLimit, type OnlineFilterMemory } from '../src/web/price-panel/online-filter-memory'
import { nodeDataSource as poe1DataSource } from '../../poe1/src/assets/data/node-source'
import { poe1Adapter } from '../../poe1/src/index'
import { parseClipboard as poe1Parse } from '@/parser'
import { setTradeContextProvider as poe1SetCtx, resetTradeSessions as poe1Reset } from '../../poe1/src/web/price-check/trade/common'
import Poe1CheckedItem from '../../poe1/src/web/price-check/CheckedItem.vue'
import * as Poe2 from '@poe2-entry'
import { nodeDataSource as poe2DataSource } from '../../poe2/src/assets/data/node-source'
import { resetTradeSessions as poe2Reset } from '../../poe2/src/web/price-check/trade/common'
import Poe2CheckedItem from '../../poe2/src/web/price-check/CheckedItem.vue'
import { mount, text, findAll, byAttr, type MiniNode } from './mini-dom'

const ROOT = path.resolve(__dirname, '../..')
const fx = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n')

function i18nPlugin (game: 'poe1' | 'poe2') {
  const load = (lang: string) => ({
    ...JSON.parse(fs.readFileSync(path.join(ROOT, `data/${game}/${lang}/app_i18n.json`), 'utf8')),
    ...JSON.parse(fs.readFileSync(path.join(ROOT, `renderer/src/i18n/${lang}.json`), 'utf8'))
  })
  return createI18n({ legacy: false, locale: 'cmn-Hant', fallbackLocale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: load('en'), 'cmn-Hant': load('cmn-Hant') } })
}

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
const account = (i: number) => ({ name: `seller${i}`, lastCharacterName: `Seller${i}`, online: i % 2 ? {} : null })
/** 送出的搜尋裡的上架時間(undefined = 沒帶);有帶 → 回 0 筆,沒帶 → 1 筆 */
const sent: Array<string | undefined> = []
/** 送出的掛單範圍;在 `emptyStatus` 裡的 → 回 0 筆 */
const sentStatus: string[] = []
let emptyStatus: string[] = []

let realFetch: typeof fetch
beforeAll(async () => {
  await initConfig()
  await poe1Adapter.loadData(poe1DataSource(path.join(ROOT, 'data/poe1')), 'en')
  await Poe2.poe2Adapter.loadData(poe2DataSource(path.join(ROOT, 'data/poe2')), 'en')
  const ctx = () => ({ http: Host.httpFetch, realm: 'intl' as const, latencySeconds: 0, accountName: undefined })
  poe1SetCtx(ctx)
  Poe2.setTradeContextProvider(ctx)
  Poe2.setHostOptionsProvider(() => ({ uiLanguage: 'cmn-Hant' as const, itemHoverTooltip: 'off' as const }))
  realFetch = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    if (/\/api\/trade2?\/search\//.test(url)) {
      const query = JSON.parse(String(init?.body ?? '{}')).query
      const listed = query.filters?.trade_filters?.filters?.indexed?.option as string | undefined
      sentStatus.push(query.status.option)
      sent.push(listed)
      return json(listed || emptyStatus.includes(query.status.option) ? { id: 'EMPTY', result: [], total: 0 } : { id: 'ANY', result: ['r-0'], total: 1 })
    }
    if (/\/api\/trade2?\/fetch\//.test(url)) {
      return json({ result: [{ id: 'r-0', item: { ilvl: 80 }, listing: { indexed: new Date().toISOString(), price: { amount: 1, currency: 'chaos', type: '~price' }, account: account(0) } }] })
    }
    return realFetch(input, init)
  }) as typeof fetch
}, 300_000)

/** priceCheck 設定;`onlineFilterMemory` 由實作補進 Config,這裡用寬型別讀寫 */
const cfg = () => AppConfig().priceCheck as unknown as {
  onlineFilterMemory?: OnlineFilterMemory
  merchantOnly: boolean
  defaultCurrency: string | null
}
/** 讀記憶用 `?.`:實作前拿到 undefined 會是斷言失敗(預期值 vs undefined),不是 TypeError */
const mem = () => cfg().onlineFilterMemory

beforeEach(() => {
  cfg().onlineFilterMemory = defaultOnlineFilterMemory()
  cfg().merchantOnly = true
  cfg().defaultCurrency = null
  sent.length = 0
  sentStatus.length = 0
  emptyStatus = []
})
afterEach(() => {
  poe1Reset()
  poe2Reset()
})

const settle = async (ms = 50) => {
  for (let i = 0; i < 5; i++) await nextTick()
  await new Promise(resolve => setTimeout(resolve, ms))
  for (let i = 0; i < 5; i++) await nextTick()
}

function render (game: 'poe1' | 'poe2', comp: unknown, props: Record<string, unknown> | (() => Record<string, unknown>)) {
  const inst = ref<Record<string, any> | null>(null)
  const errors: unknown[] = []
  const warnings: string[] = []
  const Root = defineComponent({
    setup () {
      provide('builtin-browser', () => {})
      return () => h(comp as never, { ...(typeof props === 'function' ? props() : props), ref: inst })
    }
  })
  const { container, app } = mount(Root, [i18nPlugin(game)], (a) => {
    a.config.errorHandler = (err) => { errors.push(err) }
    a.config.warnHandler = (msg) => { warnings.push(msg) }
  })
  return { container, app, errors, warnings, inst, search: () => inst.value!.execSearch() }
}

function click (n: MiniNode) {
  const fn = n.attrs.onClick as ((e: unknown) => void) | undefined
  expect(typeof fn).toBe('function')
  fn!({ preventDefault () {}, detail: 1 })
}
function poe1Item (file: string) {
  return poe1Parse(fx(file))._unsafeUnwrap()
}
function poe2Item (file: string) {
  const r = Poe2.parseClipboard(fx(file))
  if (r.isErr()) throw new Error(String(r.error))
  return r.value
}
const part = (c: MiniNode, name: string, value = '') => findAll(c, n => n.attrs[name] !== undefined && (value === '' || n.attrs[name] === value))
const hintOf = (c: MiniNode, kind: string) => part(c, 'data-listing-hint', kind)

const GAMES = [
  { game: 'poe1' as const, comp: Poe1CheckedItem, item: () => poe1Item('poe1/test/fixtures/en/boots-unique-vestigial-01.txt') },
  { game: 'poe2' as const, comp: Poe2CheckedItem, item: () => poe2Item('poe2/test/zhTW/fixtures/en/ring-unique-cracklecreep-01.txt') }
]

describe.each(GAMES)('$game 上架時間限制看得見、0 筆時可以一鍵放寬(GitHub issue #111)', ({ game, comp, item }) => {
  it('記住 1 天內 → 按鈕標出、0 筆有提示;按下後改查任何時間並記住', async () => {
    cfg().onlineFilterMemory![game].listed = '1day'
    const r = render(game, comp, { item: item(), advancedCheck: false })
    await settle(1200)
    expect(r.errors).toEqual([])
    expect(sent).toEqual(['1day'])
    expect(part(r.container, 'data-listing-time').map(text).join('')).toContain('1 天內')
    const hint = hintOf(r.container, 'time')
    expect(hint.length).toBe(1)
    expect(text(hint[0])).toContain('目前只查 1 天內上架的物品')

    // 假回應沒有限流標頭,起始規則(5 秒一次)會擋第二次;真實回應帶標頭,規則會換成交易站給的
    poe1Reset()
    poe2Reset()
    click(findAll(r.container, byAttr('data-action', 'listing-any-time'))[0])
    await settle(1200)
    expect(r.errors).toEqual([])
    expect(sent, '自動重查一次,而且不帶上架時間').toEqual(['1day', undefined])
    expect(mem()![game].listed, '記成「任何時間」,下一件物品也不再限制').toBeNull()
    expect(hintOf(r.container, 'time').length).toBe(0)
    expect(part(r.container, 'data-listing-time').length).toBe(0)
    r.app.unmount()
  })

  it('記住只看混沌石標價 → 按鈕標出(GitHub issue #290);沒限定不標', async () => {
    cfg().onlineFilterMemory![game].currency = 'chaos'
    const r = render(game, comp, { item: item(), advancedCheck: false })
    await settle(1200)
    expect(r.errors).toEqual([])
    expect(part(r.container, 'data-listing-currency').map(text).join('')).toContain('只看混沌石標價')
    r.app.unmount()
    cfg().onlineFilterMemory![game].currency = null
    const r2 = render(game, comp, { item: item(), advancedCheck: false })
    await settle(1200)
    expect(part(r2.container, 'data-listing-currency')).toEqual([])
    r2.app.unmount()
  })

  it('沒有限制時不標示也不提示', async () => {
    const r = render(game, comp, { item: item(), advancedCheck: false })
    await settle(1200)
    expect(r.errors).toEqual([])
    expect(sent).toEqual([undefined])
    expect(part(r.container, 'data-listing-time').length).toBe(0)
    expect(hintOf(r.container, 'time').length).toBe(0)
    r.app.unmount()
  })
})

describe.each(GAMES)('$game 只查可直接購買而查到 0 筆 → 可以改成也查線上賣家(GitHub issue #120)', ({ game, comp, item }) => {
  it('0 筆有提示;按下後改查 available、不寫進設定', async () => {
    emptyStatus = ['securable']
    const r = render(game, comp, { item: item(), advancedCheck: false })
    await settle(1200)
    expect(r.errors).toEqual([])
    expect(sentStatus).toEqual(['securable'])
    expect(text(hintOf(r.container, 'instant')[0])).toContain('目前只查可直接購買的物品')
    poe1Reset()
    poe2Reset()
    click(findAll(r.container, byAttr('data-action', 'listing-include-online'))[0])
    await settle(1200)
    expect(r.errors).toEqual([])
    expect(sentStatus).toEqual(['securable', 'available'])
    expect(hintOf(r.container, 'instant').length).toBe(0)
    expect(cfg().merchantOnly, 'PoE1 設定不變').toBe(true)
    expect(mem()!.poe2.tradeListing, 'PoE2 記憶不變').toBeUndefined()
    r.app.unmount()
  })
  it('改查後仍 0 筆、或有查到 → 不提示', async () => {
    const r = render(game, comp, { item: item(), advancedCheck: false })
    await settle(1200)
    expect(hintOf(r.container, 'instant').length).toBe(0)
    r.app.unmount()
    poe1Reset()
    poe2Reset()
    cfg().merchantOnly = false
    cfg().onlineFilterMemory!.poe2.tradeListing = 'available'
    emptyStatus = ['securable', 'available']
    const r2 = render(game, comp, { item: item(), advancedCheck: false })
    await settle(1200)
    expect(sentStatus.at(-1)).toBe('available')
    expect(hintOf(r2.container, 'instant').length).toBe(0)
    r2.app.unmount()
  })
  it('同時有上架時間限制 → 只提示時間', async () => {
    cfg().onlineFilterMemory![game].listed = '1day'
    const r = render(game, comp, { item: item(), advancedCheck: false })
    await settle(1200)
    expect(hintOf(r.container, 'time').length).toBe(1)
    expect(hintOf(r.container, 'instant').length).toBe(0)
    r.app.unmount()
  })
})

describe('listingHint', () => {
  const q = { total: 0, timeLimited: false, instantOnly: true, onExchange: false }
  it.each([
    ['還沒查完', { total: undefined, onExchange: true, timeLimited: true }, null],
    ['一般物品 0 筆', {}, 'instant'],
    ['一般物品 0 筆 + 上架時間', { timeLimited: true }, 'time'],
    ['一般物品 0 筆、已含線上賣家', { instantOnly: false }, null],
    ['一般物品有結果', { total: 3, timeLimited: true, instantOnly: false }, null],
    ['交易所物品 0 筆 + 上架時間', { onExchange: true, timeLimited: true }, 'exchange'],
    ['交易所物品有即刻購買結果', { onExchange: true, total: 2 }, null],
    ['交易所物品、線上賣家有結果', { onExchange: true, total: 2, instantOnly: false }, 'fake'],
    ['交易所物品、線上賣家 0 筆 + 上架時間', { onExchange: true, instantOnly: false, timeLimited: true }, 'time']
  ] as const)('%s', (_name, over, kind) => { expect(listingHint({ ...q, ...over })).toBe(kind) })
})

describe('listedLimit', () => {
  it('PoE1 離線自動帶的 2 個月不算使用者選的限制,其他照列', () => {
    expect(listedLimit({ listed: null }, 'poe1')).toBeNull()
    expect(listedLimit({ listed: '2months', offline: true }, 'poe1')).toBeNull()
    expect(listedLimit({ listed: '2months', offline: false }, 'poe1')).toBe('2months')
    expect(listedLimit({ listed: '1week', offline: true }, 'poe1')).toBe('1week')
    expect(listedLimit({ listed: '2months', offline: true }, 'poe2')).toBe('2months')
    expect(listedLimit({ listed: undefined }, 'poe2')).toBeNull()
  })
  it('三語都有每一種時間的字串', () => {
    for (const lang of ['cmn-Hant', 'cmn-Hans', 'en']) {
      const l = JSON.parse(fs.readFileSync(path.join(ROOT, `renderer/src/i18n/${lang}.json`), 'utf8')).ppz.listing
      for (const k of ['1day', '3days', '1week', '2weeks', '1month', '2months']) expect(l.within[k], `${lang} ${k}`).toBeTruthy()
      expect(l.time_hint).toContain('{time}')
      expect(l.time_hint_clear).toBeTruthy()
      expect(l.instant_hint).toBeTruthy()
      expect(l.instant_hint_clear).toBeTruthy()
    }
  })
})
