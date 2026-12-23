/**
 * 綢帶頁格子擬合錯開半格(2026-12-23,使用者實機錄影):記錄印「第一格 190,510」(正確 225,512),數字被裁掉右半 →
 * 10 格裡 6 格「?」,另有 63 讀成 6、117 讀成 1 直接算進總價。
 * fixture = 錄影抽格裁出的 10 格區域(壓縮過的影片;放大回 2560×1440 後裁 130,440 起 630×320,沒有畫面其他部分)。
 */
import { beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { fitStashGrid, type GrayImage } from '../src/stash/fit'
import { cellRects, parseStashLayouts } from '../src/stash/layout'
import { parseDigitTemplates, readCellQuantity, type QtyImage } from '../src/stash/quantity'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const json = (f: string): unknown => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'))
const LAYOUT = parseStashLayouts(json('data/poe1/stash/layouts.json'))
const TEMPLATES = parseDigitTemplates(json('data/poe1/stash/digit-templates.json'))
const FILE = path.join(ROOT, 'core/test/stash/fixtures/qty/threads-video-1440.png')
/** fixture 左上角在 2560×1440 畫面上的位置 */
const ORIGIN = { x: 130, y: 440 }
const QTY = [63, 105, 117, 79, 108, 128, 67, 99, 29, 9]
/** 與 main `StashScan` 相同的擬合參數(格長 ±8% + 預檢) */
const RUNTIME = { sizeRange: 0.08, quickReject: true }
const TOL = 5

async function load (scale = 1): Promise<QtyImage> {
  let s = sharp(FILE).removeAlpha()
  if (scale !== 1) {
    const m = await sharp(FILE).metadata()
    s = s.resize({ width: Math.round(m.width! * scale), height: Math.round(m.height! * scale), fit: 'fill', kernel: 'lanczos3' })
  }
  const { data, info } = await s.raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height, channels: info.channels }
}

/** 灰階(可另調明暗:遊戲亮度 / 影片色階不同) */
function toGray (im: QtyImage, k = 1, o = 0): GrayImage {
  const gray = new Uint8Array(im.width * im.height)
  for (let i = 0; i < gray.length; i++) {
    const p = i * im.channels
    const v = 0.299 * im.data[p] + 0.587 * im.data[p + 1] + 0.114 * im.data[p + 2]
    gray[i] = Math.max(0, Math.min(255, Math.round(v * k + o)))
  }
  return { gray, w: im.width, h: im.height }
}

/** 各格左上角與公式位置的最大差(1440 基準像素) */
function worst (rects: ReadonlyArray<{ x: number, y: number }>, scale: number): number {
  const want = cellRects(LAYOUT, 'threads', 1440)
  return Math.max(...rects.map((r, i) => Math.max(Math.abs(r.x / scale + ORIGIN.x - want[i].x), Math.abs(r.y / scale + ORIGIN.y - want[i].y))))
}

describe('綢帶頁格子擬合(實機錄影)', () => {
  let img: QtyImage
  beforeAll(async () => { img = await load() })

  it('TF1 不錯開半格:每格與公式位置差 ≤ 5 px', () => {
    const r = fitStashGrid(toGray(img), LAYOUT, { clientH: 1440, ...RUNTIME })
    expect(r?.subtab).toBe('threads')
    expect(worst(r!.rects, 1)).toBeLessThanOrEqual(TOL)
  })

  it('TF2 擬合位置讀出的 10 格數量全對', () => {
    const r = fitStashGrid(toGray(img), LAYOUT, { clientH: 1440, ...RUNTIME })!
    const got = r.rects.map(c => readCellQuantity(img, c, TEMPLATES, { clientH: r.grid.H, refName: c.refName }).qty)
    expect(got).toEqual(QTY)
  })

  it('TF3 不同明暗、0.75–1.5 倍大小都對得準', async () => {
    const bad: string[] = []
    for (const scale of [0.75, 1, 1.5]) {
      const im = await load(scale)
      for (const [k, o] of [[1, 0], [0.85, 0], [0.91, 3], [1.08, -8], [1.164, -18.6], [1.2, 0]]) {
        const r = fitStashGrid(toGray(im, k, o), LAYOUT, { clientH: 1440 * scale, ...RUNTIME })
        const d = r?.subtab === 'threads' ? worst(r.rects, scale) : NaN
        if (!(d <= TOL)) bad.push(`×${scale} 明暗 ${k}/${o}:${r ? `${r.subtab} 差 ${d.toFixed(1)}` : 'null'}`)
      }
    }
    expect(bad).toEqual([])
  }, 60_000)
})
