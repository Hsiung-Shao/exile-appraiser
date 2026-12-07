// @ts-check
// 章節助手 PoE2(2026-12-06,使用者提供繁中攻略:「2 代先以這個為主」):
//   scripts/poe2-campaign/route.txt(攻略整理成的路線來源)+ PoE2 GGPK worldareas → data/poe2/campaign/guide.json(+ MANIFEST `data/poe2/campaign`)。
//   node scripts/sync-campaign-guide-poe2.mjs --from <pob-zh-engine 絕對路徑> [--out <檔>] [--no-manifest]
// 輸入:<from>/tools/ggpk2_zh/out/poe2/tables/worldareas.json(維護者本機 GGPK 抽取,不在版控)+ 同目錄上一層 meta.json(game_version)。
// 輸出格式 = PoE1 guide.json 的 GuideData(core/src/campaign/guide.ts),另帶:
//   game 'poe2'、startArea(新角色起點)、towns(城鎮:路線外也不算「不在路線上」)、areaAlias(同名的劇情前後版本 → 路線用的 id)、
//   actNames(章名:GGPK `G{n}_WorldMap` 名稱;間章 = `G6_WorldMap` +(城鎮名))。
// 步驟文字是攻略原文(只有繁中),`en` 也放同一句(英文介面照樣顯示原文);區域名 / 章名一律取 GGPK。
// 2026-12-07(使用者要求像 PoE1 一樣分色):步驟裡的天賦點 / 精魂 / 技能·輔助寶石切成參數 `{n}` + `p[n].k`
//   (`passive` / `spirit` / `gem`),小卡照 PoE1 的參數分色畫;`stepText` 串回來 = 原文。補充說明維持純文字。
// 輸出不含時間戳:同一份來源重跑逐位元組相同。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const flag = (/** @type {string} */ n) => { const i = args.indexOf(n); return i === -1 ? undefined : args[i + 1] }
const from = flag('--from')
if (!from) {
  console.error('用法:node scripts/sync-campaign-guide-poe2.mjs --from <pob-zh-engine 絕對路徑> [--out <檔>] [--no-manifest]')
  process.exit(1)
}
const ROUTE = path.join(ROOT, 'scripts/poe2-campaign/route.txt')
const OUT = flag('--out') ?? path.join(ROOT, 'data/poe2/campaign/guide.json')
const OUT_DIR = path.join(from, 'tools/ggpk2_zh/out/poe2')
const AREAS_FILE = path.join(OUT_DIR, 'tables/worldareas.json')
const META_FILE = path.join(OUT_DIR, 'meta.json')

const sha = (/** @type {Buffer|string} */ b) => crypto.createHash('sha256').update(b).digest('hex')

// ---- GGPK 區域 ----
const areasRaw = fs.readFileSync(AREAS_FILE)
const meta = JSON.parse(fs.readFileSync(META_FILE, 'utf8'))
/** @type {Array<{ id: string, column: string, en: string, tc: string | null }>} */
const rows = JSON.parse(areasRaw.toString('utf8'))
/** @type {Map<string, { en: string, zh: string | null }>} */
const ggpk = new Map()
for (const r of rows) {
  if (r.column !== 'Name' || !/^(G\d|P\d)/.test(r.id) || /^\[DNT/.test(r.en)) continue
  ggpk.set(r.id, { en: r.en.trim(), zh: r.tc ? r.tc.trim() : null })
}
const isTown = (/** @type {string} */ id) => /_[Tt]own$/.test(id)

// ---- 路線來源 ----
/** @typedef {{ en: string, zh: string }} Txt */
/** @typedef {{ en: string, zh: string, k: 'passive' | 'spirit' | 'gem' }} Param */
/** @typedef {{ area: string, t: string, p: Param[], warn?: true, sub?: Txt[] }} Step */

// 分色關鍵字(順序 = 優先序:「精魂技能寶石」算精魂、不算技能寶石;「紅寶石」這類不帶「技能 / 輔助 / N 等」的不算)
const MARKS = /** @type {const} */ ([
  ['spirit', String.raw`(?:\d+ ?)?精魂(?:技能寶石|技能|寶石)?(?: ?\+\d+)?`],
  ['passive', String.raw`(?:[0-9一二兩三]+ ?點)?天賦點`],
  ['gem', String.raw`(?:(?:\d+|高) ?等)?(?:技能|輔助)寶石|\d+ ?等寶石`]
])
const MARK_RE = new RegExp(MARKS.map(([, r]) => `(${r})`).join('|'), 'g')
/** 原文 → 句型(`{n}`)+ 參數 */
function markStep (/** @type {string} */ text) {
  /** @type {Param[]} */
  const p = []
  const t = text.replace(MARK_RE, (m, ...g) => {
    const k = MARKS[g.slice(0, MARKS.length).findIndex(x => x !== undefined)][0]
    p.push({ en: m, zh: m, k })
    return `{${p.length - 1}}`
  })
  return { t, p }
}
/** @type {Array<{ act: number, town: string | null, steps: Step[] }>} */
const acts = []
let area = /** @type {string | null} */ (null)
const errors = []
fs.readFileSync(ROUTE, 'utf8').split(/\r?\n/).forEach((raw, n) => {
  const line = raw.trim()
  const at = `route.txt:${n + 1}`
  if (!line || line.startsWith('//')) return
  let m
  if ((m = /^@act (\d+)(?: (P\d))?$/.exec(line))) {
    acts.push({ act: Number(m[1]), town: m[2] ? `${m[2]}_Town` : null, steps: [] })
    area = null
  } else if ((m = /^@area (\S+)$/.exec(line))) {
    if (!ggpk.has(m[1])) errors.push(`${at} GGPK 沒有區域 ${m[1]}`)
    area = m[1]
  } else if ((m = /^([-!>]) (.+)$/.exec(line))) {
    const cur = acts[acts.length - 1]
    if (!cur || !area) { errors.push(`${at} 步驟前面沒有 @act / @area`); return }
    const text = m[2].trim()
    if (m[1] === '>') {
      const prev = cur.steps[cur.steps.length - 1]
      if (!prev || prev.area !== area) { errors.push(`${at} 補充前面沒有同區域的步驟`); return }
      ;(prev.sub ??= []).push({ en: text, zh: text })
    } else {
      /** @type {Step} */
      if (/[{}]/.test(text)) { errors.push(`${at} 步驟不能有大括號`); return }
      const s = { area, ...markStep(text) }
      if (m[1] === '!') s.warn = true
      cur.steps.push(s)
    }
  } else errors.push(`${at} 看不懂:${line}`)
})
for (const a of acts) if (!a.steps.length) errors.push(`第 ${a.act} 章沒有步驟`)
if (errors.length) { console.error(errors.join('\n')); process.exit(1) }

// ---- 章名(GGPK 世界地圖名;間章加城鎮名) ----
/** @type {Record<string, Txt>} */
const actNames = {}
for (const a of acts) {
  if (!a.town) {
    const w = ggpk.get(`G${a.act}_WorldMap`)
    if (!w?.zh) throw new Error(`GGPK 沒有 G${a.act}_WorldMap`)
    actNames[a.act] = { en: w.en, zh: w.zh }
  } else {
    const w = ggpk.get('G6_WorldMap')
    const t = ggpk.get(a.town)
    if (!w?.zh || !t?.zh) throw new Error(`GGPK 沒有 G6_WorldMap / ${a.town}`)
    actNames[a.act] = { en: `${w.en} (${t.en})`, zh: `${w.zh}(${t.zh})` }
  }
}

// ---- 同名區域(劇情前後版本):不在路線上的 id → 路線上同英文名、同章節前綴的 id ----
const routeAreas = new Set(acts.flatMap(a => a.steps.map(s => s.area)))
/** @type {Record<string, string>} */
const areaAlias = {}
for (const [id, v] of ggpk) {
  if (routeAreas.has(id) || isTown(id) || /WorldMap$/.test(id)) continue
  const prefix = id.split('_')[0]
  const to = [...routeAreas].find(r => r.split('_')[0] === prefix && ggpk.get(r)?.en === v.en)
  if (to) areaAlias[id] = to
}

/** @type {Record<string, { en: string, zh: string | null }>} */
const areas = {}
for (const [id, v] of [...ggpk].sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }))) {
  if (!/WorldMap$/.test(id)) areas[id] = v
}
const towns = Object.keys(areas).filter(isTown)

const out = {
  schema: 1,
  game: 'poe2',
  source: { route: 'scripts/poe2-campaign/route.txt(使用者提供的繁中攻略)', ggpk: `PoE2 worldareas ${meta.game_version}` },
  startArea: 'G1_1',
  conditions: [],
  templates: {},
  classes: {},
  classByName: {},
  areas,
  towns,
  areaAlias,
  actNames,
  quests: {},
  items: {},
  gems: {},
  npcs: {},
  acts: acts.map(a => ({ act: a.act, steps: a.steps }))
}
fs.mkdirSync(path.dirname(OUT), { recursive: true })
fs.writeFileSync(OUT, JSON.stringify(out) + '\n')
const nSteps = acts.reduce((n, a) => n + a.steps.length, 0)
console.log(`寫入 ${path.relative(ROOT, OUT)}:${acts.length} 章、${nSteps} 步、${Object.keys(areas).length} 個區域、別名 ${Object.keys(areaAlias).length}(GGPK ${meta.game_version})`)

if (!args.includes('--no-manifest')) {
  const routeSha = sha(fs.readFileSync(ROUTE))
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/verify-data-manifest.mjs'), '--write', '--prefix', 'data/poe2/campaign',
    '--source', `scripts/poe2-campaign/route.txt(使用者提供的繁中攻略,sha256 ${routeSha})+ PoE2 GGPK worldareas ${meta.game_version}(sha256 ${sha(areasRaw)});scripts/sync-campaign-guide-poe2.mjs 產生`,
    '--path', 'pob-zh-engine/tools/ggpk2_zh/out/poe2/tables/worldareas.json(維護者本機 GGPK 抽取,不進 git)',
    '--fetched-at', meta.generated_at], { stdio: 'inherit' })
}
