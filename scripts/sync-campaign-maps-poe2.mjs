// @ts-check
// PoE2 章節路線示意圖(2026-12-23,使用者要求)→ data/poe2/campaign/maps/pins.json(+ MANIFEST `data/poe2/campaign/maps`)。
//   node scripts/sync-campaign-maps-poe2.mjs --from <GGPK 抽取工具根目錄(tools-local/ggpk-engine)絕對路徑>
// PoE2 的世界地圖是 3D 場景,沒有座標與平面底圖 → 節點位置 = scripts/poe2-campaign/map-layout.txt 手排的格子(示意,不是真實方位);
// 連線 = GGPK worldareas.Connections(scripts/poe2-campaign/dump_mappins.py 讀 cache 的 datc64)。
// 名稱 / 傳送點 / 頭目 / 城鎮不寫進這個檔:畫面載入時取自 guide.json(core/src/campaign/map.ts `schematicMaps`),只有一份來源。
// 先跑 sync-campaign-guide-poe2.mjs(路線有新區域時要先進 guide.json);輸出不含時間戳,同一份來源重跑逐位元組相同。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const at = process.argv.indexOf('--from')
const from = at === -1 ? undefined : process.argv[at + 1]
if (!from) { console.error('用法:node scripts/sync-campaign-maps-poe2.mjs --from <GGPK 抽取工具根目錄絕對路徑>'); process.exit(1) }
const LAYOUT = path.join(ROOT, 'scripts/poe2-campaign/map-layout.txt')
const OUT = path.join(ROOT, 'data/poe2/campaign/maps/pins.json')
const GGPK = path.join(path.resolve(from), 'tools/ggpk2_zh')
/** 一格的大小與整張面板(七欄五列;每章置中)。圓點在格子偏上的地方,下面留給可能折成兩行的名稱(core map.ts `SCHEMATIC_DOT` 同值) */
const CELL = { w: 140, h: 140 }
const DOT = 0.3
const COLS = 7
const ROWS = 5
const PANEL = { w: CELL.w * COLS, h: CELL.h * ROWS }

/** @type {{ areas: Record<string, { conn: string[] }> }} */
const dump = JSON.parse(execFileSync('python', ['-X', 'utf8', path.join(ROOT, 'scripts/poe2-campaign/dump_mappins.py'), GGPK], { encoding: 'utf8', maxBuffer: 64 << 20 }))
const guide = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/poe2/campaign/guide.json'), 'utf8'))
const meta = JSON.parse(fs.readFileSync(path.join(GGPK, 'out/poe2/meta.json'), 'utf8'))
const version = meta.game_version

/** @type {string[]} */
const errors = []
/** @type {Map<number, string[][]>} */
const grids = new Map()
let act = 0
fs.readFileSync(LAYOUT, 'utf8').split(/\r?\n/).forEach((raw, n) => {
  const line = raw.trim()
  if (!line || line.startsWith('//')) return
  const m = /^@act (\d+)$/.exec(line)
  if (m) { act = Number(m[1]); grids.set(act, []); return }
  const row = line.split('|').map(x => x.trim())
  const grid = grids.get(act)
  if (!grid) { errors.push(`map-layout.txt:${n + 1} 還沒有 @act`); return }
  grid.push(row)
  if (row.length > COLS || grid.length > ROWS) errors.push(`map-layout.txt:${n + 1} 超過 ${COLS} 欄 × ${ROWS} 列`)
})

/** 同名的劇情前後版本算同一個節點 @type {Record<string, string[]>} */
const alias = {}
for (const [a, b] of Object.entries(/** @type {Record<string, string>} */ (guide.areaAlias ?? {}))) (alias[b] ??= []).push(a)

/** @type {Record<string, { pins: Array<{ id: string, x: number, y: number, areas: string[] }>, edges: string[][] }>} */
const acts = {}
for (const [n, grid] of grids) {
  const cols = Math.max(...grid.map(r => r.length))
  const x0 = (PANEL.w - cols * CELL.w) / 2
  const y0 = (PANEL.h - grid.length * CELL.h) / 2
  const pins = grid.flatMap((row, r) => row.flatMap((c, i) => {
    if (c === '.') return []
    const main = c.split('+')
    const areas = main.flatMap(a => [a, ...(alias[a] ?? [])])
    for (const a of areas) {
      if (!dump.areas[a]) errors.push(`第 ${n} 章:GGPK 沒有區域 ${a}`)
      if (!guide.areas[a]) errors.push(`第 ${n} 章:guide.json 沒有區域名 ${a}`)
    }
    return [{ id: main[0], x: x0 + (i + 0.5) * CELL.w, y: y0 + (r + DOT) * CELL.h, areas }]
  })).sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }))
  const pinOf = new Map(pins.flatMap(p => p.areas.map(a => [a, p.id])))
  if (pinOf.size !== pins.flatMap(p => p.areas).length) errors.push(`第 ${n} 章:有區域排了兩次`)
  /** @type {Set<string>} */
  const edges = new Set()
  for (const p of pins) {
    for (const a of p.areas) {
      for (const k of dump.areas[a]?.conn ?? []) {
        const q = pinOf.get(k)
        if (q && q !== p.id) edges.add([p.id, q].sort((x, y) => x.localeCompare(y, 'en', { numeric: true })).join('|'))
      }
    }
  }
  const route = new Set(guide.acts.find((/** @type {any} */ a) => a.act === n)?.steps.map((/** @type {any} */ s) => s.area))
  for (const a of route) if (!pinOf.has(a)) errors.push(`第 ${n} 章:路線區域 ${a} 沒有排進版面`)
  acts[n] = { pins, edges: [...edges].sort().map(e => e.split('|')) }
  const linked = new Set(acts[n].edges.flat())
  console.log(`第 ${n} 章:${pins.length} 個節點、${edges.size} 條連線;沒有連線的:${pins.filter(p => !linked.has(p.id)).map(p => `${p.id} ${guide.areas[p.id]?.zh}`).join('、') || '無'}`)
}
for (const a of guide.acts) if (!acts[a.act]) errors.push(`第 ${a.act} 章沒有版面`)
if (errors.length) { console.error(errors.join('\n')); process.exit(1) }

fs.mkdirSync(path.dirname(OUT), { recursive: true })
fs.writeFileSync(OUT, JSON.stringify({ schema: 1, source: { ggpk: `PoE2 worldareas ${version}` }, schematic: true, cell: CELL, panel: PANEL, acts }) + '\n')
const sha = (/** @type {string} */ f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
execFileSync(process.execPath, [path.join(ROOT, 'scripts/verify-data-manifest.mjs'), '--write', '--prefix', 'data/poe2/campaign/maps', '--source',
  `scripts/poe2-campaign/map-layout.txt(手排的示意位置,sha256 ${sha(LAYOUT)})+ PoE2 GGPK worldareas.Connections ${version}(cache datc64 sha256 ${sha(path.join(GGPK, 'cache/data/balance/worldareas.datc64'))});scripts/sync-campaign-maps-poe2.mjs 產生`,
  '--path', 'tools-local/ggpk-engine/tools/ggpk2_zh/cache/data/balance/worldareas.datc64(維護者本機 GGPK 抽取,不進 git)',
  '--fetched-at', meta.generated_at], { stdio: 'inherit' })
