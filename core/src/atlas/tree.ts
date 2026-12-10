/**
 * 輿圖天賦樹資料模型(2026-12-09,移植 PobTools `atlas_tree_data.{h,cpp}`):樹 JSON 解析、配置狀態、
 * 最短路徑配點(多源 BFS)、移除連帶失去的節點、以 GGG 節點 id 套用存檔。
 * 純資料 + 圖論,不碰 DOM / Vue。畫面在 renderer `web/atlas/`。
 */

/** sprite 位置:sheet 編號 + 正規化 uv + 世界座標大小 */
export interface AtlasSpriteRef {
  sheet: number
  uv: [number, number, number, number]
  w: number
  h: number
}

/** kind 值(與 PobTools tools/gen_atlas_tree.py 相同) */
export const ATLAS_NORMAL = 0
export const ATLAS_NOTABLE = 1
export const ATLAS_KEYSTONE = 2
/** 唯一的起點:永遠已配置、不算點數 */
export const ATLAS_START = 3
/** 成對的蟲洞;傳送邊是一般的圖邊 */
export const ATLAS_WORMHOLE = 4

/** 多選一節點的一個選項(3.30+ GGG variantEffects) */
export interface AtlasVariant {
  /** GGG effect id:存檔記這個 */
  effect: number
  stats: string[]
}

export interface AtlasNode {
  /** GGG skill id(跨資料更新穩定) */
  id: number
  name: string
  stats: string[]
  x: number
  y: number
  kind: number
  on: AtlasSpriteRef
  off: AtlasSpriteRef
  adj: number[]
  alloc: boolean
  /** 使用者自己點的(相對於求解器補上的連接點) */
  target: boolean
  /** 使用者排除:求解器不會經過 */
  blocked: boolean
  variants: AtlasVariant[]
  /** 選中的選項;-1 = 尚未選 */
  variant: number
}

export interface AtlasEdge {
  a: number
  b: number
  /** 蟲洞配對邊:不畫線 */
  wormhole: boolean
  /** 同 group + orbit:畫在軌道圓上(cx, cy, r, a0, sweep;角度弧度) */
  arc: [number, number, number, number, number] | null
}

export interface AtlasSheet { file: string, w: number, h: number }
/** off = 未配置、path = 預覽路徑、on = 已配置 */
export interface AtlasFrame { off: AtlasSpriteRef | null, path: AtlasSpriteRef | null, on: AtlasSpriteRef | null }
/** 裝飾 sprite(機制圖示 / 群組底圖);不能互動 */
export interface AtlasDeco {
  name: string
  x: number
  y: number
  spr: AtlasSpriteRef
  /** 群組底圖只存上半,下半鏡像 */
  half: boolean
}

function parseSprite (j: any): AtlasSpriteRef | null {
  if (j == null || typeof j !== 'object' || !Array.isArray(j.uv) || j.uv.length !== 4) return null
  return {
    sheet: typeof j.s === 'number' ? j.s : 0,
    uv: [Number(j.uv[0]), Number(j.uv[1]), Number(j.uv[2]), Number(j.uv[3])],
    w: typeof j.w === 'number' ? j.w : 0,
    h: typeof j.h === 'number' ? j.h : 0
  }
}

function parseDeco (j: any): AtlasDeco | null {
  const spr = parseSprite(j)
  if (!spr) return null
  return { name: typeof j.n === 'string' ? j.n : '', x: Number(j.x) || 0, y: Number(j.y) || 0, spr, half: (j.half ?? 0) !== 0 }
}

function strList (v: unknown): string[] {
  return Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []
}

/** 節點現在給的加成:stats + 選中選項的詞條(未選 = 只有 stats) */
export function nodeEffStats (n: AtlasNode): string[] {
  const v = n.variant >= 0 && n.variant < n.variants.length ? n.variants[n.variant].stats : []
  return [...n.stats, ...v]
}

/**
 * 統計面板用的詞條:多選一節點的基底句多半是半句話,而且好幾個節點共用同一個基底句,
 * 所以每行基底句帶上選項(`<基底>: <選項>`,本專案的接法、不是遊戲文字),免得 4 個「100%」被加成 400%。
 * 未選選項 = 什麼都不給。
 */
export function nodeAggStats (n: AtlasNode): string[] {
  if (n.variants.length === 0) return n.stats
  if (n.variant < 0 || n.variant >= n.variants.length) return []
  const vs = n.variants[n.variant].stats
  if (n.stats.length === 0) return vs
  const pick = vs.join(' / ')
  return n.stats.map(s => s.split('\n').map(line => line + ': ' + pick).join('\n'))
}

/** 節點可能出現的每一行(stats + 全部選項):跨季比較與翻譯用 */
export function nodeAllStats (n: AtlasNode): string[] {
  const out = [...n.stats]
  for (const v of n.variants) out.push(...v.stats)
  return out
}

export class AtlasTree {
  version = ''
  totalPoints = 0
  root = -1
  nodes: AtlasNode[] = []
  edges: AtlasEdge[] = []
  sheets: AtlasSheet[] = []
  /** 依 kind 索引 */
  frames: Array<AtlasFrame | null> = [null, null, null, null, null]
  masteries: AtlasDeco[] = []
  groupBg: AtlasDeco[] = []
  bg: AtlasSpriteRef | null = null
  minX = 0
  minY = 0
  maxX = 0
  maxY = 0
  private idToIdx = new Map<number, number>()

  /** 解析 atlas_tree_poe1.json;失敗丟 Error(訊息是給人看的) */
  static parse (text: string): AtlasTree {
    const doc = JSON.parse(text)
    const t = new AtlasTree()
    t.version = typeof doc.version === 'string' ? doc.version : ''
    t.totalPoints = typeof doc.totalPoints === 'number' ? doc.totalPoints : 0
    t.root = typeof doc.root === 'number' ? doc.root : -1
    const b = doc.bounds ?? {}
    t.minX = Number(b.minX) || 0; t.minY = Number(b.minY) || 0
    t.maxX = Number(b.maxX) || 0; t.maxY = Number(b.maxY) || 0
    for (const s of doc.sheets ?? []) t.sheets.push({ file: String(s.file ?? ''), w: Number(s.w) || 0, h: Number(s.h) || 0 })
    for (const jn of doc.nodes ?? []) {
      const on = parseSprite(jn.on)
      const off = parseSprite(jn.off)
      if (!on || !off) throw new Error('bad node sprite')
      t.nodes.push({
        id: Number(jn.id) || 0,
        name: typeof jn.name === 'string' ? jn.name : '',
        stats: strList(jn.stats),
        x: Number(jn.x) || 0,
        y: Number(jn.y) || 0,
        kind: Number(jn.kind) || 0,
        on,
        off,
        adj: [],
        alloc: false,
        target: false,
        blocked: false,
        variants: Array.isArray(jn.variants)
          ? jn.variants.map((v: any) => ({ effect: Number(v.e) || 0, stats: strList(v.stats) }))
          : [],
        variant: -1
      })
    }
    const n = t.nodes.length
    for (const je of doc.edges ?? []) {
      const a = Number(je.a); const bb = Number(je.b)
      if (!(a >= 0 && bb >= 0 && a < n && bb < n)) throw new Error('edge endpoint out of range')
      const arc = Array.isArray(je.arc) && je.arc.length === 5
        ? je.arc.map(Number) as [number, number, number, number, number]
        : null
      t.nodes[a].adj.push(bb)
      t.nodes[bb].adj.push(a)
      t.edges.push({ a, b: bb, wormhole: (je.w ?? 0) !== 0, arc })
    }
    if (doc.frames && typeof doc.frames === 'object') {
      for (const [key, jf] of Object.entries<any>(doc.frames)) {
        const kind = Number(key)
        if (!(kind >= 0 && kind <= 4)) continue
        t.frames[kind] = { off: parseSprite(jf.off), path: parseSprite(jf.path), on: parseSprite(jf.on) }
      }
    }
    for (const jm of doc.masteries ?? []) { const d = parseDeco(jm); if (d) t.masteries.push(d) }
    for (const jg of doc.groupbg ?? []) { const d = parseDeco(jg); if (d) t.groupBg.push(d) }
    t.bg = doc.bg ? parseSprite(doc.bg) : null
    if (t.root < 0 || t.root >= n || n === 0) throw new Error('atlas tree data has no valid start node')
    t.nodes[t.root].alloc = true
    t.nodes.forEach((nd, i) => t.idToIdx.set(nd.id, i))
    return t
  }

  indexOfId (id: number): number {
    return this.idToIdx.get(id) ?? -1
  }

  /** 已配置點數(不含起點) */
  usedPoints (): number {
    let c = 0
    for (const nd of this.nodes) if (nd.alloc && nd.kind !== ATLAS_START) c++
    return c
  }

  /** 從所有已配置節點出發的多源 BFS(只走未配置節點);回傳要新配置的節點(朝目標的順序),走不到 / 已配置回 [] */
  findPathTo (target: number): number[] {
    const nodes = this.nodes
    if (target < 0 || target >= nodes.length || nodes[target].alloc) return []
    const prev = new Int32Array(nodes.length).fill(-1)
    const seen = new Uint8Array(nodes.length)
    const q: number[] = []
    for (let i = 0; i < nodes.length; i++) if (nodes[i].alloc) { seen[i] = 1; q.push(i) }
    for (let h = 0; h < q.length; h++) {
      const cur = q[h]
      for (const nb of nodes[cur].adj) {
        if (seen[nb] || nodes[nb].alloc) continue
        seen[nb] = 1
        prev[nb] = cur
        if (nb === target) {
          const path: number[] = []
          for (let at = target; at !== -1 && !nodes[at].alloc; at = prev[at]) path.push(at)
          return path.reverse()
        }
        q.push(nb)
      }
    }
    return []
  }

  /** 移除 idx 會失去的節點:idx 本身 + 之後從起點走不到的已配置節點;起點回 [] */
  findRemoveSet (idx: number): number[] {
    const nodes = this.nodes
    if (idx < 0 || idx >= nodes.length || !nodes[idx].alloc || nodes[idx].kind === ATLAS_START) return []
    const reach = this.reachFromRoot(idx)
    const out: number[] = []
    for (let i = 0; i < nodes.length; i++) if (nodes[i].alloc && !reach[i] && nodes[i].kind !== ATLAS_START) out.push(i)
    return out
  }

  private reachFromRoot (skip = -1): Uint8Array {
    const nodes = this.nodes
    const reach = new Uint8Array(nodes.length)
    reach[this.root] = 1
    const q = [this.root]
    for (let h = 0; h < q.length; h++) {
      for (const nb of nodes[q[h]].adj) {
        if (reach[nb] || !nodes[nb].alloc || nb === skip) continue
        reach[nb] = 1
        q.push(nb)
      }
    }
    return reach
  }

  alloc (path: readonly number[]): void {
    for (const i of path) if (i >= 0 && i < this.nodes.length) this.nodes[i].alloc = true
  }

  remove (set: readonly number[]): void {
    for (const i of set) {
      const n = this.nodes[i]
      if (n && n.kind !== ATLAS_START) { n.alloc = false; n.variant = -1 }
    }
  }

  /** 回到只有起點;目標 / 排除 / 選項一併清掉 */
  reset (): void {
    for (const n of this.nodes) { n.alloc = n.kind === ATLAS_START; n.target = false; n.blocked = false; n.variant = -1 }
    if (this.root >= 0) this.nodes[this.root].alloc = true
  }

  /** 只留從起點走得到的已配置節點 */
  private repairConnectivity (): void {
    const reach = this.reachFromRoot()
    this.nodes.forEach((n, i) => { if (n.alloc && !reach[i] && n.kind !== ATLAS_START) n.alloc = false })
  }

  /** reset + 依 GGG id 配置 + 修連通;不認得的 id 略過,回傳對上幾個。會清掉目標,所以 applyTargetIds 要在它之後 */
  applyAllocIds (ids: readonly number[]): number {
    this.reset()
    let mapped = 0
    for (const id of ids) {
      const i = this.indexOfId(id)
      if (i >= 0) { this.nodes[i].alloc = true; mapped++ }
    }
    this.repairConnectivity()
    return mapped
  }

  allocIds (): number[] {
    return this.nodes.filter(n => n.alloc && n.kind !== ATLAS_START).map(n => n.id)
  }

  applyTargetIds (ids: readonly number[]): number {
    for (const n of this.nodes) n.target = false
    let mapped = 0
    for (const id of ids) {
      const i = this.indexOfId(id)
      if (i >= 0 && this.nodes[i].kind !== ATLAS_START) { this.nodes[i].target = true; mapped++ }
    }
    return mapped
  }

  targetIds (): number[] {
    return this.nodes.filter(n => n.target && n.kind !== ATLAS_START).map(n => n.id)
  }

  targetIdx (): number[] {
    const out: number[] = []
    this.nodes.forEach((n, i) => { if (n.target && n.kind !== ATLAS_START) out.push(i) })
    return out
  }

  /** 起點不能排除(否則每個目標都走不到) */
  applyBlockedIds (ids: readonly number[]): number {
    for (const n of this.nodes) n.blocked = false
    let mapped = 0
    for (const id of ids) {
      const i = this.indexOfId(id)
      if (i >= 0 && this.nodes[i].kind !== ATLAS_START) { this.nodes[i].blocked = true; mapped++ }
    }
    return mapped
  }

  blockedIds (): number[] {
    return this.nodes.filter(n => n.blocked && n.kind !== ATLAS_START).map(n => n.id)
  }

  blockedIdx (): number[] {
    const out: number[] = []
    this.nodes.forEach((n, i) => { if (n.blocked && n.kind !== ATLAS_START) out.push(i) })
    return out
  }

  /** 已配置的節點索引(含起點) */
  allocIdx (): number[] {
    const out: number[] = []
    this.nodes.forEach((n, i) => { if (n.alloc) out.push(i) })
    return out
  }

  /** 多選一節點的選擇(節點 id → effect id);先全部清掉,只套用在已配置、有這個選項的節點。要在 applyAllocIds 之後呼叫 */
  applyVariantIds (map: Readonly<Record<number, number>>): number {
    let mapped = 0
    for (const n of this.nodes) {
      n.variant = -1
      if (!n.alloc) continue
      const eff = map[n.id]
      if (eff == null) continue
      const vi = n.variants.findIndex(v => v.effect === eff)
      if (vi >= 0) { n.variant = vi; mapped++ }
    }
    return mapped
  }

  variantIds (): Record<number, number> {
    const out: Record<number, number> = {}
    for (const n of this.nodes) {
      if (n.alloc && n.variant >= 0 && n.variant < n.variants.length) out[n.id] = n.variants[n.variant].effect
    }
    return out
  }

  /** 整組換掉配置(起點保留) */
  setAllocSet (idx: readonly number[]): void {
    for (const n of this.nodes) n.alloc = n.kind === ATLAS_START
    if (this.root >= 0) this.nodes[this.root].alloc = true
    for (const i of idx) if (i >= 0 && i < this.nodes.length) this.nodes[i].alloc = true
  }
}
