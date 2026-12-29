/**
 * OCR 子行程的請求處理(純邏輯;`ocr-worker.ts` 接上 `rust-ocr.ts` 與 parentPort)。
 * 協定見 `WinOcr.ts` 檔頭。
 */
import { promises as fsp } from 'node:fs'
import type { OcrLine } from './WinOcr'

export interface OcrEngine {
  /** 實際用的語言 */
  lang: string
  recognize: (image: Buffer, words: boolean) => Promise<{ w: number, h: number, lines: OcrLine[] }>
}
export interface OcrOpened { langs: string[], maxDim: number, maxScale?: number, engine: OcrEngine }
interface Request { id: string, path?: string, image?: string, words?: boolean }

/** 起不來 → 已回報,回 null(呼叫端結束行程) */
export function serveOcr (lang: string, open: (lang: string) => OcrOpened, post: (msg: object) => void): ((req: Request) => Promise<void>) | null {
  let o: OcrOpened
  try { o = open(lang) } catch (e) { post({ error: (e as Error).message }); return null }
  const { engine, langs, maxDim, maxScale } = o
  post({ ready: true, lang: engine.lang, langs, maxDim, ...(maxScale ? { maxScale } : {}) })
  let chain: Promise<void> = Promise.resolve()
  return (req) => {
    chain = chain.then(async () => {
      const t0 = performance.now()
      try {
        const image = req.path != null ? await fsp.readFile(req.path) : Buffer.from(req.image ?? '', 'base64')
        const r = await engine.recognize(image, req.words !== false)
        post({ id: req.id, ms: Math.round(performance.now() - t0), ...r })
      } catch (e) {
        post({ id: req.id, error: (e as Error).message })
      }
    })
    return chain
  }
}
