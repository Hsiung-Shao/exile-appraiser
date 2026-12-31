/**
 * PoE2 祭祀面板的獎勵格(12 欄 × 10 列):在畫面上找格線。
 * 面板大小與上下位置跟著 client 高度(1440p:格長約 70.2;第一列上緣鍵盤滑鼠介面約 355、手把介面約 411),左右位置會隨開著的側邊面板移動
 * → 上下只在這兩個位置附近找,左右整個寬度找。
 * 倉庫 / 商店的格子長度相同但列數更多 → 上下各多看一列,格線還繼續就不是祭祀面板。
 */

/** 畫面的一塊像素;`x` / `y` = 這塊左上角在 client 內的位置(實體像素) */
export interface Pixels {
  data: Uint8Array | Uint8ClampedArray
  width: number
  height: number
  channels: number
  /** 藍在前(Electron `toBitmap`) */
  bgr: boolean
  x: number
  y: number
}

export interface Rect { x: number, y: number, w: number, h: number }

/** 第一格左上與格長(client 實體像素) */
export interface RitualGrid { x: number, y: number, pitch: number }

export const COLS = 12
export const ROWS = 10
/** 第一列上緣:鍵盤滑鼠介面、手把介面(面板較低;2026-12-30 使用者截圖) */
const TOPS = [355.3 / 1440, 411 / 1440]
const PITCH = 70.2 / 1440
/** 上下可偏多少(1440p px) */
const DRIFT = 10
/** 格線比兩側亮這麼多(r + g + b)才算 */
const LINE = 18
/** 兩個方向的格線各要看到這個比例 */
const MIN_SHARE = 0.5
/** 格子外的那一列 / 欄位還看得到這麼多條垂直線 = 更大的格子(倉庫、商店) */
const OUTSIDE_SHARE = 0.6

/** 格線最多往右認錯幾欄 */
const MAX_COLUMN_SLIP = 3

/** 使用者框的範圍(client 比例 0–1) */
export interface Region { x: number, y: number, w: number, h: number }
/** 獎勵格要有這麼多落在框內才算。倉庫與祭祀的格子有一半重疊 → 不能只要求一半 */
const REGION_SHARE = 0.7

/** 要擷取的範圍:兩種介面的獎勵格上下各多一列;寬度 = 整個畫面,有框就只看框附近(至少放得下整個獎勵格) */
export function ritualSearchRect (client: { w: number, h: number }, region?: Region | null): Rect {
  const p = PITCH * client.h
  const drift = DRIFT * client.h / 1440
  const y = Math.max(0, Math.floor(TOPS[0] * client.h - p - drift))
  const h = Math.min(client.h, Math.ceil((TOPS[TOPS.length - 1] * client.h) + (ROWS + 1) * p + drift)) - y
  if (!region) return { x: 0, y, w: client.w, h }
  const w = Math.min(client.w, Math.ceil(Math.max(region.w * client.w, COLS * p) + (COLS / 2) * p))
  const x = Math.round(Math.min(Math.max((region.x + region.w / 2) * client.w - w / 2, 0), client.w - w))
  return { x, y, w, h }
}

/** 獎勵格是不是在使用者框的範圍裡 */
export function gridInRegion (g: RitualGrid, region: Region, client: { w: number, h: number }): boolean {
  const w = COLS * g.pitch; const h = ROWS * g.pitch
  const ox = Math.min(g.x + w, (region.x + region.w) * client.w) - Math.max(g.x, region.x * client.w)
  const oy = Math.min(g.y + h, (region.y + region.h) * client.h) - Math.max(g.y, region.y * client.h)
  return ox > 0 && oy > 0 && ox * oy >= REGION_SHARE * w * h
}

export function cellRect (g: RitualGrid, col: number, row: number, w = 1, h = 1): Rect {
  return { x: g.x + col * g.pitch, y: g.y + row * g.pitch, w: w * g.pitch, h: h * g.pitch }
}

/** 每條線附近比兩側亮多少;`side` = 往兩側看幾個像素 */
function ridge (mean: Float64Array, side: number): Uint8Array {
  const out = new Uint8Array(mean.length)
  for (let i = side; i < mean.length - side; i++) {
    const here = Math.max(mean[i - 1], mean[i], mean[i + 1])
    if (here - mean[i - side] > LINE && here - mean[i + side] > LINE) out[i] = 1
  }
  return out
}

/** 橫帶 [y0, y1) 每個 x 的平均亮度(隔行取樣) */
function columnMeans (p: Pixels, x0: number, x1: number, y0: number, y1: number): Float64Array {
  const out = new Float64Array(x1 - x0)
  const a = Math.max(0, Math.round(y0)); const b = Math.min(p.height, Math.round(y1))
  let n = 0
  for (let y = a; y < b; y += 2) {
    n++
    for (let x = x0, o = (y * p.width + x0) * p.channels; x < x1; x++, o += p.channels) out[x - x0] += p.data[o] + p.data[o + 1] + p.data[o + 2]
  }
  if (n) for (let i = 0; i < out.length; i++) out[i] /= n
  return out
}

function rowMeans (p: Pixels, x0: number, x1: number, y0: number, y1: number): Float64Array {
  const out = new Float64Array(y1 - y0)
  const a = Math.max(0, Math.round(x0)); const b = Math.min(p.width, Math.round(x1))
  const n = Math.max(1, Math.ceil((b - a) / 2))
  for (let y = y0; y < y1; y++) {
    let s = 0
    for (let x = a, o = (y * p.width + a) * p.channels; x < b; x += 2, o += 2 * p.channels) s += p.data[o] + p.data[o + 1] + p.data[o + 2]
    out[y - y0] = s / n
  }
  return out
}

const lineAt = (r: Uint8Array, pos: number): number => r[Math.round(pos)] ?? 0

/** 祭祀面板開著 → 獎勵格位置;沒開 = null。`p` 要含 `ritualSearchRect` 的範圍 */
export function findRitualGrid (p: Pixels, clientH: number): RitualGrid | null {
  for (const t of TOPS) {
    const g = findAt(p, clientH, t * clientH - p.y)
    if (g) return g
  }
  return null
}

/** 第一列上緣在 `top`(p 內的位置)附近時的獎勵格 */
function findAt (p: Pixels, clientH: number, top: number): RitualGrid | null {
  const k = clientH / 1440
  const pitch = PITCH * clientH
  const drift = Math.ceil(DRIFT * k)
  const side = Math.max(2, Math.round(4 * k))
  if (p.width < COLS * pitch + 2 * side || top - drift < 0) return null

  // 垂直線:每一列各看一次,物品蓋住某幾列也不影響其他列
  const bands: Uint8Array[] = []
  for (let r = 0; r < ROWS; r++) bands.push(ridge(columnMeans(p, 0, p.width, top + (r + 0.2) * pitch, top + (r + 0.8) * pitch), side))
  const seen = (bs: Uint8Array[], x: number) => {
    let n = 0
    for (const b of bs) for (let c = 0; c <= COLS; c++) n += lineAt(b, x + c * pitch)
    return n
  }
  let best = 0; let from = 0; let to = 0
  const last = p.width - side - COLS * pitch
  for (let x = side; x < last; x++) {
    const n = seen(bands, x)
    if (n > best) { best = n; from = to = x } else if (n === best && x === to + 1) to = x
  }
  if (best < MIN_SHARE * ROWS * (COLS + 1)) return null
  let x = (from + to) / 2

  // 水平線:每一欄各看一次
  const y0 = Math.max(0, Math.floor(top - drift - side - 1))
  const y1 = Math.min(p.height, Math.ceil(top + ROWS * pitch + drift + side + 2))
  const cols: Uint8Array[] = []
  for (let c = 0; c < COLS; c++) cols.push(ridge(rowMeans(p, x + (c + 0.2) * pitch, x + (c + 0.8) * pitch, y0, y1), side))
  let bestY = 0; let fy = 0; let ty = 0
  for (let y = top - drift; y <= top + drift; y++) {
    let n = 0
    for (const c of cols) for (let r = 0; r <= ROWS; r++) n += lineAt(c, y - y0 + r * pitch)
    if (n > bestY) { bestY = n; fy = ty = y } else if (n === bestY && y === ty + 1) ty = y
  }
  if (bestY < MIN_SHARE * COLS * (ROWS + 1)) return null
  const y = (fy + ty) / 2

  // 上下多一列還有同一組垂直線 → 倉庫 / 商店
  for (const r of [-1, ROWS]) {
    const b = [ridge(columnMeans(p, 0, p.width, y + (r + 0.25) * pitch, y + (r + 0.75) * pitch), side)]
    if (seen(b, x) >= OUTSIDE_SHARE * (COLS + 1)) return null
  }

  // 左右可能差幾欄(外框像格線、左邊幾欄的線被物品蓋住;2 格寬的物品會差兩欄):遊戲從第一欄開始放 → 左邊那欄有物品底色就往左,
  // 第一欄整欄是空的而下一欄最上面有就往右。拿走的獎勵會留空格,所以不能只看第一列;第一列以外要兩格以上才算,單獨一格可能是背景碰巧像底色。
  // 面板外框很亮但沒有物品底色,所以往左只認底色
  const grid = { x: x + p.x, y: y + p.y, pitch }
  const items = (c: number) => Array.from({ length: ROWS }, (_, r) => itemBackground(p, cellRect(grid, c, r)) > 0.1)
  const used = (c: number) => { const v = items(c); return v[0] || v.filter(Boolean).length >= 2 }
  let moved = 0
  while (moved < MAX_COLUMN_SLIP && grid.x - pitch >= p.x && used(-1)) { grid.x -= pitch; moved++ }
  if (!moved && !items(0).some(Boolean) && items(1)[0]) grid.x += pitch
  return grid
}

/** 看得到的格線比例(0–1):顯示中確認面板還開著;`skip` = 自己的徽章(client 座標),蓋到的線不算 */
export function gridShare (p: Pixels, g: RitualGrid, clientH: number, skip: readonly Rect[] = []): number {
  const side = Math.max(2, Math.round(4 * clientH / 1440))
  let n = 0; let all = 0
  const lum = (x: number, y: number) => {
    const o = (y * p.width + x) * p.channels
    return p.data[o] + p.data[o + 1] + p.data[o + 2]
  }
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c <= COLS; c++) {
      const cx = Math.round(g.x + c * g.pitch - p.x)
      const y0 = Math.round(g.y + (r + 0.2) * g.pitch - p.y); const y1 = Math.round(g.y + (r + 0.8) * g.pitch - p.y)
      if (cx - side - 2 < 0 || cx + side + 2 >= p.width || y0 < 0 || y1 >= p.height) continue
      if (skip.some(m => m.x < cx + p.x + side + 2 && m.x + m.w > cx + p.x - side - 2 && m.y < y1 + p.y && m.y + m.h > y0 + p.y)) continue
      all++
      const s = new Float64Array(2 * side + 5)
      let rows = 0
      for (let y = y0; y < y1; y += 2, rows++) for (let i = 0; i < s.length; i++) s[i] += lum(cx - side - 2 + i, y)
      const mid = side + 2
      const here = Math.max(s[mid - 1], s[mid], s[mid + 1]) / rows
      if (here - Math.min(s[mid - side - 1], s[mid - side]) / rows > LINE && here - Math.min(s[mid + side], s[mid + side + 1]) / rows > LINE) n++
    }
  }
  return all ? n / all : 0
}

/** 物品後面的深藍底 */
export const isNavy = (r: number, g: number, b: number): boolean => b >= 18 && b <= 60 && Math.max(r, g) <= 22 && b - Math.max(r, g) >= 10
/** 角色用不了的物品改畫暗紅底 */
export const isRed = (r: number, g: number, b: number): boolean => r >= 24 && r <= 60 && Math.max(g, b) <= 14 && r - Math.max(g, b) >= 18

export function forPixels (p: Pixels, box: Rect, inset: number, fn: (r: number, g: number, b: number) => void): void {
  const x0 = Math.max(0, Math.round(box.x - p.x + inset)); const x1 = Math.min(p.width, Math.round(box.x - p.x + box.w - inset))
  const y0 = Math.max(0, Math.round(box.y - p.y + inset)); const y1 = Math.min(p.height, Math.round(box.y - p.y + box.h - inset))
  const ri = p.bgr ? 2 : 0; const bi = p.bgr ? 0 : 2
  for (let y = y0; y < y1; y++) for (let x = x0, o = (y * p.width + x0) * p.channels; x < x1; x++, o += p.channels) fn(p.data[o + ri], p.data[o + 1], p.data[o + bi])
}

/** 物品底色佔這格多少(0–1) */
function itemBackground (p: Pixels, box: Rect): number {
  let n = 0; let bg = 0
  forPixels(p, box, Math.max(1, box.w * 0.06), (r, g, b) => { n++; if (isNavy(r, g, b) || isRed(r, g, b)) bg++ })
  return n ? bg / n : 0
}

/** 這格有沒有物品:空格幾乎全黑(實機截圖亮度 > 20 的像素 ≤ 0.2%,有物品的 ≥ 56%) */
export function isFilled (p: Pixels, box: Rect): boolean {
  let n = 0; let lit = 0
  forPixels(p, box, Math.max(1, box.w * 0.09), (r, g, b) => { n++; if (Math.max(r, g, b) > 20) lit++ })
  return n > 0 && lit / n > 0.15
}

const BLOCKS = 4
/** 每格切成 4×4 塊、每塊的平均顏色:用來看面板內容有沒有變(整面板的縮圖太粗,少一件 1×1 看不出來) */
export function panelPrint (p: Pixels, g: RitualGrid): Float32Array {
  const out = new Float32Array(COLS * ROWS * BLOCKS * BLOCKS * 3)
  let o = 0
  for (const b of blockRects(g)) {
    let n = 0; let r = 0; let gr = 0; let bl = 0
    forPixels(p, b, 0, (x, y, z) => { n++; r += x; gr += y; bl += z })
    if (n) { out[o] = r / n; out[o + 1] = gr / n; out[o + 2] = bl / n }
    o += 3
  }
  return out
}

/** 內容不同的格(欄 + 列 × COLS);被 `skip`(自己的徽章)碰到的塊不比 */
export function changedCells (a: Float32Array, b: Float32Array, g: RitualGrid, skip: readonly Rect[] = []): number[] {
  const out: number[] = []
  let o = 0; let i = 0
  for (const r of blockRects(g)) {
    const at = o
    const cell = Math.floor(i++ / (BLOCKS * BLOCKS))
    o += 3
    if (out[out.length - 1] === cell) continue
    if (Math.max(Math.abs(a[at] - b[at]), Math.abs(a[at + 1] - b[at + 1]), Math.abs(a[at + 2] - b[at + 2])) < 10) continue
    if (!skip.some(m => m.x < r.x + r.w && m.x + m.w > r.x && m.y < r.y + r.h && m.y + m.h > r.y)) out.push(cell)
  }
  return out
}

/** 每格去掉格線邊緣後的 4×4 塊 */
function * blockRects (g: RitualGrid): Generator<Rect> {
  const edge = g.pitch * 0.08; const size = (g.pitch - 2 * edge) / BLOCKS
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) for (let j = 0; j < BLOCKS; j++) for (let i = 0; i < BLOCKS; i++) yield { x: g.x + c * g.pitch + edge + i * size, y: g.y + r * g.pitch + edge + j * size, w: size, h: size }
}
