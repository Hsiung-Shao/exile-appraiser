/**
 * 2026-12-15 使用者要求:掛單卡只看 D/C、D/E、E/C 標價的掛單。查詢不動,抓回來後過濾;不夠就多抓(上限同原本)。
 * 掛真的 CheckedItem,交易站用本檔的假回應(不連網)。
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick, provide, ref } from 'vue'
import { createI18n } from 'vue-i18n'
import { initConfig, AppConfig } from '../src/web/Config'
import { Host } from '../src/web/background/IPC'
import { defaultOnlineFilterMemory } from '../src/web/price-panel/online-filter-memory'
import type { ListingCurrencyPairs } from '../src/web/price-panel/currency-pair'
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
/** 60 筆掛單:前 20 筆每 5 筆一筆混沌、其餘煉金;之後全是神聖。帳號都不同(不會被合併) */
const N = 60
const currencyOf = (i: number) => i < 20 ? (i % 5 === 0 ? 'chaos' : 'alch') : 'divine'
/** 每次 fetch 要的掛單 id */
const fetched: string[][] = []
let searches = 0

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
      searches++
      return json({ id: 'Q', result: Array.from({ length: N }, (_, i) => `r-${i}`), total: N })
    }
    const m = /\/api\/trade2?\/fetch\/([^?]+)/.exec(url)
    if (m) {
      const ids = decodeURIComponent(m[1]).split(',')
      fetched.push(ids)
      return json({
        result: ids.map(id => {
          const i = Number(id.slice(2))
          return { id, item: { ilvl: 80 }, listing: { indexed: new Date().toISOString(), price: { amount: i + 1, currency: currencyOf(i), type: '~price' }, account: { name: `seller${i}`, lastCharacterName: `Seller${i}`, online: {} } } }
        })
      })
    }
    return realFetch(input, init)
  }) as typeof fetch
}, 300_000)

const cfg = () => AppConfig().priceCheck as unknown as { listingCurrencyPair: ListingCurrencyPairs, merchantOnly: boolean, defaultCurrency: string | null, onlineFilterMemory: unknown }

beforeEach(() => {
  cfg().onlineFilterMemory = defaultOnlineFilterMemory()
  cfg().listingCurrencyPair = { poe1: 'all', poe2: 'all' }
  cfg().merchantOnly = false
  cfg().defaultCurrency = null
  fetched.length = 0
  searches = 0
})
afterEach(() => {
  poe1Reset()
  poe2Reset()
})

const tick = async () => { for (let i = 0; i < 5; i++) await nextTick() }
/** 等到條件成立(假回應沒有限流標頭,起始規則會讓補抓慢一點) */
async function until (cond: () => boolean, ms = 60_000) {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error('等太久')
    await new Promise(resolve => setTimeout(resolve, 50))
    await tick()
  }
  await new Promise(resolve => setTimeout(resolve, 300))
  await tick()
}

function render (game: 'poe1' | 'poe2', comp: unknown, props: Record<string, unknown>) {
  const errors: unknown[] = []
  const Root = defineComponent({
    setup () {
      provide('builtin-browser', () => {})
      return () => h(comp as never, props)
    }
  })
  const { container, app } = mount(Root, [i18nPlugin(game)], (a) => {
    a.config.errorHandler = (err) => { errors.push(err) }
  })
  return { container, app, errors }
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
/** 畫出來的掛單(不含佔位)的價格通貨 */
const shownPrices = (c: MiniNode) => findAll(c, n => n.attrs['data-listing'] === 'item').map(text)
const note = (c: MiniNode) => findAll(c, n => n.attrs['data-listing-pair-note'] !== undefined).map(text).join('')
const pairBtn = (c: MiniNode, v: string) => findAll(c, byAttr('data-choice', v))[0]
const fetchedCount = () => fetched.flat().length

const GAMES = [
  { game: 'poe1' as const, comp: Poe1CheckedItem, item: () => poe1Item('poe1/test/fixtures/en/boots-unique-vestigial-01.txt') },
  { game: 'poe2' as const, comp: Poe2CheckedItem, item: () => poe2Item('poe2/test/zhTW/fixtures/en/ring-unique-cracklecreep-01.txt') }
]

describe.each(GAMES)('$game 掛單只看 D/C、D/E、E/C 標價(查詢不動)', ({ game, comp, item }) => {
  it('全部:照原本只抓 20 筆、全部顯示,沒有過濾說明', async () => {
    const r = render(game, comp, { item: item(), advancedCheck: false })
    await until(() => shownPrices(r.container).length === 20)
    expect(r.errors).toEqual([])
    expect(fetchedCount()).toBe(20)
    expect(note(r.container)).toBe('')
    expect(pairBtn(r.container, 'all').attrs['aria-pressed']).toBe('true')
    r.app.unmount()
  })

  it('記住 D/C:不符合的不畫、自動多抓補到夠;說明列筆數', async () => {
    cfg().listingCurrencyPair[game] = 'dc'
    const r = render(game, comp, { item: item(), advancedCheck: false })
    // 前 20 筆只有 4 筆混沌 → 再抓 10 筆(神聖)→ 14 筆就夠了
    await until(() => fetchedCount() >= 30 && shownPrices(r.container).length === 14)
    expect(r.errors).toEqual([])
    expect(searches, '查詢只送一次').toBe(1)
    expect(fetchedCount()).toBe(30)
    expect(shownPrices(r.container).every(s => !/alch|煉金/i.test(s))).toBe(true)
    expect(note(r.container)).toContain('前 30 筆中有 14 筆符合')
    r.app.unmount()
  })

  it('查完才切成 E/C:不重查、接著抓到底;「顯示全部」還原並寫回設定', async () => {
    const r = render(game, comp, { item: item(), advancedCheck: false })
    await until(() => shownPrices(r.container).length === 20)
    click(pairBtn(r.container, 'ec'))
    await until(() => fetchedCount() >= N)
    expect(r.errors).toEqual([])
    expect(cfg().listingCurrencyPair[game]).toBe('ec')
    expect(searches, '切換不重送查詢').toBe(1)
    expect(fetchedCount(), '整個結果抓完就停').toBe(N)
    expect(shownPrices(r.container).length).toBe(4)
    expect(note(r.container)).toContain('前 60 筆中有 4 筆符合')
    click(findAll(r.container, n => n.tag === 'button' && text(n) === '顯示全部')[0])
    await tick()
    expect(cfg().listingCurrencyPair[game]).toBe('all')
    expect(note(r.container)).toBe('')
    expect(shownPrices(r.container).length).toBe(N)
    r.app.unmount()
  })
})
