/** 2026-12-26 使用者要求:符合超過 1 萬筆時自動加價格上限再查。掛真的 CheckedItem,交易站用假回應(不連網)。 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterEach, afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { defineComponent, h, nextTick, provide } from 'vue'
import { createI18n } from 'vue-i18n'
import { initConfig, AppConfig } from '../src/web/Config'
import { Host } from '../src/web/background/IPC'
import { defaultOnlineFilterMemory } from '../src/web/price-panel/online-filter-memory'
import { nodeDataSource as poe1DataSource } from '../../poe1/src/assets/data/node-source'
import { poe1Adapter } from '../../poe1/src/index'
import { parseClipboard as poe1Parse } from '@/parser'
import { setTradeContextProvider as poe1SetCtx, resetTradeSessions as poe1Reset } from '../../poe1/src/web/price-check/trade/common'
import Poe1CheckedItem from '../../poe1/src/web/price-check/CheckedItem.vue'
import * as Poe2 from '@poe2-entry'
import { nodeDataSource as poe2DataSource } from '../../poe2/src/assets/data/node-source'
import { resetTradeSessions as poe2Reset } from '../../poe2/src/web/price-check/trade/common'
import Poe2CheckedItem from '../../poe2/src/web/price-check/CheckedItem.vue'
import { mount, text, findAll, type MiniNode } from './mini-dom'

const ROOT = path.resolve(__dirname, '../..')
const fx = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n')

function i18nPlugin (game: 'poe1' | 'poe2') {
  const load = (lang: string) => ({
    ...JSON.parse(fs.readFileSync(path.join(ROOT, `data/${game}/${lang}/app_i18n.json`), 'utf8')),
    ...JSON.parse(fs.readFileSync(path.join(ROOT, `renderer/src/i18n/${lang}.json`), 'utf8'))
  })
  return createI18n({ legacy: false, locale: 'cmn-Hant', fallbackLocale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: load('en'), 'cmn-Hant': load('cmn-Hant') } })
}


// 假市場:符合超過 1 萬筆(市場狀況由 `matches(上限)` 決定);不設上限時交易站只給 4(基準通貨)的掛單
let matches: (max: number) => number
const caps: Array<number | undefined> = []
const LIMIT = { 'x-rate-limit-rules': 'Ip', 'x-rate-limit-ip': '5:10:60', 'x-rate-limit-ip-state': '1:10:0' }
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', ...LIMIT } })

let realFetch: typeof fetch
let base = 'exalted'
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
      const max = JSON.parse(String(init!.body)).query.filters.trade_filters?.filters.price?.max as number | undefined
      caps.push(max)
      const n = max == null ? 99999 : matches(max)
      const tag = max == null ? 'orig' : `cap${max}`
      return json({ id: tag, result: Array.from({ length: Math.min(n, 50) }, (_, i) => `${tag}-${i}`), total: Math.min(n, 10000), ...(n > 10000 ? { inexact: true } : {}) })
    }
    const m = /\/api\/trade2?\/fetch\/([^?]+)/.exec(url)
    if (m) {
      return json({
        result: decodeURIComponent(m[1]).split(',').map(id => ({
          id, item: { ilvl: 80 }, listing: { indexed: new Date().toISOString(), fee: 1, price: id.startsWith('orig') ? { amount: 4, currency: base, type: '~b/o' } : { amount: 1, currency: 'transmute', type: '~b/o' }, account: { name: `s-${id}`, lastCharacterName: id, online: null } }
        }))
      })
    }
    return realFetch(input, init)
  }) as typeof fetch
}, 300_000)
afterAll(() => { globalThis.fetch = realFetch })
beforeEach(() => {
  const w = AppConfig().priceCheck as unknown as { merchantOnly: boolean, defaultCurrency: string | null, onlineFilterMemory: unknown }
  w.onlineFilterMemory = defaultOnlineFilterMemory()
  w.merchantOnly = true
  w.defaultCurrency = null
  caps.length = 0
})
afterEach(() => { poe1Reset(); poe2Reset() })

async function check (game: 'poe1' | 'poe2') {
  base = game === 'poe1' ? 'chaos' : 'exalted'
  const item = game === 'poe1'
    ? poe1Parse(fx('poe1/test/fixtures/en/boots-unique-vestigial-01.txt'))._unsafeUnwrap()
    : Poe2.parseClipboard(fx('poe2/test/zhTW/fixtures/en/ring-unique-cracklecreep-01.txt'))._unsafeUnwrap()
  const errors: unknown[] = []
  const Root = defineComponent({
    setup () {
      provide('builtin-browser', () => {})
      return () => h((game === 'poe1' ? Poe1CheckedItem : Poe2CheckedItem) as never, { item, advancedCheck: false })
    }
  })
  const { container, app } = mount(Root, [i18nPlugin(game)], (a) => { a.config.errorHandler = (e) => { errors.push(e) } })
  const tiles = (c: MiniNode) => findAll(c, n => n.attrs['data-listing'] === 'item').map(text)
  const end = Date.now() + 20_000
  while (tiles(container).length < 20 && Date.now() < end) { await new Promise(resolve => setTimeout(resolve, 50)); await nextTick() }
  const out = { shown: text(container), tiles: tiles(container), note: findAll(container, n => n.attrs['data-listing-cap'] !== undefined).map(n => n.attrs['data-listing-cap']) }
  app.unmount()
  expect(errors).toEqual([])
  return out
}

it.each(['poe1', 'poe2'] as const)('%s 超過 1 萬筆:自動加上限再查,最便宜的排最前面,原本的接在後面', async (game) => {
  matches = () => 7
  const r = await check(game)
  expect(caps).toEqual([undefined, 4])
  expect(r.note).toEqual(['found'])
  expect(r.shown).toContain('最低 1 transmute')
  expect(r.shown).toContain('10000+')
  expect(r.tiles.map(x => x.includes('transmute'))).toEqual(Array.from({ length: 20 }, (_, i) => i < 7))
})

it.each(['poe1', 'poe2'] as const)('%s 第一次上限還是超過 → 再壓低;全部都超過就說可能不準', async (game) => {
  matches = max => max > 2 ? 99999 : 30
  expect((await check(game)).note).toEqual(['found'])
  expect(caps).toEqual([undefined, 4, 2])
  caps.length = 0
  poe1Reset(); poe2Reset()
  matches = () => 99999
  expect((await check(game)).note).toEqual(['unsure'])
  expect(caps).toEqual([undefined, 4, 2, 0.5])
})
