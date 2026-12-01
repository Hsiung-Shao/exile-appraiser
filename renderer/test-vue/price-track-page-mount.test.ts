/**
 * 設定 › 物價追蹤真掛載(2026-12-02):聯盟跟全域設定、開關 / 單位寫設定、全部依價格排、虛擬捲動只畫一部分、
 * 釘選 / 已釘選分頁、搜尋與分類、掛載不上網。資料讀 repo 的 poe.ninja 錄製檔,不連網、不送輸入。
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import { createNinjaClient, toSnapshot } from '@exile-appraiser/core/ninja'
import type { HttpFetch, HttpResponse } from '@exile-appraiser/core/http'
import { AppConfig, initConfig } from '../src/web/Config'
import { Host } from '../src/web/background/IPC'
import { useLeagues } from '../src/web/background/Leagues'
import { usePoeninja } from '../src/web/background/Prices'
import { settingsTab } from '../src/web/settings/tabState'
import { trackPageGroup, trackPageView } from '../src/web/settings/tabs/price-track-page-state'
import PriceTrackTab from '../src/web/settings/tabs/PriceTrack.vue'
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
const settle = async (ms = 30) => { for (let i = 0; i < 5; i++) { await nextTick(); await new Promise(r => setTimeout(r, ms)) } }
const all = (c: MiniNode, name: string, value?: string) => findAll(c, byAttr(name, value as string))
const one = (c: MiniNode, name: string, value?: string) => all(c, name, value)[0]
function call (n: MiniNode | undefined, ev: string, arg: unknown = { preventDefault () {}, stopPropagation () {} }) {
  expect(n).toBeTruthy()
  const fn = n!.attrs[ev] as ((e: unknown) => void) | undefined
  expect(typeof fn, ev).toBe('function')
  fn!(arg)
}
const click = (n: MiniNode | undefined) => { call(n, 'onClick') }
const rows = (c: MiniNode) => findAll(c, (n: MiniNode) => n.attrs['data-track-row'] !== undefined)
const keysOf = (c: MiniNode) => rows(c).map(n => n.attrs['data-key'] as string)
const ninjaRequests = () => ((globalThis as Record<string, unknown>).__requests as Array<{ url: string }> | undefined ?? []).filter(r => r.url.includes('poe.ninja'))

function render () {
  const errors: unknown[] = []
  const Root = defineComponent({ setup: () => () => h(PriceTrackTab) })
  const { container, app } = mount(Root, [i18nPlugin()], (a) => { a.config.errorHandler = (err) => { errors.push(err) } })
  return { container, app, errors }
}

beforeAll(async () => {
  await initConfig()
  const response = (body: string): HttpResponse => ({ ok: true, status: 200, headers: new Headers(), json: async () => JSON.parse(body), text: async () => body })
  const http: HttpFetch = async (url) => {
    const file = path.join(ROOT, 'core/test/recordings/ninja/poe2', 'exchange_' + new URL(url).searchParams.get('type') + '.json')
    return fs.existsSync(file) ? response(fs.readFileSync(file, 'utf8')) : { ...response('x'), ok: false, status: 404 }
  }
  const snap = toSnapshot(await createNinjaClient({ http, game: 'poe2', league: TEST_LEAGUE, sleep: async () => {}, now: () => 1 }).fetchAll({ exchange: ['Currency'], item: [] }))
  await Host.ninjaCacheSave('poe2', TEST_LEAGUE, JSON.stringify(snap))
}, 120_000)

describe('設定 › 物價追蹤', () => {
  let saved = ''
  beforeEach(async () => {
    const config = AppConfig()
    saved = JSON.stringify(config.priceTrack)
    config.game = 'poe2'
    config.realm = 'intl'
    await useLeagues().load()
    await settle()
    config.priceTrack.poe2.splice(0)
    trackPageView.value = 'all'
    trackPageGroup.value = 'all'
  })
  afterEach(() => { AppConfig().priceTrack = JSON.parse(saved) })

  it('聯盟顯示全域設定、連結跳到遊戲與視窗;開關與單位直接寫設定;掛載不上網', async () => {
    const config = AppConfig()
    const before = ninjaRequests().length
    const { container, errors, app } = render()
    await usePoeninja().load()
    await settle(60)
    expect(text(one(container, 'data-setting', 'track-league'))).toBe(config.leagueId)
    click(one(container, 'data-action', 'track-goto-game'))
    expect(settingsTab.value).toBe('game')
    const sw = one(container, 'data-setting', 'track-enabled')
    const was = config.priceTrack.enabled
    call(sw, 'onChange', { target: { checked: !was } })
    await settle()
    expect(config.priceTrack.enabled).toBe(!was)
    const units = all(one(container, 'data-setting', 'track-unit'), 'data-value').map(n => n.attrs['data-value'])
    expect(units).toEqual(['auto', 'exalted', 'chaos', 'div'])
    click(all(one(container, 'data-setting', 'track-unit'), 'data-value', 'div')[0])
    expect(config.priceTrack.unit).toBe('div')
    expect(ninjaRequests().length).toBe(before)
    expect(errors).toEqual([])
    app.unmount()
  })

  it('全部依價格排、只畫看得到的列;釘選 → 已釘選分頁;搜尋與分類篩選', async () => {
    const config = AppConfig()
    const { container, errors, app } = render()
    await usePoeninja().load()
    await settle(60)
    const snap = usePoeninja().snapshot.value!
    const total = Number(one(container, 'data-setting', 'track-rows').attrs['data-count'])
    expect(total).toBe(Object.values(snap.prices).filter(e => e.c > 0).length)
    const keys = keysOf(container)
    expect(keys.length).toBeGreaterThan(3)
    expect(keys.length).toBeLessThan(total)
    const chaos = keys.map(k => snap.prices[k].c)
    expect([...chaos].sort((a, b) => b - a)).toEqual(chaos)
    click(findAll(rows(container)[1], byAttr('data-action', 'track-pin'))[0])
    await settle()
    expect(config.priceTrack.poe2).toEqual([{ key: keys[1] }])
    click(one(container, 'data-track-view', 'pinned'))
    await settle()
    expect(keysOf(container)).toEqual([keys[1]])
    click(one(container, 'data-track-view', 'all'))
    call(one(container, 'data-setting', 'track-search'), 'onInput', { target: { value: 'divine' } })
    await settle()
    expect(keysOf(container)).toContain('currency|Divine Orb')
    call(one(container, 'data-setting', 'track-search'), 'onInput', { target: { value: 'zzz不存在' } })
    await settle()
    expect(keysOf(container)).toEqual([])
    expect(text(one(container, 'data-setting', 'track-empty'))).toContain('zzz不存在')
    call(one(container, 'data-setting', 'track-search'), 'onInput', { target: { value: '' } })
    call(one(container, 'data-setting', 'track-group'), 'onChange', { target: { value: 'Currency' } })
    await settle()
    expect(keysOf(container).every(k => snap.prices[k].t === 'Currency')).toBe(true)
    expect(errors).toEqual([])
    app.unmount()
  })
})
