/**
 * PoE2 祭祀面板:一張畫面 → 每件獎勵是什麼(圖示比對)。
 * - 遊戲一欄一欄由上往下放 → 照這個順序,第一個還沒處理的格子就是下一件的左上角;每種可能的大小都試,最像的定案。
 * - 比「形狀」(灰階相關係數,不受明暗影響)。貢禮不夠的獎勵遊戲畫成灰色、沒有顏色可比,只看形狀;有顏色的再加上色差。
 * - 已延後的獎勵也是灰色,另外在右下角有一個圓形標記 → `deferred`(貢禮不夠的灰色沒有標記)。
 * - 要夠像;跟第一名幾乎一樣像的其他物品一起列出(只差顏色的兆變灰後分不出來)→ 呼叫端顯示範圍。認不出就說認不出。
 */
import { COLS, ROWS, cellRect, forPixels, isFilled, isRed, type Pixels, type Rect, type RitualGrid } from './grid'
import { ITEM_BG, cellPx, type RitualIcon, type RitualIcons } from './icons'

export interface RitualReward {
  col: number
  row: number
  w: number
  h: number
  unique: boolean
  /** 灰色 = 貢禮不夠、已延後(或被物品過濾器隱藏) */
  grey: boolean
  /** 已延後(右下角有延後標記) */
  deferred: boolean
  /** 可能的物品(英文 refName);一個 = 確定;空的 = 認不出(只有已延後的會這樣) */
  items: string[]
  /** 形狀相似度(1 = 相同) */
  score: number
}

export interface RitualReading {
  rewards: RitualReward[]
  /** 有物品但認不出的格數 */
  unknownCells: number
}

/** 形狀至少這麼像 */
export const MIN_LIKENESS = 0.85
/** 有顏色時每通道平均色差的上限 */
const MAX_COLOUR = 40
/** 有顏色:分數 = 相似度 − 色差 / COLOUR_SCALE */
const COLOUR_SCALE = 200
/** 分數差在這以內 = 分不出 */
const TIE = 0.02
/** 對位:1440p 下左右上下各試幾個像素 */
const SHIFT = 2
/** 要細比的:初步相似度離第一名這麼近,最多幾個(同一張圖只換顏色的可以有十幾種) */
const NEAR = 0.15
const SHORTLIST = 32

/** 每個 (x, y) 左上方的 RGB 總和;暗紅底先換成深藍底 */
class Sums {
  private readonly stride: number
  private readonly s: Uint32Array
  constructor (p: Pixels, private readonly box: Rect) {
    const { w, h } = box
    this.stride = (w + 1) * 3
    this.s = new Uint32Array(this.stride * (h + 1))
    const ri = p.bgr ? 2 : 0; const bi = p.bgr ? 0 : 2
    for (let y = 0; y < h; y++) {
      let r = 0; let g = 0; let b = 0
      let o = ((y + box.y - p.y) * p.width + box.x - p.x) * p.channels
      let i = (y + 1) * this.stride + 3
      for (let x = 0; x < w; x++, o += p.channels, i += 3) {
        const cr = p.data[o + ri]; const cg = p.data[o + 1]; const cb = p.data[o + bi]
        if (isRed(cr, cg, cb)) { r += ITEM_BG[0]; g += ITEM_BG[1]; b += ITEM_BG[2] } else { r += cr; g += cg; b += cb }
        this.s[i] = this.s[i - this.stride] + r
        this.s[i + 1] = this.s[i + 1 - this.stride] + g
        this.s[i + 2] = this.s[i + 2 - this.stride] + b
      }
    }
  }

  private at (x: number, y: number, c: number): number {
    const xx = Math.min(Math.max(x - this.box.x, 0), this.box.w); const yy = Math.min(Math.max(y - this.box.y, 0), this.box.h)
    const ix = Math.min(Math.floor(xx), this.box.w - 1); const iy = Math.min(Math.floor(yy), this.box.h - 1)
    const fx = xx - ix; const fy = yy - iy
    const o = iy * this.stride + ix * 3 + c
    return (this.s[o] * (1 - fx) + this.s[o + 3] * fx) * (1 - fy) + (this.s[o + this.stride] * (1 - fx) + this.s[o + this.stride + 3] * fx) * fy
  }

  /** 框縮成 W × H 的 RGB(面積平均) */
  shrink (box: Rect, W: number, H: number): Float32Array {
    const out = new Float32Array(W * H * 3)
    const sx = box.w / W; const sy = box.h / H
    for (let c = 0; c < 3; c++) {
      let up = new Float64Array(W + 1)
      for (let i = 0; i <= W; i++) up[i] = this.at(box.x + i * sx, box.y, c)
      for (let j = 0; j < H; j++) {
        const down = new Float64Array(W + 1)
        for (let i = 0; i <= W; i++) down[i] = this.at(box.x + i * sx, box.y + (j + 1) * sy, c)
        for (let i = 0; i < W; i++) out[(j * W + i) * 3 + c] = (down[i + 1] - down[i] - up[i + 1] + up[i]) / (sx * sy)
        up = down
      }
    }
    return out
  }
}

/** 要比的像素:去掉格線邊緣、左上角(堆疊數量 / 傳奇角花)、右下角(延後標記 / 傳奇角花) */
function maskOf (w: number, h: number, n: number): number[] {
  const out: number[] = []
  const wide = w === 1 && h === 1 ? 0.5 : 0.38
  for (let j = 0; j < h * n; j++) {
    for (let i = 0; i < w * n; i++) {
      const x = (i + 0.5) / n; const y = (j + 0.5) / n
      if (x < 0.1 || y < 0.1 || x > w - 0.1 || y > h - 0.1) continue
      if ((x < wide && y < 0.38) || (x > w - 0.4 && y > h - 0.4)) continue
      out.push(j * w * n + i)
    }
  }
  return out
}

/** 灰階減平均、除以長度 → 相關係數 = 內積 */
function shape (rgb: ArrayLike<number>, mask: number[]): Float32Array {
  const g = new Float32Array(mask.length)
  let mean = 0
  for (let k = 0; k < mask.length; k++) { const o = mask[k] * 3; mean += g[k] = 0.3 * rgb[o] + 0.59 * rgb[o + 1] + 0.11 * rgb[o + 2] }
  mean /= mask.length
  let len = 0
  for (let k = 0; k < g.length; k++) { g[k] -= mean; len += g[k] * g[k] }
  len = Math.sqrt(len) || 1
  for (let k = 0; k < g.length; k++) g[k] /= len
  return g
}
const dot = (a: Float32Array, b: Float32Array): number => { let s = 0; for (let k = 0; k < a.length; k++) s += a[k] * b[k]; return s }
function colourGap (a: ArrayLike<number>, b: ArrayLike<number>, mask: number[]): number {
  let s = 0
  for (const m of mask) for (let c = 0; c < 3; c++) s += (a[m * 3 + c] - b[m * 3 + c]) ** 2
  return Math.sqrt(s / (mask.length * 3))
}

/**
 * 延後標記(格子右下角的圓形圖案)的灰階範本,0–f = 暗到亮;取自 2026-12-31 使用者三張 1440p 截圖的 18 個標記(中位數)。
 * 標記大小固定,不隨物品大小變;只比圓圈裡面,外側是物品框。
 */
const MARK = [
  '53444121100b63', '213444bc310a63', '21334aa8d72962', '22387ab7dbc952', '117de7bb5e9e42', '32d6eccd9e4d72', '25c3dda6f969b2',
  '16c2ecc8be86c2', '16c2e37c5896d2', '12d3da8bd698b3', '0196c2ee669d83', '002cb16d35d773', '6656db7c7d8372', 'ddcbaa99876662'
].flatMap(r => Array.from(r, c => { const v = parseInt(c, 16); return [v, v, v] })).flat()
const MARK_N = 14
/** 標記範圍(格長):邊長、離格子右緣 */
const MARK_SIZE = 28 / 70.2
const MARK_RIGHT = 1 / 70.2
/** 對位:1440p 下左右上下各試幾個像素 */
const MARK_SHIFT = 3
/** 實測(1080–2160 高):有標記 ≥ 0.69,沒有的 ≤ 0.26 */
const MARK_MIN = 0.5
const MARK_MASK = Array.from({ length: MARK_N * MARK_N }, (_, k) => k)
  .filter(k => Math.hypot(k % MARK_N - 6.5, Math.floor(k / MARK_N) - 6.5) <= 6)
const MARK_SHAPE = shape(MARK, MARK_MASK)

/** 獎勵右下角像不像延後標記(相關係數) */
function markLikeness (sums: Sums, box: Rect, pitch: number, step: number): number {
  const size = MARK_SIZE * pitch
  const x = box.x + box.w - MARK_RIGHT * pitch - size; const y = box.y + box.h - size
  let best = -1
  for (let dy = -MARK_SHIFT; dy <= MARK_SHIFT; dy++) {
    for (let dx = -MARK_SHIFT; dx <= MARK_SHIFT; dx++) {
      best = Math.max(best, dot(shape(sums.shrink({ x: x + dx * step, y: y + dy * step, w: size, h: size }, MARK_N, MARK_N), MARK_MASK), MARK_SHAPE))
    }
  }
  return best
}

interface SizeSet { w: number, h: number, n: number, mask: number[], icons: Array<{ icon: RitualIcon, shape: Float32Array }> }

/** 圖示庫先算好形狀(建一次重用) */
export class RitualMatcher {
  private readonly sizes: SizeSet[] = []
  constructor (file: RitualIcons) {
    for (const icon of file.icons) {
      let s = this.sizes.find(v => v.w === icon.w && v.h === icon.h)
      if (!s) {
        const n = cellPx(file, icon.w, icon.h)
        s = { w: icon.w, h: icon.h, n, mask: maskOf(icon.w, icon.h, n), icons: [] }
        this.sizes.push(s)
      }
      s.icons.push({ icon, shape: shape(icon.sig, s.mask) })
    }
  }

  read (p: Pixels, grid: RitualGrid, clientH: number): RitualReading {
    const pad = 4
    const x0 = Math.max(p.x, Math.floor(grid.x) - pad); const y0 = Math.max(p.y, Math.floor(grid.y) - pad)
    const x1 = Math.min(p.x + p.width, Math.ceil(grid.x + COLS * grid.pitch) + pad); const y1 = Math.min(p.y + p.height, Math.ceil(grid.y + ROWS * grid.pitch) + pad)
    const sums = new Sums(p, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 })
    const open: boolean[][] = Array.from({ length: ROWS }, (_, r) => Array.from({ length: COLS }, (_, c) => isFilled(p, cellRect(grid, c, r))))
    const free = (col: number, row: number, w: number, h: number) => {
      if (col + w > COLS || row + h > ROWS) return false
      for (let r = row; r < row + h; r++) for (let c = col; c < col + w; c++) if (!open[r][c]) return false
      return true
    }
    const step = Math.max(1, clientH / 1440)
    const rewards: RitualReward[] = []
    let unknownCells = 0
    for (let col = 0; col < COLS; col++) {
      for (let row = 0; row < ROWS; row++) {
        if (!open[row][col]) continue
        let best: RitualReward | null = null
        for (const s of this.sizes) {
          if (!free(col, row, s.w, s.h)) continue
          const r = this.identify(p, sums, cellRect(grid, col, row, s.w, s.h), s, step)
          if (r && (!best || r.score > best.score)) best = { col, row, w: s.w, h: s.h, deferred: false, ...r }
        }
        if (!best) {
          open[row][col] = false
          // 延後的圖示又暗又多一圈框,低解析度可能認不出是什麼;反正不列價格,知道是延後的就好
          const box = cellRect(grid, col, row)
          if (isGrey(p, box) && markLikeness(sums, box, grid.pitch, step) >= MARK_MIN) rewards.push({ col, row, w: 1, h: 1, unique: false, grey: true, deferred: true, items: [], score: 0 })
          else unknownCells++
          continue
        }
        for (let r = row; r < row + best.h; r++) for (let c = col; c < col + best.w; c++) open[r][c] = false
        best.deferred = best.grey && markLikeness(sums, cellRect(grid, col, row, best.w, best.h), grid.pitch, step) >= MARK_MIN
        rewards.push(best)
      }
    }
    return { rewards, unknownCells }
  }

  private identify (p: Pixels, sums: Sums, box: Rect, s: SizeSet, step: number): Pick<RitualReward, 'unique' | 'grey' | 'items' | 'score'> | null {
    const W = s.w * s.n; const H = s.h * s.n
    const first = shape(sums.shrink(box, W, H), s.mask)
    const all = s.icons.map(i => ({ ...i, like: dot(first, i.shape) })).sort((a, b) => b.like - a.like)
    const rough = all.filter(i => i.like >= all[0].like - NEAR).slice(0, SHORTLIST)
    // 差很多的不必對位
    if (!rough.length || rough[0].like < MIN_LIKENESS - 0.35) return null
    const grey = isGrey(p, box)
    const found = rough.map(i => ({ icon: i.icon, like: -1, gap: Infinity }))
    for (let dy = -SHIFT; dy <= SHIFT; dy++) {
      for (let dx = -SHIFT; dx <= SHIFT; dx++) {
        const rgb = sums.shrink({ ...box, x: box.x + dx * step, y: box.y + dy * step }, W, H)
        const sh = shape(rgb, s.mask)
        rough.forEach((i, k) => {
          const like = dot(sh, i.shape)
          if (like > found[k].like) { found[k].like = like; if (!grey) found[k].gap = colourGap(rgb, i.icon.sig, s.mask) }
        })
      }
    }
    const scored = found.map(f => ({ ...f, score: grey ? f.like : f.like - f.gap / COLOUR_SCALE })).sort((a, b) => b.score - a.score)
    const top = scored[0]
    if (top.like < MIN_LIKENESS || (!grey && top.gap > MAX_COLOUR)) return null
    const same = scored.filter(f => f.score >= top.score - TIE && f.like >= MIN_LIKENESS)
    return { unique: top.icon.unique, grey, items: [...new Set(same.flatMap(f => f.icon.items))], score: top.like }
  }
}

/** 夠亮的像素都沒有顏色 = 灰色 */
export function isGrey (p: Pixels, box: Rect): boolean {
  let bright = 0; let coloured = 0
  forPixels(p, box, box.w * 0.05, (r, g, b) => {
    const max = Math.max(r, g, b)
    if (max < 64) return
    bright++
    if (max - Math.min(r, g, b) > 0.22 * max) coloured++
  })
  return bright === 0 || coloured < 0.06 * bright
}
