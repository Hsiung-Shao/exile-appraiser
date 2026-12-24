/** 通貨交易所買不到的物品(胎贈)查「搜尋道具 › 即刻購買」、不打以物易物;其他通貨照舊(2026-12-24 使用者裁定)。交易站用假回應,不連網。 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest'
import { defineComponent, h, nextTick, provide } from 'vue'
import { createI18n } from 'vue-i18n'
import { initConfig } from '../src/web/Config'
import { Host } from '../src/web/background/IPC'
import * as Poe2 from '@poe2-entry'
import { nodeDataSource } from '../../poe2/src/assets/data/node-source'
import { resetTradeSessions } from '../../poe2/src/web/price-check/trade/common'
import CheckedItem from '../../poe2/src/web/price-check/CheckedItem.vue'
import { mount, text, findAll } from './mini-dom'

const ROOT = path.resolve(__dirname, '../..')
const messages = (lang: string) => ({
  ...JSON.parse(fs.readFileSync(path.join(ROOT, `data/poe2/${lang}/app_i18n.json`), 'utf8')),
  ...JSON.parse(fs.readFileSync(path.join(ROOT, `renderer/src/i18n/${lang}.json`), 'utf8'))
})
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
const sent: Array<{ api: string, status: string }> = []
let realFetch: typeof fetch

beforeAll(async () => {
  await initConfig()
  await Poe2.poe2Adapter.loadData(nodeDataSource(path.join(ROOT, 'data/poe2')), 'cmn-Hant')
  Poe2.setTradeContextProvider(() => ({ http: Host.httpFetch, realm: 'intl' as const, latencySeconds: 0, accountName: undefined }))
  Poe2.setHostOptionsProvider(() => ({ uiLanguage: 'cmn-Hant' as const, itemHoverTooltip: 'off' as const }))
  realFetch = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    const api = /\/api\/trade2\/(search|exchange)\//.exec(url)?.[1]
    if (api) {
      sent.push({ api, status: JSON.parse(String(init!.body)).query.status.option })
      return json(api === 'search' ? { id: 'S', result: ['r-0'], total: 1 } : { id: 'E', result: {}, total: 0 })
    }
    if (url.includes('/api/trade2/fetch/')) {
      return json({ result: [{ id: 'r-0', item: { ilvl: 70 }, listing: { indexed: new Date().toISOString(), price: { amount: 1, currency: 'chaos', type: '~b/o' }, fee: 136, account: { name: 'seller', lastCharacterName: 'Seller', online: null } } }] })
    }
    return await realFetch(input, init)
  }) as typeof fetch
}, 300_000)
afterAll(() => { globalThis.fetch = realFetch })
afterEach(() => { sent.length = 0; resetTradeSessions() })

async function check (lines: string[]) {
  const item = Poe2.parseClipboard(lines.join('\n'))._unsafeUnwrap()
  const errors: unknown[] = []
  const Root = defineComponent({
    setup () {
      provide('builtin-browser', () => {})
      return () => h(CheckedItem as never, { item, advancedCheck: false })
    }
  })
  const i18n = createI18n({ legacy: false, locale: 'cmn-Hant', fallbackLocale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: messages('en'), 'cmn-Hant': messages('cmn-Hant') } })
  const { container, app } = mount(Root, [i18n], (a) => { a.config.errorHandler = (e) => { errors.push(e) } })
  await nextTick()
  await new Promise(resolve => setTimeout(resolve, 1200))
  await nextTick()
  const kinds = findAll(container, n => n.attrs['data-listing-kind'] !== undefined).map(n => String(n.attrs['data-listing-kind']))
  const shown = text(container)
  app.unmount()
  expect(errors).toEqual([])
  return { kinds, shown }
}

it('華麗之胎贈:只打 /search 的即刻購買,面板是一般掛單卡、沒有以物易物', async () => {
  const { kinds, shown } = await check(['物品種類: 胎贈', '稀有度: 通貨', '華麗之胎贈', '--------', '物品等級: 70', '--------', '說明', ''])
  expect(sent).toEqual([{ api: 'search', status: 'securable' }])
  expect(kinds).toEqual(['item'])
  expect(shown).toContain('最低 1 chaos')
})

it('神聖石:照舊查以物易物', async () => {
  const { kinds } = await check(['物品種類: 可堆疊通貨', '稀有度: 通貨', '神聖石', '--------', '堆疊數量: 3/10', '--------', '說明', ''])
  expect(sent.map(s => s.api)).toEqual(['exchange'])
  expect(kinds).not.toContain('item')
})
