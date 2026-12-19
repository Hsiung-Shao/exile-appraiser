/** 匯率列「通貨 A : 通貨 B」(2026-12-19):設定正規化、選擇 / 對調、換算與方向、選擇清單、設定往返 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { NinjaSnapshot } from '@exile-appraiser/core/ninja'
import { CHAOS_KEY, DIVINE_KEY, EXALTED_KEY, defaultPairOf, defaultRatePairs, marketRateOf, nextRatePair, normRatePairs, pickRate, ratePickRows } from '../src/web/overlay/market-rate'
import { trackRowOf, trackRowsOf } from '../src/web/overlay/price-track'

const e = (c: number, s?: number[], t = 'Currency') => ({ c, n: 9, lc: false, t, s, sc: s?.at(-1) })
const snap = (game: 'poe1' | 'poe2', prices: Record<string, unknown>, divineRate: number, exaltedRate: number | null = null) =>
  ({ schema: 4, game, league: 'L', fetchedAt: 1, divineRate, exaltedRate, prices }) as unknown as NinjaSnapshot
const P1 = snap('poe1', {
  [CHAOS_KEY]: e(1), [DIVINE_KEY]: e(200, [0, 10]), 'currency|Mirror of Kalandra': e(150_000, [0, 21]),
  'currency|Orb of Annulment': e(8, [0, -5]), 'currency|Splinter': e(3, undefined, 'Fragment'), 'card|The Doctor': e(900, undefined, 'DivinationCard')
}, 200)
const at = { game: 'poe1', league: 'L' } as const

describe('匯率列', () => {
  it('設定:沒有 / 壞值 → 回預設一組;壞的那組丟掉、最多三組', () => {
    expect(normRatePairs(undefined)).toEqual(defaultRatePairs())
    const mine = { a: 'currency|Mirror of Kalandra', b: DIVINE_KEY }
    expect(normRatePairs({ poe1: [null, mine, { a: DIVINE_KEY, b: DIVINE_KEY }, { a: 'unique|X|Y', b: CHAOS_KEY }], poe2: [] }))
      .toEqual({ poe1: [mine], poe2: defaultRatePairs().poe2 })
    expect(normRatePairs({ poe1: [mine, mine, mine, mine] }).poe1).toHaveLength(3)
  })

  it('加一組:主要通貨裡還沒顯示的組合(對調算同一組)', () => {
    const one = defaultRatePairs().poe2
    const two = [...one, nextRatePair(one, 'poe2')]
    expect(two[1]).toEqual({ a: DIVINE_KEY, b: CHAOS_KEY })
    expect(nextRatePair(two, 'poe2')).toEqual({ a: CHAOS_KEY, b: EXALTED_KEY })
    expect(nextRatePair([{ a: CHAOS_KEY, b: DIVINE_KEY }], 'poe1')).toEqual({ a: DIVINE_KEY, b: EXALTED_KEY })
  })

  it('選到另一邊正在用的通貨 = 對調', () => {
    const p = defaultPairOf('poe2')
    expect(pickRate(p, 'a', CHAOS_KEY)).toEqual({ a: CHAOS_KEY, b: EXALTED_KEY })
    expect(pickRate(p, 'a', EXALTED_KEY)).toEqual({ a: EXALTED_KEY, b: DIVINE_KEY })
    expect(pickRate(p, 'b', EXALTED_KEY)).toEqual(p)
  })

  it('任兩種通貨換算;左邊較便宜時改寫數量、順序不變', () => {
    const mirror = marketRateOf(P1, at, { a: 'currency|Mirror of Kalandra', b: DIVINE_KEY })!
    expect(mirror).toMatchObject({ left: '1', right: '750', rate: 750, tone: 'up' })
    // 鏡子 +21%、神聖石 +10% → 以神聖石計 +10%
    expect(mirror.change!).toBeCloseTo(10, 9)
    expect(marketRateOf(P1, at, { a: CHAOS_KEY, b: DIVINE_KEY })).toMatchObject({ left: '200', right: '1', tone: 'down' })
    expect(marketRateOf(P1, at, { a: 'currency|Orb of Annulment', b: CHAOS_KEY})).toMatchObject({ left: '1', right: '8', change: -5 })
    expect(marketRateOf(P1, at, { a: 'currency|Splinter', b: CHAOS_KEY })).toMatchObject({ right: '3', points: [], change: null })
  })

  it('其中一種沒有價格 → null', () => {
    expect(marketRateOf(P1, at, { a: 'currency|Nope', b: CHAOS_KEY })).toBeNull()
  })

  it('PoE2 崇高石 : 神聖石與預設方向相反', () => {
    const s = snap('poe2', { [CHAOS_KEY]: e(1), [DIVINE_KEY]: e(10, [0, 5]), [EXALTED_KEY]: e(0.05, [0, -20]) }, 10, 0.05)
    const t = { game: 'poe2', league: 'L' } as const
    expect(marketRateOf(s, t)).toMatchObject({ left: '1', right: '200', change: 25 })
    const back = marketRateOf(s, t, { a: EXALTED_KEY, b: DIVINE_KEY })!
    expect(back).toMatchObject({ left: '200', right: '1' })
    expect(back.change!).toBeCloseTo(-20, 9)
  })

  it('選擇清單:主要通貨在前、依類別;搜尋跨類別、中英都可;命運卡與傳奇不列', () => {
    const zh: Record<string, string> = { 'Orb of Annulment': '無效石', Splinter: '裂片' }
    const look = (_: string, n: string) => zh[n] ? { name: zh[n] } : undefined
    const rows = trackRowsOf(P1, look, 'rate-test')
    const mains = [DIVINE_KEY, EXALTED_KEY, CHAOS_KEY].map(k => trackRowOf(P1.prices, k, look)!)
    const keys = (g: string, q = '') => ratePickRows(rows, mains, g, q).map(r => r.info.name)
    expect(keys('Currency')).toEqual(['Divine Orb', 'Exalted Orb', 'Chaos Orb', 'Mirror of Kalandra', 'Orb of Annulment'])
    expect(keys('Fragment')).toEqual(['Splinter'])
    expect(keys('Currency', '裂片')).toEqual(['Splinter'])
    expect(keys('Currency', 'annul')).toEqual(['Orb of Annulment'])
    expect(keys('Currency', 'doctor')).toEqual([])
  })

  it('選擇面板跟著查價面板 / 物品 / 遊戲收起;名稱跟著資料語言重查', () => {
    const read = (p: string) => fs.readFileSync(path.resolve(__dirname, '../src/web', p), 'utf8')
    expect(read('App.vue')).toContain('watch([panelVisible, itemKey, ratePairs.game], () => { ratePairs.close() })')
    expect(read('overlay/use-rate-pair.ts')).toMatch(/function rowOf[^}]*void tag\.value/)
  })

  it('設定檔四處都接上', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../src/web/Config.ts'), 'utf8')
    for (const s of ['ratePairs: RatePairConfig', 'ratePairs: defaultRatePairs()', 'ratePairs: config.ratePairs', 'normRatePairs(loaded.ratePairs)']) expect(src).toContain(s)
  })
})
