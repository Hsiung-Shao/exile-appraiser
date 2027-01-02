/**
 * PoE2 祭祀面板旁價格清單的純邏輯(`RitualPrices.vue` 用;`renderer/test/ritual-prices.test.ts` 測)。
 * 價格:傳奇 = poe.ninja 一般底材(符鍛 / 符煉底材不算);其他 = 一個的單價。兩個來源都列(通貨交易所上 1 小時均價、poe.ninja),只有 poe.ninja 有的另外標出;
 * 每個價格前面都標來源簡稱(`ritualSourceTag`)。灰色圖示分不出的多個候選 → 各列一行,放不下時顯示最低–最高。
 * 已延後的獎勵不列(2026-12-31 使用者要求),清單最下面寫幾件。
 * 物品上不放標籤、清單依最高價格由高到低(2026-12-29 使用者裁定);「最高價格」= 兩個來源、所有候選裡最高的那個。
 */
import type { CxHour } from '@exile-appraiser/core/exchange'
import type { NinjaSnapshot } from '@exile-appraiser/core/ninja'
import type { RitualScanEvent } from '@ipc/types'
import type { LabelLang, RitualMin } from './ritual-config'
import { cxPriceOf, cxRates, RUNE_SOURCES, type RuneRates, type RuneSource } from './rune-price'
import { formatAmount, pickUnit, priceTier, type PriceTier, type RuneThresholds } from './runeshape-view'

const UNIT_ZH: Record<string, string> = { ex: '崇高', div: '神聖', c: '混沌' }
const UNIT_HANS: Record<string, string> = { ...UNIT_ZH, div: '神圣' }
export const ritualUnit = (unit: string, lang: LabelLang, hans = false): string =>
  lang === 'en' ? unit : (hans ? UNIT_HANS : UNIT_ZH)[unit] ?? unit

/** 來源簡稱;英文不用 C / E(會和混沌石、ex 混淆) */
export const ritualSourceTag = (source: RuneSource, lang: LabelLang): string =>
  source === 'ninja' ? 'N' : lang === 'en' ? 'CX' : '市'

/** `unit` = ex / div / c;顯示的字由 `ritualUnit` 依設定換 */
export interface RitualAmount { source: RuneSource, value: string, unit: string, tier: PriceTier, lowConfidence: boolean }
type Snap = Pick<NinjaSnapshot, 'prices' | 'divineRate' | 'exaltedRate'>
interface Hit { low: number, high: number, lc: boolean }
type SourcedHit = Hit & { source: RuneSource }
export interface RitualPrices {
  of: (refName: string, unique: boolean) => SourcedHit[]
  /** 沒有價格時:還在讀(true)還是真的沒有 */
  loading: boolean
  /** 交易所資料讀到了:沒有價格才能說「只有 poe.ninja 有」 */
  exchangeKnown: boolean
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

/** 兩邊的混沌石基準不同:全部換成同一組匯率(poe.ninja 的;沒有 = 交易所的),數字才能互相比較 */
export function ritualPrices (o: {
  /** null = 還沒載入 */
  snap: Snap | null
  ninjaFailed?: boolean
  cx: { hour: CxHour | null, idsOf: (refName: string) => readonly string[] | undefined, pending: boolean }
}): RitualPrices {
  const { snap, cx } = o
  const ninjaRates = snap?.exaltedRate && snap.divineRate ? { exalted: snap.exaltedRate, divine: snap.divineRate } : null
  const exRates = cxRates(cx.hour)
  const rates = ninjaRates ?? exRates
  return {
    loading: (!snap && !o.ninjaFailed) || cx.pending,
    exchangeKnown: cx.hour != null && rates != null,
    rates: rates ?? { exalted: snap?.exaltedRate ?? undefined, divine: snap?.divineRate ?? undefined },
    of (refName, unique) {
      const n = snap ? ritualPriceOf(snap, refName, unique) : null
      const ninja: SourcedHit | null = n && { ...n, source: 'ninja' }
      if (unique) return ninja ? [ninja] : []
      const ids = cx.idsOf(refName)
      const x = cx.hour && rates && ids ? cxPriceOf(cx.hour, rates, refName, ids) : null
      const exchange: SourcedHit | null = x && { low: x.chaos, high: x.chaos, lc: x.lowConfidence, source: 'exchange' }
      return [exchange, ninja].filter(h => h != null)
    }
  }
}

const tierOf = (high: number, rates: Partial<RuneRates>, thresholds: RuneThresholds): PriceTier =>
  priceTier(rates.exalted ? high / rates.exalted : undefined, thresholds)

/** 換成好讀的單位;範圍兩端、同一件的兩個來源都用同一種單位,才能直接比 */
function amountsOf (hits: SourcedHit[], rates: Partial<RuneRates>, thresholds: RuneThresholds): RitualAmount[] {
  if (!hits.length) return []
  const max = Math.max(...hits.map(h => h.high))
  const top = pickUnit(max, rates)
  const fmt = (chaos: number) => formatAmount(chaos * top.value / max)
  return hits.map(h => {
    const low = fmt(h.low); const high = fmt(h.high)
    return { source: h.source, value: low === high ? high : `${low}–${high}`, unit: top.unit, tier: tierOf(h.high, rates, thresholds), lowConfidence: h.lc }
  })
}

export interface RitualListLine { name: string, status: 'ok' | 'no-price' | 'loading', prices: RitualAmount[], /** 只有 poe.ninja 有價格 */ ninjaOnly: boolean }
export interface RitualListRow { /** 第幾件獎勵(面板順序) */ key: number, hovered: boolean, lines: RitualListLine[], /** 圖示分不出來:幾種裡的一種;1 = 確定 */ of: number, /** 還有幾種可能沒列出 */ more: number }

const LIST_LINES = 3
/** 一欄最多幾件 */
const LIST_ROWS = 24

/** 一欄放得下幾件(CSS px;一件兩行:名稱、價格;最後留一行給時段說明) */
export function ritualListRows (top: number, viewportH: number, fontPx: number): number {
  return Math.max(1, Math.min(LIST_ROWS, Math.floor((viewportH - top - 24 - fontPx * 1.5) / (fontPx * 3 + 2))))
}

/** 可能的物品合起來的價格,一個來源一個;`lc` = 有的查不到或成交筆數少 */
function spansOf (r: RitualScanEvent['rewards'][number], prices: RitualPrices): SourcedHit[] {
  const all = r.items.flatMap(i => prices.of(i, r.unique))
  return RUNE_SOURCES.flatMap(source => {
    const known = all.filter(h => h.source === source)
    return known.length
      ? [{ source, low: Math.min(...known.map(h => h.low)), high: Math.max(...known.map(h => h.high)), lc: known.length < r.items.length || known.some(h => h.lc) }]
      : []
  })
}

/** 最高價格(混沌石):兩個來源、所有候選裡最高的;-1 = 沒有價格 */
const topPrice = (items: readonly string[], unique: boolean, prices: RitualPrices): number =>
  Math.max(-1, ...items.flatMap(i => prices.of(i, unique)).map(h => h.high))

/** 最高價格沒到最低顯示價值;確定沒有價格的也算。價格或匯率還沒讀到 = 不能判斷,當成有到 */
function belowMin (top: number, prices: RitualPrices, min: RitualMin): boolean {
  const rate = min.unit === 'div' ? prices.rates.divine : prices.rates.exalted
  if (!(min.value > 0) || !rate) return false
  // 容許浮點誤差:剛好等於門檻要顯示
  return top >= 0 ? top / rate < min.value * (1 - 1e-9) : !prices.loading
}

/** 每一種可能都沒到最低顯示價值、不顯示的獎勵(索引);已延後的另外計,不算在內 */
export function ritualHidden (rewards: RitualScanEvent['rewards'], prices: RitualPrices, min: RitualMin): Set<number> {
  return new Set(rewards.flatMap((r, i) => !r.deferred && r.items.every(ref => belowMin(topPrice([ref], r.unique, prices), prices, min)) ? [i] : []))
}

/**
 * 面板旁的清單:一件一列,最高價格由高到低(同價照面板順序);圖示分不出的把可能的物品各列一次,貴的在前。
 * 門檻也逐一看每種可能:同一件裡沒到門檻的那幾種不列(2026-12-31 使用者回報:設 50 仍列出 5.3),算進 `more`。
 */
export function ritualList (o: {
  rewards: RitualScanEvent['rewards']
  min?: RitualMin
  hover: number | null
  prices: RitualPrices
  /** 一欄放得下幾件;每種可能各列一次放不下 → 每件只列一次(分不出的寫「最貴那種 +N」與價格範圍) */
  rows: number
  thresholds: RuneThresholds
  nameOf: (refName: string, unique: boolean) => string | undefined
}): RitualListRow[] {
  const shown = o.rewards.flatMap((r, key) => {
    if (r.deferred) return []
    const items = r.items
      .map(ref => ({ ref, top: topPrice([ref], r.unique, o.prices) }))
      .filter(i => !o.min || !belowMin(i.top, o.prices, o.min))
      .sort((a, b) => b.top - a.top)
    return items.length ? [{ r, key, items, top: items[0].top }] : []
  })
  const need = shown.reduce((n, { items }) => n + Math.min(items.length, LIST_LINES + 1), 0)
  const cap = need > o.rows ? 1 : LIST_LINES
  return shown.sort((a, b) => b.top - a.top || a.key - b.key).map(({ r, key, items }) => ({
    key,
    hovered: o.hover === key,
    of: r.items.length,
    more: r.items.length - Math.min(items.length, cap),
    lines: items
      .slice(0, cap)
      .map(({ ref }) => {
        const hits = cap === 1 ? spansOf({ ...r, items: items.map(i => i.ref) }, o.prices) : o.prices.of(ref, r.unique)
        return {
          name: o.nameOf(ref, r.unique) ?? ref,
          status: hits.length ? 'ok' as const : o.prices.loading ? 'loading' as const : 'no-price' as const,
          prices: amountsOf(hits, o.prices.rates, o.thresholds),
          ninjaOnly: hits.length > 0 && hits.every(h => h.source === 'ninja') && (r.unique || o.prices.exchangeKnown)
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

interface CssBox { left: number, top: number, w: number, h: number }
/** 清單蓋住獎勵格的幾成(0–1) */
export function ritualListCover (list: CssBox, panel: CssBox): number {
  const w = Math.min(list.left + list.w, panel.left + panel.w) - Math.max(list.left, panel.left)
  const h = Math.min(list.top + list.h, panel.top + panel.h) - Math.max(list.top, panel.top)
  return w > 0 && h > 0 ? w * h / (panel.w * panel.h) : 0
}
