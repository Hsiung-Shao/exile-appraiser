/** PoE2 祭祀面板價格:價格對應、範圍、擺放、設定與字串 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { layoutRitualBadges, ritualPriceOf } from '../src/web/overlay/ritual-view'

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
  rewards: [], hover: null, peek: false, client: { w: 2560, h: 1440 }, viewport: { w: 1280, h: 720 }, snap, nameOf: r => `中${r}`, thresholds: { low: 1, high: 50 }, ...over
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
    expect(b).toMatchObject({ status: 'ok', price: { value: '20', unit: 'ex' }, tier: 'mid', right: 135, center: 117.5, top: 235, width: 35, lowConfidence: false })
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
    expect(two.map(b => [b.key, b.hovered, b.candidates[0].name])).toEqual([[1, true, '中Omen B']])
  })
  it('字串三語都有;App 掛載、設定頁有開關', () => {
    for (const l of ['cmn-Hant', 'cmn-Hans', 'en']) {
      const p = JSON.parse(readFileSync(path.join(ROOT, `renderer/src/i18n/${l}.json`), 'utf8')).ppz
      for (const k of ['section', 'hint', 'enabled', 'help', 'several', 'more']) expect(p.ritual[k], `${l} ${k}`).toBeTruthy()
      expect(p.menu.tg_ritual).toBeTruthy()
    }
    expect(readFileSync(path.join(ROOT, 'renderer/src/web/App.vue'), 'utf8')).toContain('<ritual-prices v-if="isOverlay" />')
    expect(readFileSync(path.join(ROOT, 'renderer/src/web/settings/tabs/Recognition.vue'), 'utf8')).toContain('<ritual-prices-section')
  })
})
