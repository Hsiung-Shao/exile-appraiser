// 祭祀面板上方的「貢禮 / Tribute」用內建模型讀不讀得到(GitHub issue #234 的面板證據)。先跑 npm run build-ocr。
// 用法:node .claude/skills/verify/check-ritual-header.mjs <證據目錄> [其他祭祀整張截圖資料夾] [不是祭祀的整張截圖資料夾]
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { findRitualGrid } from '../../../core/src/ritual/grid.ts'
import { modelOcr } from '../../../scripts/model-ocr.mjs'

const [out, yes, no] = process.argv.slice(2)
const src = fs.readFileSync('main/src/ocr/ritual-scan.ts', 'utf8')
// 高度與字樣直接取自程式,避免兩邊不一致
const cells = Number(/HEADER_CELLS = ([\d.]+)/.exec(src)[1])
const re = new RegExp(/isTribute = .*? => \/(.+)\/i\.test/.exec(src)[1], 'i')
const lines = []; let bad = 0
const say = (ok, s) => { if (!ok) bad++; lines.push(`${ok ? 'PASS' : 'FAIL'} ${s}`); console.log(lines.at(-1)) }
const ocr = modelOcr(); await ocr.start()
const list = (d) => d ? fs.readdirSync(d).filter(f => /\.(png|webp|jpg)$/.test(f)).map(f => path.join(d, f)) : []
async function header (img, H, grid) {
  const p = grid.pitch
  const top = Math.max(0, Math.floor(grid.y - cells * p)); const left = Math.max(0, Math.floor(grid.x))
  const b = await sharp(img).extract({ left, top, width: Math.ceil(12 * p), height: Math.ceil((cells - 0.1) * p) }).jpeg({ quality: 95 }).toBuffer()
  return (await ocr.recognize(b)).lines.map(l => l.text)
}
const gridOf = async (img) => {
  const { data, info } = await sharp(img).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  return { H: info.height, g: findRitualGrid({ data, width: info.width, height: info.height, channels: info.channels, bgr: false, x: 0, y: 0 }, info.height) }
}
const fixture = await sharp({ create: { width: 2560, height: 1440, channels: 3, background: { r: 12, g: 11, b: 10 } } })
  .composite([{ input: 'core/test/ritual/fixtures/favours-1440p-01.webp', left: 700, top: 216 }]).png().toBuffer()
for (const [name, file] of [['fixture(繁中)', fixture], ...list(yes).map(f => [path.basename(f), f])]) {
  for (const H of [768, 900, 1080, 1440, 2160]) {
    const m = await sharp(file).metadata()
    const img = m.height === H ? await sharp(file).png().toBuffer() : await sharp(file).resize({ height: H }).png().toBuffer()
    const { g } = await gridOf(img)
    if (!g) { lines.push(`SKIP ${name} ${H}:找不到格線(與這次改動無關)`); console.log(lines.at(-1)); continue }
    const t = await header(img, H, g)
    say(t.some(x => re.test(x)), `${name} ${H}:${t.join(' / ')}`)
  }
}
// 不是祭祀的畫面:照祭祀的位置讀同一條,不可以出現「貢禮」
for (const f of list(no)) {
  const m = await sharp(f).metadata(); const p = 70.2 / 1440 * m.height
  if (m.width < 12 * p || m.height < 700) continue
  const t = await header(f, m.height, { x: 0, y: 355.3 / 1440 * m.height, pitch: p })
  say(!t.some(x => re.test(x)), `不是祭祀 ${path.basename(f)}:${t.join(' / ').slice(0, 60)}`)
}
fs.writeFileSync(path.join(out, 'run.log'), lines.join('\n') + '\n'); fs.writeFileSync(path.join(out, 'exit_code.txt'), String(bad ? 1 : 0))
process.exit(bad ? 1 : 0)
