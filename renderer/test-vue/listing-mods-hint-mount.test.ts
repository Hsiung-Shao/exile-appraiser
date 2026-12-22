/**
 * 掛單卡「價格帶了幾條詞綴條件」與「不看詞綴再查」(2026-12-23,GitHub issue #181)。
 * 掛真的 CheckedItem,交易站用本檔的假回應(不連網)。
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick, provide, ref } from 'vue'
import { createI18n } from 'vue-i18n'
import { initConfig, AppConfig } from '../src/web/Config'
import { Host } from '../src/web/background/IPC'
import { defaultOnlineFilterMemory, type OnlineFilterMemory } from '../src/web/price-panel/online-filter-memory'
import { nodeDataSource as poe1DataSource } from '../../poe1/src/assets/data/node-source'
import { poe1Adapter } from '../../poe1/src/index'
import { parseClipboard as poe1Parse } from '@/parser'
import { setTradeContextProvider as poe1SetCtx, resetTradeSessions as poe1Reset } from '../../poe1/src/web/price-check/trade/common'
import Poe1CheckedItem from '../../poe1/src/web/price-check/CheckedItem.vue'
import * as Poe2 from '@poe2-entry'
import { nodeDataSource as poe2DataSource } from '../../poe2/src/assets/data/node-source'
import { resetTradeSessions as poe2Reset } from '../../poe2/src/web/price-check/trade/common'
import Poe2CheckedItem from '../../poe2/src/web/price-check/CheckedItem.vue'
import { activeModCount } from '../src/web/price-panel/mods-condition'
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
const queries: any[] = []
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
      queries.push(query)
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

beforeEach(() => {
  cfg().onlineFilterMemory = defaultOnlineFilterMemory()
  cfg().merchantOnly = true
  cfg().defaultCurrency = null
  sent.length = 0
  sentStatus.length = 0
  queries.length = 0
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
  return { container, app, errors, warnings, inst }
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

const GAMES = [
  { game: 'poe1' as const, comp: Poe1CheckedItem, item: () => poe1Item('poe1/test/fixtures/en/ring-rare-01.txt') },
  { game: 'poe2' as const, comp: Poe2CheckedItem, item: () => poe2Item('poe2/test/zhTW/fixtures/en/boots-rare-luxurious-slippers-01.txt') }
]
/** 送出的查詢裡啟用中的詞綴條件數(not 群組是汙染 / 機制排除,不算) */
const activeStats = (q: any) => q.stats.filter((g: any) => !g.disabled && g.type !== 'not').flatMap((g: any) => g.filters).filter((f: any) => !f.disabled).length

describe.each(GAMES)('$game 不看詞綴再查', ({ game, comp, item }) => {
  it('標出條件數;按下改查同底材、沒有詞綴;再按恢復;不動使用者勾的詞綴', async () => {
    const r = render(game, comp, { item: item(), advancedCheck: false })
    await settle()
    r.inst.value!.doSearch = true
    await settle(1200)
    expect(r.errors).toEqual([])
    const before = JSON.stringify(r.inst.value!.itemStats)
    const n = activeModCount(r.inst.value!.itemStats)
    expect(n).toBeGreaterThan(0)
    expect(activeStats(queries[0])).toBeGreaterThan(0)
    expect(text(part(r.container, 'data-listing-mods-hint', 'applied')[0])).toContain(`${n} 條詞綴條件`)

    // 起始限流(5 秒一次)擋下 → 錯誤框;按「重試」仍是不看詞綴
    click(findAll(r.container, byAttr('data-action', 'listing-toggle-mods'))[0])
    await settle(300)
    expect(queries.length).toBe(1)
    poe1Reset(); poe2Reset()
    click(findAll(r.container, n => n.tag === 'button' && text(n).trim() === '重試')[0])
    await settle(1200)
    expect(r.errors).toEqual([])
    expect(queries.length).toBe(2)
    expect(activeStats(queries[1])).toBe(0)
    expect(queries[1].type, '改查基底,不是整類物品').toBeTruthy()
    expect(part(r.container, 'data-listing-mods-hint', 'ignored').length).toBe(1)
    expect(JSON.stringify(r.inst.value!.itemStats)).toBe(before)

    poe1Reset(); poe2Reset()
    click(findAll(r.container, byAttr('data-action', 'listing-toggle-mods'))[0])
    await settle(1200)
    expect(queries[2]).toEqual(queries[0])
    expect(part(r.container, 'data-listing-mods-hint', 'applied').length).toBe(1)
    r.app.unmount()
  })
})

it('條件數:停用的群組與沒勾的不算', () => {
  const on = { disabled: false }; const off = { disabled: true }
  expect(activeModCount([on, off, { group: 'one', disabled: false, meta: on, stats: [on, off] }, { group: 'not', disabled: false, meta: off, stats: [on] }])).toBe(2)
})
