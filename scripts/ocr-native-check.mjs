// 直接呼叫 Windows OCR(main/src/ocr/winrt-ocr.ts)與 PowerShell 版(win-ocr.ps1)對全部截圖樣本逐字比對:文字、座標、每個字、大小。
// 用法:node scripts/ocr-native-check.mjs(需要 Windows + OCR 語言包 zh-Hant-TW、en-US;約 20 秒)。改 winrt-ocr.ts 或升級 koffi 後重跑;結束碼 0 = 全部相同。
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { WinOcr } from '../main/src/ocr/WinOcr.ts'
import { openWinrtOcr } from '../main/src/ocr/winrt-ocr.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const files = ['desecration', 'runeshape'].flatMap(k => {
  const d = path.join(root, `poe2/test/${k}/fixtures/ocr`)
  return readdirSync(d).filter(f => /\.(png|webp)$/.test(f)).map(f => path.join(d, f))
})
const script = readFileSync(path.join(root, 'main/src/ocr/win-ocr.ps1'), 'utf8')
let total = 0; let bad = 0
for (const lang of ['zh-Hant-TW', 'en-US']) {
  const { engine } = openWinrtOcr(lang, path.join(root, 'main/package.json'))
  if (!engine) throw new Error(`沒有 OCR 語言包 ${lang}`)
  const ps = new WinOcr(script, { timeoutMs: 60_000, lang, log: () => {} })
  for (const f of files.filter(f => /-en-/.test(f) === (lang === 'en-US'))) {
    for (const scale of [1, 3]) {
      const { width, height } = await sharp(f).metadata()
      const img = await sharp(f).resize(Math.round(width * Math.min(scale, 9000 / width, 9000 / height))).jpeg({ quality: 95 }).toBuffer()
      const [a, { ms: _, id: __, ...b }] = [await engine.recognize(img, true), await ps.recognize(img)]
      total++
      const same = JSON.stringify(a.lines) === JSON.stringify(b.lines) && a.w === b.w && a.h === b.h
      if (!same) { bad++; console.log(`✗ ${path.basename(f)} ×${scale}:${a.lines.length} 行 vs ${b.lines.length} 行`) }
    }
  }
  ps.close()
}
console.log(`相同 ${total - bad} / ${total}`)
process.exit(bad ? 1 : 0)
