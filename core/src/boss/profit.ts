/**
 * 王戰收益(2026-12-09 移植 PobTools `pob-zh-engine/host/boss_profit.{h,cpp}`,邏輯逐函式對照):
 * 打一場的期望收益 = Σ(掉率 × 單價) − 門票成本。純資料,不碰網路 / DOM。
 * 掉率出貨在 `data/poe1/boss/boss_drops_poe1.json`(社群統計,見檔內 `source`);價格由呼叫端注入
 * (poe.ninja 價格鍵,格式同 `core/src/ninja/keys.ts`)。
 */

export interface BossDrop {
  priceKey: string
  en: string
  /** 0 < ratePct ≤ 100;0 = 未知(列出,使用者填了才計入) */
  ratePct: number
  /** 來源不是純數字時的原文(「~5」「<0.5」) */
  rateText: string
  /** 掉落群組(「Guaranteed Unique」) */
  note: string
}

export interface BossTicket {
  priceKey: string
  en: string
  qty: number
}

export interface BossVariant {
  name: string
  uber: boolean
  /** 空 = 不需門票:只算收益 */
  tickets: BossTicket[]
  drops: BossDrop[]
}

export interface Boss {
  key: string
  en: string
  /** 空 = 沒有官方譯名:顯示英文 */
  zh: string
  variants: BossVariant[]
}

export interface BossDb {
  source: string
  bosses: Boss[]
}

export type LoadResult = { ok: true, db: BossDb } | { ok: false, err: string }

function need<T> (cond: unknown, msg: string, v: T): T {
  if (!cond) throw new Error(msg)
  return v
}
function reqStr (o: Record<string, unknown>, k: string): string {
  const v = o[k]
  return need(typeof v === 'string', `${k} 不是字串`, v as string)
}
function reqNum (o: Record<string, unknown>, k: string): number {
  const v = o[k]
  return need(typeof v === 'number' && Number.isFinite(v), `${k} 不是數字`, v as number)
}
function optStr (o: Record<string, unknown>, k: string): string {
  const v = o[k]
  if (v === undefined) return ''
  return need(typeof v === 'string', `${k} 不是字串`, v as string)
}
function reqArr (o: Record<string, unknown>, k: string): Array<Record<string, unknown>> {
  const v = o[k]
  need(Array.isArray(v), `缺 ${k} 陣列`, 0)
  for (const e of v as unknown[]) need(e != null && typeof e === 'object' && !Array.isArray(e), `${k} 的元素不是物件`, 0)
  return v as Array<Record<string, unknown>>
}

/** 格式錯、欄位缺 / 型別錯、掉率在 [0,100] 外、qty ≤ 0、王 key 重複 → 失敗(db 不給)。 */
export function loadBossDb (text: string): LoadResult {
  try {
    const j = JSON.parse(text) as unknown
    need(j != null && typeof j === 'object' && !Array.isArray(j), '根不是物件', 0)
    const root = j as Record<string, unknown>
    const out: BossDb = { source: reqStr(root, 'source'), bosses: [] }
    const seen = new Set<string>()
    for (const jb of reqArr(root, 'bosses')) {
      const b: Boss = { key: reqStr(jb, 'key'), en: reqStr(jb, 'en'), zh: optStr(jb, 'zh'), variants: [] }
      if (seen.has(b.key)) throw new Error('duplicate boss key: ' + b.key)
      seen.add(b.key)
      for (const jv of reqArr(jb, 'variants')) {
        const uber = jv.uber
        const v: BossVariant = { name: reqStr(jv, 'name'), uber: uber === undefined ? false : need(typeof uber === 'boolean', 'uber 不是布林', uber as boolean), tickets: [], drops: [] }
        for (const jt of reqArr(jv, 'tickets')) {
          const t: BossTicket = { priceKey: reqStr(jt, 'priceKey'), en: reqStr(jt, 'en'), qty: reqNum(jt, 'qty') }
          if (!(t.qty > 0)) throw new Error('ticket qty <= 0: ' + t.en)
          v.tickets.push(t)
        }
        for (const jd of reqArr(jv, 'drops')) {
          const d: BossDrop = { priceKey: reqStr(jd, 'priceKey'), en: reqStr(jd, 'en'), ratePct: reqNum(jd, 'ratePct'), rateText: optStr(jd, 'rateText'), note: optStr(jd, 'note') }
          if (!(d.ratePct >= 0 && d.ratePct <= 100)) throw new Error('drop rate outside [0,100]: ' + d.en) // 0 = 未知
          v.drops.push(d)
        }
        b.variants.push(v)
      }
      out.bosses.push(b)
    }
    return { ok: true, db: out }
  } catch (e) {
    return { ok: false, err: e instanceof Error ? e.message : String(e) }
  }
}

/** `<boss.key>|<variant.name>`:每個變體存東西的鍵 */
export function bossVariantId (b: Boss, v: BossVariant): string {
  return b.key + '|' + v.name
}

/** 王清單的欄數(排序存 ±(欄 + 1)) */
export const BOSS_SORT_COLS = 7

/** 使用者蓋過出貨數字的部分(存 `userData/boss_profit_ui.json`)。 */
export interface BossOverrides {
  /** priceKey → 每個幾 chaos(同一物品在所有王共用一個手動價) */
  price: Record<string, number>
  /** `<variantId>|<drop.en>` → 百分比 */
  rate: Record<string, number>
  /** variantId → 一場幾秒 */
  killSeconds: Record<string, number>
  /** 王清單排序,最重要的在前:欄 + 1,負 = 由大到小 */
  sort: number[]
}

export function emptyBossOverrides (): BossOverrides {
  return { price: {}, rate: {}, killSeconds: {}, sort: [] }
}

export function serializeBossOverrides (o: BossOverrides): string {
  return JSON.stringify({ price: o.price, rate: o.rate, killSeconds: o.killSeconds, sort: o.sort }, null, 1)
}

/** 逐筆讀:一筆壞值(手改、inf 存成 null)不會讓其他覆寫一起失效。整份不是 JSON → null。 */
export function parseBossOverrides (text: string): BossOverrides | null {
  let j: unknown
  try { j = JSON.parse(text) } catch { return null }
  if (j == null || typeof j !== 'object' || Array.isArray(j)) return null
  const root = j as Record<string, unknown>
  const out = emptyBossOverrides()
  const obj = (k: string): Record<string, unknown> => {
    const v = root[k]
    return v != null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}
  }
  for (const [k, v] of Object.entries(obj('price'))) if (typeof v === 'number' && Number.isFinite(v)) out.price[k] = v
  for (const [k, v] of Object.entries(obj('rate'))) if (typeof v === 'number' && Number.isFinite(v)) out.rate[k] = v
  for (const [k, v] of Object.entries(obj('killSeconds'))) if (typeof v === 'number' && Number.isInteger(v)) out.killSeconds[k] = v
  if (Array.isArray(root.sort)) {
    for (const c of root.sort) {
      if (typeof c === 'number' && Number.isInteger(c) && c !== 0 && c >= -BOSS_SORT_COLS && c <= BOSS_SORT_COLS) out.sort.push(c)
    }
  }
  return out
}

/** 「重置此王修改」:清這個變體的掉率、擊殺耗時,以及它的掉落與門票的單價。 */
export function resetBossVariantOverrides (o: BossOverrides, b: Boss, v: BossVariant): void {
  const vid = bossVariantId(b, v)
  delete o.killSeconds[vid]
  for (const d of v.drops) {
    delete o.rate[vid + '|' + d.en] // 精確鍵:「Boss|Regular2|…」不受影響
    delete o.price[d.priceKey]
  }
  for (const t of v.tickets) delete o.price[t.priceKey]
}

export type BossPriceSrc = 'market' | 'manual' | 'none'

export interface BossLine {
  priceKey: string
  en: string
  /** 掉落:採用的掉率;門票不用 */
  ratePct: number
  /** 門票:需要幾張;掉落不用 */
  qty: number
  rateManual: boolean
  /** 每個幾 chaos;src = none 時 0 */
  unit: number
  /** 掉落 ratePct/100 × unit;門票 qty × unit */
  value: number
  src: BossPriceSrc
}

export interface BossResult {
  drops: BossLine[]
  tickets: BossLine[]
  /** 只算有價的掉落 */
  revenue: number
  /** 只算有價的門票 */
  ticketCost: number
  profit: number
  hasTicket: boolean
  /** 有門票沒價:利潤偏高、不算 ROI */
  ticketIncomplete: boolean
  unpricedDrops: number
  hasRoi: boolean
  roiPct: number
  hasPerHour: boolean
  profitPerHour: number
}

/** 市價:lookup 有值且不是低信心才算。 */
export interface BossMarketPrice { chaos: number, lowConfidence: boolean }
export type BossPriceLookup = (priceKey: string) => BossMarketPrice | null | undefined

function unitPrice (key: string, lookup: BossPriceLookup | null, o: BossOverrides): { unit: number, src: BossPriceSrc } {
  if (Object.prototype.hasOwnProperty.call(o.price, key)) return { unit: o.price[key], src: 'manual' }
  const p = lookup?.(key)
  if (p && !p.lowConfidence) return { unit: p.chaos, src: 'market' }
  return { unit: 0, src: 'none' }
}

/**
 * 市價只在 lookup 有值且非低信心時算(倉庫估價同規則);其他一律「無報價」——不計入、計數,絕不當 0c。
 * 手動價優先於市價,也能替無報價那列補價。
 */
export function computeBossVariant (b: Boss, v: BossVariant, lookup: BossPriceLookup | null, o: BossOverrides): BossResult {
  const r: BossResult = {
    drops: [], tickets: [], revenue: 0, ticketCost: 0, profit: 0, hasTicket: false, ticketIncomplete: false,
    unpricedDrops: 0, hasRoi: false, roiPct: 0, hasPerHour: false, profitPerHour: 0
  }
  const vid = bossVariantId(b, v)
  for (const d of v.drops) {
    const rk = vid + '|' + d.en
    const manualRate = Object.prototype.hasOwnProperty.call(o.rate, rk)
    const ratePct = manualRate ? o.rate[rk] : d.ratePct
    const { unit, src } = unitPrice(d.priceKey, lookup, o)
    // 沒人知道的掉率加不加都是 0,所以它缺價不算總和的缺口
    if (src === 'none' && ratePct > 0) r.unpricedDrops++
    const value = ratePct / 100 * unit
    r.revenue += value
    r.drops.push({ priceKey: d.priceKey, en: d.en, ratePct, qty: 1, rateManual: manualRate, unit, value, src })
  }
  for (const t of v.tickets) {
    const { unit, src } = unitPrice(t.priceKey, lookup, o)
    if (src === 'none') r.ticketIncomplete = true
    const value = t.qty * unit
    r.ticketCost += value
    r.tickets.push({ priceKey: t.priceKey, en: t.en, ratePct: 0, qty: t.qty, rateManual: false, unit, value, src })
  }
  r.hasTicket = v.tickets.length > 0
  r.profit = r.revenue - r.ticketCost
  r.hasRoi = r.hasTicket && !r.ticketIncomplete && r.ticketCost > 0
  if (r.hasRoi) r.roiPct = r.profit / r.ticketCost * 100
  const ks = o.killSeconds[vid]
  r.hasPerHour = ks !== undefined && ks > 0
  if (r.hasPerHour) r.profitPerHour = r.profit * 3600 / ks
  return r
}

/** 來源的變體名(「Uber Sirus」)是對方自取的標籤:顯示等級;只有一個變體的王不顯示(使用者 2026-11-20 裁定:Uber 不翻、Flawless = 「無暇」)。 */
export function bossVariantLabel (b: Boss, v: BossVariant): string {
  if (b.variants.length < 2) return ''
  if (v.name.startsWith('Flawless')) return '無暇'
  return v.uber ? 'Uber' : '普通'
}

export function bossName (b: Boss): string {
  return b.zh || b.en
}

export function bossRowName (b: Boss, v: BossVariant): string {
  const l = bossVariantLabel(b, v)
  return l ? `${bossName(b)} · ${l}` : bossName(b)
}

/** 排序值:沒有的值(沒有 ROI、沒填擊殺時間、門票缺價時的利潤)不論升降都排最後。 */
export function bossSortValue (r: BossResult, col: number): { has: boolean, v: number } {
  switch (col) {
    case 2: return { has: r.hasRoi, v: r.roiPct }
    case 3: return { has: true, v: r.revenue }
    case 4: return { has: true, v: r.ticketCost }
    case 5: return { has: r.hasPerHour && !r.ticketIncomplete, v: r.profitPerHour }
    case 6: return { has: true, v: r.unpricedDrops + (r.ticketIncomplete ? 1 : 0) }
    default: return { has: !r.ticketIncomplete, v: r.profit }
  }
}

/** 多欄排序(`sort` = ±(欄 + 1),第一個決定、後面的破平手);欄 0 依顯示名稱。穩定。 */
export function sortBossRows<T> (rows: T[], sort: number[], nameOf: (t: T) => string, resultOf: (t: T) => BossResult): T[] {
  const idx = rows.map((r, i) => ({ r, i }))
  idx.sort((a, b) => {
    for (const s of sort) {
      const col = Math.abs(s) - 1
      const asc = s > 0
      if (col === 0) {
        const na = nameOf(a.r); const nb = nameOf(b.r)
        if (na !== nb) return (na < nb ? -1 : 1) * (asc ? 1 : -1)
        continue
      }
      const x = bossSortValue(resultOf(a.r), col)
      const y = bossSortValue(resultOf(b.r), col)
      if (x.has !== y.has) return x.has ? -1 : 1
      if (!x.has || x.v === y.v) continue
      return (x.v < y.v ? -1 : 1) * (asc ? 1 : -1)
    }
    return a.i - b.i
  })
  return idx.map(e => e.r)
}

/**
 * 金額字串(同 PobTools `WhFmt::FormatValue(chaos, true, rate)`):≥ 1 神聖石換成 `x.x d`(≥ 100 d 取整),
 * 其餘 `x.x c`(≥ 1000 取整);`plus` = 正數前加「+」。
 */
export function formatBossMoney (chaos: number, divineRate: number | null | undefined, plus = false): string {
  const mag = Math.abs(chaos)
  let s: string
  if (divineRate && divineRate > 0 && mag >= divineRate) {
    const d = chaos / divineRate
    s = `${mag >= 100 * divineRate ? d.toFixed(0) : d.toFixed(1)} d`
  } else {
    s = `${mag >= 1000 ? chaos.toFixed(0) : chaos.toFixed(1)} c`
  }
  return (plus && chaos > 0 ? '+' : '') + s
}

/** 變體種類(畫面標籤由 UI 依語系翻):單一變體 `''`、`flawless`(無暇)、`uber`、`normal`(普通)。 */
export type BossVariantKind = '' | 'flawless' | 'uber' | 'normal'
export function bossVariantKind (b: Boss, v: BossVariant): BossVariantKind {
  if (b.variants.length < 2) return ''
  if (v.name.startsWith('Flawless')) return 'flawless'
  return v.uber ? 'uber' : 'normal'
}
