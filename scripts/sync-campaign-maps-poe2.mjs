// @ts-check
// PoE2 章節地圖(2026-12-23,使用者要求「跟 1 代一樣用原本的地圖」)→ data/poe2/campaign/maps/{act1..6.webp,pins.json}(+ MANIFEST `data/poe2/campaign/maps`)。
//   node scripts/sync-campaign-maps-poe2.mjs --from <GGPK 抽取工具根目錄(tools-local/ggpk-engine)絕對路徑> --content <PoE2 Content.ggpk> [--images]
// - 底圖(`--images` 才重做,約一分鐘,需要 Python numpy / numba / Pillow):scripts/poe2-campaign/world_map.py。
//   第 1–4 章 = 遊戲檔裡的平面原圖;第 5、6 章沒有平面圖,由世界地圖場景照遊戲視角畫出來。
// - 節點位置:第 1–4 章 = scripts/poe2-campaign/map-pins.txt(對著原圖上的地標放);第 5、6 章 = 場景裡的節點物件。
// - 連線 = GGPK worldareas.Connections(scripts/poe2-campaign/dump_mappins.py 讀 cache 的 datc64)。
// 名稱 / 傳送點 / 頭目 / 城鎮不寫進這個檔:畫面載入時取自 guide.json(core/src/campaign/map.ts `poe2Maps`),只有一份來源。
// 先跑 sync-campaign-guide-poe2.mjs(路線有新區域時要先進 guide.json);輸出不含時間戳,同一份來源重跑相同。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const flag = (/** @type {string} */ name) => {
  const i = process.argv.indexOf(name)
  return i === -1 ? undefined : process.argv[i + 1]
}
const from = flag('--from')
const content = flag('--content')
if (!from || !content) { console.error('用法:node scripts/sync-campaign-maps-poe2.mjs --from <GGPK 抽取工具根目錄絕對路徑> --content <PoE2 Content.ggpk> [--images]'); process.exit(1) }
const PINS = path.join(ROOT, 'scripts/poe2-campaign/map-pins.txt')
const OUT = path.join(ROOT, 'data/poe2/campaign/maps')
const GGPK = path.join(path.resolve(from), 'tools/ggpk2_zh')
const run = promisify(execFile)
const python = async (/** @type {string[]} */ ...args) => {
  const r = await run('python', ['-X', 'utf8', ...args], { encoding: 'utf8', maxBuffer: 64 << 20 })
  if (r.stderr) console.log(r.stderr.trim())
  return JSON.parse(r.stdout)
}
// 各章互不相依 → 同時跑
const draw = process.argv.includes('--images')
const worldMap = path.join(ROOT, 'scripts/poe2-campaign/world_map.py')
/** @type {[{ areas: Record<string, { conn: string[] }>, pins: Array<{ act: number, areas: string[], obj: string }> }, ...Array<{ panel: { w: number, h: number }, pins: Record<string, Record<string, [number, number]>> }>]} */
const [dump, ...scenes] = await Promise.all([
  python(path.join(ROOT, 'scripts/poe2-campaign/dump_mappins.py'), GGPK),
  ...(draw ? ['1-4', '5', '6'] : ['5-6']).map(a => python(worldMap, GGPK, content, OUT, '--acts', a, ...(draw ? [] : ['--pins-only'])))
])
const PANEL = scenes[0].panel
const guide = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/poe2/campaign/guide.json'), 'utf8'))
const meta = JSON.parse(fs.readFileSync(path.join(GGPK, 'out/poe2/meta.json'), 'utf8'))
const version = meta.game_version

/** @type {string[]} */
const errors = []
/** 各章的節點:[同一個節點的區域(第一個是主要的), x, y] @type {Map<number, Array<[string[], number, number]>>} */
const placed = new Map()
let act = 0
fs.readFileSync(PINS, 'utf8').split(/\r?\n/).forEach((raw, n) => {
  const line = raw.replace(/\/\/.*$/, '').trim()
  if (!line) return
  const head = /^@act (\d+)$/.exec(line)
  if (head) { act = Number(head[1]); placed.set(act, []); return }
  const m = /^(\S+)\s+(\d+)\s+(\d+)(?:\s+~)?$/.exec(line)
  if (!m || !placed.has(act)) { errors.push(`map-pins.txt:${n + 1} 看不懂:${line}`); return }
  placed.get(act)?.push([m[1].split('+'), Number(m[2]), Number(m[3])])
})
for (const [n, at] of scenes.flatMap(s => Object.entries(s.pins))) {
  placed.set(Number(n), dump.pins.filter(p => p.act === Number(n) && guide.areas[p.areas[0]] && at[p.obj]).map(p => [p.areas, ...at[p.obj]]))
}

/** 同名的劇情前後版本算同一個節點 @type {Record<string, string[]>} */
const alias = {}
for (const [a, b] of Object.entries(/** @type {Record<string, string>} */ (guide.areaAlias ?? {}))) (alias[b] ??= []).push(a)

/** @type {Record<string, { img: string, pins: Array<{ id: string, x: number, y: number, areas: string[] }>, edges: string[][] }>} */
const acts = {}
for (const [n, list] of [...placed].sort((a, b) => a[0] - b[0])) {
  const img = `act${n}.webp`
  if (!fs.existsSync(path.join(OUT, img))) errors.push(`沒有底圖 ${img}(加 --images 產生)`)
  const pins = list.map(([main, x, y]) => {
    const areas = main.flatMap(a => [a, ...(alias[a] ?? [])])
    for (const a of areas) {
      if (!dump.areas[a]) errors.push(`第 ${n} 章:GGPK 沒有區域 ${a}`)
      if (!guide.areas[a]) errors.push(`第 ${n} 章:guide.json 沒有區域名 ${a}`)
    }
    if (x < 0 || y < 0 || x > PANEL.w || y > PANEL.h) errors.push(`第 ${n} 章:${main[0]} 在圖外`)
    return { id: main[0], x, y, areas }
  }).sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }))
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
  for (const a of route) if (!pinOf.has(a)) errors.push(`第 ${n} 章:路線區域 ${a} 沒有節點`)
  acts[n] = { img, pins, edges: [...edges].sort().map(e => e.split('|')) }
  const linked = new Set(acts[n].edges.flat())
  console.log(`第 ${n} 章:${pins.length} 個節點、${edges.size} 條連線;沒有連線的:${pins.filter(p => !linked.has(p.id)).map(p => `${p.id} ${guide.areas[p.id]?.zh}`).join('、') || '無'}`)
}
for (const a of guide.acts) if (!acts[a.act]) errors.push(`第 ${a.act} 章沒有節點`)
if (errors.length) { console.error(errors.join('\n')); process.exit(1) }

fs.mkdirSync(OUT, { recursive: true })
fs.writeFileSync(path.join(OUT, 'pins.json'), JSON.stringify({ schema: 2, source: { ggpk: `PoE2 worldareas ${version}` }, panel: PANEL, acts }) + '\n')
const sha = (/** @type {string} */ f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
execFileSync(process.execPath, [path.join(ROOT, 'scripts/verify-data-manifest.mjs'), '--write', '--prefix', 'data/poe2/campaign/maps', '--source',
  `PoE2 GGPK ${version}:底圖 = exileconworldmapact1–4.dds、第 5 / 6 章世界地圖場景(oriath_island_01 / act6_01);連線 = worldareas.Connections(cache datc64 sha256 ${sha(path.join(GGPK, 'cache/data/balance/worldareas.datc64'))});第 1–4 章節點 = scripts/poe2-campaign/map-pins.txt(sha256 ${sha(PINS)});scripts/sync-campaign-maps-poe2.mjs 產生`,
  '--path', 'PoE2 Content.ggpk + tools-local/ggpk-engine/tools/ggpk2_zh/cache(維護者本機,不進 git)',
  '--fetched-at', meta.generated_at], { stdio: 'inherit' })
