/**
 * 通貨價格卡(CurrencyPrices)真掛載:poe.ninja 與通貨交易所並排、份量相同;「你的這一疊」兩邊各算各的(2026-12-26)。
 * 交易所時段 / 台服 / 重抓在 exchange-card-mount.test.ts。
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import CurrencyPrices from '../src/web/price-panel/CurrencyPrices.vue'
import { AppConfig, initConfig } from '../src/web/Config'
import { Host } from '../src/web/background/IPC'
import { useLeagues } from '../src/web/background/Leagues'
import type { MarketView } from '../src/web/price-panel/price-hero'
import { mount, text, findAll, byAttr, type MiniNode } from './mini-dom'

const ROOT = path.resolve(__dirname, '../..')

function i18nPlugin () {
  const load = (lang: string) => JSON.parse(fs.readFileSync(path.join(ROOT, `renderer/src/i18n/${lang}.json`), 'utf8'))
  return createI18n({ legacy: false, locale: 'cmn-Hant', fallbackLocale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: load('en'), 'cmn-Hant': load('cmn-Hant') } })
}

async function render (comp: unknown, props: Record<string, unknown>) {
  const warnings: string[] = []
  const errors: unknown[] = []
  const Root = defineComponent({ setup: () => () => h(comp as never, props) })
  const { container, app } = mount(Root, [i18nPlugin()], (a) => {
    a.config.warnHandler = (m) => { warnings.push(m) }
    a.config.errorHandler = (e) => { errors.push(e) }
  })
  for (let i = 0; i < 30; i++) { await nextTick(); await new Promise(resolve => setImmediate(resolve)) }
  return { container, app, warnings, errors }
}

const one = (root: MiniNode, attr: string) => {
  const hits = findAll(root, byAttr(attr))
  expect(hits, attr).toHaveLength(1)
  return hits[0]
}
const imgs = (n: MiniNode) => findAll(n, x => x.tag === 'img').map(x => x.attrs.src)

const REC = fs.readFileSync(path.join(ROOT, 'core/test/recordings/currency-exchange/poe2.json'), 'utf8').replaceAll('Conquerors of Wraeclast', 'LEAGUE')
const ICON = 'https://web.poecdn.com/greater-chaos.png'
const market: MarketView = {
  loading: false,
  prices: { div: 0.125, exalted: 40, chaos: 3 },
  trendUnit: 'exalted',
  change: { forecast: 'down', text: '19.0%', graph: { points: [0, -2, -5, -9, -12, -15, -19], drawMin: -25, drawMax: 5 } },
  volumeValue: { amount: '332', unit: 'exalted' },
  volumeItems: { amount: '1.1' },
  highest: 'exalted'
}
const base = { game: 'poe2', refName: 'Greater Chaos Orb', itemIcon: ICON, itemName: '高階混沌石' }
const cells = (root: MiniNode, unit: string) => findAll(root, n => n.attrs?.['data-price-row'] === unit).flatMap(r => findAll(r, n => n.tag === 'td'))
const nums = (n: MiniNode) => findAll(n, x => x.attrs?.class === 'cp-num')

beforeAll(async () => {
  await initConfig()
  AppConfig().game = 'poe2'
  AppConfig().realm = 'intl'
  await useLeagues().load()
  const proxy = Host.proxy.bind(Host)
  vi.spyOn(Host, 'proxy').mockImplementation(async (url, init) => url.includes('/currency-exchange/')
    ? new Response(REC.replaceAll('LEAGUE', AppConfig().leagueId!))
    : await proxy(url, init))
})
afterAll(() => { vi.restoreAllMocks() })

describe('兩個來源並排', () => {
  it('每一列兩邊都有數字,字級(class)、計價圖示相同;各自標資料時間,整張卡標「非即時價格」', async () => {
    const { container, warnings, errors } = await render(CurrencyPrices, { ...base, ninja: market })
    expect(findAll(container, byAttr('data-source')).map(n => n.attrs['data-source'])).toEqual(['ninja', 'exchange'])
    for (const unit of ['div', 'exalted', 'chaos']) {
      const [ninja, cx] = cells(container, unit)
      expect(nums(ninja), unit).toHaveLength(1)
      expect(nums(cx), unit).toHaveLength(1)
      expect(imgs(nums(ninja)[0]), unit).toEqual(imgs(nums(cx)[0]))
    }
    // 1 神聖石 = N 個物品(兩邊同方向)
    expect(text(nums(cells(container, 'div')[0])[0])).toBe('8')
    expect(imgs(cells(container, 'div')[0])).toEqual([ICON])
    expect(imgs(cells(container, 'exalted')[1])).toEqual(['/images/poe2/exa.png'])
    one(container, 'data-exchange-not-live')
    one(container, 'data-ninja-time')
    expect(text(one(container, 'data-exchange-window'))).toContain('這 1 小時的成交')
    expect(text(one(container, 'data-exchange-note'))).toContain('兩邊都不是現在的價格')
    expect(warnings).toEqual([])
    expect(errors).toEqual([])
  })
  it('漲跌寫明計價單位、成交量在下方;點了開 poe.ninja', async () => {
    let opened = 0
    const { container } = await render(CurrencyPrices, { ...base, ninja: market, onOpen: () => { opened++ } })
    const change = one(container, 'data-price-change')
    expect(change.attrs['data-tone']).toBe('down')
    expect(text(change)).toContain('▼ 19.0%')
    expect(imgs(change)).toEqual([ICON, '/images/poe2/exa.png'])
    expect(findAll(change, byAttr('data-sparkline'))).toHaveLength(1)
    expect(text(one(container, 'data-volume-value'))).toContain('332')
    expect(imgs(one(container, 'data-volume-item'))).toEqual([ICON])
    expect(imgs(one(container, 'data-highest-volume'))).toEqual(['/images/poe2/exa.png'])
    ;(one(container, 'data-ninja-extra').attrs.onClick as () => void)()
    expect(opened).toBe(1)
  })
  it('你的這一疊:兩邊同一個單位;沒有數量就不畫', async () => {
    const { container } = await render(CurrencyPrices, { ...base, ninja: market, stack: { have: 16, max: 20 } })
    const have = one(container, 'data-stack-have')
    expect(text(have)).toContain('庫存 × 16')
    expect(nums(have).map(n => imgs(n))).toEqual([['/images/poe2/divine.png'], ['/images/poe2/divine.png']])
    expect(text(nums(have)[0])).toBe('2')
    expect(nums(one(container, 'data-stack-max'))).toHaveLength(2)
    const none = await render(CurrencyPrices, { ...base, ninja: market })
    expect(findAll(none.container, byAttr('data-stack-value'))).toEqual([])
  })
})

describe('只有 poe.ninja(不在交易所買賣)', () => {
  const only = { ...base, refName: 'Headhunter' }
  it('只剩一欄,照樣標「非即時價格」;底材標示', async () => {
    const { container } = await render(CurrencyPrices, { ...only, ninja: { ...market, baseItem: true } })
    expect(findAll(container, byAttr('data-source')).map(n => n.attrs['data-source'])).toEqual(['ninja'])
    expect(findAll(container, byAttr('data-exchange-status'))).toEqual([])
    one(container, 'data-exchange-not-live')
    expect(text(one(container, 'data-hero-base'))).toBe('底材')
  })
  it('讀取中不顯示數字;沒有成交量 / 走勢就不畫下方那行;沒有圖示改寫名稱', async () => {
    const loading = await render(CurrencyPrices, { ...only, ninja: { ...market, loading: true } })
    expect(findAll(loading.container, byAttr('data-hero-status')).length).toBeGreaterThan(0)
    expect(findAll(loading.container, byAttr('data-ninja-extra'))).toEqual([])
    const bare = await render(CurrencyPrices, { ...only, itemIcon: '%NOT_FOUND%', ninja: { loading: false, prices: market.prices, trendUnit: 'exalted' } })
    expect(findAll(bare.container, byAttr('data-ninja-extra'))).toEqual([])
    expect(text(cells(bare.container, 'div')[0])).toContain('高階混沌石')
  })
})
