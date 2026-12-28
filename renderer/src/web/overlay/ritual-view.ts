/**
 * PoE2 祭祀面板價格徽章的純邏輯(`RitualPrices.vue` 用;`renderer/test/ritual-prices.test.ts` 測)。
 * 價格:傳奇 = poe.ninja 一般底材(符鍛 / 符煉底材不算);其他 = 一個的單價,先用設定選的那一邊(poe.ninja / 通貨交易所上 1 小時均價),沒有才用另一邊。
 * 灰色圖示分不出的多個候選 → 顯示最低–最高。
 * 標籤只有編號 + 價格(2026-12-28 使用者裁定不放名稱);名稱在面板旁邊的清單,用同一個編號對(2026-12-29 使用者要求)。
 */
import type { CxHour } from '@exile-appraiser/core/exchange'
import type { NinjaSnapshot } from '@exile-appraiser/core/ninja'
import type { RitualScanEvent } from '@ipc/types'
import { cxPriceOf, cxRates, type RuneRates, type RuneSource } from './rune-price'
import { formatAmount, pickUnit, priceTier, type PriceTier, type RuneThresholds } from './runeshape-view'

/** 預設 poe.ninja(加設定前的行為) */
export const normRitualSource = (v: unknown): RuneSource => v === 'exchange' ? 'exchange' : 'ninja'
export type RitualUnitLang = 'en' | 'zh'
export const RITUAL_UNIT_LANGS: readonly RitualUnitLang[] = ['en', 'zh']
export const normRitualUnitLang = (v: unknown): RitualUnitLang => v === 'zh' ? 'zh' : 'en'
const UNIT_ZH: Record<string, string> = { ex: '崇高', div: '神聖', c: '混沌' }
const UNIT_HANS: Record<string, string> = { ...UNIT_ZH, div: '神圣' }
export const ritualUnit = (unit: string, lang: RitualUnitLang, hans = false): string =>
  lang === 'en' ? unit : (hans ? UNIT_HANS : UNIT_ZH)[unit] ?? unit

/** `unit` = ex / div / c;顯示的字由 `ritualUnit` 依設定換 */
export interface RitualAmount { value: string, unit: string }
export interface RitualBadgeView {
  key: number
  /** 編號(1 起,跟清單相同;遊戲的擺放順序 = 一欄一欄由上往下) */
  no: number
  /** 第一個可能的物品(英文;只當 DOM 標記) */
  refName: string
  /** CSS px:物品右下角、寬 */
  x: number
  y: number
  width: number
  status: 'ok' | 'no-price' | 'loading'
  price?: RitualAmount
  tier: PriceTier
  lowConfidence: boolean
}

type Snap = Pick<NinjaSnapshot, 'prices' | 'divineRate' | 'exaltedRate'>
interface Hit { low: number, high: number, lc: boolean }
type SourcedHit = Hit & { source: RuneSource }
export interface RitualPrices {
  of: (refName: string, unique: boolean) => SourcedHit | null
  /** 沒有價格時:還在讀(true)還是真的沒有 */
  loading: boolean
  rates: Partial<RuneRates>
}

/** 傳奇名稱 → 一般底材的價格(掃描整份快照一次,同一份重用) */
const uniqueIndex = new WeakMap<object, Map<string, Hit>>()
function uniquePrices (prices: Snap['prices']): Map<string, Hit> {
  let m = uniqueIndex.get(prices)
  if (m) return m
  m = new Map()
  for (const [key, e] of Object.entries(prices)) {
    if (!key.startsWith('unique|') || !(e.c > 0)) continue
    const [, name, base = ''] = key.split('|')
    if (/^(Runeforged|Runemastered) /.test(base)) continue
    const old = m.get(name)
    m.set(name, old ? { low: Math.min(old.low, e.c), high: Math.max(old.high, e.c), lc: old.lc || e.lc } : { low: e.c, high: e.c, lc: e.lc })
  }
  uniqueIndex.set(prices, m)
  return m
}

export function ritualPriceOf (snap: Snap, refName: string, unique: boolean): Hit | null {
  if (unique) return uniquePrices(snap.prices).get(refName) ?? null
  const e = snap.prices[`currency|${refName}`]
  return e && e.c > 0 ? { low: e.c, high: e.c, lc: e.lc } : null
}

/** 兩邊的混沌石基準不同:全部換成同一組匯率(先用的那一邊;沒有 = 另一邊),數字才能互相比較 */
export function ritualPrices (o: {
  /** null = 還沒載入 */
  snap: Snap | null
  ninjaFailed?: boolean
  cx: { hour: CxHour | null, idsOf: (refName: string) => readonly string[] | undefined, pending: boolean }
  first: RuneSource
}): RitualPrices {
  const { snap, cx } = o
  const ninjaRates = snap?.exaltedRate && snap.divineRate ? { exalted: snap.exaltedRate, divine: snap.divineRate } : null
  const exRates = cxRates(cx.hour)
  const rates = o.first === 'ninja' ? ninjaRates ?? exRates : exRates ?? ninjaRates
  // poe.ninja 的價格以崇高石價為準換過去
  const scale = rates && rates === exRates && ninjaRates ? exRates.exalted / ninjaRates.exalted : 1
  return {
    loading: (!snap && !o.ninjaFailed) || cx.pending,
    rates: rates ?? { exalted: snap?.exaltedRate ?? undefined, divine: snap?.divineRate ?? undefined },
    of (refName, unique) {
      const n = snap ? ritualPriceOf(snap, refName, unique) : null
      const ninja: SourcedHit | null = n && { low: n.low * scale, high: n.high * scale, lc: n.lc, source: 'ninja' }
      if (unique || (ninja && o.first === 'ninja')) return ninja
      const ids = cx.idsOf(refName)
      const x = cx.hour && rates && ids ? cxPriceOf(cx.hour, rates, refName, ids) : null
      return x ? { low: x.chaos, high: x.chaos, lc: x.lowConfidence, source: 'exchange' } : ninja
    }
  }
}

/** 換成好讀的單位;範圍兩端用同一種單位 */
function amountOf (h: Hit, rates: Partial<RuneRates>): RitualAmount {
  const top = pickUnit(h.high, rates)
  const low = formatAmount(h.low * top.value / h.high); const high = formatAmount(top.value)
  return { value: low === high ? high : `${low}–${high}`, unit: top.unit }
}
const tierOf = (h: Hit | null, rates: Partial<RuneRates>, thresholds: RuneThresholds): PriceTier =>
  priceTier(h && rates.exalted ? h.high / rates.exalted : undefined, thresholds)

export interface RitualListLine { name: string, status: RitualBadgeView['status'], price?: RitualAmount, tier: PriceTier, lowConfidence: boolean, source?: RuneSource }
export interface RitualListRow { key: number, no: number, hovered: boolean, lines: RitualListLine[], /** 還有幾種可能沒列出 */ more: number }

const LIST_LINES = 3
/** 一欄最多幾行 */
const LIST_ROWS = 24

/** 一欄放得下幾行(CSS px;最後留一行給時段說明) */
export function ritualListRows (top: number, viewportH: number, fontPx: number): number {
  return Math.max(1, Math.min(LIST_ROWS, Math.floor((viewportH - top - 24) / (fontPx * 1.5 + 2)) - 1))
}

/** 可能的物品合起來的價格;`lc` = 有的查不到或成交筆數少 */
function spanOf (r: RitualScanEvent['rewards'][number], prices: RitualPrices): SourcedHit | null {
  const known = r.items.map(i => prices.of(i, r.unique)).filter((h): h is SourcedHit => h != null)
  return known.length
    ? { source: known[0].source, low: Math.min(...known.map(h => h.low)), high: Math.max(...known.map(h => h.high)), lc: known.length < r.items.length || known.some(h => h.lc) }
    : null
}

/** 面板旁的清單:一件一列;灰色分不出的把可能的物品各列一行 */
export function ritualList (o: {
  rewards: RitualScanEvent['rewards']
  hover: number | null
  prices: RitualPrices
  /** 一欄放得下幾行;每種可能各一行放不下 → 每件只佔一行(分不出的寫「第一種 +N」與價格範圍) */
  rows: number
  thresholds: RuneThresholds
  nameOf: (refName: string, unique: boolean) => string | undefined
}): RitualListRow[] {
  const need = o.rewards.reduce((n, r) => n + Math.min(r.items.length, LIST_LINES + 1), 0)
  const cap = need > o.rows ? 1 : LIST_LINES
  return o.rewards.map((r, key) => ({
    key,
    no: key + 1,
    hovered: o.hover === key,
    more: Math.max(0, r.items.length - cap),
    lines: r.items.slice(0, cap).map(ref => {
      const h = cap === 1 ? spanOf(r, o.prices) : o.prices.of(ref, r.unique)
      return {
        name: o.nameOf(ref, r.unique) ?? ref,
        status: h ? 'ok' as const : o.prices.loading ? 'loading' as const : 'no-price' as const,
        ...(h ? { price: amountOf(h, o.prices.rates), source: h.source } : {}),
        tier: tierOf(h, o.prices.rates, o.thresholds),
        lowConfidence: h?.lc === true
      }
    })
  }))
}

/** 面板外框約 0.8 格寬 */
const FRAME_CELLS = 0.9
const PANEL_COLS = 12
/** 左邊至少要這麼寬(CSS px)才放左邊 */
const LIST_MIN = 200
const LIST_EDGE = 8

/** 清單位置(CSS px):預設在面板左邊(右邊通常開著背包);左邊太窄才放右邊 */
export function ritualListPlace (panel: NonNullable<RitualScanEvent['panel']>, client: { w: number, h: number }, viewport: { w: number, h: number }): { left?: number, right?: number, top: number, maxWidth: number } {
  const sx = viewport.w / client.w
  const gap = panel.w / PANEL_COLS * FRAME_CELLS * sx
  const leftEdge = panel.x * sx - gap
  const rightEdge = (panel.x + panel.w) * sx + gap
  const roomL = leftEdge - LIST_EDGE; const roomR = viewport.w - rightEdge - LIST_EDGE
  const top = panel.y * viewport.h / client.h
  return roomL >= LIST_MIN || roomL >= roomR
    ? { right: viewport.w - leftEdge, top, maxWidth: Math.max(0, roomL) }
    : { left: rightEdge, top, maxWidth: Math.max(0, roomR) }
}

export function layoutRitualBadges (o: {
  rewards: RitualScanEvent['rewards']
  hover: number | null
  peek: boolean
  client: { w: number, h: number }
  viewport: { w: number, h: number }
  prices: RitualPrices
  thresholds: RuneThresholds
}): RitualBadgeView[] {
  if (o.peek || !(o.client.w > 0 && o.client.h > 0)) return []
  const sx = o.viewport.w / o.client.w; const sy = o.viewport.h / o.client.h
  const { prices } = o
  return o.rewards.flatMap((r, key) => {
    if (o.hover != null && o.hover !== key) return []
    const all = spanOf(r, prices)
    return [{
      key,
      no: key + 1,
      refName: r.items[0],
      x: (r.x + r.w) * sx,
      y: (r.y + r.h) * sy,
      width: r.w * sx,
      status: all ? 'ok' as const : prices.loading ? 'loading' as const : 'no-price' as const,
      ...(all ? { price: amountOf(all, prices.rates) } : {}),
      tier: tierOf(all, prices.rates, o.thresholds),
      lowConfidence: all?.lc === true
    }]
  })
}
