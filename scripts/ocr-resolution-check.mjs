// 各面板 × 各種解析度的辨識檢查(真的跑內建模型;先 `npm run build-ocr`):
//   node scripts/ocr-resolution-check.mjs [--only runeshape|reveal|ritual|stash] [--res 3440x1440,…] [--verbose]
// 把截圖樣本依高度縮放(PoE 介面大小跟著 client 高度)後貼進指定大小的 client,用 runtime 同一個 RuneshapeScan / RevealScan 跑
// 自動定位與手動區域兩條路,和樣本原尺寸讀到的列比。**縮放產生的畫面不是實機截圖**,只能找出「太小 / 太寬 / 框錯」這類問題。
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import sharp from 'sharp'
import { modelOcr } from './model-ocr.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const arg = (n) => { const i = process.argv.indexOf(n); return i < 0 ? '' : process.argv[i + 1] ?? '' }
const verbose = process.argv.includes('--verbose')
const only = arg('--only')

const bundle = await build({
  stdin: {
    contents: `export { RuneshapeScan } from './main/src/ocr/runeshape-scan'
export { RevealScan } from './main/src/ocr/reveal-scan'
export { bgraToGray } from './main/src/ocr/panel-scan'
export { buildLocateIndex, modLines } from './poe2/src/desecration/ocr-locate'
export { findRitualGrid, gridInRegion, ritualSearchRect } from './core/src/ritual/grid'
export { parseRitualIcons } from './core/src/ritual/icons'
export { RitualMatcher } from './core/src/ritual/read'
export { fitStashGrid } from './core/src/stash/fit'
export { stashSearchClientRect } from './core/src/stash/detect'
export { cellRects, parseStashLayouts, stashLeft } from './core/src/stash/layout'`,
    resolveDir: root,
    loader: 'ts'
  },
  bundle: true, format: 'esm', platform: 'node', write: false, logLevel: 'silent', alias: { '@ipc': path.join(root, 'ipc') }
})
const M = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'))
const tiers = JSON.parse(readFileSync(path.join(root, 'data/poe2/desecration/tiers.json'), 'utf8'))
const ocr = modelOcr()

const RUNE = 'poe2/test/runeshape/fixtures/ocr/'
const REVEAL = 'poe2/test/desecration/fixtures/ocr/'
// h = 樣本原本的 client 高(整張截圖 = 圖高;裁切過的由列距 / 行高推得);符文面板貼左緣,褻瀆面板水平置中(開著背包時偏左)
const SAMPLES = [
  { kind: 'runeshape', file: RUNE + 'runeshape-legends-09.webp', h: 1440, lang: 'zh', y: 0 },
  { kind: 'runeshape', file: RUNE + 'runeshape-skills-01.webp', lang: 'zh' },
  { kind: 'runeshape', file: RUNE + 'runeshape-rewards-02.webp', lang: 'zh' },
  { kind: 'runeshape', file: RUNE + 'runeshape-two-rows-07.png', h: 1440, lang: 'zh' },
  { kind: 'runeshape', file: RUNE + 'runeshape-runes-en-03.png', lang: 'en' },
  { kind: 'runeshape', file: RUNE + 'runeshape-currency-en-05.png', lang: 'en' },
  { kind: 'runeshape', file: RUNE + 'runeshape-two-rows-en-08.png', h: 1080, lang: 'en', y: 0 },
  { kind: 'reveal', file: REVEAL + 'well-of-souls-fullscreen-02.webp', h: 1125, lang: 'zh', full: true },
  { kind: 'reveal', file: REVEAL + 'well-of-souls-fullscreen-03.webp', h: 1121, lang: 'zh', full: true },
  { kind: 'reveal', file: REVEAL + 'well-of-souls-body-armour-01.webp', lang: 'zh' },
  { kind: 'reveal', file: REVEAL + 'well-of-souls-helmet-05.png', lang: 'zh' },
  { kind: 'reveal', file: REVEAL + 'well-of-souls-weapon-06.png', lang: 'zh' },
  { kind: 'reveal', file: REVEAL + 'well-of-souls-weapon-en-04.png', lang: 'en' }
]
const SIZES = (arg('--res') || '1280x720,1366x768,1600x900,1920x1080,1920x1200,2560x1440,3840x2160,1280x1024,2560x1080,3440x1440,3840x1600,5120x1440')
  .split(',').map(s => s.split('x').map(Number))

const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0
const norm = (s, lang) => lang === 'en' ? s.toLowerCase().replace(/[^a-z0-9]/g, '') : s.replace(/[\s::,。]/g, '').toLowerCase()

/** sharp 影像 → ScanCapture(runtime 的模型 maxScale = 1,一律不放大) */
async function capture (buf, W, H) {
  const raw = await sharp(buf).ensureAlpha().raw().toBuffer()
  const at = async (r) => {
    const x = Math.max(0, Math.round(r.x)); const y = Math.max(0, Math.round(r.y))
    return { left: x, top: y, width: Math.max(1, Math.min(W - x, Math.round(r.width))), height: Math.max(1, Math.min(H - y, Math.round(r.height))) }
  }
  return {
    size: { w: W, h: H }, offset: { x: 0, y: 0 }, client: { w: W, h: H },
    fingerprint: () => ({ w: 8, h: 8, data: new Uint8Array(64).fill(1) }),
    recognize: async (rect, scale) => {
      const e = await at(rect); const s = Math.min(1, scale)
      let img = sharp(raw, { raw: { width: W, height: H, channels: 4 } }).removeAlpha().extract(e)
      if (s !== 1) img = sharp(await img.png().toBuffer()).resize(Math.round(e.width * s), Math.round(e.height * s))
      const r = await ocr.recognize(await img.jpeg({ quality: 95 }).toBuffer())
      return { ms: r.ms, lines: r.lines.map(l => ({ text: l.text, x: l.x / s + e.left, y: l.y / s + e.top, w: l.w / s, h: l.h / s })) }
    }
  }
}

async function scan (s, cap, region) {
  const events = []; const logs = []
  let now = 100_000
  const deps = {
    clock: { now: () => now, setTimeout: () => 0, clearTimeout: () => {} },
    config: () => ({ enabled: true, game: 'poe2', region, intervalMs: 1000 }),
    env: () => ({ overlay: true, gameActive: true, bounds: { x: 0, y: 0, width: cap.client.w, height: cap.client.h } }),
    ocrBusy: () => false, capture: async () => cap, send: e => events.push(e), log: m => logs.push(m), textLang: () => s.lang,
    locateIndex: async (lang) => M.buildLocateIndex(tiers, lang)
  }
  const sc = s.kind === 'runeshape' ? new M.RuneshapeScan(deps) : new M.RevealScan(deps)
  await sc.tick()
  now += 60_000
  await sc.tick()
  return { rows: events.filter(e => e.rows.length).at(-1)?.rows ?? [], logs }
}
/** 真正要比的列:符文 = 每一列;褻瀆 = 像詞綴的行 */
function keys (s, rows) {
  if (s.kind === 'runeshape') return rows.map(r => norm(r.text, s.lang))
  return M.modLines(rows, M.buildLocateIndex(tiers, s.lang)).map(r => norm(r.text, s.lang))
}

/** 差一兩個字算同一列(名稱比對本來就容錯) */
function near (a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[b.length] <= Math.max(1, Math.floor(a.length * 0.2))
}

for (const s of SAMPLES) {
  if (only && s.kind !== only) continue
  const src = path.join(root, s.file)
  const meta = await sharp(src).metadata()
  const flat = await sharp(src).png().toBuffer()
  const base = await scan(s, await capture(flat, meta.width, meta.height), { x: 0, y: 0, w: 1, h: 1 })
  const truth = keys(s, base.rows)
  // 裁切過的樣本推回原本的 client 高:符文看列距(1440p 為 63)、褻瀆看行高(1440p 約 24)
  const ys = base.rows.map(r => r.y + r.h / 2).sort((a, b) => a - b)
  const unit = s.kind === 'runeshape' ? median(ys.slice(1).map((y, i) => y - ys[i])) / 63 : median(M.modLines(base.rows, M.buildLocateIndex(tiers, s.lang)).map(r => r.h)) / 24
  const h0 = s.h ?? Math.round(unit * 1440)
  const name = path.basename(s.file).replace(/\.\w+$/, '')
  console.log(`\n${name}(${meta.width}x${meta.height},原 client 高 ${h0}${s.h ? '' : '(推估)'}):${truth.length} 列`)
  if (verbose) console.log('  ' + base.rows.map(r => r.text).join(' | '))
  for (const [W, H] of SIZES) {
    const k = H / h0
    const w = Math.round(meta.width * k); const h = Math.round(meta.height * k)
    let left = s.kind === 'runeshape' ? 0 : Math.round((W - w) / 2)
    const top = Math.max(0, s.y ?? (s.full ? 0 : Math.round((H - h) / (s.kind === 'runeshape' ? 6 : 2))))
    let img = sharp(flat).resize(w, h, { kernel: 'lanczos3', fit: 'fill' })
    const cutL = Math.max(0, -left); left = Math.max(0, left)
    const cw = Math.min(w - cutL, W - left); const ch = Math.min(h, H - top)
    img = sharp(await img.png().toBuffer()).extract({ left: cutL, top: 0, width: cw, height: ch })
    const screen = await sharp({ create: { width: W, height: H, channels: 3, background: { r: 14, g: 16, b: 14 } } }).composite([{ input: await img.png().toBuffer(), left, top }]).png().toBuffer()
    const cap = await capture(screen, W, H)
    const cell = []
    for (const [mode, region] of [['自動', null], ['手動', { x: left / W, y: top / H, w: cw / W, h: ch / H }]]) {
      const r = await scan(s, cap, region)
      const got = keys(s, r.rows)
      const hit = truth.filter(t => got.some(g => near(t, g))).length
      const mark = got.length === 0 ? '認不出' : hit === truth.length ? '正常' : `部分 ${hit}/${truth.length}`
      cell.push(`${mode} ${mark}`)
      if (verbose && hit !== truth.length) { console.log('    缺:' + truth.filter(t => !got.some(g => near(t, g))).join(' | ')); console.log('    得:' + got.join(' | ')); console.log(r.logs.map(l => '    ' + l).join('\n')) }
    }
    console.log(`  ${`${W}x${H}`.padEnd(10)} ${cell.join(' ;')}`)
  }
}

// ---- 祭祀 / 倉庫:不靠 OCR 找面板(圖示比對 / 格線擬合);文字確認與數量不在這裡測 ----
const report = (size, auto, manual) => console.log(`  ${size.padEnd(10)} 自動 ${auto} ;手動 ${manual}`)
const mark = (n, of) => n === 0 ? '認不出' : n === of ? '正常' : `部分 ${n}/${of}`
/** 1440p 的面板截圖縮放後貼進 client;`x`、`y` = 貼上的左上角(client 像素) */
async function place (file, k, W, H, x, y) {
  const m = await sharp(file).metadata()
  const w = Math.round(m.width * k); const h = Math.round(m.height * k)
  const cl = Math.max(0, -x); const ct = Math.max(0, -y)
  const cut = await sharp(await sharp(file).removeAlpha().resize(w, h, { fit: 'fill' }).png().toBuffer())
    .extract({ left: cl, top: ct, width: Math.min(w - cl, W - Math.max(0, x)), height: Math.min(h - ct, H - Math.max(0, y)) }).png().toBuffer()
  return await sharp({ create: { width: W, height: H, channels: 3, background: { r: 12, g: 11, b: 10 } } }).composite([{ input: cut, left: Math.max(0, x), top: Math.max(0, y) }]).png().toBuffer()
}

if (!only || only === 'ritual') {
  const matcher = new M.RitualMatcher(M.parseRitualIcons(JSON.parse(readFileSync(path.join(root, 'data/poe2/ritual/icons.json'), 'utf8'))))
  // 面板置中:x = 離 2560 寬畫面中心多遠(鍵鼠那張截圖沒帶位置,取靠近中央)
  for (const [name, left, items] of [['favours-1440p-01', 700, 9], ['favours-gamepad-01', 241, 6]]) {
    console.log(`\n${name}:${items} 件`)
    const file = path.join(root, `core/test/ritual/fixtures/${name}.webp`)
    for (const [W, H] of SIZES) {
      const k = H / 1440
      const img = await place(file, k, W, H, Math.max(0, Math.round(W / 2 + (left - 1280) * k)), Math.round(216 * k))
      const read = async (region) => {
        const r = M.ritualSearchRect({ w: W, h: H }, region)
        const { data, info } = await sharp(img).extract({ left: r.x, top: r.y, width: r.w, height: r.h }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
        const px = { data, width: info.width, height: info.height, channels: 3, bgr: false, x: r.x, y: r.y }
        const g = M.findRitualGrid(px, H)
        if (!g || (region && !M.gridInRegion(g, region, { w: W, h: H }))) return { g, n: 0 }
        return { g, n: matcher.read(px, g, H).rewards.filter(x => x.items.length).length }
      }
      const a = await read(null)
      const side = 12 * (a.g?.pitch ?? 0)
      const x = Math.max(0, a.g?.x ?? 0)
      const m = a.g ? await read({ x: x / W, y: a.g.y / H, w: Math.min(side, W - x) / W, h: side * 10 / 12 / H }) : a
      report(`${W}x${H}`, mark(a.n, items), mark(m.n, items))
    }
  }
}

if (!only || only === 'stash') {
  // 沒有徽章的整條左側截圖(3.29 版面、1125 高);超寬時面板從黑邊後開始
  const json = (f) => JSON.parse(readFileSync(path.join(root, f), 'utf8'))
  const old = json('core/test/stash/fixtures/layout-3.29.json'); const cur = json('data/poe1/stash/layouts.json')
  const layouts = M.parseStashLayouts({ ...old, buttons: { ...old.buttons, threads: cur.buttons.threads }, subtabs: { ...old.subtabs, threads: cur.subtabs.threads } })
  const file = path.join(root, 'core/test/stash/fixtures/qty/general-1125.png')
  const of = layouts.subtabs.general.length
  console.log(`\n倉庫碎片頁 general-1125:${of} 格`)
  for (const [W, H] of SIZES) {
    const k = H / 1125
    const x0 = M.stashLeft(W, H)
    const img = await place(file, k, W, H, x0, 0)
    const want = M.cellRects(layouts, 'general', 1125).map(c => ({ x: c.x * k + x0, y: c.y * k, w: c.w * k, h: c.h * k }))
    const read = async (region) => {
      const r = M.stashSearchClientRect({ w: W, h: H }, region)
      const { data, info } = await sharp(img).extract({ left: r.x, top: r.y, width: r.w, height: r.h }).greyscale().toColourspace('b-w').raw().toBuffer({ resolveWithObject: true })
      const fit = M.fitStashGrid({ gray: new Uint8Array(data), w: info.width, h: info.height }, layouts, { clientH: H, sizeRange: 0.08, quickReject: true })
      const tol = 5 * Math.max(1, H / 1440)
      return fit ? fit.rects.filter((c, i) => Math.abs(c.x + r.x - want[i].x) <= tol && Math.abs(c.y + r.y - want[i].y) <= tol).length : 0
    }
    const l = Math.min(...want.map(b => b.x)); const t = Math.min(...want.map(b => b.y))
    const rr = Math.max(...want.map(b => b.x + b.w)); const b = Math.max(...want.map(b => b.y + b.h))
    report(`${W}x${H}`, mark(await read(null), of), mark(await read({ x: l / W, y: t / H, w: (rr - l) / W, h: (b - t) / H }), of))
  }
}
