/**
 * 符文塑形徽章真掛載(2026-12-19):掃描結果 → 徽章,兩列面板的標題不畫、價格換算成指定通貨;設定頁的通貨清單。
 * poe.ninja 用 repo 錄製檔,不連網、不送輸入。
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { beforeAll, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import { createNinjaClient, toSnapshot } from '@exile-appraiser/core/ninja'
import type { HttpFetch, HttpResponse } from '@exile-appraiser/core/http'
import type { RuneshapeScanEvent } from '@ipc/types'
import { AppConfig, initConfig } from '../src/web/Config'
import { Host } from '../src/web/background/IPC'
import { useLeagues } from '../src/web/background/Leagues'
import { loadedGame } from '../src/web/games/active'
import * as Poe2 from '@poe2-entry'
import { nodeDataSource as poe2DataSource } from '../../poe2/src/assets/data/node-source'
import RuneshapePrices from '../src/web/overlay/RuneshapePrices.vue'
import RuneUnitRow from '../src/web/settings/RuneUnitRow.vue'
import { mount, text, findAll, byAttr, type MiniNode } from './mini-dom'

const TEST_LEAGUE = 'Forbidden Rites'
const ROOT = path.resolve(__dirname, '../..')

function i18nPlugin () {
  const load = (lang: string) => ({
    ...JSON.parse(fs.readFileSync(path.join(ROOT, `data/poe2/${lang}/app_i18n.json`), 'utf8')),
    ...JSON.parse(fs.readFileSync(path.join(ROOT, `renderer/src/i18n/${lang}.json`), 'utf8'))
  })
  return createI18n({ legacy: false, locale: 'cmn-Hant', fallbackLocale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: load('en'), 'cmn-Hant': load('cmn-Hant') } })
}
const asked: string[] = []
const settle = async () => { for (let i = 0; i < 5; i++) { await nextTick(); await new Promise(r => setTimeout(r, 30)) } }
const show = (c: object) => mount(defineComponent({ setup: () => () => h(c) }), [i18nPlugin()])
const badges = (c: MiniNode) => findAll(c, byAttr('data-runeshape', 'badge')).map(b => text(b).replace(/\s+/g, ' ').trim())

beforeAll(async () => {
  await initConfig()
  await Poe2.poe2Adapter.loadData(poe2DataSource(path.join(ROOT, 'data/poe2')), 'cmn-Hant')
  loadedGame.value = 'poe2'
  const response = (body: string): HttpResponse => ({ ok: true, status: 200, headers: new Headers(), json: async () => JSON.parse(body), text: async () => body })
  const http: HttpFetch = async (url) => {
    const file = path.join(ROOT, 'core/test/recordings/ninja/poe2', 'exchange_' + new URL(url).searchParams.get('type') + '.json')
    return fs.existsSync(file) ? response(fs.readFileSync(file, 'utf8')) : { ...response('x'), ok: false, status: 404 }
  }
  const snap = toSnapshot(await createNinjaClient({ http, game: 'poe2', league: TEST_LEAGUE, sleep: async () => {}, now: () => 1 }).fetchAll({ exchange: ['Currency', 'Runes'], item: [] }))
  await Host.ninjaCacheSave('poe2', TEST_LEAGUE, JSON.stringify(snap))
  const config = AppConfig()
  config.game = 'poe2'
  config.realm = 'intl'
  await useLeagues().load()
  const rec = fs.readFileSync(path.join(ROOT, 'core/test/recordings/currency-exchange/poe2.json'), 'utf8').replaceAll('"Conquerors of Wraeclast"', JSON.stringify(config.leagueId))
  const proxy = Host.proxy.bind(Host)
  vi.spyOn(Host, 'proxy').mockImplementation(async (url, init) => url.includes('/api/currency-exchange/') ? (asked.push(url), new Response(rec)) : await proxy(url, init))
  await settle()
}, 120_000)

it('兩列面板:標題不畫;換成混沌石 / 其他通貨立刻重算,切回自動恢復', async () => {
  let emit: (e: RuneshapeScanEvent) => void = () => {}
  Host.onRuneshapeScanResult = ((cb: typeof emit) => { emit = cb; return () => {} }) as never
  const { container, app } = show(RuneshapePrices)
  const row = (t: string, y: number) => ({ text: t, x: 400, y, w: 160, h: 20 })
  emit({ seq: 1, ts: 1, reason: 'rows', client: { w: 1920, h: 1080 }, rows: [row('符 形 組 合', 20), row('2x 神聖石', 76), row('3x 崇高石', 132)] })
  await settle()
  const auto = badges(container)
  expect(auto).toHaveLength(2)
  expect(auto[0]).toMatch(/^2 ?神聖/)
  expect(auto[1]).toMatch(/^3 ?崇高/)
  AppConfig().runeshapePriceUnit = 'currency|Chaos Orb'
  await settle()
  for (const b of badges(container)) expect(b).toMatch(/^[\d.]+ ?混沌/)
  AppConfig().runeshapePriceUnit = 'currency|Regal Orb'
  await settle()
  for (const b of badges(container)) expect(b).toMatch(/^[\d.]+ ?富豪石/)
  AppConfig().runeshapePriceUnit = 'auto'
  await settle()
  expect(badges(container)).toEqual(auto)
  app.unmount()
})

it('價格用通貨交易所上一小時的成交均價,寫出時段與非即時;沒有成交 → poe.ninja 並標記;任務符文「不可交易」', async () => {
  let emit: (e: RuneshapeScanEvent) => void = () => {}
  Host.onRuneshapeScanResult = ((cb: typeof emit) => { emit = cb; return () => {} }) as never
  const { container, app } = show(RuneshapePrices)
  const rows = ['2x 高階混沌石', '1x 富豪石', '1x 烏特雷的恩惠', '10x 神聖石'].map((t, i) => ({ text: t, x: 400, y: 20 + i * 56, w: 160, h: 20 }))
  emit({ seq: 2, ts: 2, reason: 'rows', client: { w: 1920, h: 1080 }, rows })
  await settle()
  const b = badges(container)
  // 高階混沌石:61818 / 21580 混沌 × 14.25 崇高 ≈ 41,兩個 ≈ 82
  expect(b[0]).toMatch(/^82 ?崇高/)
  expect(b[1]).toMatch(/崇高 ?ninja/)
  expect(b[2]).toBe('不可交易')
  expect(b[3]).toMatch(/^10 ?神聖/)
  expect(text(findAll(container, byAttr('data-runeshape', 'note'))[0])).toMatch(/通貨交易所 \d\d:\d\d–\d\d:\d\d 成交均價 · 非即時/)
  emit({ seq: 3, ts: 3, reason: 'rows', client: { w: 1920, h: 1080 }, rows })
  await settle()
  expect(asked).toHaveLength(1)
  app.unmount()
})

it('設定頁清單:自動 + 主要三種 + poe.ninja 通貨', async () => {
  const { container, app } = show(RuneUnitRow)
  await settle()
  const opts = findAll(container, (n: MiniNode) => n.tag === 'option').map(text)
  expect(opts.slice(0, 4)).toEqual(['自動(崇高石 / 神聖石)', '崇高石', '神聖石', '混沌石'])
  expect(opts).toContain('富豪石')
  expect(opts.filter(o => o === '混沌石')).toHaveLength(1)
  app.unmount()
})

it('台服大宗掛單:標「掛單 1 神聖（1 筆）」警示樣式,不標「市」「少」', async () => {
  const config = AppConfig()
  config.realm = 'tw'
  await useLeagues().load()
  await settle()
  const listing = { id: 'a', listing: { indexed: '2026-12-22T00:00:00Z', offers: [{ exchange: { currency: 'divine', amount: 1 }, item: { currency: 'artificers', amount: 1, stock: 9 } }], account: { name: 'x', lastCharacterName: 'x', online: {} } } }
  const prev = Host.proxy.bind(Host)
  const spy = vi.spyOn(Host, 'proxy').mockImplementation(async (url, init) =>
    url.includes('pathofexile.tw/api/trade2/exchange/') ? new Response(JSON.stringify({ id: 'q', total: 1, result: { a: listing } })) : await prev(url, init))
  let emit: (e: RuneshapeScanEvent) => void = () => {}
  Host.onRuneshapeScanResult = ((cb: typeof emit) => { emit = cb; return () => {} }) as never
  const { container, app } = show(RuneshapePrices)
  emit({ seq: 4, ts: 4, reason: 'rows', client: { w: 1920, h: 1080 }, rows: [{ text: '2x 巧匠石', x: 400, y: 20, w: 160, h: 20 }] })
  await settle()
  expect(badges(container)[0]).toMatch(/^掛單 ?1 ?神聖 ?（1 筆）$/)
  expect(String(findAll(container, byAttr('data-runeshape', 'badge'))[0].attrs.class)).toContain('ask-only')
  app.unmount()
  spy.mockImplementation(prev)
  config.realm = 'intl'
})
