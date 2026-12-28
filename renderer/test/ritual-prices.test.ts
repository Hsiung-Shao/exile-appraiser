/** PoE2 祭祀面板價格:價格對應、範圍、擺放、設定與字串 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { layoutRitualBadges, ritualList, ritualListPlace, ritualPriceOf } from '../src/web/overlay/ritual-view'

const ROOT = path.resolve(__dirname, '../..')
const e = (c: number, lc = false) => ({ c, lc, n: 9, t: 'x' })
const snap = {
  prices: {
    'unique|Hiltless|Ultra Greatsword': e(4),
    'unique|Hiltless|Runeforged Ultra Greatsword': e(900),
    'unique|Hiltless Two|Thing': e(77),
    'currency|Omen A': e(10),
    'currency|Omen B': e(200, true)
  },
  divineRate: 100,
  exaltedRate: 0.5
} as unknown as Parameters<typeof ritualPriceOf>[0]
const reward = (items: string[], unique = false, x = 200) => ({ x, y: 400, w: 70, h: 70, items, unique })
const lay = (over: Partial<Parameters<typeof layoutRitualBadges>[0]>) => layoutRitualBadges({
  rewards: [], hover: null, peek: false, client: { w: 2560, h: 1440 }, viewport: { w: 1280, h: 720 }, snap, thresholds: { low: 1, high: 50 }, ...over
})

describe('祭祀面板價格', () => {
  it('傳奇用一般底材的價格(符鍛不算)、名稱要完全相同;其他物品用通貨鍵', () => {
    expect(ritualPriceOf(snap, 'Hiltless', true)).toEqual({ low: 4, high: 4, lc: false })
    expect(ritualPriceOf(snap, 'Omen A', false)?.low).toBe(10)
    expect(ritualPriceOf(snap, 'Hiltless', false)).toBeNull()
    expect(ritualPriceOf(snap, 'Omen A', true)).toBeNull()
  })
  it('單一物品:換單位、顏色、CSS 座標', () => {
    const [b] = lay({ rewards: [reward(['Omen A'])] })
    expect(b).toMatchObject({ status: 'ok', price: { value: '20', unit: 'ex' }, tier: 'mid', x: 117.5, y: 217.5, width: 35, lowConfidence: false })
  })
  it('分不出的候選:最低–最高同一種單位;有一個查不到 → 標「?」', () => {
    expect(lay({ rewards: [reward(['Omen A', 'Omen B'])] })[0]).toMatchObject({ price: { value: '0.1–2', unit: 'div' }, tier: 'high', lowConfidence: true })
    expect(lay({ rewards: [reward(['Omen A', 'Nope'])] })[0]).toMatchObject({ price: { value: '20', unit: 'ex' }, lowConfidence: true })
  })
  it('沒有價格 / 還沒載入 / 重讀中 / 游標停格', () => {
    expect(lay({ rewards: [reward(['Nope'])] })[0].status).toBe('no-price')
    expect(lay({ rewards: [reward(['Omen A'])], snap: null })[0].status).toBe('loading')
    expect(lay({ rewards: [reward(['Omen A'])], peek: true })).toEqual([])
    const two = lay({ rewards: [reward(['Omen A']), reward(['Omen B'], false, 300)], hover: 1 })
    expect(two.map(b => [b.key, b.no, b.refName, b.x])).toEqual([[1, 2, 'Omen B', 167.5]])
  })
  it('清單:編號與標籤相同、每種可能各一行、停格標出、件數多時只列一種', () => {
    const list = (rewards: ReturnType<typeof reward>[], hover: number | null = null) => ritualList({ rewards, hover, snap, thresholds: { low: 1, high: 50 }, nameOf: r => r === 'Nope' ? undefined : `中${r}` })
    const rows = list([reward(['Hiltless'], true), reward(['Omen A', 'Omen B', 'Nope', 'X'])], 1)
    expect(rows.map(r => [r.no, r.hovered, r.more])).toEqual([[1, false, 0], [2, true, 1]])
    expect(rows[0].lines).toEqual([{ name: '中Hiltless', status: 'ok', price: { value: '8', unit: 'ex' }, tier: 'mid', lowConfidence: false }])
    expect(rows[1].lines.map(l => [l.name, l.price && `${l.price.value} ${l.price.unit}`, l.lowConfidence])).toEqual([['中Omen A', '20 ex', false], ['中Omen B', '2 div', true], ['Nope', undefined, false]])
    const many = list(Array.from({ length: 13 }, () => reward(['Omen A', 'Omen B'])))
    expect(many.map(r => r.no)).toEqual(Array.from({ length: 13 }, (_, i) => i + 1))
    expect(many[0]).toMatchObject({ more: 1, lines: [{ name: '中Omen A', price: { value: '0.1–2', unit: 'div' } }] })
  })
  it('清單位置:左邊夠寬放左邊、不壓到面板外框;太窄放右邊', () => {
    const client = { w: 2560, h: 1440 }; const viewport = { w: 1280, h: 720 }
    const l = ritualListPlace({ x: 756, y: 355, w: 840, h: 700 }, client, viewport)
    expect(l).toEqual({ right: 1280 - (378 - 31.5), top: 177.5, maxWidth: 378 - 31.5 - 8 })
    const r = ritualListPlace({ x: 300, y: 355, w: 840, h: 700 }, client, viewport)
    expect(r).toEqual({ left: 570 + 31.5, top: 177.5, maxWidth: 1280 - 601.5 - 8 })
  })
  it('字串三語都有;App 掛載、設定頁有開關', () => {
    for (const l of ['cmn-Hant', 'cmn-Hans', 'en']) {
      const p = JSON.parse(readFileSync(path.join(ROOT, `renderer/src/i18n/${l}.json`), 'utf8')).ppz
      for (const k of ['section', 'hint', 'enabled', 'help', 'more']) expect(p.ritual[k], `${l} ${k}`).toBeTruthy()
      expect(p.menu.tg_ritual).toBeTruthy()
    }
    expect(readFileSync(path.join(ROOT, 'renderer/src/web/App.vue'), 'utf8')).toContain('<ritual-prices v-if="isOverlay" />')
    expect(readFileSync(path.join(ROOT, 'renderer/src/web/settings/tabs/Recognition.vue'), 'utf8')).toContain('<ritual-prices-section')
  })
})
