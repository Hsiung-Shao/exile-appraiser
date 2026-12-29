/**
 * 符文塑形徽章真掛載(2026-12-19):掃描結果 → 徽章,兩列面板的標題不畫、價格換算成指定通貨、價格來源;設定頁的通貨清單與來源選項。
 * poe.ninja 用 repo 錄製檔,不連網、不送輸入。
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { beforeAll, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, toRaw } from 'vue'
import { createI18n } from 'vue-i18n'
import { createNinjaClient, toSnapshot } from '@exile-appraiser/core/ninja'
import type { HttpFetch, HttpResponse } from '@exile-appraiser/core/http'
import type { RuneshapeScanEvent } from '@ipc/types'
import { AppConfig, initConfig } from '../src/web/Config'
import { Host } from '../src/web/background/IPC'
import { useLeagues } from '../src/web/background/Leagues'
import { usePoeninja } from '../src/web/background/Prices'
import type { PriceOfHit } from '../src/web/background/price-of'
import { formatAmount } from '../src/web/overlay/runeshape-view'
import { loadedGame } from '../src/web/games/active'
import * as Poe2 from '@poe2-entry'
import { nodeDataSource as poe2DataSource } from '../../poe2/src/assets/data/node-source'
import { resetTradeSessions } from '../../poe2/src/web/price-check/trade/common'
import RuneshapePrices from '../src/web/overlay/RuneshapePrices.vue'
import RuneUnitRow from '../src/web/settings/RuneUnitRow.vue'
import Recognition from '../src/web/settings/tabs/Recognition.vue'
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
/** 交易站「搜尋道具」固定回一筆 1 神聖石的維里西姆強化;其他網址交回原本的假回應 */
const GEM_ROW = '技能等級20: 維里西姆強化'
const gemTrade = (url: string): Response | null => {
  const listing = { indexed: '2026-12-22T00:00:00Z', price: { type: '~b/o', amount: 1, currency: 'divine' }, account: { name: 'x', lastCharacterName: 'x', online: {} } }
  if (url.includes('/api/trade2/search/')) return new Response(JSON.stringify({ id: 'q', total: 1, result: ['a'] }))
  if (url.includes('/api/trade2/fetch/')) return new Response(JSON.stringify({ result: [{ id: 'a', item: {}, listing }] }))
  return null
}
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
  expect(auto[0]).toMatch(/^通 ?2 ?神聖.* N ?2 ?神聖/)
  expect(auto[1]).toMatch(/^通 ?3 ?崇高.* N ?3 ?崇高/)
  AppConfig().runeshapePriceUnit = 'currency|Chaos Orb'
  await settle()
  for (const b of badges(container)) expect(b).toMatch(/^通 ?[\d.]+ ?混沌.* N ?[\d.]+ ?混沌/)
  AppConfig().runeshapePriceUnit = 'currency|Regal Orb'
  await settle()
  for (const b of badges(container)) expect(b).toMatch(/^通 ?[\d.]+ ?富豪石.* N ?[\d.]+ ?富豪石/)
  AppConfig().runeshapePriceUnit = 'auto'
  await settle()
  expect(badges(container)).toEqual(auto)
  app.unmount()
})

it('預設同時列兩個來源:每列「簡稱 價格」、同一種單位;只有一邊有價就一列;英文簡稱 CX / N', async () => {
  let emit: (e: RuneshapeScanEvent) => void = () => {}
  Host.onRuneshapeScanResult = ((cb: typeof emit) => { emit = cb; return () => {} }) as never
  const { container, app } = show(RuneshapePrices)
  const rows = ['1x 高階混沌石', '1x 富豪石', '1x 烏特雷的恩惠'].map((t, i) => ({ text: t, x: 400, y: 20 + i * 56, w: 160, h: 20 }))
  emit({ seq: 30, ts: 30, reason: 'rows', client: { w: 1920, h: 1080 }, rows })
  await settle()
  const b = badges(container)
  expect(b[0]).toMatch(/^通 ?[\d.]+ ?(\S+) N ?[\d.]+ ?\1$/)
  expect(b[1]).toMatch(/^N ?[\d.]+ ?崇高$/)
  expect(b[2]).toBe('不可交易')
  const [first, second] = findAll(container, byAttr('data-runeshape', 'badge'))
  expect(String(first.attrs.class)).toContain('dual')
  expect(String(second.attrs.class)).not.toContain('dual')
  expect(findAll(container, byAttr('data-runeshape', 'note'))).toHaveLength(1)
  app.unmount()
  const en = JSON.parse(fs.readFileSync(path.join(ROOT, 'renderer/src/i18n/en.json'), 'utf8')).ppz.runeshape
  expect([en.tag_exchange, en.tag_ninja]).toEqual(['CX', 'N'])
})

it('只看通貨交易所:上一小時的成交均價,寫出時段與非即時;沒有成交 → poe.ninja 並標 N;任務符文「不可交易」', async () => {
  AppConfig().runeshapePriceShow = 'exchange'
  let emit: (e: RuneshapeScanEvent) => void = () => {}
  Host.onRuneshapeScanResult = ((cb: typeof emit) => { emit = cb; return () => {} }) as never
  const { container, app } = show(RuneshapePrices)
  const rows = ['2x 高階混沌石', '1x 富豪石', '1x 烏特雷的恩惠', '10x 神聖石'].map((t, i) => ({ text: t, x: 400, y: 20 + i * 56, w: 160, h: 20 }))
  emit({ seq: 2, ts: 2, reason: 'rows', client: { w: 1920, h: 1080 }, rows })
  await settle()
  const b = badges(container)
  expect(b[0]).toMatch(/^通/)
  // 高階混沌石:61818 / 21580 混沌 × 14.25 崇高 ≈ 41,兩個 ≈ 82
  expect(b[0]).toMatch(/^通 ?82 ?崇高/)
  expect(b[1]).toMatch(/^N ?[\d.]+ ?崇高/)
  expect(b[2]).toBe('不可交易')
  expect(b[3]).toMatch(/^通 ?10 ?神聖/)
  expect(text(findAll(container, byAttr('data-runeshape', 'note'))[0])).toMatch(/通貨交易所 \d\d:\d\d–\d\d:\d\d 成交均價 · 非即時/)
  emit({ seq: 3, ts: 3, reason: 'rows', client: { w: 1920, h: 1080 }, rows })
  await settle()
  AppConfig().runeshapePriceShow = 'both'
  expect(asked).toHaveLength(1)
  app.unmount()
})

it('價格來源改 poe.ninja:有價的立刻換成 ninja 價並標 N;ninja 沒有的用交易所並標「通」+ 時段;切回恢復', async () => {
  let emit: (e: RuneshapeScanEvent) => void = () => {}
  Host.onRuneshapeScanResult = ((cb: typeof emit) => { emit = cb; return () => {} }) as never
  const { container, app } = show(RuneshapePrices)
  const notes = () => findAll(container, byAttr('data-runeshape', 'note'))
  const scan = (seq: number, names: string[]) => emit({ seq, ts: seq, reason: 'rows', client: { w: 1920, h: 1080 }, rows: names.map((t, i) => ({ text: t, x: 400, y: 20 + i * 56, w: 160, h: 20 })) })
  const prices = toRaw(usePoeninja().snapshot.value!).prices as Record<string, unknown>
  const kept = prices['currency|Greater Chaos Orb']
  try {
    scan(10, ['2x 高階混沌石', '1x 富豪石', '10x 神聖石'])
    await settle()
    const before = badges(container)
    AppConfig().runeshapePriceShow = 'ninja'
    await settle()
    const b = badges(container)
    const ex = usePoeninja().priceOf('Greater Chaos Orb') as PriceOfHit
    expect(b[0]).toMatch(new RegExp(`^N ?${formatAmount(ex.exalted! * 2)} ?崇高`))
    expect(b[0]).not.toBe(before[0])
    expect(b[2]).toMatch(/^N ?10 ?神聖/)
    expect(b.join()).not.toMatch(/通/)
    expect(notes()).toHaveLength(0)

    // poe.ninja 價格表拿掉高階混沌石 → 只有那一枚改用交易所
    delete prices['currency|Greater Chaos Orb']
    scan(11, ['1x 富豪石', '2x 高階混沌石'])
    await settle()
    const c = badges(container)
    expect(c[0]).toMatch(/^N/)
    // 交易所 61818 / 21580 混沌,照 poe.ninja 的匯率換成崇高石
    expect(c[1]).toMatch(new RegExp(`^通 ?${formatAmount(2 * 61818 / 21580 / usePoeninja().exaltedRate.value!)} ?崇高`))
    expect(text(notes()[0])).toMatch(/成交均價 · 非即時/)
    prices['currency|Greater Chaos Orb'] = kept

    AppConfig().runeshapePriceShow = 'both'
    scan(12, ['2x 高階混沌石', '1x 富豪石', '10x 神聖石'])
    await settle()
    expect(badges(container)).toEqual(before)
  } finally {
    app.unmount()
    prices['currency|Greater Chaos Orb'] = kept
    AppConfig().runeshapePriceShow = 'both'
  }
})

it('價格來源 poe.ninja:指定計價通貨與市集價都用 poe.ninja 的匯率;價格表讀不到時先用交易所,失敗後寶石才查市集、通貨顯示無價格', async () => {
  const ninja = usePoeninja()
  const urls: string[] = []
  const prev = vi.mocked(Host.proxy).getMockImplementation()!
  const spy = vi.spyOn(Host, 'proxy').mockImplementation(async (url, init) => {
    urls.push(url)
    const gem = gemTrade(url)
    if (gem) return gem
    if (url.includes('poe.ninja')) return await new Promise<Response>(() => {}) // 連線掛住
    return await prev(url, init)
  })
  const config = AppConfig()
  config.runeshapePriceShow = 'ninja'
  config.runeshapePriceUnit = 'currency|Chaos Orb'
  let emit: (e: RuneshapeScanEvent) => void = () => {}
  Host.onRuneshapeScanResult = ((cb: typeof emit) => { emit = cb; return () => {} }) as never
  const { container, app } = show(RuneshapePrices)
  const scan = (seq: number, names: string[]) => emit({ seq, ts: seq, reason: 'rows', client: { w: 1920, h: 1080 }, rows: names.map((t, i) => ({ text: t, x: 400, y: 20 + i * 56, w: 160, h: 20 })) })
  const refs = [ninja.snapshot, ninja.exaltedRate, ninja.xchgRate, ninja.lastError].map(r => toRaw(r) as { value: unknown })
  const saved = refs.map(r => r.value)
  try {
    scan(20, ['10x 神聖石', GEM_ROW])
    await settle()
    const div = ninja.xchgRate.value!
    const b = badges(container)
    expect(b[0]).toMatch(new RegExp(`^N ?${formatAmount(10 * div)} ?混沌`))
    expect(b[1]).toMatch(new RegExp(`^市 ?${formatAmount(div)} ?混沌`))

    // 沒有快照(第一次用 / 剛換聯盟)且 poe.ninja 沒回應
    config.runeshapePriceUnit = 'auto'
    for (const r of refs) r.value = undefined
    refs[3].value = null
    scan(21, ['2x 高階混沌石', '1x 富豪石', GEM_ROW])
    await settle()
    expect(badges(container)[0]).toMatch(/^通 ?82 ?崇高/)
    expect(badges(container)[1]).toBe('…')
    refs[3].value = 'timeout'
    await settle()
    expect(badges(container)[1]).toBe('無價格')
    expect(badges(container)[2]).toMatch(/^市/)
    expect(urls.filter(u => u.includes('/api/trade2/exchange/'))).toEqual([])
  } finally {
    // 斷言失敗也要收乾淨:掛住的假連線與沒卸載的元件會讓整個測試檔跑不完
    app.unmount()
    spy.mockImplementation(prev)
    refs.forEach((r, i) => { r.value = saved[i] })
    config.runeshapePriceShow = 'both'
    config.runeshapePriceUnit = 'auto'
    resetTradeSessions()
  }
})

it('設定頁「價格來源」:點了就寫進設定;台服沒有 poe.ninja → 不顯示', async () => {
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' })) // 徽章外觀卡片讀主題色
  const config = AppConfig()
  config.overlayMode = true
  const { container, app } = show(Recognition)
  await settle()
  const seg = () => findAll(container, byAttr('data-setting', 'runeshape-price-source'))
  const btn = (v: string) => findAll(seg()[0], byAttr('data-value', v))[0]
  expect(findAll(seg()[0], (n: MiniNode) => n.tag === 'button').map(text)).toEqual(['同時顯示', '通貨交易所', 'poe.ninja'])
  expect(String(btn('both').attrs.class)).toContain('on')
  ;(btn('ninja').attrs.onClick as () => void)()
  await settle()
  expect(config.runeshapePriceShow).toBe('ninja')
  expect(String(btn('ninja').attrs.class)).toContain('on')
  config.realm = 'tw'
  await settle()
  expect(seg()).toHaveLength(0)
  config.realm = 'intl'
  config.runeshapePriceShow = 'both'
  app.unmount()
})

it('客戶端繁中、遊戲英文:辨識語言還是繁中時對不上;改成 English 後同一個面板兩列都有價格', async () => {
  let emit: (e: RuneshapeScanEvent) => void = () => {}
  Host.onRuneshapeScanResult = ((cb: typeof emit) => { emit = cb; return () => {} }) as never
  const config = AppConfig()
  const { container, app } = show(RuneshapePrices)
  const kinds = () => findAll(container, byAttr('data-runeshape', 'badge')).map(b => [b.attrs['data-kind'], b.attrs['data-ref']])
  const scan = (seq: number) => emit({ seq, ts: seq, reason: 'rows', client: { w: 1920, h: 1080 }, rows: ["lx Craiceann's Rune of Recovery", "lx Craiceann's Rune of Warding"].map((t, i) => ({ text: t, x: 268, y: 163 + i * 48, w: 270, h: 21 })) })
  try {
    scan(30)
    await settle()
    expect(kinds().filter(k => k[0] === 'price')).toEqual([])
    config.ocrLang = 'en'
    // 英文物品名稱另外讀檔
    await vi.waitFor(() => { if (!Poe2.matchRunesRowsFor([], 'en')) throw new Error('英文名稱還沒讀好') }, 20_000)
    scan(31)
    await settle()
    expect(kinds()).toEqual([['price', "Craiceann's Rune of Recovery"], ['price', "Craiceann's Rune of Warding"]])
  } finally {
    config.ocrLang = 'follow'
    app.unmount()
  }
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

/** 台服:`rec` = 台服交易所的錄製檔(不給 = 那 1 小時沒有這個聯盟的成交);交易站只有維里西姆強化一筆 1 神聖 */
async function onTaiwan (rec: string | null, run: (urls: string[]) => Promise<void>) {
  const config = AppConfig()
  config.realm = 'tw'
  await useLeagues().load()
  const body = rec ? rec.replaceAll('瓦爾克拉斯征服者', config.leagueId!) : '{"markets":[]}'
  const prev = vi.mocked(Host.proxy).getMockImplementation()! // 不可 bind:Host.proxy 已是假函式,會呼叫到自己
  const urls: string[] = []
  const spy = vi.spyOn(Host, 'proxy').mockImplementation(async (url, init) => {
    urls.push(url)
    if (url.includes('/currency-exchange/')) return new Response(body)
    return gemTrade(url) ?? await prev(url, init)
  })
  try { await run(urls) } finally {
    spy.mockImplementation(prev)
    resetTradeSessions()
    config.realm = 'intl'
    await useLeagues().load()
  }
}

it('台服:有成交的用台服交易所均價(寫時段與非即時),可指定計價通貨;那 1 小時沒成交的顯示無價格、不查以物易物,寶石查即刻購買', async () => {
  const rec = fs.readFileSync(path.join(ROOT, 'core/test/recordings/currency-exchange/poe2-tw.json'), 'utf8')
  await onTaiwan(rec, async (urls) => {
    let emit: (e: RuneshapeScanEvent) => void = () => {}
    Host.onRuneshapeScanResult = ((cb: typeof emit) => { emit = cb; return () => {} }) as never
    const { container, app } = show(RuneshapePrices)
    const rows = ['2x 高階混沌石', '1x 神聖石', '2x 巧匠石', GEM_ROW].map((t, i) => ({ text: t, x: 400, y: 20 + i * 56, w: 160, h: 20 }))
    emit({ seq: 5, ts: 5, reason: 'rows', client: { w: 1920, h: 1080 }, rows })
    await settle()
    const b = badges(container)
    // 高階混沌石:總值最大的是對神聖石 82 / 644 ≈ 0.127 神聖 ≈ 62 崇高,兩個 ≈ 124
    expect(b[0]).toMatch(/^通 ?124 ?崇高/)
    expect(b[1]).toMatch(/^通 ?1 ?神聖/)
    expect(b[2]).toBe('無價格')
    expect(b[3]).toMatch(/^市 ?1 ?神聖 ?少 ?· L20$/)
    expect(text(findAll(container, byAttr('data-runeshape', 'note'))[0])).toMatch(/成交均價 · 非即時/)
    expect(urls.filter(u => u.includes('/currency-exchange/')).map(u => new URL(u).host)).toEqual(['webtw.poecdn.com'])
    expect(urls.filter(u => u.includes('/api/trade2/')).map(u => u.split('/api/trade2/')[1].split('/')[0])).toEqual(['search', 'fetch'])
    AppConfig().runeshapePriceUnit = 'currency|Chaos Orb'
    await settle()
    expect(badges(container)[1]).toMatch(/^通 ?22 ?混沌/)
    AppConfig().runeshapePriceUnit = 'auto'
    await settle()
    // 台服沒有 poe.ninja:國際服留下的設定不影響
    const tw = badges(container)
    AppConfig().runeshapePriceShow = 'ninja'
    await settle()
    expect(badges(container)).toEqual(tw)
    AppConfig().runeshapePriceShow = 'both'
    app.unmount()
    const set = show(RuneUnitRow)
    await settle()
    expect(findAll(set.container, (n: MiniNode) => n.tag === 'select')[0].attrs.disabled).toBeFalsy()
    set.app.unmount()
  })
})

it('台服交易所那 1 小時沒有資料:通貨顯示無價格,寶石照原幣顯示', async () => {
  // 隔 5 小時:上一個測試存著的那一小時不再使用
  const later = Date.now() + 5 * 3600_000
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => later)
  await onTaiwan(null, async (urls) => {
    let emit: (e: RuneshapeScanEvent) => void = () => {}
    Host.onRuneshapeScanResult = ((cb: typeof emit) => { emit = cb; return () => {} }) as never
    const { container, app } = show(RuneshapePrices)
    emit({ seq: 4, ts: 4, reason: 'rows', client: { w: 1920, h: 1080 }, rows: ['2x 巧匠石', GEM_ROW].map((t, i) => ({ text: t, x: 400, y: 20 + i * 56, w: 160, h: 20 })) })
    await settle()
    const b = badges(container)
    expect(b[0]).toBe('無價格')
    expect(b[1]).toMatch(/^市 ?1 ?神聖 ?少 ?· L20$/)
    expect(urls.filter(u => u.includes('/api/trade2/exchange/'))).toEqual([])
    app.unmount()
  })
  clock.mockRestore()
})
