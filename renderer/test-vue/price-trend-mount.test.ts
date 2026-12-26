/**
 * 查價面板通貨市價卡的 7 天走勢(2026-12-23):兩代 PriceTrend.vue 真掛載,走勢 / 漲跌 % 要與卡片上的價格同單位,
 * 並與懸浮選單市況 / 物價追蹤同一單位的走勢一致。
 * 價格 = core/test/recordings/ninja 錄製檔(存進 Host 快取;不連網);PoE1 聯盟清單在這裡補一個假回應。
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import * as Poe2 from '@poe2-entry'
import { createNinjaClient, toSnapshot } from '@exile-appraiser/core/ninja'
import type { HttpFetch, HttpResponse } from '@exile-appraiser/core/http'
import Poe1PriceTrend from '../../poe1/src/web/price-check/trends/PriceTrend.vue'
import Poe2PriceTrend from '../../poe2/src/web/price-check/trends/PriceTrend.vue'
import { AppConfig, initConfig } from '../src/web/Config'
import { Host } from '../src/web/background/IPC'
import { useLeagues } from '../src/web/background/Leagues'
import { usePoeninja } from '../src/web/background/Prices'
import { createPoe2PriceSource } from '../src/web/background/poe2-price-source'
import { sparklineGeometry } from '../src/web/background/price-trend'
import { marketRateOf } from '../src/web/overlay/market-rate'
import { trackTrendIn, type TrackCurrency, type TrackTrend } from '../src/web/overlay/price-track'
import { mount, text, findAll, byAttr, type MiniNode } from './mini-dom'

type Game = 'poe1' | 'poe2'
const ROOT = path.resolve(__dirname, '../..')
const LEAGUE = { poe1: 'Allflame', poe2: 'Forbidden Rites' } as const
/** 存快取前拿掉走勢的物品 */
const NO_TREND = 'Vaal Orb'

function i18nPlugin () {
  const load = (lang: string) => JSON.parse(fs.readFileSync(path.join(ROOT, `renderer/src/i18n/${lang}.json`), 'utf8'))
  return createI18n({ legacy: false, locale: 'cmn-Hant', fallbackLocale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: load('en'), 'cmn-Hant': load('cmn-Hant') } })
}
const settle = async (ms = 20) => { for (let i = 0; i < 5; i++) { await nextTick(); await new Promise(r => setTimeout(r, ms)) } }

const origFetch = globalThis.fetch
const saved: Record<string, unknown> = {}

beforeAll(async () => {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    if (/\/api\/leagues\?/.test(url)) return new Response(JSON.stringify([{ id: LEAGUE.poe1, rules: [], event: false }]), { status: 200 })
    return await origFetch(input, init)
  }) as typeof fetch
  await initConfig()
  const config = AppConfig()
  Object.assign(saved, { game: config.game, realm: config.realm, leagueId: config.leagueId })
  const response = (body: string): HttpResponse => ({ ok: true, status: 200, headers: new Headers(), json: async () => JSON.parse(body), text: async () => body })
  for (const game of ['poe1', 'poe2'] as const) {
    const http: HttpFetch = async (url) => response(fs.readFileSync(
      path.join(ROOT, 'core/test/recordings/ninja', game === 'poe2' ? 'poe2' : '', `exchange_${new URL(url).searchParams.get('type')}.json`), 'utf8'))
    const snap = toSnapshot(await createNinjaClient({ http, game, league: LEAGUE[game], sleep: async () => {}, now: () => Date.now() }).fetchAll({ exchange: ['Currency'], item: [] }))
    delete snap.prices[`currency|${NO_TREND}`].s
    delete snap.prices[`currency|${NO_TREND}`].sc
    await Host.ninjaCacheSave(game, LEAGUE[game], JSON.stringify(snap))
  }
  Poe2.setPriceSource(createPoe2PriceSource(() => usePoeninja()))
}, 120_000)

afterAll(() => {
  globalThis.fetch = origFetch
  Poe2.setPriceSource(undefined)
  Object.assign(AppConfig(), saved)
})

async function use (game: Game) {
  const config = AppConfig()
  config.game = game
  config.realm = 'intl'
  await useLeagues().load()
  config.leagueId = LEAGUE[game]
  await settle()
  await usePoeninja().load()
  expect(usePoeninja().snapshot.value).toMatchObject({ game, league: LEAGUE[game] })
}

async function card (game: Game, refName: string) {
  const errors: unknown[] = []
  const item = { info: { namespace: 'ITEM', refName, name: refName, icon: 'x.png' } }
  const comp = (game === 'poe2' ? Poe2PriceTrend : Poe1PriceTrend) as never
  const { container, app } = mount(defineComponent({ setup: () => () => h(comp, { item, filters: {} }) }), [i18nPlugin()], (a) => {
    a.config.errorHandler = (e) => { errors.push(e) }
  })
  await settle(200) // 上游 artificialSlowdown 800 ms
  expect(errors).toEqual([])
  const rate = findAll(container, byAttr('data-hero-rate'))
  expect(rate, `${refName} 市價卡`).toHaveLength(1)
  const change = findAll(container, byAttr('data-price-change'))[0] as MiniNode | undefined
  const out = {
    unitIcon: findAll(change ?? rate[0], n => n.tag === 'img' && !!n.attrs.src && n.attrs.src !== 'x.png').at(change ? 0 : -1)?.attrs.src,
    tone: change?.attrs['data-tone'],
    text: change && text(change),
    line: change && findAll(change, n => n.tag === 'path').map(n => n.attrs.d)
  }
  app.unmount()
  return out
}

/** 卡片畫的方向、數字、折線都等於這條走勢 */
function expectTrend (c: Awaited<ReturnType<typeof card>>, t: TrackTrend) {
  expect(c.tone).toBe(t.tone)
  expect(c.text).toContain(`${Math.abs(t.change!).toFixed(1)}%`)
  expect(c.line).toContain(sparklineGeometry(t.points, t.drawMin, t.drawMax, 48, 32)!.line)
}
const track = (game: Game, name: string, cur: TrackCurrency) => trackTrendIn(game, usePoeninja().snapshot.value!.prices as never, `currency|${name}`, cur)

describe('PoE2 市價卡走勢', () => {
  beforeAll(async () => { await use('poe2') })

  it('神聖石(崇高石計價)= 懸浮選單市況那一列', async () => {
    const c = await card('poe2', 'Divine Orb')
    expect(c.unitIcon).toBe('/images/poe2/exa.png')
    expect(c.text).toContain('▲ 25.3%') // 原始那列是對混沌石 +23.46
    expectTrend(c, marketRateOf(usePoeninja().snapshot.value as never, { game: 'poe2', league: LEAGUE.poe2 })!)
  })
  it('一般通貨:≥ 1 神聖石用神聖石走勢;不到的用崇高石走勢(富豪石原始 −15.43 是對神聖石,對崇高石是漲)', async () => {
    const mirror = await card('poe2', 'Mirror of Kalandra')
    expect(mirror.unitIcon).toBe('/images/poe2/divine.png')
    expect(mirror.text).toContain('▲ 20.8%')
    expectTrend(mirror, track('poe2', 'Mirror of Kalandra', 'div'))
    const regal = await card('poe2', 'Regal Orb')
    expect(regal.unitIcon).toBe('/images/poe2/exa.png')
    expect(regal.text).toContain('▲ 5.9%')
    expectTrend(regal, track('poe2', 'Regal Orb', 'exalted'))
  })
  it('沒有走勢資料:有價格、不畫漲跌', async () => {
    const c = await card('poe2', NO_TREND)
    expect(c.tone).toBeUndefined()
  })
})

describe('PoE1 市價卡走勢', () => {
  beforeAll(async () => { await use('poe1') })

  it('神聖石(混沌石計價)= 懸浮選單市況那一列', async () => {
    const c = await card('poe1', 'Divine Orb')
    expect(c.unitIcon).toBe('/images/chaos.png')
    expect(c.text).toContain('▲ 1.0%')
    expectTrend(c, marketRateOf(usePoeninja().snapshot.value as never, { game: 'poe1', league: LEAGUE.poe1 })!)
  })
  it('一般通貨:混沌石計價用原值;改用神聖石顯示時除以神聖石走勢(原始 −0.72 是對混沌石)', async () => {
    const annul = await card('poe1', 'Orb of Annulment')
    expect(annul.unitIcon).toBe('/images/chaos.png')
    expect(annul.text).toContain('▼ 31.7%')
    expectTrend(annul, track('poe1', 'Orb of Annulment', 'chaos'))
    const mirror = await card('poe1', 'Mirror of Kalandra')
    expect(mirror.unitIcon).toBe('/images/divine.png')
    expect(mirror.text).toContain('▼ 1.7%')
    expectTrend(mirror, track('poe1', 'Mirror of Kalandra', 'div'))
  })
  it('混沌石沒有對自己的價格 → 改用神聖石計價', async () => {
    const c = await card('poe1', 'Chaos Orb')
    expect(c.unitIcon).toBe('/images/divine.png')
    expectTrend(c, track('poe1', 'Chaos Orb', 'div'))
  })
  it('沒有走勢資料:有價格、不畫漲跌', async () => {
    const c = await card('poe1', NO_TREND)
    expect(c.tone).toBeUndefined()
  })
})
