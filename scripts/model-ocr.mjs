// 開發腳本共用:直接用內建模型辨識(先跑 `npm run build-ocr`)。介面同 WinOcr 的 recognize / start / close。
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { openRustOcr } from '../main/src/ocr/rust-ocr.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export function modelOcr (lang = 'zh-Hant-TW') {
  const { engine } = openRustOcr(lang, path.join(root, 'main/dist/ocr'))
  return {
    lang,
    start: async () => ({ lang }),
    recognize: async (image) => { const t = Date.now(); const r = await engine.recognize(image); return { ...r, ms: Date.now() - t } },
    close () {}
  }
}
