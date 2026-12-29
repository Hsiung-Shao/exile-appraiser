#!/usr/bin/env node
// PoE2 祭祀面板查價:物品圖示 → 縮小的 RGB 特徵(data/poe2/ritual/icons.json),然後重寫 MANIFEST 的 data/poe2/ritual 前綴。
//
// 用法:node scripts/sync-ritual-icons.mjs --cache <資料夾> [--league <英文聯盟名>] [--no-ninja]
//        [--from <GGPK 抽取工具根目錄(tools-local/ggpk-engine)絕對路徑> --content <PoE2 Content.ggpk>]
// - 圖示網址取自 data/poe2/en/items.ndjson(GGG 圖片 CDN);下載的 PNG 存進 --cache,重跑只抓新的。
// - 傳奇在專案資料裡沒有圖示的(%NOT_FOUND%):向 poe.ninja 的傳奇清單(7 個請求、間隔 300 ms)補圖示網址。
// - 傳奇藥劑另外要「空瓶」的圖:祭祀給的藥劑是 0 充能,遊戲不畫液體,CDN 只有裝滿的 → 由遊戲檔取(--from + --content);
//   沒給就沿用現有資料裡的空瓶(標 `e`),缺的會列出來。
// - 每個圖示貼在遊戲格子的深藍底色上,縮成每格 N×N 像素(1×1 物品 12、其他 8)存 base64;
//   比對端(core/src/ritual/)把畫面上的格子縮成同樣大小再比。
// 新賽季 / 新物品後重跑。資料檔不手改。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined }
const CACHE = arg('--cache')
if (!CACHE) { console.error('用法:node scripts/sync-ritual-icons.mjs --cache <資料夾> [--league <聯盟>] [--no-ninja]'); process.exit(2) }
fs.mkdirSync(CACHE, { recursive: true })
const DST = path.join(ROOT, 'data/poe2/ritual/icons.json')
/** 遊戲畫在物品後面的底色(與 core/src/ritual/icons.ts `ITEM_BG` 相同;測試鎖住) */
const ITEM_BG = { r: 2, g: 2, b: 29 }
const CELL_1X1 = 12
const CELL = 8
const UA = { 'User-Agent': 'Mozilla/5.0' }
const NINJA_TYPES = ['UniqueWeapons', 'UniqueArmours', 'UniqueAccessories', 'UniqueFlasks', 'UniqueCharms', 'UniqueJewels', 'UniqueTablets']
const isUpgraded = (base) => /^(Runeforged|Runemastered) /.test(base ?? '')

const rows = fs.readFileSync(path.join(ROOT, 'data/poe2/en/items.ndjson'), 'utf8').split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l))
/** key = 圖示網址|w|h|傳奇;value = refName 集合 */
const groups = new Map()
const add = (icon, w, h, unique, ref) => {
  const k = `${icon}\n${w}\n${h}\n${unique ? 1 : 0}`
  if (!groups.has(k)) groups.set(k, { icon, w, h, unique, items: new Set() })
  groups.get(k).items.add(ref)
}
const hasIcon = (r) => /^https:\/\/web\.poecdn\.com\//.test(r.icon ?? '')
const plainWithIcon = new Set(rows.filter(r => r.namespace === 'UNIQUE' && hasIcon(r) && !isUpgraded(r.unique?.base)).map(r => r.refName))
const lacking = new Map()
for (const r of rows) {
  if (!r.refName) continue
  if (r.namespace === 'UNIQUE') {
    if (hasIcon(r)) { if (!isUpgraded(r.unique?.base) || !plainWithIcon.has(r.refName)) add(r.icon, r.w ?? 1, r.h ?? 1, true, r.refName) } else if (!isUpgraded(r.unique?.base) && !plainWithIcon.has(r.refName)) lacking.set(r.refName, { w: r.w ?? 1, h: r.h ?? 1 })
  } else if (r.namespace === 'ITEM' && hasIcon(r) && (r.w ?? 1) === 1 && (r.h ?? 1) === 1) {
    // 不只收有價格的:認得「長得像但沒有價格」的物品,才不會誤認成有價格的那個
    add(r.icon, 1, 1, false, r.refName)
  }
}

if (lacking.size && !process.argv.includes('--no-ninja')) {
  const json = async (u) => { const r = await fetch(u, { headers: UA }); if (!r.ok) throw new Error(`HTTP ${r.status}:${u}`); return r.json() }
  const league = arg('--league') ?? (await json('https://poe.ninja/poe2/api/data/index-state')).economyLeagues[0].name
  for (const type of NINJA_TYPES) {
    await new Promise(resolve => setTimeout(resolve, 300))
    const doc = await json(`https://poe.ninja/poe2/api/economy/stash/current/item/overview?league=${encodeURIComponent(league)}&type=${type}`)
    for (const l of doc.lines ?? []) {
      const need = lacking.get(l.name)
      if (!need || !l.icon) continue
      if (isUpgraded(l.baseType) && (doc.lines ?? []).some(o => o.name === l.name && !isUpgraded(o.baseType))) continue
      add(l.icon, need.w, need.h, true, l.name)
      need.done = true
    }
  }
  console.log(`poe.ninja(${league})補到圖示 ${[...lacking.values()].filter(v => v.done).length} / ${lacking.size}`)
}
/** 傳奇藥劑的空瓶:refName → 遊戲圖檔(CDN 網址裡就有;沒有圖示的在這裡指定) */
const FLASK_ART = { 'Cradle of Blood': '2DItems/Flasks/Uniques/CradleOfBlood' }
const flasks = rows.filter(r => r.namespace === 'UNIQUE' && / Flask$/.test(r.unique?.base ?? '') && !isUpgraded(r.unique.base)).map(r => {
  const m = /\/image\/([^/]+)\//.exec(r.icon ?? '')
  return { ref: r.refName, w: r.w ?? 1, h: r.h ?? 2, art: (m && JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'))[2]?.f) || FLASK_ART[r.refName] }
})
const missing = [...lacking].filter(([, v]) => !v.done).map(([k]) => k).sort()
if (missing.length) console.log(`仍沒有圖示的傳奇 ${missing.length}:${missing.join('、')}`)

const fileOf = (u) => path.join(CACHE, crypto.createHash('sha1').update(u).digest('hex').slice(0, 16) + '.png')
const todo = [...new Set([...groups.values()].map(g => g.icon))].filter(u => !fs.existsSync(fileOf(u)))
const failed = []
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let u = todo.pop(); u; u = todo.pop()) {
    try {
      const r = await fetch(u, { headers: UA })
      if (!r.ok) throw new Error(String(r.status))
      fs.writeFileSync(fileOf(u), Buffer.from(await r.arrayBuffer()))
    } catch (e) { failed.push(`${u}(${e.message})`) }
  }
}))
if (failed.length) { console.error(`下載失敗 ${failed.length}:\n${failed.slice(0, 5).join('\n')}`); process.exit(1) }

/** 圖示貼在 w×h 格中央(等比縮放),縮成每格 n 像素的 RGB */
async function signature (file, w, h, n) {
  const W = w * n
  const H = h * n
  const S = 4 // 先放大一級置中,避免縮小後的取整讓圖偏移
  const inner = await sharp(file).resize({ width: W * S, height: H * S, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer()
  const flat = await sharp({ create: { width: W * S, height: H * S, channels: 3, background: ITEM_BG } }).composite([{ input: inner }]).removeAlpha().raw().toBuffer()
  const out = Buffer.alloc(W * H * 3)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      for (let c = 0; c < 3; c++) {
        let s = 0
        for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) s += flat[((y * S + j) * W * S + x * S + i) * 3 + c]
        out[(y * W + x) * 3 + c] = Math.round(s / (S * S))
      }
    }
  }
  return out.toString('base64')
}
/** 同尺寸、特徵完全相同的併成一組 */
const merged = new Map()
for (const g of groups.values()) {
  const sig = await signature(fileOf(g.icon), g.w, g.h, g.w === 1 && g.h === 1 ? CELL_1X1 : CELL)
  const k = `${g.w}|${g.h}|${g.unique}|${sig}`
  const m = merged.get(k) ?? { w: g.w, h: g.h, unique: g.unique, items: new Set(), sig }
  for (const i of g.items) m.items.add(i)
  merged.set(k, m)
}
/** 空瓶(`e`) */
const empties = []
if (arg('--content')) {
  const dir = path.join(CACHE, 'empty-flasks')
  fs.mkdirSync(dir, { recursive: true })
  const known = flasks.filter(f => f.art)
  execFileSync('python', ['-X', 'utf8', path.join(ROOT, 'scripts/poe2-ritual/empty_flasks.py'), path.join(path.resolve(arg('--from') ?? ''), 'tools/ggpk2_zh'), arg('--content'), dir, ...known.map(f => f.art)], { stdio: 'inherit' })
  for (const f of known) empties.push({ w: f.w, h: f.h, u: 1, e: 1, items: [f.ref], sig: await signature(path.join(dir, `${path.basename(f.art)}.png`), f.w, f.h, CELL) })
} else if (fs.existsSync(DST)) {
  empties.push(...JSON.parse(fs.readFileSync(DST, 'utf8')).groups.filter(g => g.e))
}
const noEmpty = flasks.filter(f => !empties.some(e => e.items.includes(f.ref))).map(f => f.ref)
if (noEmpty.length) console.log(`沒有空瓶圖的傳奇藥劑 ${noEmpty.length}(在祭祀面板會認不出,用 --from / --content 補):${noEmpty.join('、')}`)
const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0
const list = [...merged.values()].map(g => ({ w: g.w, h: g.h, ...(g.unique ? { u: 1 } : {}), items: [...g.items].sort(cmp), sig: g.sig })).concat(empties)
  .sort((a, b) => (a.u ?? 0) - (b.u ?? 0) || cmp(a.items[0], b.items[0]) || cmp(a.sig, b.sig))
fs.mkdirSync(path.dirname(DST), { recursive: true })
fs.writeFileSync(DST, `{"schema":1,"cell1x1":${CELL_1X1},"cell":${CELL},"missing":${JSON.stringify(missing)},"groups":[\n${list.map(g => JSON.stringify(g)).join(',\n')}\n]}\n`)
console.log(`寫入 ${path.relative(ROOT, DST)}:${list.length} 個圖示(傳奇 ${list.filter(g => g.u).length},空瓶 ${empties.length}),${Math.round(fs.statSync(DST).size / 1024)} KB`)

execFileSync(process.execPath, [
  path.join(ROOT, 'scripts', 'verify-data-manifest.mjs'),
  '--write', '--prefix', 'data/poe2/ritual',
  '--source', 'GGG 圖片 CDN(data/poe2/en/items.ndjson 的 icon)+ poe.ninja 傳奇清單補缺 + PoE2 遊戲檔的空瓶圖層(scripts/sync-ritual-icons.mjs)',
  '--path', 'https://web.poecdn.com/gen/image/',
  '--fetched-at', new Date().toISOString()
], { stdio: 'inherit', cwd: ROOT })
