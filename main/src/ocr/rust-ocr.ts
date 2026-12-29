/**
 * 內建辨識模型(Rust 模組 `native/ocr`,PP-OCRv6):一個模型同時讀繁中與英文,不需要 Windows 語言包,也不經過 PowerShell。
 * 只在子行程用(`ocr-worker.ts`)。檔案由 `scripts/build-ocr.mjs` 放在 `main/dist/ocr/`、安裝版在 `resources/ocr/`。
 * 只能用可抹除的 TS 語法(樣本腳本以 Node 直接匯入)。
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import type { OcrOpened } from './ocr-serve'
import type { OcrLine } from './WinOcr'

interface NativeOcr { recognize: (image: Buffer) => { w: number, h: number, lines: Array<Omit<OcrLine, 'words'>> } }
interface NativeModule { Ocr: new (det: Buffer, rec: Buffer, yml: string, threads: number, maxSide: number) => NativeOcr }

/** 偵測文字位置時長邊縮到多少像素(逐行讀字仍用原圖);1600 記憶體多 120 MB、全畫面 CPU 近兩倍,結果相同 */
const MAX_SIDE = 1280

/** 遊戲同時在跑,最多用四分之一的核心、不超過 4 */
export const ocrThreads = (cores = os.availableParallelism()): number => Math.max(1, Math.min(4, Math.floor(cores / 4)))

/** 模型偶爾把繁體字讀成簡體(實測「减少」)→ 物品與詞綴常用字換回繁體 */
const PAIRS = '减減护護闪閃伤傷击擊术術灵靈诅詛缓緩电電体體点點猎獵剑劍枪槍锁鎖额額获獲药藥剂劑础礎级級宝寶联聯转轉换換强強敌敵们們个個为為对對与與发發时時间間数數无無军軍战戰斗鬥冻凍续續华華'
const TRAD = new Map(Array.from({ length: PAIRS.length / 2 }, (_, i) => [PAIRS[i * 2], PAIRS[i * 2 + 1]]))
export const toTraditional = (s: string): string => s.replace(/[\u4e00-\u9fff]/g, c => TRAD.get(c) ?? c)

/**
 * 模型框的字四周多留一圈(行高約 1.3 倍),分組與找面板看的是行距 ÷ 行高、數值照 Windows OCR 的框調的 → 收緊成貼著字。
 * 比例取自全部截圖樣本兩種框高的中位數。
 */
const TIGHT = 0.77
export function tighten<T extends { x: number, y: number, w: number, h: number }> (l: T): T {
  const pad = l.h * (1 - TIGHT) / 2
  const side = Math.min(pad, l.w / 4)
  return { ...l, x: l.x + side, y: l.y + pad, w: l.w - side * 2, h: l.h - pad * 2 }
}

export function openRustOcr (wanted: string, dir: string): OcrOpened {
  const threads = ocrThreads()
  process.env.RAYON_NUM_THREADS = String(threads)
  // 不和遊戲搶 CPU
  try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL) } catch {} // 設不了就照一般優先權跑,不影響辨識,刻意忽略
  const native = createRequire(path.join(dir, 'x.js'))('./exile-ocr.node') as NativeModule
  const file = (name: string): Buffer => readFileSync(path.join(dir, name))
  const ocr = new native.Ocr(file('det.onnx'), file('rec.onnx'), file('rec.yml').toString('utf8'), threads, MAX_SIDE)
  return {
    langs: ['zh-Hant-TW', 'en-US'],
    maxDim: 10_000,
    // 模型自己會縮放,先放大只是多花時間
    maxScale: 1,
    engine: {
      lang: wanted,
      recognize: async (image) => {
        const r = ocr.recognize(image)
        return { ...r, lines: r.lines.map(l => ({ ...tighten(l), text: toTraditional(l.text) })) }
      }
    }
  }
}
