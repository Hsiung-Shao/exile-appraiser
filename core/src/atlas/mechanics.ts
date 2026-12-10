/**
 * 輿圖聯盟機制分類(2026-12-09,移植 PobTools `atlas_mechanics.cpp` 的目錄與 `AtlasMechanicDb` 讀取)。
 * 每季的 `atlas_mechanics.json`(PobTools 由叢集與圖示推出)= 機制 id → GGG 節點 id。
 * 叢集中央圖示(mastery)的英文名就是目錄的 en(PobTools 產生器用同一個鍵,不會漂移)。
 */
import type { AtlasTree } from './tree'

export interface AtlasMechanicDef { id: string, token: string, en: string, zh: string }

export const ATLAS_MECHANICS: readonly AtlasMechanicDef[] = [
  { id: 'Abyss', token: 'Abyss', en: 'Abyss', zh: '深淵' },
  { id: 'Kirac', token: 'Anomalies', en: 'Atlas Anomalies', zh: '輿圖異常' },
  { id: 'Memory', token: 'Memories', en: 'Atlas Memories', zh: '輿圖記憶' },
  { id: 'Bestiary', token: 'Bestiary', en: 'Bestiary', zh: '獸獵' },
  { id: 'Betrayal', token: 'Jun', en: 'Betrayal', zh: '反叛' },
  { id: 'Beyond', token: 'Beyond', en: 'Beyond', zh: '超越' },
  { id: 'Blight', token: 'Blight', en: 'Blight', zh: '凋落' },
  { id: 'Breach', token: 'Breach', en: 'Breach', zh: '裂痕' },
  { id: 'Conqueror', token: 'Conqueror', en: 'Conquerors', zh: '征服者' },
  { id: 'Delirium', token: 'Delirium', en: 'Delirium', zh: '譫妄' },
  { id: 'Delve', token: 'Delve', en: 'Delve', zh: '掘獄' },
  { id: 'Divination', token: 'Divination', en: 'Divination Cards', zh: '命運卡' },
  { id: 'Essence', token: 'Essence', en: 'Essence', zh: '精髓' },
  { id: 'Expedition', token: 'Expedition', en: 'Expedition', zh: '探險' },
  { id: 'Gold', token: 'Gold', en: 'Gold', zh: '金幣' },
  { id: 'Harvest', token: 'Harvest', en: 'Harvest', zh: '豐收' },
  { id: 'Heist', token: 'Heist', en: 'Heist', zh: '劫盜' },
  { id: 'Incursion', token: 'Alva', en: 'Incursion', zh: '穿越' },
  { id: 'Labyrinth', token: 'Labyrinth', en: 'Labyrinth', zh: '帝王迷宮' },
  { id: 'Legion', token: 'Legion', en: 'Legion', zh: '戰亂' },
  { id: 'Magics', token: 'MagicMonsters', en: 'Magic Monsters', zh: '魔法怪物' },
  { id: 'Map Tier', token: 'Map', en: 'Maps', zh: '地圖' },
  { id: 'Mercenary', token: 'Mercenaries', en: 'Mercenaries', zh: '傭兵' },
  { id: 'Mirage', token: 'Mirage', en: 'Mirage', zh: '蜃景' },
  { id: 'Rares', token: 'RareMonsters', en: 'Rare Monsters', zh: '稀有怪物' },
  { id: 'Ritual', token: 'Ritual', en: 'Ritual', zh: '祭祀' },
  { id: 'Anarchy', token: 'Anarchy', en: 'Rogue Exiles', zh: '盜賊流亡者' },
  { id: 'Sentinel', token: 'Sentinek', en: 'Sentinels', zh: '守望' },
  { id: 'Kalguur', token: 'Settlers', en: 'Settlers of Kalguur', zh: '卡爾葛拓荒者' },
  { id: 'Domination', token: 'Domination', en: 'Shrines', zh: '神殿' },
  { id: 'Strongbox', token: 'Strongbox', en: 'Strongboxes', zh: '保險箱' },
  { id: 'Synthesis', token: 'Synthesis', en: 'Synthesis', zh: '追憶' },
  { id: 'Tangle', token: 'Tangle', en: 'The Eater of Worlds', zh: '吞噬天地' },
  { id: 'CleansingFire', token: 'CleansingFire', en: 'The Searing Exarch', zh: '灼烙總督' },
  { id: 'ElderShaper', token: 'ElderShaper', en: 'The Shaper and Elder', zh: '塑界者和尊師' },
  { id: 'Scarab', token: 'Thread', en: 'Threads', zh: '綢帶' },
  { id: 'Torment', token: 'Torment', en: 'Torment', zh: '罪魂' },
  { id: 'Ultimatum', token: 'Ultimatum', en: 'Ultimatum', zh: '通牒' },
  { id: 'Unique', token: 'UniqueMonsters', en: 'Unique Monsters', zh: '傳奇怪物' },
  { id: 'Vaal', token: 'Vaal', en: 'Vaal Side Areas', zh: '瓦爾區域' },
  { id: 'Wildwood', token: 'AzmeriForest', en: 'Viridian Wildwood', zh: '翠綠荒林' }
]

/** 遊戲改名但圖示沒換的叢集(3.30 豐收叢集叫 Sacred Flora) */
const RENAMES: ReadonlyArray<{ en: string, id: string, zh: string }> = [
  { en: 'Sacred Flora', id: 'Harvest', zh: '聖潔之花' }
]

export function atlasMechanicById (id: string): AtlasMechanicDef | undefined {
  return ATLAS_MECHANICS.find(d => d.id === id)
}

export function atlasMechanicByEn (en: string): AtlasMechanicDef | undefined {
  const d = ATLAS_MECHANICS.find(d => d.en === en)
  if (d) return d
  const r = RENAMES.find(r => r.en === en)
  return r ? atlasMechanicById(r.id) : undefined
}

/** 叢集圖示的中文標籤:改名的叢集用新名的中文 */
export function atlasMasteryLabelZh (en: string): string | undefined {
  const d = atlasMechanicByEn(en)
  if (!d) return undefined
  if (d.en === en) return d.zh
  return RENAMES.find(r => r.en === en)?.zh ?? en
}

export interface AtlasMechanicEntry { def: AtlasMechanicDef, clusters: number, nodeIds: number[] }
export interface AtlasMechanicMap { tag: string, unassigned: number, entries: AtlasMechanicEntry[] }

export function parseAtlasMechanics (text: string): AtlasMechanicMap {
  const doc = JSON.parse(text)
  if (doc?.format !== 'pobtools-atlas-mechanics') throw new Error('atlas_mechanics.json 格式不符')
  const entries: AtlasMechanicEntry[] = []
  for (const jg of Array.isArray(doc.mechanics) ? doc.mechanics : []) {
    const def = atlasMechanicById(String(jg?.id ?? ''))
    if (!def) continue
    const nodeIds = Array.isArray(jg.nodes) ? jg.nodes.filter((n: unknown) => Number.isInteger(n)) : []
    if (!nodeIds.length) continue
    entries.push({ def, clusters: Number(jg.clusters) || 0, nodeIds })
  }
  entries.sort((a, b) => a.def.en < b.def.en ? -1 : a.def.en > b.def.en ? 1 : 0)
  return { tag: typeof doc.tag === 'string' ? doc.tag : '', unassigned: Number(doc.unassigned) || 0, entries }
}

export interface AtlasMechanicIndex {
  /** 機制 id → 這棵樹的節點索引(依目錄英文名排序) */
  nodes: Array<{ id: string, idx: number[] }>
  /** 機制 id → mastery 索引 */
  masteries: Map<string, number[]>
}

export function buildMechanicIndex (t: AtlasTree, m: AtlasMechanicMap | null): AtlasMechanicIndex {
  const nodes: AtlasMechanicIndex['nodes'] = []
  if (m) {
    for (const e of m.entries) {
      const idx = e.nodeIds.map(id => t.indexOfId(id)).filter(i => i >= 0)
      if (idx.length) nodes.push({ id: e.def.id, idx })
    }
  }
  const masteries = new Map<string, number[]>()
  t.masteries.forEach((ms, i) => {
    const d = atlasMechanicByEn(ms.name)
    if (!d) return
    const l = masteries.get(d.id)
    if (l) l.push(i); else masteries.set(d.id, [i])
  })
  return { nodes, masteries }
}
