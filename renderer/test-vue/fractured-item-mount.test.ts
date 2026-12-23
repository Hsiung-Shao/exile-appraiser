/** 名稱列「破裂」按鈕(2026-12-23,使用者要求:像已汙染一樣選物品是否破裂,不指定哪條詞綴):兩代真掛載 + 送出的查詢 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick, reactive } from 'vue'
import { createI18n } from 'vue-i18n'
import { nodeDataSource as ds1 } from '../../poe1/src/assets/data/node-source'
import { poe1Adapter, createPresets as presets1 } from '../../poe1/src/index'
import { createTradeRequest as request1 } from '../../poe1/src/web/price-check/trade/pathofexile-trade'
import { parseClipboard as parse1 } from '@/parser'
import Name1 from '../../poe1/src/web/price-check/filters/FilterName.vue'
import { selectMechanism as select1 } from '../../poe1/src/web/price-check/filters/mechanism-toggle'
import * as Poe2 from '@poe2-entry'
import { nodeDataSource as ds2 } from '../../poe2/src/assets/data/node-source'
import { createTradeRequest as request2 } from '../../poe2/src/web/price-check/trade/pathofexile-trade'
import Name2 from '../../poe2/src/web/price-check/filters/FilterName.vue'
import { mount, text, findAll, byAttr, type MiniNode } from './mini-dom'

const ROOT = path.resolve(__dirname, '../..')
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n')
const OPTS = {
  league: 'Standard', realm: 'intl' as const, clientLanguage: 'en' as const, searchStatRange: 10,
  currency: null, collapseListings: 'api' as const, activateStockFilter: false, merchantOnly: false
}
const FRACTURED1 = read('poe1/test/fixtures/en/ring-rare-01.txt')
const PLAIN1 = FRACTURED1.replace('{ Fractured Prefix', '{ Prefix').replace(/\n--------\nFractured Item/, '')
const PLAIN2 = read('poe2/test/zhTW/fixtures/en/helmet-rare-kamasan-tiara-01.txt')
const FRACTURED2 = PLAIN2.replace('{ Suffix Modifier "of Bameth"', '{ Fractured Suffix Modifier "of Bameth"')

beforeAll(async () => {
  await poe1Adapter.loadData(ds1(path.join(ROOT, 'data/poe1')), 'en')
  await Poe2.poe2Adapter.loadData(ds2(path.join(ROOT, 'data/poe2')), 'en')
}, 300_000)

function open (game: 'poe1' | 'poe2', clip: string, id?: string) {
  const parsed = game === 'poe1' ? parse1(clip) : Poe2.parseClipboard(clip)
  if (parsed.isErr()) throw new Error(String(parsed.error))
  const item = parsed.value as any
  const { presets, active } = (game === 'poe1' ? presets1 : Poe2.createPresets as any)(item, OPTS)
  const preset = presets.find((p: any) => p.id === (id ?? active))
  const filters = reactive(preset.filters)
  const load = (l: string) => ({ ...JSON.parse(read(`data/${game}/${l}/app_i18n.json`)), ...JSON.parse(read(`renderer/src/i18n/${l}.json`)) })
  const i18n = createI18n({ legacy: false, locale: 'cmn-Hant', fallbackLocale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: load('en'), 'cmn-Hant': load('cmn-Hant') } })
  const { container } = mount(defineComponent({ setup: () => () => h((game === 'poe1' ? Name1 : Name2) as never, { filters, item }) }), [i18n], () => {})
  const button = (): MiniNode | undefined => findAll(container, byAttr('data-action', 'fractured-item'))[0]
  const sent = () => (game === 'poe1' ? request1(filters, preset.stats) : (request2 as any)(filters, preset.stats, item)).query.filters.misc_filters?.filters.fractured_item?.option
  const click = async () => { (button()!.attrs.onClick as () => void)(); await nextTick() }
  return { filters, preset, button, sent, click, label: () => text(button()!) }
}

describe.each([
  ['poe1' as const, FRACTURED1],
  ['poe2' as const, FRACTURED2]
])('%s 破裂物品', (game, clip) => {
  it('預設不限(查詢不變),點一下 = 只查破裂物品、不指定詞綴;再點 = 未破裂;再點回不限', async () => {
    const v = open(game, clip)
    const stats = JSON.stringify(v.preset.stats.map((s: any) => [s.tradeId, s.disabled]))
    expect([v.label(), v.sent()]).toEqual(['破裂不限', undefined])
    await v.click()
    expect([v.label(), v.sent()]).toEqual(['破裂', 'true'])
    await v.click()
    expect([v.label(), v.sent()]).toEqual(['未破裂', 'false'])
    await v.click()
    expect([v.label(), v.sent()]).toEqual(['破裂不限', undefined])
    expect(JSON.stringify(v.preset.stats.map((s: any) => [s.tradeId, s.disabled]))).toBe(stats)
  })
})

describe('沒破裂的物品', () => {
  it('PoE1 照舊預設排除破裂;可改成不限 / 只查破裂', async () => {
    const v = open('poe1', PLAIN1)
    expect([v.label(), v.sent()]).toEqual(['未破裂', 'false'])
    await v.click()
    expect(v.sent()).toBeUndefined()
    await v.click()
    expect(v.sent()).toBe('true')
  })
  it('PoE1 某條詞綴選了「破裂」:不再同時送「未破裂」(兩個條件互斥,一定 0 筆)', () => {
    const v = open('poe1', PLAIN1)
    const stats = v.preset.stats.filter((s: any) => !s.group)
    const row = stats.find((s: any) => s.tradeId[0]?.startsWith('explicit.') && s.sources.length)
    select1(stats, row, 'fractured')
    expect(row.tradeId[0]).toMatch(/^fractured\./)
    expect(v.sent()).toBeUndefined()
  })
  it('PoE2 一般查詢照舊不限', () => {
    const v = open('poe2', PLAIN2)
    expect([v.label(), v.sent()]).toEqual(['破裂不限', undefined])
  })
})

it('傳奇、通貨、地圖不畫按鈕', () => {
  expect(open('poe1', read('poe1/test/fixtures/en/map-rare-01.txt')).button()).toBeUndefined()
  expect(open('poe2', read('poe2/test/zhTW/fixtures/en/jewel-unique-controlled-metamorphosis-01.txt')).button()).toBeUndefined()
})
