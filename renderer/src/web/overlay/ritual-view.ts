/**
 * PoE2 祭祀面板價格徽章的純邏輯(`RitualPrices.vue` 用;`renderer/test/ritual-prices.test.ts` 測)。
 * 價格 = poe.ninja 快照:傳奇以一般底材計(符鍛 / 符煉底材不算),其他物品一個的單價。
 * 灰色圖示分不出的多個候選 → 顯示最低–最高。
 * 標籤只有編號 + 價格(2026-12-28 使用者裁定不放名稱);名稱在面板旁邊的清單,用同一個編號對(2026-12-29 使用者要求)。
 */
import type { NinjaSnapshot } from '@exile-appraiser/core/ninja'
import type { RitualScanEvent } from '@ipc/types'
import { formatAmount, pickUnit, priceTier, type PriceTier, type RuneThresholds } from './runeshape-view'

/** `unit` = 英文代稱(ex / div / c),直接顯示(2026-12-28 使用者裁定:中文太寬,擋到圖示) */
export interface RitualAmount { value: string, unit: string }
export interface RitualBadgeView {
  key: number
  /** 編號(1 起,跟清單相同;遊戲的擺放順序 = 一欄一欄由上往下) */
  no: number
  /** 第一個可能的物品(英文;只當 DOM 標記) */
  refName: string
  /** CSS px:物品中心、寬 */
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

/** 換成好讀的單位;範圍兩端用同一種單位 */
function amountOf (h: Hit, snap: Snap): RitualAmount {
  const top = pickUnit(h.high, { exalted: snap.exaltedRate ?? undefined, divine: snap.divineRate ?? undefined })
  const low = formatAmount(h.low * top.value / h.high); const high = formatAmount(top.value)
  return { value: low === high ? high : `${low}–${high}`, unit: top.unit }
}
const tierOf = (h: Hit | null, snap: Snap | null, thresholds: RuneThresholds): PriceTier =>
  priceTier(h && snap?.exaltedRate ? h.high / snap.exaltedRate : undefined, thresholds)

export interface RitualListLine { name: string, status: RitualBadgeView['status'], price?: RitualAmount, tier: PriceTier, lowConfidence: boolean }
export interface RitualListRow { key: number, no: number, hovered: boolean, lines: RitualListLine[], /** 還有幾種可能沒列出 */ more: number }

const LIST_LINES = 3
/** 超過這麼多件:每件只佔一行(分不出的寫「第一種 +N」與價格範圍) */
const LIST_CROWDED = 12
/** 一欄最多幾列,再多就分欄(不超出畫面) */
export const LIST_ROWS = 24

/** 可能的物品合起來的價格;`lc` = 有的查不到或成交筆數少 */
function spanOf (r: RitualScanEvent['rewards'][number], snap: Snap | null): Hit | null {
  const known = snap ? r.items.map(i => ritualPriceOf(snap, i, r.unique)).filter((h): h is Hit => h != null) : []
  return known.length
    ? { low: Math.min(...known.map(h => h.low)), high: Math.max(...known.map(h => h.high)), lc: known.length < r.items.length || known.some(h => h.lc) }
    : null
}

/** 面板旁的清單:一件一列;灰色分不出的把可能的物品各列一行 */
export function ritualList (o: {
  rewards: RitualScanEvent['rewards']
  hover: number | null
  snap: Snap | null
  thresholds: RuneThresholds
  nameOf: (refName: string, unique: boolean) => string | undefined
}): RitualListRow[] {
  const cap = o.rewards.length > LIST_CROWDED ? 1 : LIST_LINES
  return o.rewards.map((r, key) => ({
    key,
    no: key + 1,
    hovered: o.hover === key,
    more: Math.max(0, r.items.length - cap),
    lines: r.items.slice(0, cap).map(ref => {
      const h = cap === 1 ? spanOf(r, o.snap) : o.snap ? ritualPriceOf(o.snap, ref, r.unique) : null
      return {
        name: o.nameOf(ref, r.unique) ?? ref,
        status: h ? 'ok' as const : o.snap ? 'no-price' as const : 'loading' as const,
        ...(h ? { price: amountOf(h, o.snap!) } : {}),
        tier: tierOf(h, o.snap, o.thresholds),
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
  /** null = 還沒載入 */
  snap: Snap | null
  thresholds: RuneThresholds
}): RitualBadgeView[] {
  if (o.peek || !(o.client.w > 0 && o.client.h > 0)) return []
  const sx = o.viewport.w / o.client.w; const sy = o.viewport.h / o.client.h
  const { snap } = o
  return o.rewards.flatMap((r, key) => {
    if (o.hover != null && o.hover !== key) return []
    const all = spanOf(r, snap)
    return [{
      key,
      no: key + 1,
      refName: r.items[0],
      x: (r.x + r.w / 2) * sx,
      y: (r.y + r.h / 2) * sy,
      width: r.w * sx,
      status: all ? 'ok' as const : snap ? 'no-price' as const : 'loading' as const,
      ...(all ? { price: amountOf(all, snap!) } : {}),
      tier: tierOf(all, snap, o.thresholds),
      lowConfidence: all?.lc === true
    }]
  })
}
