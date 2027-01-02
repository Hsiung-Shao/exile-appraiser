/**
 * 2026-11-30 懸浮選單「物價追蹤」的純函式(使用者要求移植;`FloatMenuPriceTrack.vue` 用,`renderer/test/price-track.test.ts` 測)。
 *
 * 移植自 cxloi/Exiled-Exchange-2 `feature/stash-search-hyperlink`(e7d07d6)的
 * `renderer/src/web/price-track/{widget.ts,PriceTrackPanel.vue}`(Exiled Exchange 2,MIT):
 * 分組、每組上限(傳奇 ×2)的「最貴」清單、釘選、顯示單位切換、名稱搜尋、
 * 點物品名稱 = 倉庫搜尋(上游 `stashSearch`;上游只在收合時點已釘選的列才搜尋,這裡只有名稱像連結、列本身不可點,釘選用列尾的圖釘鈕)。
 *
 * 與上游不同處(exile-appraiser):
 * - 上游用 PoE2 items.ndjson 掃出「要追蹤的物品」再逐筆查價;這裡直接走 poe.ninja 快照(`usePoeninja().snapshot`,
 *   與市況列同一份)的鍵 —— 快照裡的都是有價格的,兩代通用(上游只有 PoE2)。名稱 / 圖示再用目前資料集的
 *   `ITEM_BY_REF(ns, refName)` 換成客戶端語言(查不到 → 英文名、沒有圖示;exchange 類依序試 ITEM / GEM / 命運卡,
 *   PoE1 穢生傳奇去掉 `Foulborn ` 查原傳奇再加客戶端語言的前綴)。
 * - 分組 = poe.ninja 類別(快照 `t`;`Unique*` 併成一組),不是 items.ndjson 的 craftable.category。
 * - 釘選存 poe.ninja 鍵(語言無關,守則 2),兩代各一份(`priceTrack.poe1 / poe2`)。
 * - 價格一律 chaos(快照單位)運算,換算只在顯示時做。
 *
 * 只 import 型別(renderer vitest 沒有別名)。
 */
import type { NinjaGame, NinjaSnapshot } from '@exile-appraiser/core/ninja'

export type TrackUnit = 'auto' | 'chaos' | 'div' | 'exalted'
/** 單位切換的選項(上游 DISPLAY_UNITS;PoE1 沒有崇高石計價) */
export const TRACK_UNITS: Record<NinjaGame, readonly TrackUnit[]> = {
  poe1: ['auto', 'chaos', 'div'],
  poe2: ['auto', 'exalted', 'chaos', 'div']
}

export interface PriceTrackEntry {
  /** poe.ninja 快照鍵(`currency|Divine Orb`、`unique|Headhunter|Leather Belt`…) */
  key: string
}

export interface PriceTrackConfig {
  /** 懸浮選單物價追蹤開關(標題列 toggle;預設關,使用者 2026-11-30 裁定;使用者切過就照存檔,不自動重置) */
  enabled: boolean
  poe1: PriceTrackEntry[]
  poe2: PriceTrackEntry[]
  unit: TrackUnit
  /** 「最貴」每組幾筆(傳奇 ×2;上游 `limit` 預設 10、傳奇 `topLimit: 20`) */
  limit: number
  /** 2026-12-02:懸浮選單「全部」一次看得到幾列釘選,多的捲動(使用者要求預設 5、可調) */
  menuRows: number
}

export const PRICE_TRACK_MAX_ENTRIES = 100
export const PRICE_TRACK_LIMIT_DEFAULT = 10
export const PRICE_TRACK_MENU_ROWS_DEFAULT = 5
export const PRICE_TRACK_MENU_ROWS_MAX = 20

export function defaultPriceTrack (): PriceTrackConfig {
  return { enabled: false, poe1: [], poe2: [], unit: 'auto', limit: PRICE_TRACK_LIMIT_DEFAULT, menuRows: PRICE_TRACK_MENU_ROWS_DEFAULT }
}

/** 設定檔沒有這欄 → 預設;純量欄位壞值逐欄回預設。釘選清單是本程式自己寫的(全新功能,沒有舊格式),只確認是陣列 */
export function normPriceTrack (v: unknown): PriceTrackConfig {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const d = defaultPriceTrack()
  const unit = TRACK_UNITS.poe2.includes(o.unit as TrackUnit) ? o.unit as TrackUnit : d.unit
  const limit = typeof o.limit === 'number' && Number.isFinite(o.limit) ? Math.min(50, Math.max(1, Math.floor(o.limit))) : d.limit
  const menuRows = typeof o.menuRows === 'number' && Number.isFinite(o.menuRows) ? Math.min(PRICE_TRACK_MENU_ROWS_MAX, Math.max(1, Math.floor(o.menuRows))) : d.menuRows
  const entries = (x: unknown): PriceTrackEntry[] => Array.isArray(x) ? x as PriceTrackEntry[] : []
  return { enabled: o.enabled === true, poe1: entries(o.poe1), poe2: entries(o.poe2), unit, limit, menuRows }
}

/** 這一代可用的單位(PoE1 設了崇高石 → 自動) */
export function unitFor (game: NinjaGame, unit: TrackUnit): TrackUnit {
  return TRACK_UNITS[game].includes(unit) ? unit : 'auto'
}

// ---- 快照鍵 ----

export interface TrackKey {
  kind: 'currency' | 'card' | 'gem' | 'unique' | 'map'
  /** items.ndjson namespace(`ITEM_BY_REF` 用) */
  ns: 'ITEM' | 'DIVINATION_CARD' | 'GEM' | 'UNIQUE'
  /** 英文名(refName) */
  name: string
  /** 傳奇基底英文名 */
  base?: string
  links6?: boolean
  gem?: { level: number, quality: number, corrupted: boolean }
  tier?: number
}

/** 快照鍵 → 種類 / 英文名(格式見 core `ninja/keys.ts`);認不得 → null */
export function parseTrackKey (key: string): TrackKey | null {
  const bar = key.indexOf('|')
  if (bar <= 0) return null
  const kind = key.slice(0, bar)
  const rest = key.slice(bar + 1)
  if (!rest) return null
  switch (kind) {
    case 'currency': return { kind, ns: 'ITEM', name: rest }
    case 'card': return { kind, ns: 'DIVINATION_CARD', name: rest }
    case 'gem': {
      const m = /^(.+)\|(\d+)\|(\d+)(\|c)?$/.exec(rest)
      return m ? { kind, ns: 'GEM', name: m[1], gem: { level: Number(m[2]), quality: Number(m[3]), corrupted: Boolean(m[4]) } } : null
    }
    case 'unique': {
      let r = rest
      const links6 = r.endsWith('|6L')
      if (links6) r = r.slice(0, -3)
      const b = r.lastIndexOf('|')
      if (b <= 0) return null
      return { kind, ns: 'UNIQUE', name: r.slice(0, b), base: r.slice(b + 1), links6 }
    }
    case 'map': {
      const m = /^(.+)\|T(\d+)$/.exec(rest)
      return m ? { kind, ns: 'ITEM', name: m[1], tier: Number(m[2]) } : null
    }
    default: return null
  }
}

// ---- 分組 ----

export const TRACK_UNIQUE_GROUP = 'Unique'

/** poe.ninja 類別 → 分組(`UniqueArmour` / `UniqueWeapons`… 併成一組) */
export function trackGroupOf (type: string): string {
  return type.startsWith('Unique') ? TRACK_UNIQUE_GROUP : type
}

/** 分組顯示順序(其餘依出現順序排在後面);i18n 鍵 `ppz.track.cat.<分組>` */
export const TRACK_GROUP_ORDER: Record<NinjaGame, readonly string[]> = {
  poe1: ['Currency', 'Fragment', 'Essence', 'Fossil', 'Resonator', 'Oil', 'DeliriumOrb', 'Omen', 'Tattoo', 'Runegraft', 'Thread',
    'DivinationCard', 'SkillGem', 'Map', TRACK_UNIQUE_GROUP],
  poe2: ['Currency', 'Fragments', 'Abyss', 'UncutGems', 'LineageSupportGems', 'Essences', 'SoulCores', 'Idols', 'Runes', 'Ritual',
    'Expedition', 'Delirium', 'Breach', 'Verisium', 'Forgemarks', TRACK_UNIQUE_GROUP]
}

/** 快照裡實際有的分組,依 `TRACK_GROUP_ORDER` 排 */
export function trackGroupsOf (game: NinjaGame, rows: readonly TrackRow[]): string[] {
  const have = new Set(rows.map(r => r.group))
  const order = TRACK_GROUP_ORDER[game]
  const out = order.filter(g => have.has(g))
  for (const g of have) if (!order.includes(g)) out.push(g)
  return out
}

// ---- 列 ----

export interface TrackTrend {
  /** 7 天走勢(漲跌 %;點數 < 2 → []) */
  points: number[]
  change: number | null
  tone: 'up' | 'down' | 'const'
  drawMin: number
  drawMax: number
}

/** 快照的 `s` / `sc` → 走勢小圖(y 範圍同市況列 market-rate.ts:上下各留一個標準差,0 時留 1) */
export function trendOf (raw: ReadonlyArray<number | null> | undefined, rawChange: number | undefined): TrackTrend {
  const points = (raw ?? []).filter((p): p is number => typeof p === 'number' && Number.isFinite(p))
  if (points.length < 2) return { points: [], change: null, tone: 'const', drawMin: 0, drawMax: 0 }
  const change = typeof rawChange === 'number' && Number.isFinite(rawChange) ? rawChange : points[points.length - 1]
  const mean = points.reduce((a, b) => a + b, 0) / points.length
  const sd = Math.sqrt(points.map(x => (x - mean) ** 2).reduce((a, b) => a + b, 0) / (points.length - 1))
  return {
    points,
    change,
    tone: change === 0 ? 'const' : change > 0 ? 'up' : 'down',
    drawMin: Math.min(...points) - (sd || 1),
    drawMax: Math.max(...points) + (sd || 1)
  }
}

/** 顯示用的計價通貨(`trackAmount` / `autoCurrency` 的單位) */
export type TrackCurrency = Exclude<TrackUnit, 'auto'>

const DIVINE_KEY = 'currency|Divine Orb'
const EXALTED_KEY = 'currency|Exalted Orb'
const CHAOS_KEY = 'currency|Chaos Orb'
/** 走勢序列(漲跌 %);`zero` = 計價基準自己(恆為 0) */
type Series = { s: ReadonlyArray<number | null>, sc?: number } | 'zero'

function seriesOf (e: Prices[string] | undefined): Series | null {
  return e && Array.isArray(e.s) ? { s: e.s, sc: e.sc } : null
}
/** 以 A 計的 B 漲 p% → 以 B 計的 A 漲跌 %(同 market-rate.ts `invertChange`) */
function invert (p: number): number {
  return p === 0 ? 0 : (1 / (1 + p / 100) - 1) * 100
}

/**
 * poe.ninja 每列走勢的計價基準:PoE1 混沌石、PoE2 神聖石。基準自己那列例外,是對另一種通貨
 * (PoE2 神聖石對混沌石,見 market-rate.ts;PoE1 混沌石對神聖石,錄製檔 −1.01% = 神聖石 +1.02% 反算)。
 * 這一列「以基準計」的走勢;基準自己 = 'zero'。
 */
function rowSeries (game: NinjaGame, prices: Prices, key: string): Series | null {
  if (key === (game === 'poe2' ? DIVINE_KEY : CHAOS_KEY)) return 'zero'
  return seriesOf(prices[key])
}
/** 顯示單位「以基準計」的走勢(換算分母) */
function unitSeries (game: NinjaGame, prices: Prices, cur: TrackCurrency): Series | null {
  if (game === 'poe1') {
    if (cur === 'chaos') return 'zero'
    return cur === 'div' ? seriesOf(prices[DIVINE_KEY]) : null
  }
  if (cur === 'div') return 'zero'
  if (cur === 'exalted') return seriesOf(prices[EXALTED_KEY])
  // 混沌石以神聖石計 = 神聖石那列(神聖石以混沌石計)反算
  const d = seriesOf(prices[DIVINE_KEY])
  if (!d || d === 'zero') return null
  return { s: d.s.map(p => p == null ? null : invert(p)), sc: d.sc == null ? undefined : invert(d.sc) }
}

const at = (x: Series, i: number): number | null => x === 'zero' ? 0 : (x.s[i] ?? null)
/** 以基準計:物品漲 a%、顯示單位漲 u% → 物品以顯示單位計的漲跌 % */
const ratio = (a: number, u: number): number => u === 0 ? a : ((1 + a / 100) / (1 + u / 100) - 1) * 100  // 單位 = 基準時照原值(不引入浮點誤差)

/**
 * 走勢換成**目前顯示的單位**計價,與市況列同一套反算。
 * 例:PoE2 神聖石以崇高石顯示 = 崇高石那列反算 = 市況列;PoE1 以神聖石顯示 = 物品(混沌計)÷ 神聖石(混沌計)。
 * 換算需要的那一列沒有走勢 → 沒有走勢(不畫圖,不拿別的基準充數)。
 */
export function trackTrendIn (game: NinjaGame, prices: Prices | null | undefined, key: string, cur: TrackCurrency): TrackTrend {
  const a = prices ? rowSeries(game, prices, key) : null
  const u = prices ? unitSeries(game, prices, cur) : null
  return trendOfRatio(a, u)
}

function trendOfRatio (a: Series | null, u: Series | null): TrackTrend {
  if (!a || !u) return trendOf(undefined, undefined)
  const n = Math.max(a === 'zero' ? 0 : a.s.length, u === 'zero' ? 0 : u.s.length) || (a === 'zero' && u === 'zero' ? 7 : 0)
  const points: Array<number | null> = []
  for (let i = 0; i < n; i++) {
    const pa = at(a, i)
    const pu = at(u, i)
    points.push(pa == null || pu == null ? null : ratio(pa, pu))
  }
  const ca = a === 'zero' ? 0 : a.sc
  const cu = u === 'zero' ? 0 : u.sc
  return trendOf(points, ca != null && cu != null ? ratio(ca, cu) : undefined)
}

/** 2026-12-19 匯率列:A 以 B 計的走勢(兩個都是快照鍵;主要通貨的走勢來源同 `unitSeries`)。少了其中一個 → 沒有走勢 */
export function trendBetween (game: NinjaGame, prices: Prices, a: string, b: string): TrackTrend {
  const main: Record<string, TrackCurrency> = { [DIVINE_KEY]: 'div', [EXALTED_KEY]: 'exalted', [CHAOS_KEY]: 'chaos' }
  const of = (key: string) => (main[key] && unitSeries(game, prices, main[key])) || rowSeries(game, prices, key)
  return trendOfRatio(of(a), of(b))
}

/** 名稱 / 圖示查詢(目前資料集的 `ITEM_BY_REF(ns, refName)[0]`);查不到 → undefined */
export type TrackLookup = (ns: string, refName: string) => { name: string, icon?: string } | undefined

export interface TrackRow {
  key: string
  info: TrackKey
  /** 分組('' = 快照裡沒有這個鍵) */
  group: string
  /** 客戶端語言名稱(查不到 = 英文名);倉庫搜尋送這個 */
  name: string
  icon: string
  /** 傳奇基底名(客戶端語言);只在同名傳奇有好幾種基底時給 */
  baseName?: string
  /** chaos 價(0 = 快照沒有價格) */
  chaos: number
  lowConfidence: boolean
}

type Prices = NinjaSnapshot['prices']

/** 每份快照建一次:同名傳奇有幾個基底(決定要不要顯示基底) */
const uniqueBaseCount = new WeakMap<Prices, Map<string, number>>()
function baseCountOf (prices: Prices, name: string): number {
  let m = uniqueBaseCount.get(prices)
  if (!m) {
    m = new Map()
    for (const k of Object.keys(prices)) {
      if (!k.startsWith('unique|') || k.endsWith('|6L')) continue
      const info = parseTrackKey(k)
      if (info) m.set(info.name, (m.get(info.name) ?? 0) + 1)
    }
    uniqueBaseCount.set(prices, m)
  }
  return m.get(name) ?? 0
}

function hasIcon (icon: string | undefined): icon is string {
  return Boolean(icon) && icon !== '%NOT_FOUND%'
}

/** exchange 類(`currency|` / `card|`)的鍵不分 namespace:PoE2 傳承輔助寶石在 items.ndjson 是 GEM,其餘多半是 ITEM */
const EXCHANGE_NS: readonly TrackKey['ns'][] = ['ITEM', 'GEM', 'DIVINATION_CARD']
/** PoE1 3.30 穢生傳奇:poe.ninja 名稱 = `Foulborn <傳奇名>`,items.ndjson 只有原傳奇 */
const FOULBORN_EN = 'Foulborn '

function lookupOf (info: TrackKey, lookup: TrackLookup): { hit: ReturnType<TrackLookup>, foulborn: boolean } {
  if (info.kind === 'currency' || info.kind === 'card') {
    for (const ns of [info.ns, ...EXCHANGE_NS.filter(n => n !== info.ns)]) {
      const hit = lookup(ns, info.name)
      if (hit) return { hit, foulborn: false }
    }
    return { hit: undefined, foulborn: false }
  }
  const hit = lookup(info.ns, info.name)
  if (!hit && info.kind === 'unique' && info.name.startsWith(FOULBORN_EN)) {
    const base = lookup('UNIQUE', info.name.slice(FOULBORN_EN.length))
    if (base) return { hit: base, foulborn: true }
  }
  return { hit, foulborn: false }
}

/**
 * 一個鍵 → 列(快照沒有這個鍵也回一列:chaos 0,釘選過的物品才能取消釘選);鍵認不得 → null。
 * `foulbornPrefix` = 客戶端語言的穢生前綴(PoE1 client_strings `FOULBORN_NAME`;繁中「穢生 」)。
 */
export function trackRowOf (prices: Prices | null | undefined, key: string, lookup: TrackLookup, foulbornPrefix = FOULBORN_EN): TrackRow | null {
  const info = parseTrackKey(key)
  if (!info) return null
  const e = prices?.[key]
  const { hit, foulborn } = lookupOf(info, lookup)
  const row: TrackRow = {
    key,
    info,
    group: e ? trackGroupOf(e.t) : '',
    name: hit?.name ? (foulborn ? foulbornPrefix + hit.name : hit.name) : info.name,
    icon: hasIcon(hit?.icon) ? hit.icon : '',
    chaos: e && e.c > 0 ? e.c : 0,
    lowConfidence: e?.lc === true
  }
  if (info.kind === 'unique' && info.base && prices && baseCountOf(prices, info.name) > 1) {
    row.baseName = lookup('ITEM', info.base)?.name || info.base
  }
  return row
}

/**
 * 快照全部有價格的列(搜尋 / 「最貴」用)。同一份快照 + 同一個 `tag`(遊戲|資料語言)只建一次(模組層級:收起再叫出不重算)。
 */
let allCache: { prices: Prices, tag: string, rows: TrackRow[] } | null = null
export function trackRowsOf (snap: Pick<NinjaSnapshot, 'prices'> | null | undefined, lookup: TrackLookup, tag: string, foulbornPrefix = FOULBORN_EN): TrackRow[] {
  if (!snap) return []
  tag += '|' + foulbornPrefix
  if (allCache && allCache.prices === snap.prices && allCache.tag === tag) return allCache.rows
  const rows: TrackRow[] = []
  for (const [key, e] of Object.entries(snap.prices)) {
    if (!(e.c > 0)) continue
    const row = trackRowOf(snap.prices, key, lookup, foulbornPrefix)
    if (row) rows.push(row)
  }
  allCache = { prices: snap.prices, tag, rows }
  return rows
}

/** 上游 topRows:去掉 0、依價格排、每組最多 `limit` 筆(傳奇 ×2),各組合併 */
export function topTrackRows (rows: readonly TrackRow[], group: string, limit: number): TrackRow[] {
  const sorted = rows.filter(r => r.chaos > 0 && (group === 'all' || r.group === group)).sort((a, b) => b.chaos - a.chaos)
  const taken = new Map<string, number>()
  return sorted.filter((r) => {
    const cap = r.group === TRACK_UNIQUE_GROUP ? limit * 2 : limit
    const used = taken.get(r.group) ?? 0
    if (used >= cap) return false
    taken.set(r.group, used + 1)
    return true
  })
}

function normText (s: string): string {
  return s.normalize('NFKC').toLowerCase()
}

/** 上游搜尋:空白分開的每個字都要出現在名稱 / 英文名 / 基底;依價格排、最多 `max` 筆 */
export function searchTrackRows (rows: readonly TrackRow[], group: string, query: string, max = 30): TrackRow[] {
  const words = normText(query).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return rows
    .filter((r) => {
      if (group !== 'all' && r.group !== group) return false
      const hay = normText(`${r.name} ${r.info.name} ${r.baseName ?? ''} ${r.info.base ?? ''}`)
      return words.every(w => hay.includes(w))
    })
    .sort((a, b) => b.chaos - a.chaos)
    .slice(0, max)
}

/** 釘選 / 取消釘選(就地改陣列;上限 `PRICE_TRACK_MAX_ENTRIES`)。回傳之後是否為釘選 */
export function togglePinned (entries: PriceTrackEntry[], key: string): boolean {
  const i = entries.findIndex(e => e.key === key)
  if (i >= 0) { entries.splice(i, 1); return false }
  if (entries.length >= PRICE_TRACK_MAX_ENTRIES) return false
  entries.push({ key })
  return true
}

export interface TrackRates { divineRate?: number | null, exaltedRate?: number | null }

/** chaos → 指定單位(沒有匯率 → null,畫面改用自動) */
export function trackAmount (chaos: number, unit: Exclude<TrackUnit, 'auto'>, rates: TrackRates): number | null {
  if (unit === 'chaos') return chaos
  const rate = unit === 'div' ? rates.divineRate : rates.exaltedRate
  return rate && rate > 0 ? chaos / rate : null
}
