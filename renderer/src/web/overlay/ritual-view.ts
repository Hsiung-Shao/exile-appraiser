/**
 * PoE2 祭祀面板價格徽章的純邏輯(`RitualPrices.vue` 用;`renderer/test/ritual-prices.test.ts` 測)。
 * 價格 = poe.ninja 快照:傳奇以一般底材計(符鍛 / 符煉底材不算),其他物品一個的單價。
 * 灰色圖示分不出的多個候選 → 顯示最低–最高,游標停上去逐一列出。
 */
import type { NinjaSnapshot } from '@exile-appraiser/core/ninja'
import type { RitualScanEvent } from '@ipc/types'
import { formatAmount, pickUnit, priceTier, type PriceTier, type RuneThresholds } from './runeshape-view'

/** `unit` = 英文代稱(ex / div / c),直接顯示(2026-12-28 使用者裁定:中文太寬,擋到圖示) */
export interface RitualAmount { value: string, unit: string }
export interface RitualCandidate { refName: string, name: string, price?: RitualAmount, lowConfidence: boolean }
export interface RitualBadgeView {
  key: number
  /** CSS px:物品右緣、水平中心、下緣、寬 */
  right: number
  center: number
  top: number
  width: number
  status: 'ok' | 'no-price' | 'loading'
  price?: RitualAmount
  tier: PriceTier
  lowConfidence: boolean
  hovered: boolean
  candidates: RitualCandidate[]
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

export function layoutRitualBadges (o: {
  rewards: RitualScanEvent['rewards']
  hover: number | null
  peek: boolean
  client: { w: number, h: number }
  viewport: { w: number, h: number }
  /** null = 還沒載入 */
  snap: Snap | null
  nameOf: (refName: string, unique: boolean) => string | undefined
  thresholds: RuneThresholds
}): RitualBadgeView[] {
  if (o.peek || !(o.client.w > 0 && o.client.h > 0)) return []
  const sx = o.viewport.w / o.client.w; const sy = o.viewport.h / o.client.h
  const { snap } = o
  const rates = { exalted: snap?.exaltedRate ?? undefined, divine: snap?.divineRate ?? undefined }
  const span = (h: Hit): RitualAmount => {
    const top = pickUnit(h.high, rates)
    const low = formatAmount(h.low * top.value / h.high); const high = formatAmount(top.value)
    return { value: low === high ? high : `${low}–${high}`, unit: top.unit }
  }
  return o.rewards.flatMap((r, key) => {
    if (o.hover != null && o.hover !== key) return []
    const hits = r.items.map(i => snap ? ritualPriceOf(snap, i, r.unique) : null)
    const known = hits.filter((h): h is Hit => h != null)
    const all: Hit | null = known.length ? { low: Math.min(...known.map(h => h.low)), high: Math.max(...known.map(h => h.high)), lc: known.some(h => h.lc) } : null
    return [{
      key,
      right: (r.x + r.w) * sx,
      center: (r.x + r.w / 2) * sx,
      top: (r.y + r.h) * sy,
      width: r.w * sx,
      status: all ? 'ok' as const : snap ? 'no-price' as const : 'loading' as const,
      ...(all ? { price: span(all) } : {}),
      tier: priceTier(all && snap?.exaltedRate ? all.high / snap.exaltedRate : undefined, o.thresholds),
      // 有候選查不到價格時,範圍不完整,一樣標「?」
      lowConfidence: all != null && (all.lc || known.length < hits.length),
      hovered: o.hover === key,
      candidates: r.items.map((refName, i) => ({ refName, name: o.nameOf(refName, r.unique) ?? refName, ...(hits[i] ? { price: span(hits[i]!) } : {}), lowConfidence: hits[i]?.lc ?? false }))
    }]
  })
}
