/** 任何查價都只查「搜尋道具」、預設即刻購買,不打以物易物(2026-12-24 使用者裁定)。交易站用假回應,不連網。 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest'
import { defineComponent, h, nextTick, provide } from 'vue'
import { createI18n } from 'vue-i18n'
import { AppConfig, initConfig } from '../src/web/Config'
import type { PriceCheckWidget } from '../src/web/overlay/interfaces'
import { useLeagues } from '../src/web/background/Leagues'
import { Host } from '../src/web/background/IPC'
import * as Poe2 from '@poe2-entry'
import { nodeDataSource } from '../../poe2/src/assets/data/node-source'
import { resetTradeSessions } from '../../poe2/src/web/price-check/trade/common'
import CheckedItem from '../../poe2/src/web/price-check/CheckedItem.vue'
import { nodeDataSource as poe1DataSource } from '../../poe1/src/assets/data/node-source'
import { poe1Adapter } from '../../poe1/src/index'
import { parseClipboard as poe1Parse } from '@/parser'
import { setTradeContextProvider as poe1SetCtx, resetTradeSessions as poe1Reset } from '../../poe1/src/web/price-check/trade/common'
import Poe1CheckedItem from '../../poe1/src/web/price-check/CheckedItem.vue'
import { mount, text, findAll } from './mini-dom'

const ROOT = path.resolve(__dirname, '../..')
const messages = (lang: string, game: string) => ({
  ...JSON.parse(fs.readFileSync(path.join(ROOT, `data/${game}/${lang}/app_i18n.json`), 'utf8')),
  ...JSON.parse(fs.readFileSync(path.join(ROOT, `renderer/src/i18n/${lang}.json`), 'utf8'))
})
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
const sent: Array<{ api: string, status: string }> = []
/** true = 即刻購買 0 筆 */
let empty = false
let realFetch: typeof fetch

beforeAll(async () => {
  await initConfig()
  await Poe2.poe2Adapter.loadData(nodeDataSource(path.join(ROOT, 'data/poe2')), 'cmn-Hant')
  await poe1Adapter.loadData(poe1DataSource(path.join(ROOT, 'data/poe1')), 'cmn-Hant')
  const ctx = () => ({ http: Host.httpFetch, realm: 'intl' as const, latencySeconds: 0, accountName: undefined })
  Poe2.setTradeContextProvider(ctx)
  poe1SetCtx(ctx)
  Poe2.setHostOptionsProvider(() => ({ uiLanguage: 'cmn-Hant' as const, itemHoverTooltip: 'off' as const }))
  realFetch = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    const api = /\/api\/trade2?\/(search|exchange)\//.exec(url)?.[1]
    if (api) {
      sent.push({ api, status: JSON.parse(String(init!.body)).query.status.option })
      return json(api === 'search' ? { id: 'S', result: empty ? [] : ['r-0'], total: empty ? 0 : 1 } : { id: 'E', result: {}, total: 0 })
    }
    if (url.includes('pathofexile.com/api/leagues')) return json([{ id: 'Standard', realm: 'pc', rules: [] }])
    if (/\/api\/trade2?\/fetch\//.test(url)) {
      return json({ result: [{ id: 'r-0', item: { ilvl: 70 }, listing: { indexed: new Date().toISOString(), price: { amount: 1, currency: 'chaos', type: '~b/o' }, fee: 136, account: { name: 'seller', lastCharacterName: 'Seller', online: null } } }] })
    }
    return await realFetch(input, init)
  }) as typeof fetch
}, 300_000)
afterAll(() => { globalThis.fetch = realFetch })
afterEach(() => { sent.length = 0; resetTradeSessions(); poe1Reset() })

const widget = () => AppConfig<PriceCheckWidget>('price-check')!
const DIVINE = ['物品種類: 可堆疊通貨', '稀有度: 通貨', '神聖石', '--------', '堆疊數量: 3/10', '--------', '說明', '']

async function check (lines: string[], game: 'poe1' | 'poe2' = 'poe2') {
  AppConfig().game = game
  await useLeagues().load()
  const item = (game === 'poe1' ? poe1Parse : Poe2.parseClipboard)(lines.join('\n'))._unsafeUnwrap()
  const errors: unknown[] = []
  const Root = defineComponent({
    setup () {
      provide('builtin-browser', () => {})
      return () => h((game === 'poe1' ? Poe1CheckedItem : CheckedItem) as never, { item, advancedCheck: false })
    }
  })
  const i18n = createI18n({ legacy: false, locale: 'cmn-Hant', fallbackLocale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: messages('en', game), 'cmn-Hant': messages('cmn-Hant', game) } })
  const { container, app } = mount(Root, [i18n], (a) => { a.config.errorHandler = (e) => { errors.push(e) } })
  await nextTick()
  await new Promise(resolve => setTimeout(resolve, 1200))
  await nextTick()
  const kinds = findAll(container, n => n.attrs['data-listing-kind'] !== undefined).map(n => String(n.attrs['data-listing-kind']))
  const shown = text(container)
  const hints = findAll(container, n => n.attrs['data-listing-hint'] !== undefined).map(n => String(n.attrs['data-listing-hint']))
  app.unmount()
  expect(errors).toEqual([])
  return { kinds, shown, hints }
}

it('華麗之胎贈:只打 /search 的即刻購買,面板是一般掛單卡、沒有以物易物', async () => {
  const { kinds, shown } = await check(['物品種類: 胎贈', '稀有度: 通貨', '華麗之胎贈', '--------', '物品等級: 70', '--------', '說明', ''])
  expect(sent).toEqual([{ api: 'search', status: 'securable' }])
  expect(kinds).toEqual(['item'])
  expect(shown).toContain('最低 1 chaos')
})

it.each(['poe1', 'poe2'] as const)('%s 神聖石(通貨交易所買賣的物品)也只查搜尋道具', async (game) => {
  empty = true
  const { kinds, shown } = await check(DIVINE, game).finally(() => { empty = false })
  expect(sent).toEqual([{ api: 'search', status: 'securable' }])
  // 一定 0 筆:要說明原因,不能只說沒有掛單
  expect(kinds).toEqual(['item'])
  expect(shown).toContain('在遊戲內的通貨交易所買賣')
})

// 2026-12-26 使用者回報:設了即刻購買卻列出面對面的掛單(命運卡沒有兌換代碼,上游強制改查含面對面)
it('PoE1 命運卡:設定即刻購買就只查即刻購買,0 筆時說明是通貨交易所的物品;關掉才含面對面', async () => {
  const card = ['物品種類: 命運卡', '稀有度: 命運卡', '瘋醫', '--------', '堆疊數量: 1/8', '--------', '說明', '']
  empty = true
  const { hints } = await check(card, 'poe1').finally(() => { empty = false })
  expect(sent).toEqual([{ api: 'search', status: 'securable' }])
  expect(hints).toEqual(['exchange'])
  sent.length = 0
  poe1Reset()
  widget().merchantOnly = false
  await check(card, 'poe1').finally(() => { widget().merchantOnly = true })
  expect(sent).toEqual([{ api: 'search', status: 'available' }])
})

it.each(['poe1', 'poe2'] as const)('%s 神聖石:記住過「1 週內」也說明是通貨交易所的物品,不引導去清掉上架時間', async (game) => {
  empty = true
  widget().onlineFilterMemory![game].listed = '1week'
  const { hints } = await check(DIVINE, game).finally(() => { empty = false; widget().onlineFilterMemory![game].listed = null })
  expect(hints).toEqual(['exchange'])
})

it.each(['poe1', 'poe2'] as const)('%s 神聖石:設定成也查線上賣家 → 提醒假低價', async (game) => {
  widget().merchantOnly = false
  widget().onlineFilterMemory!.poe2.tradeListing = 'available'
  const { hints, shown } = await check(DIVINE, game).finally(() => { widget().merchantOnly = true; widget().onlineFilterMemory!.poe2.tradeListing = undefined })
  expect(sent).toEqual([{ api: 'search', status: 'available' }])
  expect(hints).toEqual(['fake'])
  expect(shown).toContain('假低價')
})
