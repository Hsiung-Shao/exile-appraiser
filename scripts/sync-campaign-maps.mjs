// @ts-check
// 章節地圖(2026-12-09,章節助手「劇情指南」):PoE1 遊戲內世界面板(各章地圖)的底圖與節點 → data/poe1/campaign/maps/。
//   node scripts/sync-campaign-maps.mjs --ggpk-db <pob-zh-engine/tools/ggpk_zh/db/ggpk_rows_<版本>.sqlite>
//        [--content <Content.ggpk> --extractor <ExtractBundledGGPK3.exe>] [--acts 1-10]
// 來源(全部是 GGPK,沒有手動對位):
//   - 節點:`mappins`(PositionX / PositionY = 世界面板座標,底圖 902×570 的像素;WorldAreasKeys = 這個節點代表的區域,
//     Waypoint_WorldAreasKey = 有傳送點)、`worldareas`(Id / IsTown / Connections_WorldAreasKeys → 節點之間的連線)。
//   - 底圖:`acts` 的 WorldPanelImage → `Art/UIImages1.txt` 的 4K 版(`…/InGame/4K/WorldPanelMapActN`)→ DDS 裁切 → webp。
//     沒給 --content 就只產生節點(底圖沿用現有檔)。DDS 解碼用 Python Pillow(scripts/campaign-maps/dds_crop.py)。
// 輸出 pins.json 不含時間戳:同一份來源重跑逐位元組相同。寫完記得
//   node scripts/verify-data-manifest.mjs --write --prefix data/poe1/campaign/maps --source "<來源說明>"
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT_DIR = path.join(ROOT, 'data/poe1/campaign/maps')
const args = process.argv.slice(2)
const flag = (/** @type {string} */ name) => {
  const i = args.indexOf(name)
  return i === -1 ? undefined : args[i + 1]
}
const DB = flag('--ggpk-db')
if (!DB) { console.error('用法:node scripts/sync-campaign-maps.mjs --ggpk-db <sqlite> [--content <Content.ggpk> --extractor <exe>] [--acts 1-10]'); process.exit(1) }
const CONTENT = flag('--content')
const EXTRACTOR = flag('--extractor')
const [A0, A1] = (flag('--acts') ?? '1-10').split('-').map(Number)
const ACTS = Array.from({ length: (A1 ?? A0) - A0 + 1 }, (_, i) => A0 + i)

/** 世界面板座標系(PoE1 一般解析度的底圖大小;mappins 的座標以它為準) */
const PANEL = { w: 902, h: 570 }

const db = new DatabaseSync(DB, { readOnly: true })
/** @param {string} tbl */
function rows (tbl) {
  const list = db.prepare('select row_ix, en, zh_tw from row where tbl = ? order by row_ix').all(tbl)
  if (!list.length) throw new Error(`GGPK 資料庫沒有 ${tbl} 表`)
  return list.map(r => ({ ix: Number(r.row_ix), en: JSON.parse(String(r.en)), zh: r.zh_tw ? JSON.parse(String(r.zh_tw)) : {} }))
}
const hasCjk = (/** @type {unknown} */ s) => typeof s === 'string' && /[㐀-鿿]/.test(s)
const norm = (/** @type {string} */ s) => s.replace(/\\r\\n|\r\n|\n/g, ' ').trim().replace(/\s+/g, ' ')

const areas = new Map(rows('worldareas').map(r => [r.ix, r.en]))
const areaId = (/** @type {number} */ ix) => {
  const a = areas.get(ix)
  if (!a) throw new Error(`worldareas 沒有第 ${ix} 列`)
  return String(a.Id)
}

const out = { schema: 1, source: { ggpk: path.basename(DB) }, panel: PANEL, acts: /** @type {Record<string, unknown>} */ ({}) }
for (const act of ACTS) {
  const pins = rows('mappins').filter(r => r.en.Act === act && r.en.WorldAreasKeys.length)
    .map(r => {
      const ids = r.en.WorldAreasKeys.map(areaId)
      const pin = {
        id: String(r.en.Id),
        x: Number(r.en.PositionX),
        y: Number(r.en.PositionY),
        areas: ids,
        name: { en: norm(r.en.Name), zh: hasCjk(r.zh.Name) ? norm(r.zh.Name) : null },
        ...(r.en.Waypoint_WorldAreasKey != null ? { wp: true } : {}),
        ...(r.en.WorldAreasKeys.some((/** @type {number} */ k) => areas.get(k)?.IsTown) ? { town: true } : {})
      }
      return pin
    })
    .sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }))
  // 連線:節點裡任一區域連到另一個節點的區域(同一章)
  const pinOf = new Map(pins.flatMap(p => p.areas.map(a => [a, p.id])))
  /** @type {Set<string>} */
  const edges = new Set()
  for (const p of pins) {
    for (const a of p.areas) {
      const ix = [...areas].find(([, v]) => v.Id === a)?.[0]
      for (const k of ix != null ? areas.get(ix).Connections_WorldAreasKeys : []) {
        const q = pinOf.get(areaId(k))
        if (q && q !== p.id) edges.add([p.id, q].sort((x, y) => x.localeCompare(y, 'en', { numeric: true })).join('|'))
      }
    }
  }
  out.acts[act] = { img: `act${act}.webp`, pins, edges: [...edges].sort().map(e => e.split('|')) }
  console.log(`第 ${act} 章:${pins.length} 個節點、${edges.size} 條連線`)
}

fs.mkdirSync(OUT_DIR, { recursive: true })
fs.writeFileSync(path.join(OUT_DIR, 'pins.json'), JSON.stringify(out) + '\n')

// ---- 底圖 ----
if (CONTENT) {
  if (!EXTRACTOR) { console.error('--content 要搭配 --extractor <ExtractBundledGGPK3.exe>'); process.exit(1) }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ea-campaign-maps-'))
  const extract = (/** @type {string} */ node, dir = tmp) => {
    const r = spawnSync(EXTRACTOR, [CONTENT, node, dir], { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' })
    const file = path.join(dir, path.basename(node).toLowerCase())
    if (!fs.existsSync(file)) throw new Error(`抽取失敗 ${node}\n${r.stdout}\n${r.stderr}`)
    return file
  }
  const ui = new TextDecoder('utf-16le').decode(fs.readFileSync(extract('Art/UIImages1.txt')))
  const acts = new Map(rows('acts').map(r => [Number(r.en.ActNumber), String(r.en.WorldPanelImage)]))
  for (const act of ACTS) {
    const img = acts.get(act)
    if (!img) throw new Error(`acts 沒有第 ${act} 章`)
    // 先找 4K 版,沒有(第 10 章)退回一般解析度
    const find = (/** @type {string} */ key) => ui.match(new RegExp(`"${key.replace(/[/]/g, '\\/')}" "([^"]+)" (\\d+) (\\d+) (\\d+) (\\d+)`))
    const m = find(img.replace('/InGame/', '/InGame/4K/')) ?? find(img)
    if (!m) throw new Error(`UIImages1.txt 沒有 ${img}`)
    // 4K 與一般版的 DDS 同檔名(都叫 5.dds 這種),依完整路徑分資料夾放
    const sub = path.join(tmp, m[1].includes('/4K/') ? '4k' : 'std')
    fs.mkdirSync(sub, { recursive: true })
    const dds = path.join(sub, path.basename(m[1]).toLowerCase())
    if (!fs.existsSync(dds)) extract(m[1], sub)
    // 原樣存(4K 版 1218 × 770 = 世界面板座標 × 1.35;一般版 902 × 570);畫面上以比例對位,不依賴像素大小
    const r = spawnSync('python', ['-I', path.join(ROOT, 'scripts/campaign-maps/dds_crop.py'), dds, m[2], m[3], m[4], m[5], path.join(OUT_DIR, `act${act}.webp`)], { encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`dds_crop 失敗:${r.stderr}`)
    console.log(r.stdout.trim())
  }
  fs.rmSync(tmp, { recursive: true, force: true })
}
