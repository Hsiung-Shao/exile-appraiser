// 輿圖策略(2026-12-09,移植 PobTools)純邏輯測試:真實 3.30.0 / 3.29.1 樹資料(data/poe1/atlas)+ 小圖暴力解。
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  AtlasI18n, AtlasMapDb, AtlasTree, AstrolabeDb, StatAggregator, ThreadDb, activeBuild, addBuild, atlasInferTargets,
  atlasMechanicByEn, atlasNodeSearchKeys, atlasPlanMinimal, atlasSearchNodes, backfillAtlasI18n, buildMechanicIndex,
  buildShareCode, computeAtlasTreeDiff, duplicateBuild, emptyBuild, findStatNumbers, fmtStatNum, inducedConnected,
  nodeAggStats, parseAtlasMechanics, parseBuildFile, parseExportJson, parseShareCode, removeBuild, serializeBuildFile,
  stripStatMarkup, threadSingleTypeFromStats, ATLAS_START, MAP_TIER_UNIQUE, type AtlasGraph
} from '../src/atlas'

const DATA = path.resolve(__dirname, '../../data/poe1/atlas')
const read = (rel: string) => fs.readFileSync(path.join(DATA, rel), 'utf8')
const loadTree = (tag = '3.30.0') => AtlasTree.parse(read(`versions/${tag}/atlas_tree_poe1.json`))

// ---------- 小圖暴力解(PobTools atlas_optimize selftest 的移植) ----------
function mulberry (seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return (t ^ (t >>> 14)) >>> 0
  }
}
function smallGraph (seed: number, n: number): AtlasGraph {
  const rnd = mulberry(seed)
  const adj: number[][] = Array.from({ length: n }, () => [])
  const link = (a: number, b: number) => { if (a !== b && !adj[a].includes(b)) { adj[a].push(b); adj[b].push(a) } }
  for (let i = 1; i < n; i++) link(i, rnd() % i)
  const extra = rnd() % Math.max(1, n >> 1)
  for (let i = 0; i < extra; i++) link(rnd() % n, rnd() % n)
  return { root: 0, nodes: adj.map(a => ({ adj: a })) }
}
function bruteForce (g: AtlasGraph, terms: number[], blocked: number[] = []): number {
  const n = g.nodes.length
  let best = -1
  for (let mask = 0; mask < (1 << n); mask++) {
    if (!terms.every(t => mask & (1 << t))) continue
    if (blocked.some(b => mask & (1 << b))) continue
    const s = new Uint8Array(n)
    for (let i = 0; i < n; i++) s[i] = (mask >> i) & 1
    if (!inducedConnected(g, s)) continue
    const c = s.reduce((a, b) => a + b, 0)
    if (best < 0 || c < best) best = c
  }
  return best
}

describe('最少點數求解器', () => {
  it('小圖 40 組:精確解 = 暴力解,解連通且含全部目標', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const g = smallGraph(seed * 7919, 12)
      const rnd = mulberry(seed)
      const k = 1 + (rnd() % 5)
      const targets = [...new Set(Array.from({ length: k }, () => 1 + (rnd() % 11)))]
      const plan = atlasPlanMinimal(g, targets)
      const set = new Uint8Array(12)
      for (const i of plan.nodes) set[i] = 1
      expect(plan.exact).toBe(true)
      expect(inducedConnected(g, set), `seed ${seed}`).toBe(true)
      for (const t of targets) expect(set[t]).toBe(1)
      expect(plan.nodes.length, `seed ${seed}`).toBe(bruteForce(g, [0, ...targets]))
    }
  })
  it('「不要」的節點不在解裡;被擋住的目標回報 unreachable', () => {
    // 0 - 1 - 2 - 3、0 - 4 - 3:擋 1 只能走 4
    const g: AtlasGraph = { root: 0, nodes: [{ adj: [1, 4] }, { adj: [0, 2] }, { adj: [1, 3] }, { adj: [2, 4] }, { adj: [0, 3] }] }
    const p = atlasPlanMinimal(g, [3], [1])
    expect(p.nodes).toEqual([0, 3, 4])
    const q = atlasPlanMinimal(g, [2], [1, 3])
    expect(q.unreachable).toEqual([2])
    expect(q.nodes).toEqual([0])
  })
  it('暖啟動:點數相同時保留畫面上的配置', () => {
    // 環 0-1-2-3-0,目標 2:經 1 或經 3 都是 3 點
    const g: AtlasGraph = { root: 0, nodes: [{ adj: [1, 3] }, { adj: [0, 2] }, { adj: [1, 3] }, { adj: [2, 0] }] }
    expect(atlasPlanMinimal(g, [2], [], [0, 3, 2]).nodes).toEqual([0, 2, 3])
    expect(atlasPlanMinimal(g, [2], [], [0, 1, 2]).nodes).toEqual([0, 1, 2])
  })
  it('真實樹:目標 ≤ 8 精確、超過是近似;結果不比逐一最短路差', () => {
    const t = loadTree()
    const notables = t.nodes.map((n, i) => [n, i] as const).filter(([n]) => n.kind === 1).map(([, i]) => i)
    const pick = (k: number) => notables.filter((_, i) => i % Math.floor(notables.length / k) === 0).slice(0, k)
    for (const k of [3, 8, 12]) {
      const targets = pick(k)
      const plan = atlasPlanMinimal(t, targets)
      expect(plan.exact).toBe(k <= 8)
      // 逐一最短路(舊的點擊行為)
      t.reset()
      for (const x of targets) t.alloc(t.findPathTo(x))
      const greedy = t.usedPoints()
      expect(plan.points).toBeLessThanOrEqual(greedy)
      const set = new Uint8Array(t.nodes.length)
      for (const i of plan.nodes) set[i] = 1
      expect(inducedConnected(t, set)).toBe(true)
    }
  })
})

describe('天賦樹資料', () => {
  it('3.30.0:969 節點、150 點、唯一起點', () => {
    const t = loadTree()
    expect(t.nodes.length).toBe(969)
    expect(t.totalPoints).toBe(150)
    expect(t.nodes.filter(n => n.kind === ATLAS_START).length).toBe(1)
    expect(t.nodes[t.root].alloc).toBe(true)
    expect(t.sheets.length).toBe(6)
  })
  it('配點 / 移除 / 以 id 套用存檔', () => {
    const t = loadTree()
    const far = t.nodes.findIndex(n => n.kind === 2)
    const path1 = t.findPathTo(far)
    expect(path1.at(-1)).toBe(far)
    t.alloc(path1)
    expect(t.usedPoints()).toBe(path1.length)
    // 移除中間的節點,後面的一起失去
    const lost = t.findRemoveSet(path1[0])
    expect(lost.sort((a, b) => a - b)).toEqual([...path1].sort((a, b) => a - b))
    const ids = t.allocIds()
    const u = loadTree()
    expect(u.applyAllocIds([...ids, 999999999])).toBe(ids.length)
    expect(u.usedPoints()).toBe(path1.length)
    // 不連通的 id 會被修掉
    const v = loadTree()
    v.applyAllocIds([t.nodes[far].id])
    expect(v.usedPoints()).toBe(0)
  })
  it('多選一節點:未選不給加成,選了以「基底: 選項」入統計;id 往返', () => {
    const t = loadTree()
    const vi = t.nodes.findIndex(n => n.variants.length > 0)
    expect(vi).toBeGreaterThanOrEqual(0)
    t.alloc(t.findPathTo(vi))
    const n = t.nodes[vi]
    expect(nodeAggStats(n)).toEqual([])
    n.variant = 0
    const agg = nodeAggStats(n)
    expect(agg.length).toBeGreaterThan(0)
    const map = t.variantIds()
    const u = loadTree()
    u.applyAllocIds(t.allocIds())
    expect(u.applyVariantIds(map)).toBe(1)
    expect(u.nodes[vi].variant).toBe(0)
  })
  it('推斷目標:大點 / 核心天賦 / 蟲洞 + 葉節點', () => {
    const t = loadTree()
    const ks = t.nodes.findIndex(n => n.kind === 2)
    t.alloc(t.findPathTo(ks))
    const inf = atlasInferTargets(t)
    expect(inf).toContain(ks)
    for (const i of inf) expect(t.nodes[i].alloc).toBe(true)
  })
})

describe('存檔與分享碼', () => {
  it('完整存檔往返;收益 / 聖甲蟲等不支援的欄位原樣保留', () => {
    const src = JSON.stringify({
      format: 'pobtools-atlas-builds', version: 'Atlas/969n/150p', active: 1,
      builds: [
        { name: 'A', alloc: [1, 2], notes: '筆記', scarabs: ['x'], threads: [{ id: 't1', n: 3 }], vessels: 2, targets: [2], blocked: [9], variants: { 2: 77 }, astrolabes: { NorthWest: 'a1' }, map: 'MapWorldsCage', mapTier: 16, profit: { from: 1, to: 2, net: 3 }, mapPrice: 5, cost: { utc: 1, prices: { a: 1 } }, plannedMaps: 10 },
        { name: 'B', alloc: [] }
      ]
    })
    const f = parseBuildFile(src)!
    expect(f.builds.length).toBe(2)
    expect(activeBuild(f).name).toBe('B')
    const a = f.builds[0]
    expect(a.threads).toEqual([{ id: 't1', count: 3 }])
    expect(a.variants).toEqual({ 2: 77 })
    expect(a.astrolabes).toEqual([{ region: 'NorthWest', id: 'a1' }])
    const again = JSON.parse(serializeBuildFile(f))
    expect(again).toEqual(JSON.parse(src))
  })
  it('舊格式 {version, alloc} 讀成「預設」', () => {
    const f = parseBuildFile('{"version":"x","alloc":[5,6]}')!
    expect(f.builds[0].name).toBe('預設')
    expect(f.builds[0].alloc).toEqual([5, 6])
  })
  it('分享碼 PTAT1| 往返(含中文)、空白容忍、錯誤訊息', () => {
    const b = emptyBuild('中文專案')
    b.alloc = [1, 2, 3]
    b.notes = '備註 ✓'
    b.passthrough.profit = { net: 1 }
    const code = buildShareCode(b, 'v')
    expect(code.startsWith('PTAT1|')).toBe(true)
    const r = parseShareCode(code.slice(0, 10) + '\n  ' + code.slice(10))
    expect(r.ok && r.build.name).toBe('中文專案')
    expect(r.ok && r.build.notes).toBe('備註 ✓')
    expect(r.ok && r.build.passthrough.profit).toEqual({ net: 1 })
    expect(parseShareCode('abc')).toEqual({ ok: false, err: '不是 PobTools 輿圖分享碼（缺少 PTAT1 前綴）' })
    expect(parseShareCode('PTAT1|@@@')).toEqual({ ok: false, err: '分享碼的 base64 內容無法解碼' })
    expect(parseExportJson('{"format":"pobtools-atlas-builds"}').ok).toBe(false)
    expect(parseExportJson('{"format":"pobtools-atlas-build"}')).toEqual({ ok: false, err: '匯出檔缺少 alloc 陣列' })
  })
  it('專案管理:新增唯一名稱、複製、不能刪最後一個', () => {
    const f = parseBuildFile('{"builds":[{"name":"新專案","alloc":[]}]}')!
    expect(f.builds[addBuild(f)].name).toBe('新專案 (2)')
    expect(f.builds[duplicateBuild(f, 0)].name).toBe('新專案（複製）')
    expect(removeBuild(f, 0)).toBe(true)
    expect(removeBuild(f, 0)).toBe(true)
    expect(removeBuild(f, 0)).toBe(false)
  })
})

describe('加成統計', () => {
  const agg = (lines: string[], zh: ((s: string) => string) | null = null) => {
    const a = new StatAggregator()
    for (const l of lines) a.add(l)
    return a.build(zh)
  }
  it('同模板加總、正號、小數、布林、多數字', () => {
    expect(agg(['2% increased X', '2% increased X', '3% increased X'])[0].dispEn).toBe('7% increased X')
    expect(agg(['+5 to maximum Y', '+6 to maximum Y'])[0].dispEn).toBe('+11 to maximum Y')
    expect(agg(['0.25% chance to W', '0.25% chance to W', '0.25% chance to W'])[0].dispEn).toBe('0.75% chance to W')
    const b = agg(['Your Maps cannot contain Abysses', 'Your Maps cannot contain Abysses'])
    expect(b.length).toBe(1); expect(b[0].kind).toBe('boolean')
    const m = agg(['10% chance to gain 2 additional Z', '10% chance to gain 2 additional Z'])
    expect(m[0].kind).toBe('multi'); expect(m[0].count).toBe(2)
    expect(agg(['[ContainsAbyss|Abysses] spawn 2 additional [Rare] Monsters'])[0].dispEn).toBe('Abysses spawn 2 additional Rare Monsters')
  })
  it('中文:依值對到數字換成總和;對不上退回英文', () => {
    const zh = (en: string) => en === 'Maps have 5% chance to contain a Beast' ? '地圖有 5% 機率含有 1 個野獸' : en
    expect(agg(['Maps have 5% chance to contain a Beast', 'Maps have 5% chance to contain a Beast'], zh)[0].dispZh).toBe('地圖有 10% 機率含有 1 個野獸')
    const g = agg(['Maps have 5% chance to contain V'], () => '翻譯數字對不上 99%')[0]
    expect(g.zhFallback).toBe(true)
    expect(g.dispZh).toBe(g.dispEn)
  })
  it('數字解析與格式', () => {
    expect(findStatNumbers('a-5 and -3').map(t => t.val)).toEqual([5, -3])
    expect(fmtStatNum(2.50000001)).toBe('2.5')
    expect(fmtStatNum(3, true)).toBe('+3')
    expect(stripStatMarkup('[A|B] and [C]')).toBe('B and C')
  })
})

describe('中文對照、搜尋、版本比較', () => {
  it('3.30.0 中文名稱與詞條可搜', () => {
    const t = loadTree()
    const zh = AtlasI18n.parse(read('versions/3.30.0/atlas_tree_zh.json'))
    const keys = atlasNodeSearchKeys(t, zh)
    const i = t.nodes.findIndex(n => n.kind === 1 && zh.nodeName(n.id, n.name) !== n.name)
    const n = t.nodes[i]
    expect(atlasSearchNodes(keys, n.name.toUpperCase())).toContain(i)
    expect(atlasSearchNodes(keys, zh.nodeName(n.id, n.name))).toContain(i)
    expect(atlasSearchNodes(keys, '  ')).toEqual([])
  })
  it('3.29.1 → 3.30.0 比較:有新增 / 移除 / 變動,依 id 排序', () => {
    const ot = loadTree('3.29.1')
    const nt = loadTree('3.30.0')
    const oz = AtlasI18n.parse(read('versions/3.29.1/atlas_tree_zh.json'))
    const nz = AtlasI18n.parse(read('versions/3.30.0/atlas_tree_zh.json'))
    backfillAtlasI18n(nz, nt, oz, ot)
    const d = computeAtlasTreeDiff(ot, nt, oz, nz, '3.29.1', '3.30.0')
    expect(d.added.length + d.removed.length + d.modified.length).toBeGreaterThan(0)
    for (const l of [d.added, d.removed, d.modified]) for (let i = 1; i < l.length; i++) expect(l[i].id).toBeGreaterThan(l[i - 1].id)
    expect(d.modified.every(m => m.stats.length > 0 || m.nameChanged)).toBe(true)
  })
  it('合成樹比較(PobTools selftest)', async () => {
    const { diffStats } = await import('../src/atlas/diff')
    const r = diffStats(['15% increased Quantity'], ['20% increased Quantity'], null, null)
    expect(r).toMatchObject([{ kind: 'changed', oldNums: [15], newNums: [20] }])
    expect(diffStats(['5% chance to do X'], ['5% chance to do X', '20% increased effect of Y'], null, null)).toMatchObject([{ kind: 'added', en: '20% increased effect of Y' }])
  })
})

describe('機制分類與目錄', () => {
  it('機制對到這棵樹;叢集圖示對得到目錄(含 Sacred Flora = 豐收)', () => {
    const t = loadTree()
    const m = parseAtlasMechanics(read('versions/3.30.0/atlas_mechanics.json'))
    const idx = buildMechanicIndex(t, m)
    expect(idx.nodes.length).toBeGreaterThan(20)
    expect(atlasMechanicByEn('Sacred Flora')?.id).toBe('Harvest')
    expect(idx.masteries.size).toBeGreaterThan(20)
  })
  it('星盤:每個半區一片', () => {
    const db = AstrolabeDb.parse(read('astrolabes_poe1.json'))
    expect(db.regions.map(r => r.id)).toEqual(['NorthWest', 'NorthEast', 'SouthEast', 'SouthWest'])
    const a = db.all[0].id
    expect(db.canPlace([], 'NorthWest', a).code).toBe('ok')
    expect(db.canPlace([{ region: 'NorthWest', id: a }], 'NorthWest', a).code).toBe('regionOccupied')
    const s = db.sanitize([{ region: 'X', id: a }, { region: 'NorthWest', id: 'nope' }, { region: 'NorthEast', id: a }])
    expect(s.out).toEqual([{ region: 'NorthEast', id: a }])
    expect(s.note).toBe('，忽略 1 個未知半區，忽略 1 個未知星盤')
  })
  it('綢帶:3 格、每種 8 條、關鍵天賦單一種類 +2、祭祀碑器門檻', () => {
    const db = ThreadDb.parse(read('threads_poe1.json'))
    const ids = db.all.map(d => d.id)
    const rules = { singleTypeKeystone: false }
    expect(db.canPlace([{ id: ids[0], count: 1 }], ids[0], rules)).toBe('duplicate')
    expect(db.canPlace(ids.slice(0, 3).map(id => ({ id, count: 1 })), ids[3], rules)).toBe('full')
    expect(db.canPlace([{ id: ids[0], count: 1 }], ids[1], { singleTypeKeystone: true })).toBe('keystoneMixed')
    const s = db.sanitize([{ id: ids[0], count: 12 }, { id: 'nope', count: 1 }], rules)
    expect(s.out).toEqual([{ id: ids[0], count: 8 }])
    const ritual = db.all.find(d => d.mechanic === 'Ritual')!.id
    expect(db.ritualVesselSlots([{ id: ritual, count: 4 }])).toBe(2)
    expect(db.clampRitualVessels(3, [{ id: ritual, count: 1 }])).toBe(1)
    expect(threadSingleTypeFromStats(['Your Maps can only apply one type of Thread'])).toBe(true)
  })
  it('地圖:136 張、階級列表、未知 id 清掉', () => {
    const db = AtlasMapDb.parse(read('atlas_maps_poe1.json'))
    expect(db.all.length).toBe(136)
    expect(db.tiers.at(-1)).toBe(16)
    expect(db.sanitizeOne('MapWorldsCage')).toBe('MapWorldsCage')
    expect(db.sanitizeOne('nope')).toBe('')
    expect(MAP_TIER_UNIQUE).toBe(99)
    expect(db.all.filter(d => db.matchScore(d, '牢籠') > 0).map(d => d.id)).toContain('MapWorldsCage')
  })
})
