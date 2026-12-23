// 章節地圖(2026-12-09,章節助手「劇情指南」):PoE1 遊戲內世界面板的節點與底圖。
// 資料 = data/poe1/campaign/maps/pins.json(scripts/sync-campaign-maps.mjs,全部取自 GGPK:mappins / worldareas / acts)。
// 座標 = 世界面板座標(`panel`,902 × 570);底圖不論解析度都以比例對位。
// PoE2(2026-12-23,使用者要求):遊戲的世界地圖是 3D 場景,沒有座標與底圖 → 路線示意圖(`schematic`):節點手排成格子、連線取自 GGPK,
//   data/poe2/campaign/maps/pins.json(scripts/sync-campaign-maps-poe2.mjs)只有位置與連線,名稱 / 傳送點 / 頭目由 `schematicMaps` 從 guide.json 補上。
// 零依賴:main(esbuild)與 renderer 都能 import。

import { areaInfoOf, blockEnd, type FlatStep, type GuideData, type GuideText } from './guide'

export interface MapPin {
  id: string
  x: number
  y: number
  /** 這個節點代表的區域(worldareas Id;同一節點可有好幾層,例:禁靈之獄 1_1_7_1 / 1_1_7_2) */
  areas: string[]
  name: GuideText
  wp?: true
  town?: true
  /** 有頭目(只有示意圖用) */
  boss?: true
}
/** `img` 沒有 = 示意圖(不畫底圖) */
export interface ActMap { img?: string, pins: MapPin[], edges: Array<[string, string]> }
export interface CampaignMaps {
  schema: number
  source: { ggpk: string }
  panel: { w: number, h: number }
  acts: Record<string, ActMap>
  /** 示意圖:一格的大小(節點間距;標籤寬度與檢視範圍依它算) */
  cell?: { w: number, h: number }
}

/** data/poe2/campaign/maps/pins.json:只有位置與連線 */
export interface SchematicData {
  schema: number
  source: { ggpk: string }
  schematic: true
  cell: { w: number, h: number }
  panel: { w: number, h: number }
  acts: Record<string, { pins: Array<{ id: string, x: number, y: number, areas: string[] }>, edges: Array<[string, string]> }>
}

/** 示意圖資料 + 路線資料(名稱 / 城鎮 / 傳送點 / 頭目;介面換字後的那一份)→ 與 PoE1 同一種地圖 */
export function schematicMaps (d: SchematicData, g: GuideData): CampaignMaps {
  const acts: Record<string, ActMap> = {}
  for (const [n, a] of Object.entries(d.acts)) {
    acts[n] = {
      edges: a.edges,
      pins: a.pins.map(p => {
        const info = areaInfoOf(g, p.id)
        return {
          ...p,
          name: g.areas[p.id] ?? { en: p.id, zh: null },
          ...(info?.wp ? { wp: true as const } : {}),
          ...(info?.bosses?.length ? { boss: true as const } : {}),
          ...(g.towns?.includes(p.id) ? { town: true as const } : {})
        }
      })
    }
  }
  return { schema: d.schema, source: d.source, panel: d.panel, cell: d.cell, acts }
}

/** 放大檢視的參數:`minW` = 至少看到多寬、`pad` = 四周留多少(示意圖的節點間距固定,依格子算) */
export function zoomOpt (m: CampaignMaps, kind: 'full' | 'zoom' | 'mini' | 'peek'): { minW: number, pad: number } {
  if (m.cell) return { minW: m.cell.w * 3, pad: m.cell.h * 0.5 }
  // PoE1 世界面板
  return { full: { minW: 360, pad: 46 }, zoom: { minW: 300, pad: 30 }, mini: { minW: 240, pad: 34 }, peek: { minW: 220, pad: 40 } }[kind]
}

/** 示意圖:圓點在一格裡的高度位置(下面留給名稱;scripts/sync-campaign-maps-poe2.mjs `DOT` 同值) */
export const SCHEMATIC_DOT = 0.3

/** 示意圖整章:剛好包住有節點的格子(寬高比跟著那一章,沒有底圖要遷就);底部多一點,英文長名會折成三行 */
export function schematicView (pins: MapPin[], cell: { w: number, h: number }): ViewRect {
  const xs = pins.map(p => p.x)
  const ys = pins.map(p => p.y)
  const x = Math.min(...xs) - cell.w / 2
  const y = Math.min(...ys) - cell.h * SCHEMATIC_DOT
  return { x, y, w: Math.max(...xs) + cell.w / 2 - x, h: Math.max(...ys) + cell.h * (1.1 - SCHEMATIC_DOT) - y }
}

/** 檢視範圍(世界面板座標) */
export interface ViewRect { x: number, y: number, w: number, h: number }

export function pinOfArea (m: ActMap | null | undefined, area: string | null | undefined): MapPin | null {
  if (!m || !area) return null
  return m.pins.find(p => p.areas.includes(area)) ?? null
}

/** 某一章路線經過的區域,依第一次到達的順序(同一章重複經過的只算一次) */
export function actAreaOrder (steps: FlatStep[], act: number): string[] {
  const out: string[] = []
  for (const s of steps) if (s.act === act && !out.includes(s.step.area)) out.push(s.step.area)
  return out
}

/** 這一章路線上每個節點第一次到達的順序(從 1 起;不在路線上的節點沒有) */
export function pinOrder (m: ActMap, steps: FlatStep[], act: number): Map<string, number> {
  const out = new Map<string, number>()
  for (const a of actAreaOrder(steps, act)) {
    const p = pinOfArea(m, a)
    if (p && !out.has(p.id)) out.set(p.id, out.size + 1)
  }
  return out
}

/** 某一章裡,某區域的每一個區域塊(路線可能經過好幾次,例:城鎮) */
export function areaBlocks (steps: FlatStep[], act: number, area: string): Array<{ start: number, steps: FlatStep[] }> {
  const out: Array<{ start: number, steps: FlatStep[] }> = []
  for (let i = 0; i < steps.length;) {
    const s = steps[i]
    const end = blockEnd(steps, i)
    if (s.act === act && s.step.area === area) out.push({ start: i, steps: steps.slice(i, end + 1) })
    i = end + 1
  }
  return out
}

/**
 * 包住幾個點的檢視範圍:寬高比固定為 `aspect`(寬 / 高),至少 `minW` 寬,四周留 `pad`,夾在面板內。
 * 一個點 = 以它為中心放大;點都在面板外(不該發生)= 整張。
 */
export function fitView (pts: Array<{ x: number, y: number }>, panel: { w: number, h: number }, opt: { aspect: number, minW: number, pad: number }): ViewRect {
  const full = fullView(panel, opt.aspect)
  if (!pts.length) return full
  const x0 = Math.min(...pts.map(p => p.x)) - opt.pad
  const x1 = Math.max(...pts.map(p => p.x)) + opt.pad
  const y0 = Math.min(...pts.map(p => p.y)) - opt.pad
  const y1 = Math.max(...pts.map(p => p.y)) + opt.pad
  const w = Math.max(opt.minW, x1 - x0, (y1 - y0) * opt.aspect)
  const h = w / opt.aspect
  // 放不進面板 = 整張(裁成同寬高比)
  if (w >= full.w || h >= full.h) return full
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2
  const x = Math.min(Math.max(cx - w / 2, 0), panel.w - w)
  const y = Math.min(Math.max(cy - h / 2, 0), panel.h - h)
  return { x: round(x), y: round(y), w: round(w), h: round(h) }
}

/** 整張面板,裁成指定寬高比(置中) */
export function fullView (panel: { w: number, h: number }, aspect: number): ViewRect {
  if (panel.w / panel.h > aspect) {
    const w = panel.h * aspect
    return { x: round((panel.w - w) / 2), y: 0, w: round(w), h: panel.h }
  }
  const h = panel.w / aspect
  return { x: 0, y: round((panel.h - h) / 2), w: panel.w, h: round(h) }
}

const round = (n: number) => Math.round(n * 100) / 100
