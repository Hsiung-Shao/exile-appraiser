/**
 * 輿圖「最少點數接法」求解器(2026-12-09,移植 PobTools `atlas_optimize.cpp`):
 * 在天賦樹上找連到起點、包含全部目標的最小連通節點集合(單位邊權的 Steiner tree)。
 * - 目標 ≤ 8 個:Dreyfus-Wagner 精確解(Dial 桶 + 上界剪枝 + look-ahead 下界)。
 * - 超過:多種啟發式(最近目標、MST、固定順序、40 次隨機順序、星形)取最好,再剪枝與重接。
 * 「不要」的節點在走邊的三個原語排除;畫面上的配置(warm start)等點數時保留,避免重算就換一棵樹。
 * 純函式,不碰 DOM。
 */
import { ATLAS_KEYSTONE, ATLAS_NOTABLE, ATLAS_START, ATLAS_WORMHOLE, type AtlasTree } from './tree'

/** 求解只需要的圖形資料(測試可以用小圖) */
export interface AtlasGraph {
  root: number
  nodes: ReadonlyArray<{ adj: readonly number[] }>
}

const INF = 1 << 29
/** 精確解的目標上限(PobTools 在真實樹上量過的懸停預覽可接受大小) */
export const ATLAS_EXACT_TARGET_CAP = 8
const SPH_RESTARTS = 40
const STAR_HUBS = 24
const IMPROVE_PASSES = 2
const IMPROVE_CANDIDATES = 1

type Mask = Uint8Array

function countSet (m: Mask): number {
  let c = 0
  for (let i = 0; i < m.length; i++) c += m[i]
  return c
}

function toList (m: Mask): number[] {
  const out: number[] = []
  for (let i = 0; i < m.length; i++) if (m[i]) out.push(i)
  return out
}

/** `inSet` 的每個節點都能只走 `inSet` 從起點走到? */
export function inducedConnected (d: AtlasGraph, inSet: Mask): boolean {
  const n = d.nodes.length
  if (d.root < 0 || d.root >= n || !inSet[d.root]) return false
  const seen = new Uint8Array(n)
  const stack = [d.root]
  seen[d.root] = 1
  let count = 1
  while (stack.length) {
    const cur = stack.pop()!
    for (const nb of d.nodes[cur].adj) {
      if (seen[nb] || !inSet[nb]) continue
      seen[nb] = 1
      count++
      stack.push(nb)
    }
  }
  return count === countSet(inSet)
}

function bfs (d: AtlasGraph, blocked: Mask, sources: readonly number[]): { dist: Int32Array, prev: Int32Array } {
  const n = d.nodes.length
  const dist = new Int32Array(n).fill(-1)
  const prev = new Int32Array(n).fill(-1)
  const q: number[] = []
  for (const s of sources) {
    if (s >= 0 && s < n && !blocked[s] && dist[s] < 0) { dist[s] = 0; q.push(s) }
  }
  for (let h = 0; h < q.length; h++) {
    const cur = q[h]
    for (const nb of d.nodes[cur].adj) {
      if (dist[nb] >= 0 || blocked[nb]) continue
      dist[nb] = dist[cur] + 1
      prev[nb] = cur
      q.push(nb)
    }
  }
  return { dist, prev }
}

/** `inSet` 到 target 的最短路徑上要加的節點(朝 target 順序);走不到回 null */
function pathInto (d: AtlasGraph, blocked: Mask, inSet: Mask, target: number): number[] | null {
  const n = d.nodes.length
  if (target < 0 || target >= n || blocked[target]) return null
  if (inSet[target]) return []
  const prev = new Int32Array(n).fill(-1)
  const seen = new Uint8Array(n)
  const q: number[] = []
  for (let i = 0; i < n; i++) if (inSet[i]) { seen[i] = 1; q.push(i) }
  for (let h = 0; h < q.length; h++) {
    const cur = q[h]
    for (const nb of d.nodes[cur].adj) {
      if (seen[nb] || blocked[nb]) continue
      seen[nb] = 1
      prev[nb] = cur
      if (nb === target) {
        const add: number[] = []
        for (let at = target; at !== -1 && !inSet[at]; at = prev[at]) add.push(at)
        return add.reverse()
      }
      q.push(nb)
    }
  }
  return null
}

/** 剝掉只靠一條邊掛著、沒有釘住的節點 */
function pruneLeaves (d: AtlasGraph, inSet: Mask, pinned: Mask): void {
  const n = d.nodes.length
  const deg = new Int32Array(n)
  const members = toList(inSet)
  for (const v of members) for (const nb of d.nodes[v].adj) if (inSet[nb]) deg[v]++
  const q: number[] = []
  for (const v of members) if (!pinned[v] && v !== d.root && deg[v] <= 1) q.push(v)
  while (q.length) {
    const v = q.pop()!
    if (!inSet[v]) continue
    inSet[v] = 0
    for (const nb of d.nodes[v].adj) {
      if (!inSet[nb]) continue
      if (--deg[nb] <= 1 && !pinned[nb] && nb !== d.root) q.push(nb)
    }
  }
}

/** 剝葉後還能拿掉的都在環上:逐一試拿掉、仍連通就保留拿掉 */
function pruneRedundant (d: AtlasGraph, inSet: Mask, pinned: Mask): void {
  pruneLeaves(d, inSet, pinned)
  let changed = true
  while (changed) {
    changed = false
    for (const v of toList(inSet)) {
      if (!inSet[v] || pinned[v] || v === d.root) continue
      inSet[v] = 0
      if (inducedConnected(d, inSet)) { changed = true; pruneLeaves(d, inSet, pinned) } else inSet[v] = 1
    }
  }
}

interface TermDists { dist: Int32Array[], prev: Int32Array[] }

function termDists (d: AtlasGraph, blocked: Mask, terms: readonly number[]): TermDists {
  const td: TermDists = { dist: [], prev: [] }
  for (const t of terms) { const r = bfs(d, blocked, [t]); td.dist.push(r.dist); td.prev.push(r.prev) }
  return td
}

/**
 * Dreyfus-Wagner(單位邊權)。terms[0] = 起點、彼此可達。`ub` = 已知可達的邊數,比它貴的狀態不可能更好。
 * 回傳 { edges, set };找不到 ≤ ub 的回 null。
 */
export function dwSolve (d: AtlasGraph, blocked: Mask, terms: readonly number[], ub: number, td: TermDists | null): { edges: number, set: Mask } | null {
  const n = d.nodes.length
  const k = terms.length
  const out = new Uint8Array(n)
  if (k === 0) return null
  if (k === 1) { out[terms[0]] = 1; return { edges: 0, set: out } }
  if (ub < 0) ub = n
  const full = 1 << k
  const dp = new Int32Array(full * n).fill(INF)
  const pmask = new Int32Array(full * n)
  const pnode = new Int32Array(full * n).fill(-1)
  for (let i = 0; i < k; i++) dp[(1 << i) * n + terms[i]] = 0
  const bucket: number[][] = Array.from({ length: ub + 2 }, () => [])

  for (let S = 1; S < full; S++) {
    const base = S * n
    for (let sub = (S - 1) & S; sub; sub = (sub - 1) & S) {
      const other = S ^ sub
      if (sub > other) continue
      const a = sub * n
      const b = other * n
      for (let v = 0; v < n; v++) {
        const av = dp[a + v]; const bv = dp[b + v]
        if (av > ub || bv > ub) continue
        const s = av + bv
        if (s <= ub && s < dp[base + v]) { dp[base + v] = s; pmask[base + v] = sub; pnode[base + v] = -1 }
      }
    }
    for (const bk of bucket) bk.length = 0
    for (let v = 0; v < n; v++) if (!blocked[v] && dp[base + v] <= ub) bucket[dp[base + v]].push(v)
    for (let dcur = 0; dcur <= ub; dcur++) {
      const bk = bucket[dcur]
      for (let qi = 0; qi < bk.length; qi++) {
        const v = bk[qi]
        if (dp[base + v] !== dcur) continue
        if (dcur + 1 > ub) continue
        for (const nb of d.nodes[v].adj) {
          if (blocked[nb]) continue
          if (dcur + 1 < dp[base + nb]) {
            dp[base + nb] = dcur + 1
            pmask[base + nb] = 0
            pnode[base + nb] = v
            bucket[dcur + 1].push(nb)
          }
        }
      }
    }
    // look-ahead:還要接的目標 t 至少再花 dist(v, t)
    if (td && S !== full - 1) {
      for (let v = 0; v < n; v++) {
        if (dp[base + v] > ub) { dp[base + v] = INF; continue }
        let need = 0
        for (let i = 0; i < k && need >= 0; i++) {
          if (S & (1 << i)) continue
          const dv = td.dist[i][v]
          if (dv < 0) { need = -1; break }
          if (dv > need) need = dv
        }
        if (need < 0 || dp[base + v] + need > ub) dp[base + v] = INF
      }
    }
  }

  const last = full - 1
  let best = -1; let bestVal = INF
  for (let v = 0; v < n; v++) {
    const val = dp[last * n + v]
    if (val < bestVal) { bestVal = val; best = v }
  }
  if (best < 0 || bestVal > ub) return null
  const stack: Array<[number, number]> = [[last, best]]
  while (stack.length) {
    const [S, v] = stack.pop()!
    out[v] = 1
    const mk = pmask[S * n + v]; const nd = pnode[S * n + v]
    if (nd >= 0) stack.push([S, nd])
    else if (mk !== 0) { stack.push([mk, v]); stack.push([S ^ mk, v]) }
  }
  return { edges: bestVal, set: out }
}

/** 一次接一個目標;order 空 = 每次接最近的 */
function sph (d: AtlasGraph, blocked: Mask, terms: readonly number[], order: readonly number[]): Mask {
  const n = d.nodes.length
  const inSet = new Uint8Array(n)
  inSet[d.root] = 1
  if (order.length) {
    for (const t of order) {
      if (inSet[t]) continue
      const add = pathInto(d, blocked, inSet, t)
      if (!add) continue
      for (const v of add) inSet[v] = 1
    }
    return inSet
  }
  const want = new Uint8Array(n)
  let remaining = 0
  for (const t of terms) if (!inSet[t] && !want[t]) { want[t] = 1; remaining++ }
  while (remaining > 0) {
    const { dist, prev } = bfs(d, blocked, toList(inSet))
    let pick = -1
    for (let v = 0; v < n; v++) {
      if (!want[v] || dist[v] < 0) continue
      if (pick === -1 || dist[v] < dist[pick]) pick = v
    }
    if (pick === -1) break
    for (let at = pick; at !== -1 && !inSet[at]; at = prev[at]) inSet[at] = 1
    want[pick] = 0
    remaining--
    for (let v = 0; v < n; v++) if (want[v] && inSet[v]) { want[v] = 0; remaining-- }
  }
  return inSet
}

function markPath (td: TermDists, i: number, v: number, inSet: Mask): void {
  for (let at = v; at !== -1; at = td.prev[i][at]) {
    inSet[at] = 1
    if (td.dist[i][at] === 0) break
  }
}

/** Kou-Markowsky-Berman:目標的度量閉包上做 MST,每條邊展回最短路 */
function kmb (d: AtlasGraph, terms: readonly number[], td: TermDists): Mask {
  const n = d.nodes.length
  const k = terms.length
  const inSet = new Uint8Array(n)
  const used = new Uint8Array(k)
  const best = new Array<number>(k).fill(INF)
  const from = new Array<number>(k).fill(-1)
  used[0] = 1
  inSet[terms[0]] = 1
  for (let j = 1; j < k; j++) { const dj = td.dist[0][terms[j]]; best[j] = dj < 0 ? INF : dj; from[j] = 0 }
  for (let step = 1; step < k; step++) {
    let pick = -1
    for (let j = 0; j < k; j++) {
      if (used[j] || best[j] >= INF) continue
      if (pick === -1 || best[j] < best[pick]) pick = j
    }
    if (pick === -1) break
    used[pick] = 1
    markPath(td, from[pick], terms[pick], inSet)
    for (let j = 0; j < k; j++) {
      if (used[j]) continue
      const dj = td.dist[pick][terms[j]]
      if (dj >= 0 && dj < best[j]) { best[j] = dj; from[j] = pick }
    }
  }
  return inSet
}

/** 星形:挑一個中心,每個目標都接到它 */
function starCandidates (d: AtlasGraph, terms: readonly number[], td: TermDists, out: Mask[]): void {
  const n = d.nodes.length
  const k = terms.length
  const score: Array<[number, number]> = []
  for (let v = 0; v < n; v++) {
    let s = 0; let ok = true
    for (let i = 0; i < k && ok; i++) {
      const dv = td.dist[i][v]
      if (dv < 0) ok = false; else s += dv
    }
    if (ok && s < INF) score.push([Math.min(s, INF - 1), v])
  }
  score.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const take = Math.min(score.length, STAR_HUBS)
  for (let i = 0; i < take; i++) {
    const inSet = new Uint8Array(n)
    const hub = score[i][1]
    inSet[hub] = 1
    for (let j = 0; j < k; j++) markPath(td, j, hub, inSet)
    out.push(inSet)
  }
}

/** 重接:逐一把目標的私有分支拿掉、用最短路接回;只收嚴格變小的 */
function improve (d: AtlasGraph, blocked: Mask, inSet: Mask, pinned: Mask, terms: readonly number[]): Mask {
  let cur = countSet(inSet)
  let best = inSet
  for (let pass = 0; pass < IMPROVE_PASSES; pass++) {
    let gained = false
    for (const t of terms) {
      if (t === d.root) continue
      const trial = best.slice()
      const pin2 = pinned.slice()
      pin2[t] = 0
      pruneLeaves(d, trial, pin2)
      if (!trial[t]) {
        const add = pathInto(d, blocked, trial, t)
        if (!add) continue
        for (const v of add) trial[v] = 1
      }
      const c = countSet(trial)
      if (c < cur) { best = trial; cur = c; gained = true }
    }
    if (!gained) break
  }
  return best
}

/** mulberry32:決定性亂數(只要求每次結果相同,不必與 C++ mt19937 一致) */
function mulberry32 (seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function warmMask (d: AtlasGraph, blocked: Mask, warm: readonly number[], terms: readonly number[]): Mask | null {
  const n = d.nodes.length
  const w = new Uint8Array(n)
  for (const v of warm) if (v >= 0 && v < n && !blocked[v]) w[v] = 1
  w[d.root] = 1
  let covers = inducedConnected(d, w)
  for (const t of terms) covers = covers && w[t] === 1
  return covers ? w : null
}

function heuristic (d: AtlasGraph, blocked: Mask, terms: readonly number[], pinned: Mask, warm: readonly number[], td: TermDists): Mask {
  const cands: Mask[] = []
  if (warm.length) { const w = warmMask(d, blocked, warm, terms); if (w) cands.push(w) }
  cands.push(sph(d, blocked, terms, []))
  cands.push(kmb(d, terms, td))
  const order = terms.filter(t => t !== d.root)
  const byNear = [...order].sort((a, b) => {
    const da = td.dist[0][a]; const db = td.dist[0][b]
    return da !== db ? da - db : a - b
  })
  cands.push(sph(d, blocked, terms, byNear))
  cands.push(sph(d, blocked, terms, [...byNear].reverse()))
  const rnd = mulberry32(0x5EED2026)
  for (let r = 0; r < SPH_RESTARTS; r++) {
    const perm = [...order]
    for (let i = perm.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [perm[i], perm[j]] = [perm[j], perm[i]]
    }
    cands.push(sph(d, blocked, terms, perm))
  }
  starCandidates(d, terms, td, cands)

  const rank: Array<[number, number]> = cands.map((c, i) => { pruneLeaves(d, c, pinned); return [countSet(c), i] })
  rank.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  let best: Mask | null = null
  let bestCount = 0
  const take = Math.min(rank.length, IMPROVE_CANDIDATES)
  for (let r = 0; r < take; r++) {
    let c = cands[rank[r][1]]
    pruneRedundant(d, c, pinned)
    c = improve(d, blocked, c, pinned, terms)
    const cnt = countSet(c)
    if (!best || cnt < bestCount) { best = c; bestCount = cnt }
  }
  pruneRedundant(d, best!, pinned)
  return best!
}

export interface AtlasPlan {
  /** 解的節點索引(含起點,遞增) */
  nodes: number[]
  /** 點數 = 節點數 − 1(起點不算) */
  points: number
  /** 精確解(目標 ≤ 8) */
  exact: boolean
  /** 被「不要」擋住或走不到的目標(遞增) */
  unreachable: number[]
}

/** 連到全部 targets 的最少點數配置;blockedIdx 不經過;warmStart(畫面上的配置)點數相同時保留 */
export function atlasPlanMinimal (d: AtlasGraph, targets: readonly number[], blockedIdx: readonly number[] = [], warmStart: readonly number[] = []): AtlasPlan {
  const plan: AtlasPlan = { nodes: [], points: 0, exact: false, unreachable: [] }
  const n = d.nodes.length
  if (n === 0 || d.root < 0 || d.root >= n) return plan
  const blocked = new Uint8Array(n)
  for (const b of blockedIdx) if (b >= 0 && b < n && b !== d.root) blocked[b] = 1
  const reach = bfs(d, blocked, [d.root]).dist

  const pinned = new Uint8Array(n)
  const rest: number[] = []
  pinned[d.root] = 1
  for (const t of targets) {
    if (t < 0 || t >= n || pinned[t]) continue
    if (blocked[t] || reach[t] < 0) { if (!plan.unreachable.includes(t)) plan.unreachable.push(t); continue }
    pinned[t] = 1
    rest.push(t)
  }
  plan.unreachable.sort((a, b) => a - b)
  rest.sort((a, b) => a - b)
  const terms = [d.root, ...rest]

  let inSet: Mask
  if (rest.length === 0) {
    inSet = new Uint8Array(n)
    inSet[d.root] = 1
    plan.exact = true
  } else {
    const td = termDists(d, blocked, terms)
    inSet = heuristic(d, blocked, terms, pinned, warmStart, td)
    if (rest.length <= ATLAS_EXACT_TARGET_CAP) {
      const ex = dwSolve(d, blocked, terms, countSet(inSet) - 1, td)
      if (ex && countSet(ex.set) < countSet(inSet)) inSet = ex.set
      plan.exact = true
    }
  }
  if (warmStart.length) {
    const w = warmMask(d, blocked, warmStart, terms)
    if (w && countSet(w) <= countSet(inSet)) inSet = w
  }
  plan.nodes = toList(inSet)
  plan.points = plan.nodes.length ? plan.nodes.length - 1 : 0
  return plan
}

/** 壓縮用:已配置的大點 / 核心天賦 / 蟲洞 + 葉節點(已配置鄰居 ≤ 1)= 使用者想要的 */
export function atlasInferTargets (t: AtlasTree): number[] {
  const out: number[] = []
  t.nodes.forEach((node, i) => {
    if (!node.alloc || node.kind === ATLAS_START) return
    if (node.kind === ATLAS_NOTABLE || node.kind === ATLAS_KEYSTONE || node.kind === ATLAS_WORMHOLE) { out.push(i); return }
    let deg = 0
    for (const nb of node.adj) if (t.nodes[nb].alloc) deg++
    if (deg <= 1) out.push(i)
  })
  return out
}
