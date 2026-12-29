/**
 * PoE2 祭祀面板價格徽章的純邏輯(`RitualPrices.vue` 用;`renderer/test/ritual-prices.test.ts` 測)。
 * 價格:傳奇 = poe.ninja 一般底材(符鍛 / 符煉底材不算);其他 = 一個的單價。清單兩個來源都列(通貨交易所上 1 小時均價、poe.ninja),只有 poe.ninja 有的另外標出;
 * 面板上的標籤只顯示設定選的那一個(2026-12-29 使用者要求;兩個都放會重疊)。每個價格前面都標來源簡稱(`ritualSourceTag`)。
 * 灰色圖示分不出的多個候選 → 顯示最低–最高。
 * 標籤只有編號 + 價格(2026-12-28 使用者裁定不放名稱);名稱在面板旁邊的清單,用同一個編號對(2026-12-29 使用者要求)。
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
  source === 'ninja' ? 'N' : lang === 'en' ? 'CX' : '通'

/** `unit` = ex / div / c;顯示的字由 `ritualUnit` 依設定換 */
export interface RitualAmount { source: RuneSource, value: string, unit: string, tier: PriceTier, lowConfidence: boolean }
export interface RitualBadgeView {
  key: number
  /** 編號(1 起,跟清單相同;遊戲的擺放順序 = 一欄一欄由上往下) */
  no: number
  /** 第一個可能的物品(英文;只當 DOM 標記) */
  refName: string
  /** CSS px:物品右下角 */
  x: number
  y: number
  /** 物品高(標籤只在自己的物品範圍內往上錯開) */
  h: number
  status: 'ok' | 'no-price' | 'loading'
  price?: RitualAmount
}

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

export interface RitualListLine { name: string, status: RitualBadgeView['status'], prices: RitualAmount[], /** 只有 poe.ninja 有價格 */ ninjaOnly: boolean }
export interface RitualListRow { key: number, no: number, hovered: boolean, lines: RitualListLine[], /** 還有幾種可能沒列出 */ more: number }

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

/** 標籤顯示的那個來源;那一邊沒有才用另一邊 */
const labelHit = (r: RitualScanEvent['rewards'][number], prices: RitualPrices, source: RuneSource): SourcedHit | undefined => {
  const all = spansOf(r, prices)
  return all.find(h => h.source === source) ?? all[0]
}

/** 沒到最低顯示價值、不顯示的獎勵(索引)。看標籤上的價格,範圍看最高價;確定沒有價格的也不顯示;價格或匯率還沒讀到 = 不能判斷,照常顯示 */
export function ritualHidden (rewards: RitualScanEvent['rewards'], prices: RitualPrices, source: RuneSource, min: RitualMin): Set<number> {
  const rate = min.unit === 'div' ? prices.rates.divine : prices.rates.exalted
  if (!(min.value > 0) || !rate) return new Set()
  return new Set(rewards.flatMap((r, i) => {
    const hit = labelHit(r, prices, source)
    // 容許浮點誤差:剛好等於門檻要顯示
    return (hit ? hit.high / rate < min.value * (1 - 1e-9) : !prices.loading) ? [i] : []
  }))
}

/** 面板旁的清單:一件一列;灰色分不出的把可能的物品各列一次 */
export function ritualList (o: {
  rewards: RitualScanEvent['rewards']
  hidden?: ReadonlySet<number>
  hover: number | null
  prices: RitualPrices
  /** 一欄放得下幾件;每種可能各列一次放不下 → 每件只列一次(分不出的寫「第一種 +N」與價格範圍) */
  rows: number
  thresholds: RuneThresholds
  nameOf: (refName: string, unique: boolean) => string | undefined
}): RitualListRow[] {
  const need = o.rewards.reduce((n, r, i) => o.hidden?.has(i) ? n : n + Math.min(r.items.length, LIST_LINES + 1), 0)
  const cap = need > o.rows ? 1 : LIST_LINES
  return o.rewards.flatMap((r, key) => o.hidden?.has(key) ? [] : [{
    key,
    no: key + 1,
    hovered: o.hover === key,
    more: Math.max(0, r.items.length - cap),
    lines: r.items.slice(0, cap).map(ref => {
      const hits = cap === 1 ? spansOf(r, o.prices) : o.prices.of(ref, r.unique)
      return {
        name: o.nameOf(ref, r.unique) ?? ref,
        status: hits.length ? 'ok' as const : o.prices.loading ? 'loading' as const : 'no-price' as const,
        prices: amountsOf(hits, o.prices.rates, o.thresholds),
        ninjaOnly: hits.length > 0 && hits.every(h => h.source === 'ninja') && (r.unique || o.prices.exchangeKnown)
      }
    })
  }])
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
  hidden?: ReadonlySet<number>
  hover: number | null
  peek: boolean
  client: { w: number, h: number }
  viewport: { w: number, h: number }
  prices: RitualPrices
  source: RuneSource
  thresholds: RuneThresholds
}): RitualBadgeView[] {
  if (o.peek || !(o.client.w > 0 && o.client.h > 0)) return []
  const sx = o.viewport.w / o.client.w; const sy = o.viewport.h / o.client.h
  const { prices } = o
  return o.rewards.flatMap((r, key) => {
    if ((o.hover != null && o.hover !== key) || o.hidden?.has(key)) return []
    const hit = labelHit(r, prices, o.source)
    return [{
      key,
      no: key + 1,
      refName: r.items[0],
      x: (r.x + r.w) * sx,
      y: (r.y + r.h) * sy,
      h: r.h * sy,
      status: hit ? 'ok' as const : prices.loading ? 'loading' as const : 'no-price' as const,
      price: hit && amountsOf([hit], prices.rates, o.thresholds)[0]
    }]
  })
}

/** 標籤最多縮到幾成 */
const MIN_SCALE = 0.5

/**
 * 標籤互相不重疊(2026-12-29 使用者要求):由右到左排,會撞到就往上移到對方上緣,但不離開自己的物品;
 * 有任何一枚排不下 → 全部一起縮小再排(維持同一個字級)。`w` / `h` = 畫出來量到的大小,`dy` = 往上移幾 px。
 */
export function spreadRitualBadges (items: ReadonlyArray<{ x: number, y: number, itemH: number, w: number, h: number }>): { scale: number, dy: number[] } {
  const order = items.map((_, i) => i).sort((a, b) => items[b].x - items[a].x || items[b].y - items[a].y)
  const place = (scale: number): { dy: number[], fits: boolean } => {
    const dy = items.map(() => 0)
    const placed: Array<{ l: number, r: number, t: number, b: number }> = []
    let fits = true
    for (const i of order) {
      const { x, y, itemH, w, h } = items[i]
      const l = x - w * scale
      const top = (b: number) => b - h * scale
      const near = placed.filter(p => p.l < x && p.r > l)
      let b = y
      for (;;) {
        const hit = near.filter(p => p.t < b - 0.01 && p.b > top(b) + 0.01)
        if (!hit.length) break
        b = Math.min(...hit.map(p => p.t))
        if (top(b) < y - itemH - 0.01) { b = y; fits = false; break }
      }
      dy[i] = y - b
      placed.push({ l, r: x, t: top(b), b })
    }
    return { dy, fits }
  }
  for (let k = 20; ; k--) {
    const scale = k / 20
    const { dy, fits } = place(scale)
    if (fits || scale <= MIN_SCALE) return { scale, dy }
  }
}
