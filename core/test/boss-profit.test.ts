/**
 * 王戰收益(移植 PobTools `--boss-profit-selftest`,編號對照 T1–T15):計算、讀檔驗證、覆寫存檔,
 * 以及出貨資料檔 `data/poe1/boss/` 的性質(T13)。價格只用本機假表,不連網。
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  bossRowName, bossVariantId, bossVariantLabel, computeBossVariant, emptyBossOverrides, loadBossDb, parseBossOverrides,
  resetBossVariantOverrides, serializeBossOverrides, sortBossRows, type Boss, type BossMarketPrice, type BossOverrides
} from '../src/boss/profit'
import { bossBaseNames, bossItemDisplayName, buildBossZhNames } from '../src/boss/names'

const DATA = path.resolve(__dirname, '../../data/poe1')

function lookupOf (m: Record<string, BossMarketPrice>) {
  return (k: string) => m[k] ?? null
}

function boss (tickets: Array<[string, number]>, drops: Array<[string, number]>, name = 'Regular'): Boss {
  return {
    key: 'B', en: 'B', zh: '',
    variants: [{
      name, uber: false,
      tickets: tickets.map(([k, qty]) => ({ priceKey: k, en: k, qty })),
      drops: drops.map(([k, ratePct]) => ({ priceKey: k, en: k, ratePct, rateText: '', note: '' }))
    }]
  }
}
const ok = (chaos: number): BossMarketPrice => ({ chaos, lowConfidence: false })
const low = (chaos: number): BossMarketPrice => ({ chaos, lowConfidence: true })
const ov = (p: Partial<BossOverrides> = {}): BossOverrides => ({ ...emptyBossOverrides(), ...p })

describe('計算', () => {
  const drops: Array<[string, number]> = [['A', 15], ['C', 8]]
  const prices = { A: ok(2000), C: ok(500), T1: ok(100), T2: ok(70) }

  it('T1 期望收益 = Σ 掉率 × 單價', () => {
    const b = boss([], drops)
    const r = computeBossVariant(b, b.variants[0], lookupOf(prices), ov())
    expect(r.revenue).toBeCloseTo(340)
    expect(r.drops.map(l => l.value)).toEqual([300, 40])
    expect(r.drops.every(l => l.src === 'market')).toBe(true)
    expect(r.unpricedDrops).toBe(0)
  })
  it('T2 門票成本、利潤、ROI', () => {
    const b = boss([['T1', 1], ['T2', 1]], drops)
    const r = computeBossVariant(b, b.variants[0], lookupOf(prices), ov())
    expect(r.ticketCost).toBeCloseTo(170)
    expect(r.profit).toBeCloseTo(170)
    expect(r.hasTicket && r.hasRoi).toBe(true)
    expect(r.roiPct).toBeCloseTo(100)
  })
  it('T3 無門票:profit = revenue、不算 ROI', () => {
    const b = boss([], drops)
    const r = computeBossVariant(b, b.variants[0], lookupOf(prices), ov())
    expect(r.hasTicket || r.ticketIncomplete || r.hasRoi).toBe(false)
    expect(r.profit).toBeCloseTo(r.revenue)
  })
  it('T4/T5 低信心與查無報價不計入、算缺價', () => {
    const b = boss([], [['A', 10], ['B2', 50]])
    const r = computeBossVariant(b, b.variants[0], lookupOf({ A: low(9999), B2: ok(100) }), ov())
    expect(r.revenue).toBeCloseTo(50)
    expect(r.unpricedDrops).toBe(1)
    expect(r.drops[0]).toMatchObject({ src: 'none', unit: 0, value: 0 })
    const r2 = computeBossVariant(b, b.variants[0], lookupOf({ B2: ok(100) }), ov())
    expect(r2.unpricedDrops).toBe(1)
  })
  it('T6/T7 手動價優先、可補無報價、蓋過低信心', () => {
    const b = boss([], [['A', 10]])
    expect(computeBossVariant(b, b.variants[0], lookupOf({ A: ok(500) }), ov({ price: { A: 800 } })).revenue).toBeCloseTo(80)
    const r = computeBossVariant(b, b.variants[0], lookupOf({}), ov({ price: { A: 300 } }))
    expect(r.revenue).toBeCloseTo(30)
    expect(r.unpricedDrops).toBe(0)
    expect(r.drops[0].src).toBe('manual')
    expect(computeBossVariant(b, b.variants[0], lookupOf({ A: low(5) }), ov({ price: { A: 300 } })).drops[0].unit).toBe(300)
  })
  it('T8 掉率覆寫只動那一項', () => {
    const b = boss([], [['A', 8], ['C', 5]])
    const p = { A: ok(1000), C: ok(1000) }
    const r0 = computeBossVariant(b, b.variants[0], lookupOf(p), ov())
    expect(r0.drops[0].rateManual).toBe(false)
    expect(r0.drops[0].value).toBeCloseTo(80)
    const r = computeBossVariant(b, b.variants[0], lookupOf(p), ov({ rate: { 'B|Regular|A': 10 } }))
    expect(r.drops[0]).toMatchObject({ ratePct: 10, rateManual: true })
    expect(r.drops[1]).toMatchObject({ ratePct: 5, rateManual: false })
    expect(r.revenue).toBeCloseTo(150)
  })
  it('T9 門票缺價:不完整、不算 ROI、手填後恢復', () => {
    const b = boss([['T1', 1], ['TX', 1]], drops)
    const r = computeBossVariant(b, b.variants[0], lookupOf(prices), ov())
    expect(r.ticketIncomplete && !r.hasRoi).toBe(true)
    expect(r.ticketCost).toBeCloseTo(100)
    expect(r.profit).toBeCloseTo(240)
    expect(computeBossVariant(b, b.variants[0], lookupOf({ ...prices, TX: low(5) }), ov()).ticketIncomplete).toBe(true)
    const r3 = computeBossVariant(b, b.variants[0], lookupOf(prices), ov({ price: { TX: 70 } }))
    expect(!r3.ticketIncomplete && r3.hasRoi).toBe(true)
  })
  it('T10 每小時:未填 / 0 秒不算', () => {
    const b = boss([['T1', 1], ['T2', 1]], drops)
    const r = computeBossVariant(b, b.variants[0], lookupOf(prices), ov({ killSeconds: { 'B|Regular': 120 } }))
    expect(r.hasPerHour).toBe(true)
    expect(r.profitPerHour).toBeCloseTo(5100)
    expect(computeBossVariant(b, b.variants[0], lookupOf(prices), ov()).hasPerHour).toBe(false)
    expect(computeBossVariant(b, b.variants[0], lookupOf(prices), ov({ killSeconds: { 'B|Regular': 0 } })).hasPerHour).toBe(false)
  })
  it('T11 門票數量', () => {
    const b = boss([['T', 4]], [['A', 10]])
    const r = computeBossVariant(b, b.variants[0], lookupOf({ T: ok(25), A: ok(1000) }), ov())
    expect(r.ticketCost).toBeCloseTo(100)
    expect(r.tickets[0]).toMatchObject({ qty: 4, unit: 25, value: 100 })
    expect(r.hasRoi && r.roiPct === 0).toBe(true)
  })
  it('T15 掉率未知:不計入、不算缺價;手填後計入', () => {
    const b = boss([], [['A', 10], ['U', 0]])
    const r = computeBossVariant(b, b.variants[0], lookupOf({ A: ok(1000) }), ov())
    expect(r.revenue).toBeCloseTo(100)
    expect(r.unpricedDrops).toBe(0)
    const r2 = computeBossVariant(b, b.variants[0], lookupOf({ A: ok(1000), U: ok(1000) }), ov({ rate: { 'B|Regular|U': 10 } }))
    expect(r2.revenue).toBeCloseTo(200)
    const r3 = computeBossVariant(b, b.variants[0], lookupOf({ A: ok(1000) }), ov({ rate: { 'B|Regular|U': 10 } }))
    expect(r3.unpricedDrops).toBe(1)
  })
})

describe('T12 讀檔驗證', () => {
  const one = (variants: string, key = '"B"') => `{"schema":1,"source":"s","bosses":[{"key":${key},"en":"B","zh":"","variants":${variants}}]}`
  const v = (dropsJson: string) => `[{"name":"Regular","uber":false,"tickets":[],"drops":${dropsJson}}]`
  const fails = (t: string) => !loadBossDb(t).ok
  it('壞資料一律失敗', () => {
    expect(fails('{"source":"s","bosses":[')).toBe(true)
    expect(fails('')).toBe(true)
    expect(fails(one(v('[]'), 'null'))).toBe(true)
    expect(fails(one(v('[{"priceKey":null,"en":"x","ratePct":1}]')))).toBe(true)
    expect(fails(one(v('[{"priceKey":"k","en":"x","ratePct":100.5}]')))).toBe(true)
    expect(fails(one(v('[{"priceKey":"k","en":"x","ratePct":-1}]')))).toBe(true)
    expect(fails(one(v('[{"priceKey":"k","en":"x","ratePct":"5"}]')))).toBe(true)
    expect(fails('{"source":"s","bosses":[{"key":"B","en":"B"}]}')).toBe(true)
    expect(fails(one('[{"name":"R","tickets":[{"priceKey":"k","en":"t","qty":0}],"drops":[]}]'))).toBe(true)
    expect(fails('{"source":"s","bosses":[{"key":"B","en":"B","variants":[]},{"key":"B","en":"B","variants":[]}]}')).toBe(true)
  })
  it('掉率 0(未知)、邊界 100 / 0.5、rateText / note', () => {
    const r = loadBossDb(one(v('[{"priceKey":"k","en":"x","ratePct":0},{"priceKey":"k","en":"y","ratePct":100,"rateText":"~5","note":"G"},{"priceKey":"k","en":"z","ratePct":0.5}]')))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.db.bosses[0].variants[0].drops.map(d => [d.ratePct, d.rateText, d.note])).toEqual([[0, '', ''], [100, '~5', 'G'], [0.5, '', '']])
  })
})

describe('T14 覆寫存檔', () => {
  it('往返、壞檔、逐筆丟壞值、排序範圍', () => {
    const o = ov({ price: { a: 1.5 }, rate: { 'B|R|x': 3 }, killSeconds: { 'B|R': 90 }, sort: [-2, 3] })
    expect(parseBossOverrides(serializeBossOverrides(o))).toEqual(o)
    expect(parseBossOverrides(serializeBossOverrides(emptyBossOverrides()))).toEqual(emptyBossOverrides())
    expect(parseBossOverrides('{')).toBeNull()
    expect(parseBossOverrides('')).toBeNull()
    expect(parseBossOverrides('{"price":{"a":null,"b":2}}')!.price).toEqual({ b: 2 })
    expect(parseBossOverrides('{"sort":[0,8,-8,1.5,"2",-7,7]}')!.sort).toEqual([-7, 7])
  })
  it('重置此王:只清這個變體;名稱前綴相同的鄰居不受影響;不動排序', () => {
    const b: Boss = {
      key: 'Boss', en: 'Boss', zh: '',
      variants: [
        { name: 'Regular', uber: false, tickets: [{ priceKey: 'T', en: 'T', qty: 1 }], drops: [{ priceKey: 'D', en: 'D', ratePct: 1, rateText: '', note: '' }] },
        { name: 'Regular2', uber: true, tickets: [], drops: [{ priceKey: 'E', en: 'D', ratePct: 1, rateText: '', note: '' }] }
      ]
    }
    expect(bossVariantId(b, b.variants[0])).toBe('Boss|Regular')
    const o = ov({ price: { T: 1, D: 2, E: 3, Z: 4 }, rate: { 'Boss|Regular|D': 1, 'Boss|Regular2|D': 2 }, killSeconds: { 'Boss|Regular': 60, 'Boss|Regular2': 30 }, sort: [3] })
    resetBossVariantOverrides(o, b, b.variants[0])
    expect(o).toEqual(ov({ price: { E: 3, Z: 4 }, rate: { 'Boss|Regular2|D': 2 }, killSeconds: { 'Boss|Regular2': 30 }, sort: [3] }))
  })
})

describe('排序與顯示名', () => {
  it('多欄排序:沒有值的排最後;第二欄破平手', () => {
    const b = boss([], [['A', 10]])
    const mk = (price: number | null, ticket: boolean) => {
      const bb = ticket ? boss([['T', 1]], [['A', 10]]) : b
      return computeBossVariant(bb, bb.variants[0], lookupOf(price === null ? {} : { A: ok(price), T: ok(1) }), ov())
    }
    const rows = [
      { n: 'a', r: mk(100, false) }, { n: 'b', r: mk(300, true) }, { n: 'c', r: mk(200, true) }, { n: 'd', r: mk(100, false) }
    ]
    expect(sortBossRows(rows, [-2], x => x.n, x => x.r).map(x => x.n)).toEqual(['b', 'c', 'a', 'd'])
    expect(sortBossRows(rows, [3], x => x.n, x => x.r).map(x => x.n)).toEqual(['c', 'b', 'a', 'd']) // ROI 只有有門票的有
    expect(sortBossRows(rows, [-2, -1], x => x.n, x => x.r).map(x => x.n)).toEqual(['b', 'c', 'd', 'a'])
  })
  it('變體標籤:單一變體不顯示、Uber 不翻、Flawless = 無暇', () => {
    const b1 = boss([], [])
    expect(bossVariantLabel(b1, b1.variants[0])).toBe('')
    const b2: Boss = { key: 'k', en: 'X', zh: '某王', variants: [{ ...b1.variants[0] }, { ...b1.variants[0], name: 'Uber X', uber: true }] }
    expect(bossRowName(b2, b2.variants[1])).toBe('某王 · Uber')
    expect(bossRowName(b2, b2.variants[0])).toBe('某王 · 普通')
    expect(bossVariantLabel(b2, { ...b2.variants[1], name: 'Flawless X' })).toBe('無暇')
  })
})

describe('T13 出貨資料', () => {
  const text = fs.readFileSync(path.join(DATA, 'boss/boss_drops_poe1.json'), 'utf8')
  const res = loadBossDb(text)
  if (!res.ok) throw new Error(res.err)
  const db = res.db
  const prefixes = ['currency|', 'card|', 'gem|', 'unique|', 'map|']

  it('讀得進來、有王、有來源;鍵與數值合法', () => {
    expect(db.bosses.length).toBe(30)
    expect(db.source).not.toBe('')
    let drops = 0
    for (const b of db.bosses) {
      expect(b.key && b.en && b.variants.length).toBeTruthy()
      for (const v of b.variants) {
        expect(v.drops.length).toBeGreaterThan(0)
        for (const d of v.drops) { drops++; expect(prefixes.some(p => d.priceKey.startsWith(p))).toBe(true) }
        for (const t of v.tickets) expect(prefixes.some(p => t.priceKey.startsWith(p)) && t.qty > 0).toBe(true)
      }
      if (b.variants.length > 1) expect(b.variants.length === 2 && b.variants.filter(v => v.uber).length === 1).toBe(true)
    }
    expect(drops).toBe(455)
  })
  it('不含 3.30 移除的碎片與停用的王;阿茲里門票是阿茲瓦特史記;佐拉斯之眼 20%', () => {
    for (const b of db.bosses) {
      expect(b.en.startsWith('Velka') || b.en.startsWith('Chayula')).toBe(false)
      for (const v of b.variants) for (const x of [...v.drops, ...v.tickets]) expect(/^(Sacrifice at |Mortal )/.test(x.en)).toBe(false)
    }
    const atziri = db.bosses.filter(b => b.en.startsWith('Atziri')).flatMap(b => b.variants)
    const keys = new Set(atziri.map(v => v.tickets.length === 1 && v.tickets[0].priceKey.startsWith('currency|Chronicle of Atzoatl (') ? v.tickets[0].priceKey : ''))
    expect([...keys].filter(Boolean)).toHaveLength(2)
    const ulaman = db.bosses.find(b => b.en.startsWith('Ulaman'))!
    expect(ulaman.variants[0].drops.find(d => d.en === "Zorath's Eye of Authority")!.ratePct).toBe(20)
  })
  it('每個掉落與門票都有繁中名(items.ndjson + boss_items_zh.json)', () => {
    const want = bossBaseNames(db)
    const zh = buildBossZhNames(fs.readFileSync(path.join(DATA, 'cmn-Hant/items.ndjson'), 'utf8'),
      JSON.parse(fs.readFileSync(path.join(DATA, 'boss/boss_items_zh.json'), 'utf8')) as Record<string, string>, want)
    expect([...want].filter(w => !zh.has(w))).toEqual([])
    expect(zh.get('Bound By Destiny')).toBe('命運束縛')
    expect(bossItemDisplayName('Tombfist (1 Abyssal Socket)', zh)).toMatch(/ \(1 Abyssal Socket\)$/)
  })
})

describe('formatBossMoney / bossVariantKind', () => {
  it('同 PobTools WhFmt::FormatValue', async () => {
    const { formatBossMoney } = await import('../src/boss/profit')
    expect(formatBossMoney(12.34, 200)).toBe('12.3 c')
    expect(formatBossMoney(1234, null)).toBe('1234 c')
    expect(formatBossMoney(300, 200, true)).toBe('+1.5 d')
    expect(formatBossMoney(-300, 200, true)).toBe('-1.5 d')
    expect(formatBossMoney(25000, 200)).toBe('125 d')
    expect(formatBossMoney(0, 200, true)).toBe('0.0 c')
  })
})
