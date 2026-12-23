// 2026-11-30 懸浮選單「物價追蹤」純函式(renderer/src/web/overlay/price-track.ts)
import * as fs from 'node:fs'
import * as path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { NinjaSnapshot, NinjaSnapshotEntry } from '@exile-appraiser/core/ninja'
import {
  normPriceTrack, parseTrackKey, searchTrackRows, togglePinned, topTrackRows, trackAmount, trackGroupOf,
  trackGroupsOf, trackRowOf, trackRowsOf, trackTrendIn, trendOf, unitFor, PRICE_TRACK_MAX_ENTRIES, TRACK_GROUP_ORDER, TRACK_UNITS, type TrackLookup
} from '../src/web/overlay/price-track'
import { marketRateOf } from '../src/web/overlay/market-rate'

const ROOT = path.resolve(__dirname, '../..')
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8')

const e = (c: number, t: string, more: Partial<NinjaSnapshotEntry> = {}): NinjaSnapshotEntry => ({ c, n: 10, lc: false, t, ...more })

function snap (prices: Record<string, NinjaSnapshotEntry>): NinjaSnapshot {
  return { schema: 4, game: 'poe1', league: 'L', fetchedAt: 1, divineRate: 200, exaltedRate: null, prices }
}

const ZH: Record<string, { name: string, icon?: string }> = {
  'ITEM|Divine Orb': { name: '神聖石', icon: 'https://x/divine.png' },
  'ITEM|Chaos Orb': { name: '混沌石', icon: '%NOT_FOUND%' },
  'UNIQUE|Headhunter': { name: '獵首', icon: 'https://x/hh.png' },
  'UNIQUE|Tabula Rasa': { name: '白板' },
  'ITEM|Simple Robe': { name: '簡易之袍' },
  'ITEM|Leather Belt': { name: '皮革腰帶' },
  'GEM|Vaal Grace': { name: '瓦爾．優雅' }
}
const lookup: TrackLookup = (ns, name) => ZH[`${ns}|${name}`]

describe('parseTrackKey', () => {
  it('五種鍵', () => {
    expect(parseTrackKey('currency|Divine Orb')).toEqual({ kind: 'currency', ns: 'ITEM', name: 'Divine Orb' })
    expect(parseTrackKey('card|The Doctor')).toEqual({ kind: 'card', ns: 'DIVINATION_CARD', name: 'The Doctor' })
    expect(parseTrackKey('gem|Vaal Grace|21|20|c')).toEqual({ kind: 'gem', ns: 'GEM', name: 'Vaal Grace', gem: { level: 21, quality: 20, corrupted: true } })
    expect(parseTrackKey('gem|Vaal Grace|1|0')!.gem).toEqual({ level: 1, quality: 0, corrupted: false })
    expect(parseTrackKey('unique|Tabula Rasa|Simple Robe|6L')).toEqual({ kind: 'unique', ns: 'UNIQUE', name: 'Tabula Rasa', base: 'Simple Robe', links6: true })
    expect(parseTrackKey('unique|Headhunter|Leather Belt')!.links6).toBe(false)
    expect(parseTrackKey('map|Strand Map|T16')).toEqual({ kind: 'map', ns: 'ITEM', name: 'Strand Map', tier: 16 })
  })
  it('認不得 → null', () => {
    for (const k of ['', 'currency|', 'foo|bar', 'gem|X|a|b', 'unique|NoBase', 'map|X|16', 'nobar']) expect(parseTrackKey(k), k).toBeNull()
  })
})

describe('分組', () => {
  it('Unique* 併成一組;其他照 poe.ninja 類別', () => {
    expect(trackGroupOf('UniqueArmour')).toBe('Unique')
    expect(trackGroupOf('UniqueWeapons')).toBe('Unique')
    expect(trackGroupOf('Currency')).toBe('Currency')
  })
  it('只列快照裡有的,依固定順序;不在表上的排後面', () => {
    const rows = trackRowsOf(snap({
      'unique|Headhunter|Leather Belt': e(9000, 'UniqueAccessory'),
      'currency|Divine Orb': e(200, 'Currency'),
      'currency|X': e(5, 'NewThing')
    }), lookup, 't1')
    expect(trackGroupsOf('poe1', rows)).toEqual(['Currency', 'Unique', 'NewThing'])
  })
})

describe('trackRowOf / trackRowsOf', () => {
  it('名稱 / 圖示換成客戶端語言;查不到 → 英文、%NOT_FOUND% → 沒圖示', () => {
    const s = snap({ 'currency|Divine Orb': e(200, 'Currency', { s: [0, 1, 2], sc: 2 }), 'currency|Chaos Orb': e(1, 'Currency'), 'card|The Doctor': e(900, 'DivinationCard', { lc: true }) })
    const d = trackRowOf(s.prices, 'currency|Divine Orb', lookup)!
    expect([d.name, d.icon, d.chaos, d.group]).toEqual(['神聖石', 'https://x/divine.png', 200, 'Currency'])
    expect(trackRowOf(s.prices, 'currency|Chaos Orb', lookup)!.icon).toBe('')
    const doc = trackRowOf(s.prices, 'card|The Doctor', lookup)!
    expect([doc.name, doc.lowConfidence]).toEqual(['The Doctor', true])
  })
  it('exchange 類不分 namespace(PoE2 傳承輔助寶石是 GEM);PoE1 穢生傳奇查原傳奇 + 客戶端語言前綴', () => {
    const lk: TrackLookup = (ns, name) => ({ 'GEM|Atalui\'s Bloodletting': { name: '阿塔魯伊的放血', icon: 'https://x/a.png' }, 'UNIQUE|Headhunter': { name: '獵首', icon: 'https://x/hh.png' } })[`${ns}|${name}`]
    const s = snap({ "currency|Atalui's Bloodletting": e(50, 'LineageSupportGems'), 'unique|Foulborn Headhunter|Leather Belt': e(9000, 'UniqueAccessory') })
    expect(trackRowOf(s.prices, "currency|Atalui's Bloodletting", lk)).toMatchObject({ name: '阿塔魯伊的放血', icon: 'https://x/a.png' })
    expect(trackRowOf(s.prices, 'unique|Foulborn Headhunter|Leather Belt', lk, '穢生 ')).toMatchObject({ name: '穢生 獵首', icon: 'https://x/hh.png' })
    expect(trackRowOf(s.prices, 'unique|Foulborn Headhunter|Leather Belt', lk)!.name).toBe('Foulborn 獵首')
    // 穢生前綴不同 → 全部列重建(快取鍵含前綴)
    const a = trackRowsOf(s, lk, 'fb')
    expect(trackRowsOf(s, lk, 'fb', '穢生 ')).not.toBe(a)
    // 搜尋英文 Foulborn 也找得到
    expect(searchTrackRows(trackRowsOf(s, lk, 'fb', '穢生 '), 'all', 'foulborn').map(r => r.name)).toEqual(['穢生 獵首'])
  })
  it('快照沒有的鍵(釘選過、這季沒價格)仍回一列,chaos 0、分組空', () => {
    const r = trackRowOf(snap({}).prices, 'unique|Headhunter|Leather Belt', lookup)!
    expect([r.name, r.chaos, r.group]).toEqual(['獵首', 0, ''])
    expect(trackRowOf(null, 'currency|Divine Orb', lookup)!.chaos).toBe(0)
    expect(trackRowOf({}, 'bad', lookup)).toBeNull()
  })
  it('同名傳奇有好幾種基底才顯示基底(6L 不算另一種)', () => {
    const s = snap({
      'unique|Tabula Rasa|Simple Robe': e(10, 'UniqueArmour'),
      'unique|Tabula Rasa|Simple Robe|6L': e(15, 'UniqueArmour'),
      'unique|Headhunter|Leather Belt': e(9000, 'UniqueAccessory'),
      'unique|Headhunter|Other Belt': e(8000, 'UniqueAccessory')
    })
    expect(trackRowOf(s.prices, 'unique|Tabula Rasa|Simple Robe|6L', lookup)!.baseName).toBeUndefined()
    expect(trackRowOf(s.prices, 'unique|Headhunter|Leather Belt', lookup)!.baseName).toBe('皮革腰帶')
    expect(trackRowOf(s.prices, 'unique|Headhunter|Other Belt', lookup)!.baseName).toBe('Other Belt')
  })
  it('全部列只收有價格的;同快照 + 同 tag 不重算', () => {
    const s = snap({ 'currency|Divine Orb': e(200, 'Currency'), 'currency|Zero': e(0, 'Currency'), 'weird': e(5, 'Currency') })
    const a = trackRowsOf(s, lookup, 'poe1|cmn-Hant')
    expect(a.map(r => r.key)).toEqual(['currency|Divine Orb'])
    expect(trackRowsOf(s, lookup, 'poe1|cmn-Hant')).toBe(a)
    expect(trackRowsOf(s, lookup, 'poe1|en')).not.toBe(a)
    expect(trackRowsOf(null, lookup, 'x')).toEqual([])
  })
})

describe('最貴 / 搜尋', () => {
  const s = snap({
    'currency|A': e(1, 'Currency'),
    'currency|B': e(3, 'Currency'),
    'currency|C': e(2, 'Currency'),
    'unique|U1|B1': e(50, 'UniqueArmour'),
    'unique|U2|B2': e(40, 'UniqueWeapon'),
    'unique|U3|B3': e(30, 'UniqueJewel'),
    'card|Divine Card': e(10, 'DivinationCard')
  })
  const rows = trackRowsOf(s, lookup, 'top')
  it('每組上限(傳奇 ×2),依價格合併', () => {
    expect(topTrackRows(rows, 'all', 1).map(r => r.key)).toEqual(['unique|U1|B1', 'unique|U2|B2', 'card|Divine Card', 'currency|B'])
    expect(topTrackRows(rows, 'Currency', 2).map(r => r.key)).toEqual(['currency|B', 'currency|C'])
  })
  it('搜尋:每個字都要出現(名稱 / 英文名 / 基底),全形半形、大小寫不分;依價格排', () => {
    expect(searchTrackRows(rows, 'all', 'divine').map(r => r.key)).toEqual(['card|Divine Card'])
    expect(searchTrackRows(rows, 'all', 'ｕ b2').map(r => r.key)).toEqual(['unique|U2|B2'])
    expect(searchTrackRows(rows, 'Currency', 'u')).toEqual([])
    expect(searchTrackRows(rows, 'all', '  ')).toEqual([])
    expect(searchTrackRows(rows, 'all', 'u', 2).map(r => r.key)).toEqual(['unique|U1|B1', 'unique|U2|B2'])
  })
})

describe('釘選 / 單位', () => {
  it('togglePinned 就地改、上限', () => {
    const list: Array<{ key: string }> = []
    expect(togglePinned(list, 'currency|A')).toBe(true)
    expect(list).toEqual([{ key: 'currency|A' }])
    expect(togglePinned(list, 'currency|A')).toBe(false)
    expect(list).toEqual([])
    const full = Array.from({ length: PRICE_TRACK_MAX_ENTRIES }, (_, i) => ({ key: `currency|${i}` }))
    expect(togglePinned(full, 'currency|new')).toBe(false)
    expect(full).toHaveLength(PRICE_TRACK_MAX_ENTRIES)
  })
  it('單位換算;PoE1 沒有崇高石 → 自動', () => {
    expect(trackAmount(400, 'div', { divineRate: 200 })).toBe(2)
    expect(trackAmount(400, 'exalted', { exaltedRate: null })).toBeNull()
    expect(trackAmount(7, 'chaos', {})).toBe(7)
    expect(unitFor('poe1', 'exalted')).toBe('auto')
    expect(unitFor('poe2', 'exalted')).toBe('exalted')
  })
  it('走勢:點數 < 2 → 空;change 沒有 → 最後一點', () => {
    expect(trendOf([1], 1).points).toEqual([])
    expect(trendOf([null, -1, -3], undefined)).toMatchObject({ points: [-1, -3], change: -3, tone: 'down' })
    expect(trendOf([0, 0], 0).tone).toBe('const')
  })
})

describe('normPriceTrack', () => {
  it('設定檔沒有這欄 / 壞值 → 預設', () => {
    // 開關預設關;只有存檔明確 true 才開(使用者的選擇照存檔,不重置)
    expect(normPriceTrack(undefined)).toEqual({ enabled: false, poe1: [], poe2: [], unit: 'auto', limit: 10, menuRows: 5 })
    expect(normPriceTrack({ unit: 'gold', limit: 'x', showSum: 1, poe1: 'x', enabled: 1 })).toEqual({ enabled: false, poe1: [], poe2: [], unit: 'auto', limit: 10, menuRows: 5 })
    expect(normPriceTrack({ enabled: true }).enabled).toBe(true)
    expect(normPriceTrack(JSON.parse(JSON.stringify(normPriceTrack({ enabled: true })))).enabled).toBe(true)
    expect(normPriceTrack(JSON.parse(JSON.stringify(normPriceTrack({ enabled: false })))).enabled).toBe(false)
  })
  it('釘選清單照存檔讀回(只確認是陣列);limit 夾 1–50', () => {
    const poe2 = [{ key: 'currency|A' }, { key: 'unique|Headhunter|Leather Belt' }]
    expect(normPriceTrack({ enabled: true, unit: 'exalted', limit: 99, poe2 })).toEqual({ enabled: true, poe1: [], poe2, unit: 'exalted', limit: 50, menuRows: 5 })
    // 2026-12-02 選單「全部」列數:預設 5,夾在 1 ~ 20,壞值回預設
    expect([0, 3.7, 99, 'x'].map(m => normPriceTrack({ menuRows: m }).menuRows)).toEqual([1, 3, 20, 5])
  })
})

describe('接線 / 字串', () => {
  // 2026-12-02:選單元件、共用狀態、設定 › 物價追蹤三處的字串一起檢查
  const vue = ['renderer/src/web/overlay/FloatMenuPriceTrack.vue', 'renderer/src/web/overlay/use-price-track.ts', 'renderer/src/web/settings/tabs/PriceTrack.vue'].map(read).join('\n')
  it('用到的 ppz.track.* 與每個分組、單位兩語都有,且沒有 vue-i18n 特殊字元', () => {
    const used = [...vue.matchAll(/ppz\.track\.([a-z0-9_]+)/g)].map(x => x[1]).filter(k => k !== 'cat' && !k.endsWith('_'))
    expect(used.length).toBeGreaterThan(20)
    for (const lang of ['cmn-Hant', 'en']) {
      const j = JSON.parse(read(`renderer/src/i18n/${lang}.json`)).ppz
      for (const k of used) expect(typeof j.track[k], `${lang} ${k}`).toBe('string')
      for (const u of TRACK_UNITS.poe2) expect(typeof j.track[`unit_${u}`], `${lang} unit_${u}`).toBe('string')
      for (const g of [...TRACK_GROUP_ORDER.poe1, ...TRACK_GROUP_ORDER.poe2]) expect(typeof j.track.cat[g], `${lang} cat.${g}`).toBe('string')
      for (const v of Object.values(j.track).flatMap(x => typeof x === 'string' ? [x] : Object.values(x as object))) expect(v).not.toMatch(/[|@$]/)
      expect(typeof j.menu.chip_price).toBe('string')
    }
  })
  it('FloatMenu 在辨識之後、書籤之前掛物價追蹤;PoE2 名稱經 @poe2-entry itemByRef', () => {
    const m = read('renderer/src/web/overlay/FloatMenu.vue')
    expect(m.indexOf('<float-menu-price-track')).toBeGreaterThan(m.indexOf('data-group="scan"'))
    expect(m.indexOf('<float-menu-price-track')).toBeLessThan(m.indexOf('data-group="bookmarks"'))
    expect(read('renderer/src/web/overlay/use-price-track.ts')).toContain("import { itemByRef as poe2ItemByRef } from '@poe2-entry'")
    expect(read('poe2/src/renderer-entry.ts')).toContain("export { itemByRef } from './index'")
  })
})

describe('走勢依顯示單位換算(2026-11-30 使用者回報神聖石走勢與市況列不同)', () => {
  // 數字取自錄製的 PoE2 exchange_Currency(core/test/recordings/ninja/poe2)
  const DIV = { c: 9.61, n: 0, lc: false, t: 'Currency', s: [-0.07, -1.16, -0.19, 1.45, 3.11, 6.82, 23.46], sc: 23.46 }
  const EX = { c: 0.01573157, n: 0, lc: false, t: 'Currency', s: [-2.53, -2.99, -1.76, -2.04, -4.44, -7.78, -20.17], sc: -20.17 }
  const RUNE = { c: 2, n: 0, lc: false, t: 'Runes', s: [0, 1, 2, null, 4, 5, 10], sc: 10 }
  const poe2 = { 'currency|Divine Orb': DIV, 'currency|Exalted Orb': EX, 'currency|Rune': RUNE }
  const pick = (t: { points: number[], change: number | null, drawMin: number, drawMax: number }) => ({ points: t.points, change: t.change, drawMin: t.drawMin, drawMax: t.drawMax })

  it('PoE2 神聖石以崇高石顯示 = 市況列(點、漲跌、縱軸範圍逐一相同)', () => {
    const m = marketRateOf({ schema: 4, game: 'poe2', league: 'L', fetchedAt: 1, divineRate: 9.61, exaltedRate: 0.01573157, prices: poe2 }, { game: 'poe2', league: 'L' })!
    const t = trackTrendIn('poe2', poe2, 'currency|Divine Orb', 'exalted')
    expect(t.points.length).toBe(m.points.length)
    t.points.forEach((p, i) => { expect(p).toBeCloseTo(m.points[i], 9) })
    expect(t.change).toBeCloseTo(m.change!, 9)
    expect(t.drawMin).toBeCloseTo(m.drawMin, 9)
    expect(t.drawMax).toBeCloseTo(m.drawMax, 9)
    expect(t.tone).toBe(m.tone)
  })
  it('PoE2:基準(神聖石)以神聖石顯示 = 持平;崇高石以崇高石顯示 = 持平', () => {
    expect(trackTrendIn('poe2', poe2, 'currency|Divine Orb', 'div')).toMatchObject({ change: 0, tone: 'const' })
    expect(trackTrendIn('poe2', poe2, 'currency|Divine Orb', 'div').points).toEqual([0, 0, 0, 0, 0, 0, 0])
    const ex = trackTrendIn('poe2', poe2, 'currency|Exalted Orb', 'exalted')
    expect(ex.tone).toBe('const')
    ex.points.forEach(p => { expect(p).toBeCloseTo(0, 9) })
  })
  it('PoE2 一般物品:神聖石 = 原值;崇高石 = ÷ 崇高石走勢;混沌石 = × 神聖石對混沌石;缺的點跳過', () => {
    expect(pick(trackTrendIn('poe2', poe2, 'currency|Rune', 'div'))).toEqual(pick(trendOf(RUNE.s, RUNE.sc)))
    const ex = trackTrendIn('poe2', poe2, 'currency|Rune', 'exalted')
    expect(ex.points).toHaveLength(6)
    expect(ex.points[6 - 1]).toBeCloseTo(((1.10) / (1 - 0.2017) - 1) * 100, 9)
    expect(ex.change).toBeCloseTo(((1.10) / (1 - 0.2017) - 1) * 100, 9)
    expect(trackTrendIn('poe2', poe2, 'currency|Rune', 'chaos').change).toBeCloseTo((1.10 * 1.2346 - 1) * 100, 9)
  })
  it('PoE1:神聖石以混沌石顯示 = 市況列;以神聖石顯示 = 持平;物品以神聖石顯示 = ÷ 神聖石走勢', () => {
    const p1 = { 'currency|Divine Orb': { ...DIV, c: 200 }, 'currency|X': { c: 5, n: 0, lc: false, t: 'Currency', s: [0, 2, 4, 6, 8, 10, 12], sc: 12 } }
    const m = marketRateOf({ schema: 4, game: 'poe1', league: 'L', fetchedAt: 1, divineRate: 200, exaltedRate: null, prices: p1 }, { game: 'poe1', league: 'L' })!
    const t = trackTrendIn('poe1', p1, 'currency|Divine Orb', 'chaos')
    expect(pick(t)).toEqual({ points: m.points, change: m.change, drawMin: m.drawMin, drawMax: m.drawMax })
    expect(trackTrendIn('poe1', p1, 'currency|Divine Orb', 'div').tone).toBe('const')
    expect(trackTrendIn('poe1', p1, 'currency|X', 'div').change).toBeCloseTo((1.12 / 1.2346 - 1) * 100, 9)
  })
  it('PoE1 混沌石(計價基準,原始走勢是對神聖石):以混沌石顯示 = 持平;以神聖石顯示 = 神聖石走勢反算', () => {
    // 錄製的 PoE1 exchange_Currency:神聖石 +1.02、混沌石 −1.01(互為倒數)
    const p1 = { 'currency|Divine Orb': { ...DIV, c: 371.7, s: [0.22, 1.02], sc: 1.02 }, 'currency|Chaos Orb': { c: 1, n: 0, lc: false, t: 'Currency', s: [-0.22, -1.01], sc: -1.01 } }
    expect(trackTrendIn('poe1', p1, 'currency|Chaos Orb', 'chaos')).toMatchObject({ change: 0, tone: 'const' })
    expect(trackTrendIn('poe1', p1, 'currency|Chaos Orb', 'div').change).toBeCloseTo(-1.01, 2)
  })
  it('換算需要的那一列沒有走勢 → 沒有走勢(不拿原值充數)', () => {
    const noEx = { 'currency|Divine Orb': DIV, 'currency|Rune': RUNE }
    expect(trackTrendIn('poe2', noEx, 'currency|Rune', 'exalted').points).toEqual([])
    expect(trackTrendIn('poe2', null, 'currency|Rune', 'div').points).toEqual([])
    expect(trackTrendIn('poe1', poe2, 'currency|Rune', 'exalted').points).toEqual([])
  })
})
