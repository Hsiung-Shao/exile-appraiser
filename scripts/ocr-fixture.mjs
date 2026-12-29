// 對 fixture 截圖跑內建辨識模型,產生 `*.model.json` 快照(先跑 `npm run build-ocr`)。
//   node scripts/ocr-fixture.mjs [--set desecration|runeshape|all] [--with-locate] [檔名過濾字串]
//   - desecration(預設):poe2/test/desecration/fixtures/ocr(褻瀆揭露面板;`tooltip-*` 是負樣本)、runeshape:poe2/test/runeshape/fixtures/ocr
//   - `--with-locate`:desecration 也另存 `locate`(整張 = 自動定位那一段的輸入);runeshape 一律存
//   - 英文客戶端截圖檔名帶 `-en-`(只影響找面板的規則,模型同一個)
// 送 JPEG q95、不放大(同 runtime:模型 `maxScale` = 1)。座標 = 原圖像素。
// 既有的 `*.ocr.json` 是 2026-12 以前 Windows 內建辨識的結果,當成「讀錯字的樣本」留給比對規則的測試,不再重產。
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { modelOcr } from './model-ocr.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SETS = {
  desecration: 'poe2/test/desecration/fixtures/ocr',
  runeshape: 'poe2/test/runeshape/fixtures/ocr'
}
const argv = process.argv.slice(2)
let setArg = 'desecration'
let filter = ''
let withLocate = false
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]
  if (a === '--set') setArg = argv[++i] ?? ''
  else if (a.startsWith('--set=')) setArg = a.slice('--set='.length)
  else if (a === '--with-locate') withLocate = true
  else if (!a.startsWith('--')) filter = a
}
const setNames = setArg === 'all' ? Object.keys(SETS) : [setArg]
if (setNames.some(s => !(s in SETS))) {
  console.error(`未知的 --set:${setArg}(可用:${Object.keys(SETS).join(' / ')} / all)`)
  process.exit(1)
}

/** 依檔名(`-en-` / `-en.` = 英文客戶端截圖) */
function langFor (file) {
  return /-en[-.]/i.test(file) ? 'en-US' : 'zh-Hant-TW'
}
/** 辨識語言 → row-format / ocr-text 的文字語言 */
const textLangOf = (tag) => /^en(?:-|$)/i.test(tag) ? 'en' : 'zh'

const jobs = setNames.flatMap(set => {
  const dir = path.join(root, SETS[set])
  return readdirSync(dir).filter(f => /\.(webp|png)$/i.test(f) && f.includes(filter)).sort().map(file => ({ set, dir, file }))
})
if (!jobs.length) {
  console.error(`沒有 fixture 圖檔:${setNames.map(s => SETS[s]).join(', ')}(過濾「${filter}」)`)
  process.exit(1)
}

/** poe2/src/runeshape/row-format.ts(相依的 ocr-text.ts 用無副檔名匯入,Node 型別剝除吃不下)→ esbuild 打包成記憶體內 ESM 再載入 */
let rowFormat = null
async function loadRowFormat () {
  if (!rowFormat) {
    const { build } = await import('esbuild')
    const res = await build({
      entryPoints: [path.join(root, 'poe2/src/runeshape/row-format.ts')],
      bundle: true,
      format: 'esm',
      platform: 'node',
      write: false,
      logLevel: 'silent'
    })
    rowFormat = await import('data:text/javascript;base64,' + Buffer.from(res.outputFiles[0].text).toString('base64'))
  }
  return rowFormat
}

const printLines = (lines) => {
  for (const l of lines) {
    console.log(`  y=${String(Math.round(l.y)).padStart(5)} x=${String(Math.round(l.x)).padStart(5)} w=${String(Math.round(l.w)).padStart(4)} h=${String(Math.round(l.h)).padStart(3)}  ${l.text}`)
  }
}

const ocr = modelOcr()

for (const { set, dir, file } of jobs) {
  const src = path.join(dir, file)
  const lang = langFor(file)
  const meta = await sharp(src).metadata()
  const scale = 1
  const image = await sharp(src)
    .resize(meta.width * scale, meta.height * scale, { kernel: 'lanczos3' })
    .jpeg({ quality: 95 })
    .toBuffer()
  const outFile = path.join(dir, file.replace(/\.(webp|png)$/i, '.model.json'))
  const t0 = Date.now()
  const res = await ocr.recognize(image)
  const wall = Date.now() - t0
  const out = {
    schema: 1,
    source: file,
    srcW: meta.width,
    srcH: meta.height,
    scale,
    w: res.w,
    h: res.h,
    lang,
    lines: res.lines
  }
  console.log(`[ocr] ${set}/${file} ${meta.width}x${meta.height} ×${scale} → ${res.lines.length} 行(OCR ${res.ms} ms,含傳輸 ${wall} ms)`)
  printLines(res.lines)
  if (set === 'runeshape' || withLocate) {
    // 自動定位那一段:整張 ×1(與 panel-scan.ts 的 locate 同倍率)
    const one = await sharp(src).jpeg({ quality: 95 }).toBuffer()
    const r1 = await ocr.recognize(one)
    out.locate = { scale: 1, w: r1.w, h: r1.h, lines: r1.lines }
    console.log(`[ocr] ${set}/${file} 定位段 ×1 → ${r1.lines.length} 行(OCR ${r1.ms} ms)`)
    printLines(r1.lines)
  }
  if (set === 'runeshape') {
    // 定位到的面板區再 ×3(= 掃描迴圈自動定位後每次掃的那塊);定位規則用 runtime 同一份 row-format.ts
    const { locateRunePanel } = await loadRowFormat()
    const loc = locateRunePanel(out.locate.lines, { x: 0, y: 0, w: meta.width, h: meta.height }, textLangOf(lang))
    if (loc) {
      const c = loc.crop
      const ds = 1
      const crop = await sharp(src).extract({ left: c.x, top: c.y, width: c.w, height: c.h })
        .resize(c.w * ds, c.h * ds, { kernel: 'lanczos3' }).jpeg({ quality: 95 }).toBuffer()
      const r3 = await ocr.recognize(crop)
      out.detail = { crop: c, scale: ds, w: r3.w, h: r3.h, lines: r3.lines }
      console.log(`[ocr] ${set}/${file} 定位框 (${c.x},${c.y} ${c.w}x${c.h}) ×${ds} → ${r3.lines.length} 行(OCR ${r3.ms} ms)`)
      printLines(r3.lines)
    } else {
      console.log(`[ocr] ${set}/${file} 定位段沒找到面板`)
    }
  }
  writeFileSync(outFile, JSON.stringify(out, null, 2) + '\n')
  console.log(`  → ${path.relative(root, outFile)}`)
}
