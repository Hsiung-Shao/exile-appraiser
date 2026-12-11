// @ts-check
// speedrun 計時器的劇情區域清單(2026-12-06,使用者要求「完整區域選單」):RePoE 匯出的 world_areas.json
// → core/src/speedrun/areas.ts(產生的 TS,零依賴;設定 > 計時器分段觸發區域的下拉選單用)。
//   node scripts/sync-speedrun-areas.mjs --poe1-en <world_areas.json> --poe1-zh <Traditional Chinese/world_areas.json>
//        --poe2-en <poe2 world_areas.json> [--poe2-zh <poe2 繁中 world_areas.json>] [--out <檔>]
// 來源:https://github.com/repoe-fork/repoe-fork.github.io(PoE1:data/world_areas.json、data/Traditional Chinese/world_areas.json)、
//       https://github.com/repoe-fork/poe2(data/world_areas.json;RePoE 沒有 PoE2 繁中匯出)。內容是 GGPK `WorldAreas` 表。
// 規則:只收劇情區域(PoE1 `1_N_…` / `2_N_…` 第 1–10 章 + 終局城鎮 `2_11_endgame_town`,排除昇華試煉 / 支線小區;
//       PoE2 `G1–G4_…`、間章 `P1–P3_…` + `G_Endgame_Town`),排除名稱 `[DNT` 開頭的未使用區域。
//       PoE2 沒有繁中匯出時,城鎮用下方 POE2_TOWN_ZH(與 routes.ts PRESET_TOWN_AREAS 相同,取自 PoE2 GGPK worldareas),其他區域 zh = null(畫面退回英文)。
//       同一個名稱有多個 id(劇情事件前後的版本)全部保留;排序 = 章節 → 區域等級 → id 自然排序。
// 2026-12-11 PoE2 1.0(拿掉三個間章、新增第五 / 六章;RePoE 還沒有 1.0):PoE2 改由本機 GGPK 抽取產生
//   node scripts/sync-speedrun-areas.mjs --poe2-ggpk <GGPK 抽取工具根目錄(tools-local/ggpk-engine)絕對路徑>
//   (區域等級 / 城鎮 = scripts/poe2-campaign/dump_mappins.py 讀 worldareas.datc64,名稱英 / 繁 = out/poe2/tables/worldareas.json;
//   G1–G6 = 第 1–6 章)。沒給 --poe1-en / --poe1-zh 時 PoE1 段沿用目前 areas.ts 的內容。
// 輸出不含時間戳:同一份來源重跑逐位元組相同。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const flag = (/** @type {string} */ name) => {
  const i = args.indexOf(name)
  return i === -1 ? undefined : args[i + 1]
}
const need = (/** @type {string} */ name) => {
  const v = flag(name)
  if (!v) {
    console.error('用法:node scripts/sync-speedrun-areas.mjs --poe1-en <檔> --poe1-zh <檔> --poe2-en <檔> [--poe2-zh <檔>] [--out <檔>]')
    process.exit(1)
  }
  return v
}
const read = (/** @type {string} */ f) => /** @type {Record<string, any>} */ (JSON.parse(fs.readFileSync(f, 'utf8')))

/** PoE2 城鎮繁中(PoE2 GGPK worldareas;同 routes.ts PRESET_TOWN_AREAS.poe2) */
const POE2_TOWN_ZH = {
  G1_town: '皆伐營地',
  G2_town: '阿杜拉車隊',
  G3_town: '高地神塔營地',
  G4_town: '金司馬區',
  G5_town: '藏匿處',
  G6_town: '留存之境',
  G_Endgame_Town: '高地神塔庇護所'
}

/** @param {string} id */
function poe1Group (id) {
  if (id === '2_11_endgame_town') return 'end'
  if (/Labyrinth|SideArea/.test(id)) return null
  const m = /^[12]_(\d+)_/.exec(id)
  if (!m) return null
  const act = Number(m[1])
  return act >= 1 && act <= 10 ? `a${act}` : null
}
/** @param {string} id */
function poe2Group (id) {
  if (id === 'G_Endgame_Town') return 'end'
  const m = /^(G|P)(\d)_/.exec(id)
  if (!m) return null
  const n = Number(m[2])
  if (m[1] === 'G') return n >= 1 && n <= 6 ? `a${n}` : null
  return n >= 1 && n <= 3 ? `i${n}` : null
}

const GROUP_ORDER = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'a10', 'i1', 'i2', 'i3', 'end']
const collator = new Intl.Collator('en', { numeric: true })

/**
 * @param {Record<string, any>} en
 * @param {Record<string, any> | null} zh
 * @param {(id: string) => string | null} groupOf
 * @param {Record<string, string>} zhFallback
 */
function build (en, zh, groupOf, zhFallback) {
  const zhById = new Map(Object.values(zh ?? {}).map(v => [v.id, v.name]))
  const rows = []
  for (const v of Object.values(en)) {
    const id = String(v.id)
    const group = groupOf(id)
    if (!group) continue
    const name = String(v.name ?? '').trim()
    if (!name || name.startsWith('[DNT') || !(v.area_level > 0)) continue
    const zhName = String(zhById.get(id) ?? zhFallback[id] ?? '').trim()
    rows.push({ area: id, group, en: name, zh: zhName && zhName !== name ? zhName : null, town: Boolean(v.is_town), level: Number(v.area_level) })
  }
  rows.sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) || a.level - b.level || collator.compare(a.area, b.area))
  const ids = new Set(rows.map(r => r.area))
  if (ids.size !== rows.length) throw new Error('區域 id 重複')
  return rows
}

const dest = path.resolve(ROOT, flag('--out') ?? 'core/src/speedrun/areas.ts')
/** 目前 areas.ts 某一代的列(沒給那一代的來源時沿用) */
const keepRows = (/** @type {'poe1' | 'poe2'} */ game) => {
  const m = new RegExp(`\\n  ${game}: \\[\\n([\\s\\S]*?)\\n  \\]`).exec(fs.readFileSync(path.resolve(ROOT, 'core/src/speedrun/areas.ts'), 'utf8'))
  if (!m) throw new Error(`areas.ts 找不到 ${game} 段`)
  return m[1].split(/,?\n/).map(l => JSON.parse(l.trim()))
}
/** PoE2 本機 GGPK → RePoE 同形狀的 { en, zh } */
function poe2FromGgpk (/** @type {string} */ from) {
  const base = path.join(path.resolve(from), 'tools/ggpk2_zh')
  const PY = process.env.PYTHON ?? 'python'
  const pins = JSON.parse(execFileSync(PY, ['-X', 'utf8', path.join(ROOT, 'scripts/poe2-campaign/dump_mappins.py'), base], { maxBuffer: 64 << 20 }).toString('utf8'))
  /** @type {Array<{ id: string, column: string, en: string, tc: string | null }>} */
  const names = read(path.join(base, 'out/poe2/tables/worldareas.json'))
  /** @type {Record<string, any>} */
  const en = {}
  /** @type {Record<string, any>} */
  const zh = {}
  for (const r of names) {
    const a = pins.areas[r.id]
    if (r.column !== 'Name' || !a || /WorldMap$/.test(r.id) || /^WIP$/.test(r.en.trim())) continue
    en[r.id] = { id: r.id, name: r.en, area_level: a.lv, is_town: a.town }
    if (r.tc) zh[r.id] = { id: r.id, name: r.tc }
  }
  return { en, zh }
}
const poe1 = flag('--poe1-en') ? build(read(need('--poe1-en')), read(need('--poe1-zh')), poe1Group, {}) : keepRows('poe1')
const poe2zh = flag('--poe2-zh')
const poe2Ggpk = flag('--poe2-ggpk')
const g2 = poe2Ggpk ? poe2FromGgpk(poe2Ggpk) : null
const poe2 = g2 ? build(g2.en, g2.zh, poe2Group, POE2_TOWN_ZH) : build(read(need('--poe2-en')), poe2zh ? read(poe2zh) : null, poe2Group, POE2_TOWN_ZH)

// 守門:內建路線與舊城鎮選單用到的區域都要在清單裡
const mustHave = {
  poe1: ['1_1_1', '1_1_town', '1_2_1', '1_3_1', '1_4_1', '1_5_1', '2_6_town', '2_7_town', '2_8_1', '2_9_1', '2_10_town', '2_11_endgame_town'],
  poe2: ['G1_1', 'G2_town', 'G3_town', 'G4_town', 'G5_town', 'G6_town', 'G_Endgame_Town']
}
for (const [game, list] of /** @type {Array<['poe1' | 'poe2', string[]]>} */ (Object.entries(mustHave))) {
  const have = new Set((game === 'poe1' ? poe1 : poe2).map(r => r.area))
  const miss = list.filter(a => !have.has(a))
  if (miss.length) { console.error(`${game} 缺少區域:${miss.join(', ')}`); process.exit(1) }
}

const line = (/** @type {object} */ r) => `    ${JSON.stringify(r)}`
const out = `// 本檔由 scripts/sync-speedrun-areas.mjs 產生,不要手改(來源:PoE1 = RePoE 匯出的 GGPK WorldAreas;PoE2 1.0 起 = 本機 GGPK worldareas,見腳本檔頭)。
// speedrun 計時器分段觸發區域的下拉選單:劇情區域 id、章節分組、英文 / 繁中名(zh null = 沒有繁中,畫面用英文)、是否城鎮、區域等級。
// 零依賴:main(esbuild)以相對路徑 import。

export type CampaignAreaGroup = ${GROUP_ORDER.map(g => `'${g}'`).join(' | ')}
export interface CampaignArea { area: string, group: CampaignAreaGroup, en: string, zh: string | null, town: boolean, level: number }

export const CAMPAIGN_AREAS: Record<'poe1' | 'poe2', CampaignArea[]> = {
  poe1: [
${poe1.map(line).join(',\n')}
  ],
  poe2: [
${poe2.map(line).join(',\n')}
  ]
}
`
fs.writeFileSync(dest, out)
console.log(`寫入 ${path.relative(ROOT, dest)}:PoE1 ${poe1.length} 個、PoE2 ${poe2.length} 個(PoE2 有繁中 ${poe2.filter(r => r.zh).length} 個)`)
