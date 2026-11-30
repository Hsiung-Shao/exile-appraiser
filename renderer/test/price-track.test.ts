// 2026-11-30 懸浮選單「物價追蹤」純函式(renderer/src/web/overlay/price-track.ts)
import * as fs from 'node:fs'
import * as path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { NinjaSnapshot, NinjaSnapshotEntry } from '@exile-appraiser/core/ninja'
import {
  normPriceTrack, parseTrackKey, searchTrackRows, togglePinned, topTrackRows, trackAmount, trackGroupOf,
  trackGroupsOf, trackRowOf, trackRowsOf, trendOf, unitFor, PRICE_TRACK_MAX_ENTRIES, TRACK_GROUP_ORDER, TRACK_UNITS, type TrackLookup
} from '../src/web/overlay/price-track'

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
    expect([d.name, d.icon, d.chaos, d.group, d.trend.tone, d.trend.change]).toEqual(['神聖石', 'https://x/divine.png', 200, 'Currency', 'up', 2])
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
  it('舊設定檔 / 壞值 → 預設', () => {
    // 開關預設關;只有存檔明確 true 才開(使用者的選擇照存檔,不重置)
    expect(normPriceTrack(undefined)).toEqual({ enabled: false, poe1: [], poe2: [], unit: 'auto', limit: 10 })
    expect(normPriceTrack({ unit: 'gold', limit: 'x', showSum: 1, poe1: 'x', enabled: 1 })).toEqual({ enabled: false, poe1: [], poe2: [], unit: 'auto', limit: 10 })
    expect(normPriceTrack({ enabled: true }).enabled).toBe(true)
    expect(normPriceTrack(JSON.parse(JSON.stringify(normPriceTrack({ enabled: true })))).enabled).toBe(true)
    expect(normPriceTrack(JSON.parse(JSON.stringify(normPriceTrack({ enabled: false })))).enabled).toBe(false)
  })
  it('逐筆清理:去重、去壞鍵、上限 100;limit 夾 1–50;舊版的合計 / 數量欄位丟掉', () => {
    const v = normPriceTrack({
      enabled: true,
      unit: 'exalted',
      showSum: true,
      limit: 99,
      poe2: [{ key: 'currency|A', count: 2.7 }, { key: 'currency|A', count: 5 }, { key: 'nobar' }, { key: 5 }, null, { key: 'currency|B', count: -3 }, { key: 'currency|C' }]
    })
    expect(v).toEqual({ enabled: true, poe1: [], poe2: [{ key: 'currency|A' }, { key: 'currency|B' }, { key: 'currency|C' }], unit: 'exalted', limit: 50 })
    expect(normPriceTrack({ poe1: Array.from({ length: 150 }, (_, i) => ({ key: `currency|${i}` })) }).poe1).toHaveLength(100)
  })
})

describe('接線 / 字串', () => {
  const vue = read('renderer/src/web/overlay/FloatMenuPriceTrack.vue')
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
    expect(vue).toContain("import { itemByRef as poe2ItemByRef } from '@poe2-entry'")
    expect(read('poe2/src/renderer-entry.ts')).toContain("export { itemByRef } from './index'")
  })
})
