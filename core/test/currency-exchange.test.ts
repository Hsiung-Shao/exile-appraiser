/** 官方通貨交易所每小時成交:2026-12-19 08:00–09:00(UTC+8 07:00 起)真實回應,只留五種通貨互相的市場 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { describe, expect, it } from 'vitest'
import { cxRows, cxUrl, lastClosedHour, parseCxHour, type CxGame } from '../src/exchange'

const ROOT = path.resolve(__dirname, '../..')
const rec = (g: CxGame, realm = '') => JSON.parse(fs.readFileSync(path.join(__dirname, `recordings/currency-exchange/${g}${realm}.json`), 'utf8'))
const ids = (g: CxGame): Record<string, string[]> => JSON.parse(fs.readFileSync(path.join(ROOT, `data/${g}/exchange-ids.json`), 'utf8')).ids
const START = 1797634800_000
const LEAGUE = { poe1: 'Covens', poe2: 'Conquerors of Wraeclast' }

describe('通貨交易所', () => {
  it('只問已結束的整點小時', () => {
    const at = Date.UTC(2026, 11, 19, 0, 53, 26)
    expect(new Date(lastClosedHour(at)).toISOString()).toBe('2026-12-18T23:00:00.000Z')
    expect(lastClosedHour(Date.UTC(2026, 11, 19, 1, 0, 0))).toBe(Date.UTC(2026, 11, 19, 0))
    expect(cxUrl('intl', 'poe2', START)).toBe('https://web.poecdn.com/api/currency-exchange/poe2/1797634800')
    expect(cxUrl('intl', 'poe1', START)).toBe('https://web.poecdn.com/api/currency-exchange/1797634800')
    expect(cxUrl('tw', 'poe2', START)).toBe('https://webtw.poecdn.com/api/currency-exchange/poe2/1797634800')
    expect(cxUrl('tw', 'poe1', START)).toBe('https://webtw.poecdn.com/api/currency-exchange/1797634800')
  })

  it('台服(2026-12-23 21:00 起真實回應):格式與物品 Id 同國際服,聯盟名是台服交易站的繁中名', () => {
    const two = parseCxHour(rec('poe2', '-tw'), START, '瓦爾克拉斯征服者')!
    const div = cxRows(two, ids('poe2')['Divine Orb'])
    expect(div.map(r => [r.unit, Number(r.price.toFixed(1)), r.items])).toEqual([['exalted', 486.5, 309], ['chaos', 22, 980]])
    const one = parseCxHour(rec('poe1', '-tw'), START, '巫影密會')!
    const c = cxRows(one, ids('poe1')['Divine Orb']).find(r => r.unit === 'chaos')!
    expect(c.price).toBeCloseTo(288.75, 2)
    for (const r of [...div, c]) expect(r.low <= r.price && r.price <= r.high).toBe(true)
  })

  it('PoE2:均價 = 成交量相除,落在官方最低 / 最高之間;自己對自己、沒成交的不列', () => {
    const hour = parseCxHour(rec('poe2'), START, LEAGUE.poe2)!
    const div = cxRows(hour, ids('poe2')['Divine Orb'])
    expect(div.map(r => r.unit)).toEqual(['exalted', 'chaos'])
    expect(div[0].price).toBeCloseTo(283.6, 1)
    expect(div[1].price).toBeCloseTo(19.9, 1)
    const greater = cxRows(hour, ids('poe2')['Greater Chaos Orb'])
    const d = greater.find(r => r.unit === 'div')!
    expect(d.items).toBe(11668)
    expect(1 / d.price).toBeCloseTo(11668 / 1743, 6)
    expect([1 / d.high, 1 / d.low].map(x => Number(x.toFixed(3)))).toEqual([6, 7])
    for (const r of [...div, ...greater]) expect(r.low <= r.price && r.price <= r.high).toBe(true)
  })

  it('PoE1 也適用;別的聯盟的成交不會混進來', () => {
    const hour = parseCxHour(rec('poe1'), START, LEAGUE.poe1)!
    expect(cxRows(hour, ids('poe1')['Divine Orb']).some(r => r.unit === 'chaos')).toBe(true)
    expect(parseCxHour(rec('poe1'), START, 'No Such League')!.markets).toEqual([])
    expect(hour.markets.length).toBeLessThan(rec('poe1').markets.length)
  })

  it('比例是 0(沒成交)的市場略過;格式不對回 null', () => {
    const m = { league: 'L', market_pair: ['Metadata/Items/X', 'Metadata/Items/Currency/CurrencyModValues'], volume_traded: { 'Metadata/Items/X': 0 }, lowest_ratio: {}, highest_ratio: {} }
    expect(cxRows(parseCxHour({ markets: [m] }, 0, 'L')!, ['X'])).toEqual([])
    expect(parseCxHour({ error: 'x' }, 0, 'L')).toBeNull()
    expect(parseCxHour(null, 0, 'L')).toBeNull()
  })

  it('交易所清單的物品(英文名)查價資料都認得', () => {
    for (const g of ['poe1', 'poe2'] as const) {
      const refs = new Set(fs.readFileSync(path.join(ROOT, `data/${g}/en/items.ndjson`), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l).refName))
      const miss = Object.keys(ids(g)).filter(n => !refs.has(n))
      expect(miss, g).toEqual([])
    }
  })
})
