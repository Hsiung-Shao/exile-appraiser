/**
 * 輿圖專案的三份目錄(2026-12-09,移植 PobTools `atlas_astrolabes` / `atlas_threads` / `atlas_maps`):
 * 星盤(每個半區一片)、綢帶(地圖裝置 3 格)、主力地圖。規則與 PobTools 相同,搜尋改成子字串比對。
 */
import type { AstrolabePlacement, ThreadSlot } from './persist'
import { stripStatMarkup } from './stat-agg'

const str = (v: unknown) => typeof v === 'string' ? v : ''
const lines = (v: unknown) => Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []

/** 不分大小寫、去空白的子字串比對;回傳分數(0 = 不中,名稱開頭 > 名稱內 > 說明) */
function matchScore (q: string, names: string[], texts: string[] = []): number {
  const needle = q.trim().toLowerCase()
  if (!needle) return 1
  const compact = needle.replace(/\s+/g, '')
  let best = 0
  for (const n of names) {
    const k = n.toLowerCase()
    const kc = k.replace(/\s+/g, '')
    if (k.startsWith(needle) || kc.startsWith(compact)) best = Math.max(best, 100)
    else if (k.includes(needle) || kc.includes(compact)) best = Math.max(best, 50)
  }
  if (best) return best
  for (const t of texts) if (t.toLowerCase().includes(needle)) return 10
  return 0
}

// ---------------- 星盤 ----------------

export interface AtlasQuadrant { id: string, vaultEn: string, vaultZh: string }
export interface AstrolabeDef {
  id: string
  en: string
  zh: string
  mechanic: string
  art: string
  enabled: boolean
  descEn: string[]
  descZh: string[]
}

export type AstrolabePlaceCode = 'ok' | 'unknownRegion' | 'unknownAstrolabe' | 'regionOccupied'

export class AstrolabeDb {
  regions: AtlasQuadrant[] = []
  all: AstrolabeDef[] = []
  source = ''

  static parse (text: string): AstrolabeDb {
    const doc = JSON.parse(text)
    if (doc?.format !== 'pobtools-astrolabes') throw new Error('astrolabes_poe1.json 的 format 欄位不符')
    const db = new AstrolabeDb()
    db.source = str(doc.source)
    for (const r of Array.isArray(doc.regions) ? doc.regions : []) {
      const id = str(r?.id)
      if (!id) continue
      const vaultEn = str(r.vaultEn)
      db.regions.push({ id, vaultEn, vaultZh: str(r.vaultZh) || vaultEn })
    }
    if (!Array.isArray(doc.astrolabes)) throw new Error('astrolabes_poe1.json 缺少 astrolabes 陣列')
    for (const s of doc.astrolabes) {
      const id = str(s?.id); const en = str(s?.en)
      if (!id || !en) continue
      const descEn = lines(s.descEn)
      const descZh = lines(s.descZh)
      db.all.push({ id, en, zh: str(s.zh), mechanic: str(s.mechanic), art: str(s.art), enabled: s.enabled !== false, descEn, descZh: descZh.length ? descZh : descEn })
    }
    if (!db.all.length || !db.regions.length) throw new Error('astrolabes_poe1.json 沒有星盤或半區資料')
    return db
  }

  byId (id: string): AstrolabeDef | undefined { return this.all.find(d => d.id === id) }
  regionById (id: string): AtlasQuadrant | undefined { return this.regions.find(r => r.id === id) }

  canPlace (cur: readonly AstrolabePlacement[], region: string, id: string): { code: AstrolabePlaceCode, occupant?: AstrolabeDef } {
    if (!this.regionById(region)) return { code: 'unknownRegion' }
    if (!this.byId(id)) return { code: 'unknownAstrolabe' }
    const p = cur.find(p => p.region === region)
    if (p) return { code: 'regionOccupied', occupant: this.byId(p.id) }
    return { code: 'ok' }
  }

  /** 丟掉不合規則的配置;note 以「，」開頭(空字串 = 沒動) */
  sanitize (cur: readonly AstrolabePlacement[]): { out: AstrolabePlacement[], note: string } {
    const out: AstrolabePlacement[] = []
    let ur = 0; let ua = 0; let occ = 0
    for (const p of cur) {
      const r = this.canPlace(out, p.region, p.id)
      if (r.code === 'ok') out.push({ ...p })
      else if (r.code === 'unknownRegion') ur++
      else if (r.code === 'unknownAstrolabe') ua++
      else occ++
    }
    let note = ''
    if (ur) note += `，忽略 ${ur} 個未知半區`
    if (ua) note += `，忽略 ${ua} 個未知星盤`
    if (occ) note += `，忽略 ${occ} 個重複配置的半區`
    return { out, note }
  }

  matchScore (d: AstrolabeDef, q: string): number {
    return matchScore(q, [d.zh, d.en], [...d.descZh, ...d.descEn].map(stripStatMarkup))
  }
}

// ---------------- 綢帶 ----------------

export const THREAD_MAX_SLOTS = 3
export const THREAD_MAX_PER_SLOT = 8
export const THREAD_KEYSTONE_BONUS = 2
export const RITUAL_VESSEL_MAX = 3
/** 祭祀綢帶條數門檻(使用者 2026-11-16 遊戲內讀到的;第一格 1 或 2 不確定,取寬鬆值) */
export const RITUAL_VESSEL_THRESHOLDS = [1, 4, 8] as const

export interface ThreadDef { id: string, en: string, zh: string, art: string, mechanic: string, descEn: string[], descZh: string[] }
export interface ThreadRules { singleTypeKeystone: boolean }
export type ThreadPlaceCode = 'ok' | 'unknown' | 'duplicate' | 'keystoneMixed' | 'full'

export function threadMaxCount (rules: ThreadRules): number {
  return THREAD_MAX_PER_SLOT + (rules.singleTypeKeystone ? THREAD_KEYSTONE_BONUS : 0)
}

export function threadClampCount (n: number, rules: ThreadRules): number {
  return Math.min(Math.max(Math.trunc(n) || 1, 1), threadMaxCount(rules))
}

/** 已配置的關鍵天賦「只套用一種綢帶」(英文詞條) */
export function threadSingleTypeFromStats (statsEn: readonly string[]): boolean {
  return statsEn.some(s => s.includes('only apply one type of') && s.includes('Thread'))
}

export class ThreadDb {
  all: ThreadDef[] = []
  source = ''

  static parse (text: string): ThreadDb {
    const doc = JSON.parse(text)
    if (!doc || !Array.isArray(doc.threads)) throw new Error('threads_poe1.json 缺少 threads 陣列')
    const db = new ThreadDb()
    db.source = str(doc.source)
    for (const t of doc.threads) {
      const id = str(t?.id)
      if (!id || db.byId(id)) continue
      db.all.push({ id, en: str(t.en), zh: str(t.zh), art: str(t.art), mechanic: str(t.mechanic), descEn: lines(t.descEn), descZh: lines(t.descZh) })
    }
    if (!db.all.length) throw new Error('threads_poe1.json 沒有任何項目')
    return db
  }

  byId (id: string): ThreadDef | undefined { return this.all.find(d => d.id === id) }

  canPlace (cur: readonly ThreadSlot[], id: string, rules: ThreadRules): ThreadPlaceCode {
    if (!this.byId(id)) return 'unknown'
    if (cur.some(s => s.id === id)) return 'duplicate'
    if (rules.singleTypeKeystone && cur.length) return 'keystoneMixed'
    if (cur.length >= THREAD_MAX_SLOTS) return 'full'
    return 'ok'
  }

  pickable (cur: readonly ThreadSlot[], rules: ThreadRules): ThreadDef[] {
    return this.all.filter(d => this.canPlace(cur, d.id, rules) === 'ok')
  }

  sanitize (slots: readonly ThreadSlot[], rules: ThreadRules): { out: ThreadSlot[], note: string } {
    const out: ThreadSlot[] = []
    let unknown = 0; let dup = 0; let mixed = 0; let over = 0; let clamped = 0
    for (const s of slots) {
      const c = this.canPlace(out, s.id, rules)
      if (c === 'ok') {
        const n = threadClampCount(s.count, rules)
        if (n !== s.count) clamped++
        out.push({ id: s.id, count: n })
      } else if (c === 'unknown') unknown++
      else if (c === 'duplicate') dup++
      else if (c === 'keystoneMixed') mixed++
      else over++
    }
    let note = ''
    if (unknown) note += `，忽略 ${unknown} 個未知綢帶`
    if (dup) note += `，忽略 ${dup} 個重複種類的綢帶格`
    if (mixed) note += `，關鍵天賦只允許一種綢帶，捨棄其他 ${mixed} 種`
    if (over) note += `，超過 ${THREAD_MAX_SLOTS} 個綢帶格的 ${over} 個項目已捨棄`
    if (clamped) note += `，${clamped} 個綢帶格的數量已調整到 1～${threadMaxCount(rules)}`
    return { out, note }
  }

  /** 祭祀綢帶開的浸血碑器格數 */
  ritualVesselSlots (slots: readonly ThreadSlot[]): number {
    let ritual = 0
    for (const s of slots) if (this.byId(s.id)?.mechanic === 'Ritual') ritual += s.count
    let n = 0
    while (n < RITUAL_VESSEL_MAX && ritual >= RITUAL_VESSEL_THRESHOLDS[n]) n++
    return n
  }

  clampRitualVessels (n: number, slots: readonly ThreadSlot[]): number {
    return Math.min(Math.max(Math.trunc(n) || 0, 0), this.ritualVesselSlots(slots))
  }
}

// ---------------- 地圖 ----------------

export const MAP_TIER_UNIQUE = 99
export type AtlasMapKind = 'normal' | 'offatlas' | 'unique'
export interface AtlasMapDef { id: string, enArea: string, zhArea: string, enItem: string, zhItem: string, region: string, art: string, tier: number, kind: AtlasMapKind }

export class AtlasMapDb {
  all: AtlasMapDef[] = []
  /** 非傳奇地圖出現過的階級(遞增) */
  tiers: number[] = []
  source = ''

  static parse (text: string): AtlasMapDb {
    const doc = JSON.parse(text)
    if (doc?.format !== 'pobtools-atlas-maps') throw new Error('atlas_maps_poe1.json 的 format 欄位不符')
    if (!Array.isArray(doc.maps)) throw new Error('atlas_maps_poe1.json 缺少 maps 陣列')
    const db = new AtlasMapDb()
    db.source = str(doc.source)
    for (const m of doc.maps) {
      const id = str(m?.id); const enArea = str(m?.enArea)
      if (!id || !enArea) continue
      const kind: AtlasMapKind = m.kind === 'unique' ? 'unique' : m.kind === 'offatlas' ? 'offatlas' : 'normal'
      const enItem = str(m.enItem)
      db.all.push({ id, enArea, zhArea: str(m.zhArea) || enArea, enItem, zhItem: str(m.zhItem) || enItem, region: str(m.region), art: str(m.art), tier: Number.isInteger(m.tier) ? m.tier : 0, kind })
    }
    if (!db.all.length) throw new Error('atlas_maps_poe1.json 沒有任何地圖')
    db.tiers = [...new Set(db.all.filter(d => d.kind !== 'unique' && d.tier > 0).map(d => d.tier))].sort((a, b) => a - b)
    return db
  }

  byId (id: string): AtlasMapDef | undefined { return this.all.find(d => d.id === id) }

  /** 不認得的 id 清掉;空字串照舊 */
  sanitizeOne (id: string): string {
    return !id || this.byId(id) ? id : ''
  }

  matchScore (d: AtlasMapDef, q: string): number {
    const tierTag = d.tier > 0 ? ` t${d.tier}` : ''
    return matchScore(q, [d.zhArea, d.zhItem, d.enArea, d.enItem], [tierTag])
  }
}
