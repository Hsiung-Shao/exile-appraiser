/**
 * 兩個賽季的輿圖天賦樹比較(2026-12-09,移植 PobTools `atlas_diff.cpp`):以 GGG 節點 id 對齊,
 * 列出新增 / 移除 / 變動;變動的詞條依「數字換成 #」的模板分組、同組依位置配對。
 */
import type { AtlasI18n } from './i18n'
import { findStatNumbers } from './stat-agg'
import { nodeAllStats, type AtlasTree } from './tree'

export type AtlasStatDeltaKind = 'changed' | 'added' | 'removed'

export interface AtlasStatDelta {
  kind: AtlasStatDeltaKind
  /** 新的一邊(新增 / 變動);移除時是舊的一邊 */
  en: string
  enOld: string
  zh: string
  zhOld: string
  oldNums: number[]
  newNums: number[]
}

export interface AtlasNodeDiff {
  id: number
  nodeKind: number
  name: string
  nameZh: string
  nameChanged: boolean
  nameOld: string
  nameOldZh: string
  stats: AtlasStatDelta[]
  statsOld: string[]
  statsNew: string[]
}

export interface AtlasTreeDiff {
  oldVer: string
  newVer: string
  added: AtlasNodeDiff[]
  removed: AtlasNodeDiff[]
  modified: AtlasNodeDiff[]
}

interface NormLine { raw: string, tmpl: string, nums: number[] }

function normalize (s: string): NormLine {
  let tmpl = ''
  const nums: number[] = []
  let prev = 0
  for (const t of findStatNumbers(s)) {
    tmpl += s.slice(prev, t.pos) + '#'
    nums.push(t.val)
    prev = t.pos + t.len
  }
  return { raw: s, tmpl: tmpl + s.slice(prev), nums }
}

const zhOf = (i18n: AtlasI18n | null, en: string) => i18n ? i18n.statLine(en) : en
const sameNums = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i])

export function diffStats (oldStats: readonly string[], newStats: readonly string[], i18nOld: AtlasI18n | null, i18nNew: AtlasI18n | null): AtlasStatDelta[] {
  const oldByT = new Map<string, NormLine[]>()
  const newByT = new Map<string, NormLine[]>()
  const order: string[] = []
  for (const s of newStats) {
    const n = normalize(s)
    if (!newByT.has(n.tmpl) && !oldByT.has(n.tmpl)) order.push(n.tmpl)
    const l = newByT.get(n.tmpl); if (l) l.push(n); else newByT.set(n.tmpl, [n])
  }
  for (const s of oldStats) {
    const n = normalize(s)
    const l = oldByT.get(n.tmpl); if (l) l.push(n); else oldByT.set(n.tmpl, [n])
  }
  for (const s of oldStats) {
    const n = normalize(s)
    if (!newByT.has(n.tmpl) && !order.includes(n.tmpl)) order.push(n.tmpl)
  }
  const out: AtlasStatDelta[] = []
  const blank = { enOld: '', zhOld: '', oldNums: [], newNums: [] }
  for (const t of order) {
    const ol = oldByT.get(t) ?? []
    const nl = newByT.get(t) ?? []
    const common = Math.min(ol.length, nl.length)
    for (let i = 0; i < common; i++) {
      if (sameNums(ol[i].nums, nl[i].nums)) continue
      out.push({ kind: 'changed', en: nl[i].raw, enOld: ol[i].raw, zh: zhOf(i18nNew, nl[i].raw), zhOld: zhOf(i18nOld, ol[i].raw), oldNums: ol[i].nums, newNums: nl[i].nums })
    }
    for (let i = common; i < nl.length; i++) out.push({ ...blank, kind: 'added', en: nl[i].raw, zh: zhOf(i18nNew, nl[i].raw) })
    for (let i = common; i < ol.length; i++) out.push({ ...blank, kind: 'removed', en: ol[i].raw, zh: zhOf(i18nOld, ol[i].raw) })
  }
  return out
}

export function computeAtlasTreeDiff (oldTree: AtlasTree, newTree: AtlasTree, i18nOld: AtlasI18n | null, i18nNew: AtlasI18n | null, oldLabel: string, newLabel: string): AtlasTreeDiff {
  const diff: AtlasTreeDiff = { oldVer: oldLabel, newVer: newLabel, added: [], removed: [], modified: [] }
  const oldById = new Map(oldTree.nodes.map(n => [n.id, n]))
  const newIds = new Set(newTree.nodes.map(n => n.id))
  const base = (id: number, kind: number, name: string, nameZh: string): AtlasNodeDiff =>
    ({ id, nodeKind: kind, name, nameZh, nameChanged: false, nameOld: '', nameOldZh: '', stats: [], statsOld: [], statsNew: [] })
  for (const nn of newTree.nodes) {
    const nameZh = i18nNew ? i18nNew.nodeName(nn.id, nn.name) : nn.name
    const on = oldById.get(nn.id)
    if (!on) {
      diff.added.push({ ...base(nn.id, nn.kind, nn.name, nameZh), statsNew: nodeAllStats(nn) })
      continue
    }
    const deltas = diffStats(nodeAllStats(on), nodeAllStats(nn), i18nOld, i18nNew)
    const nameChanged = on.name !== nn.name
    if (!deltas.length && !nameChanged) continue
    const nd = base(nn.id, nn.kind, nn.name, nameZh)
    nd.nameChanged = nameChanged
    if (nameChanged) { nd.nameOld = on.name; nd.nameOldZh = i18nOld ? i18nOld.nodeName(on.id, on.name) : on.name }
    nd.stats = deltas
    nd.statsOld = nodeAllStats(on)
    nd.statsNew = nodeAllStats(nn)
    diff.modified.push(nd)
  }
  for (const on of oldTree.nodes) {
    if (newIds.has(on.id)) continue
    diff.removed.push({ ...base(on.id, on.kind, on.name, i18nOld ? i18nOld.nodeName(on.id, on.name) : on.name), statsOld: nodeAllStats(on) })
  }
  const byId = (a: AtlasNodeDiff, b: AtlasNodeDiff) => a.id - b.id
  diff.added.sort(byId); diff.removed.sort(byId); diff.modified.sort(byId)
  return diff
}

/** 新賽季沒有翻譯、但舊賽季有一模一樣英文句的詞條,沿用舊翻譯(只收逐字相同);回傳補了幾條 */
export function backfillAtlasI18n (newI18n: AtlasI18n, newTree: AtlasTree, oldI18n: AtlasI18n, oldTree: AtlasTree): number {
  const old = new Map<string, string>()
  for (const n of oldTree.nodes) for (const en of nodeAllStats(n)) { const z = oldI18n.stats.get(en); if (z != null && !old.has(en)) old.set(en, z) }
  let added = 0
  for (const n of newTree.nodes) {
    for (const en of nodeAllStats(n)) {
      if (newI18n.stats.has(en)) continue
      const z = old.get(en)
      if (z == null) continue
      newI18n.stats.set(en, z)
      added++
    }
  }
  return added
}
