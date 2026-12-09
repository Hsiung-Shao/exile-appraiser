/**
 * 輿圖節點中文對照與搜尋(2026-12-09,移植 PobTools `atlas_i18n.cpp`)。
 * `atlas_tree_zh.json`:節點 id → 中文名、英文詞條整行 → 中文(兩邊行數相同才收)。找不到一律回英文。
 * 隨附的 3.30.0 對照來自同版 RePoE(不落後賽季),PobTools 落後賽季時的 prune / keep-fresh 不移植。
 */
import { stripStatMarkup } from './stat-agg'
import { ATLAS_START, nodeAllStats, type AtlasTree } from './tree'

export class AtlasI18n {
  readonly names = new Map<number, string>()
  readonly stats = new Map<string, string>()
  repoe = ''
  tag = ''

  static parse (text: string): AtlasI18n {
    const out = new AtlasI18n()
    const doc = JSON.parse(text)
    if (!doc || typeof doc.nodes !== 'object') throw new Error('atlas_tree_zh.json 沒有 nodes')
    for (const [key, v] of Object.entries<any>(doc.nodes)) {
      if (v == null || (!('zh' in v) && !('statsZh' in v))) continue
      const id = parseInt(key, 10)
      if (!Number.isFinite(id)) continue
      if (typeof v.zh === 'string' && v.zh) out.names.set(id, v.zh)
      if (Array.isArray(v.statsEn) && Array.isArray(v.statsZh) && v.statsEn.length === v.statsZh.length) {
        v.statsEn.forEach((en: unknown, i: number) => {
          const zh = v.statsZh[i]
          if (typeof en === 'string' && typeof zh === 'string' && !out.stats.has(en)) out.stats.set(en, zh)
        })
      }
    }
    out.repoe = typeof doc.repoe === 'string' ? doc.repoe : ''
    out.tag = typeof doc.tag === 'string' ? doc.tag : ''
    return out
  }

  nodeName (id: number, en: string): string {
    return this.names.get(id) ?? en
  }

  statLine (en: string): string {
    return this.stats.get(en) ?? en
  }

  /**
   * 統計面板的多選一節點行是 `<基底>: <選項>[ / <選項>]`(nodeAggStats),整句沒有對照 → 兩邊分開翻。
   * 對不上就回英文。
   */
  aggLine (en: string): string {
    const whole = this.stats.get(en)
    if (whole != null) return whole
    const lastNl = en.lastIndexOf('\n')
    const sep = en.indexOf(': ', lastNl < 0 ? 0 : lastNl)
    if (sep < 0) return en
    const picks = en.slice(sep + 2)
    const base: string[] = []
    for (const line of en.split('\n')) {
      const tail = ': ' + picks
      if (!line.endsWith(tail)) return en
      base.push(line.slice(0, line.length - tail.length))
    }
    const pick = picks.split(' / ').map(p => this.statLine(p)).join(' / ')
    const zb = this.statLine(base.join('\n'))
    return zb.split('\n').map(l => l + '：' + pick).join('\n')
  }
}

/** 每個節點的搜尋鍵:名稱 + 中文名 + 所有選項詞條(去標記)+ 中文詞條,小寫 */
export function atlasNodeSearchKeys (t: AtlasTree, zh: AtlasI18n | null): string[] {
  return t.nodes.map(n => {
    if (n.kind === ATLAS_START) return ''
    let k = n.name
    if (zh) k += '\n' + zh.nodeName(n.id, n.name)
    for (const s of nodeAllStats(n)) {
      k += '\n' + stripStatMarkup(s)
      if (zh) k += '\n' + stripStatMarkup(zh.statLine(s))
    }
    return k.toLowerCase()
  })
}

/** 子字串比對(去前後空白、不分大小寫);空字串回 [] */
export function atlasSearchNodes (keys: readonly string[], query: string): number[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return []
  const hits: number[] = []
  keys.forEach((k, i) => { if (k.includes(needle)) hits.push(i) })
  return hits
}
