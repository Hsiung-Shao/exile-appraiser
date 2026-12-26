// @ts-check
// 章節助手 PoE2(2026-12-06,使用者提供繁中攻略:「2 代先以這個為主」):
//   scripts/poe2-campaign/route.txt(攻略整理成的路線來源)+ PoE2 GGPK worldareas → data/poe2/campaign/guide.json(+ MANIFEST `data/poe2/campaign`)。
//   node scripts/sync-campaign-guide-poe2.mjs --from <GGPK 抽取工具根目錄(tools-local/ggpk-engine)絕對路徑> [--pob <PoB2 portable Data>] [--out <檔>] [--no-manifest]
// 2026-12-11 地名懸停小視窗:scripts/poe2-campaign/dump_mappins.py 讀 GGPK mappins / worldareas(cache 的 datc64)→ `areaInfo`
//   (傳送點 / 頭目 / 世界地圖說明文字;PoE2 的 mappins 沒有座標,沒有地圖底圖)。
// 2026-12-11:另收 scripts/poe2-campaign/area-levels.tsv(使用者提供的區域建議等級)→ `areaLevels`;PoB2 Gems.lua + GGPK 名稱 → `gems`(流派計畫);GGPK characters → `classes`。
// 輸入:<from>/tools/ggpk2_zh/out/poe2/tables/worldareas.json(維護者本機 GGPK 抽取,不在版控)+ 同目錄上一層 meta.json(game_version)。
// 輸出格式 = PoE1 guide.json 的 GuideData(core/src/campaign/guide.ts),另帶:
//   game 'poe2'、startArea(新角色起點)、towns(城鎮:路線外也不算「不在路線上」)、areaAlias(同名的劇情前後版本 → 路線用的 id)、
//   actNames(章名:GGPK `G{n}_WorldMap` 名稱)。
// 2026-12-11 PoE2 1.0:GGPK 拿掉三個間章(P1 / P2 / P3 區域),改成第五章(奧瑞亞)與第六章(夢境);
//   第 5、6 章攻略 2026-12-23 由攻略站整理補上(來源 docs/campaign-guide-sources.md)。路線上沒有 area-levels.tsv 的區域,區域等級取 GGPK AreaLevel。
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
const OUT_DIR = path.join(path.resolve(from), 'tools/ggpk2_zh/out/poe2')
const AREAS_FILE = path.join(OUT_DIR, 'tables/worldareas.json')
const META_FILE = path.join(OUT_DIR, 'meta.json')
/** PoB2 portable 的 Data(寶石顏色 / 輔助 / 階級;GGPK 寶石表沒有抽出來) */
const POB_DATA = flag('--pob') ?? path.resolve(ROOT, '../Pob2/pob-zh-engine/dist/PathOfBuildingCommunity-PoE2-Portable/Data')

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

// ---- NPC / 頭目台詞(2026-12-23,待辦自動打勾的 `line:` 訊號):cache 的 npctextaudio.datc64,只取 Id(位移 0)與 Text(位移 16) ----
const AUDIO_DIR = path.join(path.resolve(from), 'tools/ggpk2_zh/cache/data/balance')
const audioRaw = ['npctextaudio.datc64', 'traditional chinese/npctextaudio.datc64'].map(f => fs.readFileSync(path.join(AUDIO_DIR, f)))
/** @returns {Map<string, string>} */
function readAudio (/** @type {Buffer} */ b) {
  const n = b.readUInt32LE(0)
  const v = b.indexOf(Buffer.alloc(8, 0xbb))
  const w = (v - 4) / n
  if (!Number.isInteger(w)) throw new Error('npctextaudio.datc64 列寬不是整數')
  const str = (/** @type {number} */ p) => {
    let e = v + Number(b.readBigUInt64LE(p))
    const s = e
    while (e + 1 < b.length && b.readUInt16LE(e) !== 0) e += 2
    return b.toString('utf16le', s, e)
  }
  const out = new Map()
  for (let r = 0; r < n; r++) {
    // 沒有文字的列讀到的是音檔路徑;`[NOAUDIO]` 是開發標記,遊戲不印
    const text = str(4 + r * w + 16)
    out.set(str(4 + r * w), /^Audio\//.test(text) ? '' : text.replace(/^\[NOAUDIO\] ?/, ''))
  }
  if (!out.has('BitterGuyDeath')) throw new Error('npctextaudio.datc64 讀不到已知的 Id(欄位位移變了?)')
  return out
}
const [npcLines, npcLinesZh] = audioRaw.map(readAudio)

// ---- 路線來源 ----
/** @typedef {{ en: string, zh: string }} Txt */
/** @typedef {{ en: string, zh: string, k: 'passive' | 'spirit' | 'gem' }} Param */
/** 待辦短句(route.txt 的 `=` 行;`k` = 永久獎勵 / 可選,`d` = Client.txt 的完成訊號,規則 core/src/campaign/todo.ts) */
/** `r` = 「：」後面那段獎勵的種類(上色用) */
/** @typedef {{ en: string, zh: string, k?: 'perm' | 'opt', r?: 'passive' | 'spirit' | 'gem' | 'item', d?: string[] }} Todo */
/** @typedef {{ area: string, t: string, p: Param[], warn?: true, list?: Array<{ t: string, p: Param[] }>, sub?: Txt[], todo?: Todo[] }} Step */

// 分色關鍵字(順序 = 優先序:「精魂技能寶石」算精魂、不算技能寶石;「紅寶石」這類不帶「技能 / 輔助 / N 等」的不算)
const MARKS = /** @type {const} */ ([
  ['spirit', String.raw`(?:\d+ ?)?精魂(?:技能寶石|技能|寶石)?(?: ?\+\d+)?`],
  ['passive', String.raw`(?:[0-9一二兩三]+ ?點)?(?:武器套裝)?天賦點`],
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
/** @type {Array<{ act: number, steps: Step[] }>} */
const acts = []
let area = /** @type {string | null} */ (null)
const errors = []
/** 只有 `@area`、底下沒有步驟的區域塊 = 一步空白步驟(只顯示區域名 / 等級;還沒有攻略的新章節用) */
let areaHasStep = true
const closeArea = () => {
  const cur = acts[acts.length - 1]
  if (cur && area && !areaHasStep) cur.steps.push({ area, t: '', p: [] })
  areaHasStep = true
}
fs.readFileSync(ROUTE, 'utf8').split(/\r?\n/).forEach((raw, n) => {
  const line = raw.trim()
  const at = `route.txt:${n + 1}`
  if (!line || line.startsWith('//')) return
  let m
  if ((m = /^@act (\d+)$/.exec(line))) {
    closeArea()
    acts.push({ act: Number(m[1]), steps: [] })
    area = null
  } else if ((m = /^@area (\S+)$/.exec(line))) {
    if (!ggpk.has(m[1])) errors.push(`${at} GGPK 沒有區域 ${m[1]}`)
    closeArea()
    area = m[1]
    areaHasStep = false
  } else if ((m = /^=([*?]?) ([^|]+?)(?: \| (.+))?$/.exec(line))) {
    const prev = acts[acts.length - 1]?.steps.at(-1)
    if (!prev || prev.area !== area) { errors.push(`${at} 待辦前面沒有同區域的步驟`); return }
    /** @type {Todo} */
    const td = { en: m[2], zh: m[2] }
    if (m[1]) td.k = m[1] === '*' ? 'perm' : 'opt'
    const colon = m[2].indexOf('：')
    const marks = markStep(m[2].slice(colon + 1)).p
    if (colon >= 0) td.r = marks[0]?.k ?? 'item'
    else if (marks.length || td.k === 'perm') errors.push(`${at} 有獎勵的待辦要寫成「做什麼：獎勵」(簡易版只有冒號後面會上色)`)
    if (/(?<!\d 等)(?:技能|輔助)寶石/.test(m[2])) errors.push(`${at} 寶石要寫等級(「1 等輔助寶石」;等級對照見 route.txt 檔頭)`)
    /** @type {string[]} */
    const d = []
    for (const sig of (m[3] ?? '').split(/\s+/).filter(Boolean)) {
      const s = /^(points|xp|stat:(?:cold|fire|lightning|life|spirit|mana|draught)|(?:area|been):(\S+)|(?:line|here):([A-Za-z0-9_]+)(\*?))$/.exec(sig)
      if (!s) { errors.push(`${at} 看不懂的訊號 ${sig}`); continue }
      if (s[2] && !ggpk.has(s[2])) errors.push(`${at} GGPK 沒有區域 ${s[2]}`)
      if (!s[3]) { d.push(sig); continue }
      const ids = s[4] ? [...npcLines.keys()].filter(id => id.startsWith(s[3])) : npcLines.has(s[3]) ? [s[3]] : []
      if (!ids.length) errors.push(`${at} GGPK npctextaudio 沒有 ${s[3]}${s[4]}`)
      d.push(...ids.map(id => `${sig.slice(0, 5)}${id}`))
    }
    // 永久獎勵只能靠「拿到了」的訊息:打贏頭目 / 走到下一區不代表已經拿
    if (td.k === 'perm' && d.some(x => !/^(points|stat:)/.test(x))) errors.push(`${at} 永久獎勵只能用 points / stat 訊號`)
    if (d.length) td.d = d
    ;(prev.todo ??= []).push(td)
  } else if ((m = /^([-!>*]) (.+)$/.exec(line))) {
    const cur = acts[acts.length - 1]
    if (!cur || !area) { errors.push(`${at} 步驟前面沒有 @act / @area`); return }
    const text = m[2].trim()
    if (m[1] === '>') {
      const prev = cur.steps[cur.steps.length - 1]
      if (!prev || prev.area !== area) { errors.push(`${at} 補充前面沒有同區域的步驟`); return }
      ;(prev.sub ??= []).push({ en: text, zh: text })
    } else if (/[{}]/.test(text)) {
      errors.push(`${at} 步驟不能有大括號`)
    } else if (m[1] === '*') {
      const prev = cur.steps[cur.steps.length - 1]
      if (!prev || prev.area !== area || !areaHasStep) { errors.push(`${at} 條列項目前面沒有同區域的步驟`); return }
      ;(prev.list ??= []).push(markStep(text))
    } else {
      /** @type {Step} */
      const s = { area, ...markStep(text) }
      areaHasStep = true
      if (m[1] === '!') s.warn = true
      cur.steps.push(s)
    }
  } else errors.push(`${at} 看不懂:${line}`)
})
closeArea()
for (const a of acts) if (!a.steps.length) errors.push(`第 ${a.act} 章沒有步驟`)
if (errors.length) { console.error(errors.join('\n')); process.exit(1) }

// 用到的台詞文字。同一句話還有別的代號(「啊!」這種共用台詞)→ 分不出是誰說的,不收
const usedLines = new Set(acts.flatMap(a => a.steps.flatMap(s => (s.todo ?? []).flatMap(t => (t.d ?? []).filter(x => /^(line|here):/.test(x)).map(x => x.slice(5))))))
/** @type {Record<string, { en: string, zh: string | null }>} */
const lines = {}
const lineNorm = (/** @type {string} */ s) => s.replace(/\s+/g, '')
const ambiguous = (/** @type {Map<string, string>} */ all, /** @type {string} */ id) => {
  const t = lineNorm(all.get(id) ?? '')
  if (t.length < 4) return true
  for (const [k, v] of all) if (k !== id && !usedLines.has(k) && lineNorm(v) === t) return true
  return false
}
const droppedLines = []
for (const id of [...usedLines].sort()) {
  const en = ambiguous(npcLines, id) ? '' : /** @type {string} */ (npcLines.get(id)).trim()
  const zh = ambiguous(npcLinesZh, id) ? null : /** @type {string} */ (npcLinesZh.get(id)).trim()
  if (en || zh) lines[id] = { en, zh }
  else droppedLines.push(id)
}
for (const a of acts) {
  for (const s of a.steps) {
    for (const t of s.todo ?? []) {
      const d = (t.d ?? []).filter(x => !/^(line|here):/.test(x) || lines[x.slice(5)])
      if (d.length) t.d = d
      else delete t.d
    }
  }
}
if (droppedLines.length) console.log(`台詞太短或共用、不收:${droppedLines.join('、')}`)

// ---- 章名(GGPK 世界地圖名) ----
/** @type {Record<string, Txt>} */
const actNames = {}
for (const a of acts) {
  const w = ggpk.get(`G${a.act}_WorldMap`)
  if (!w?.zh) throw new Error(`GGPK 沒有 G${a.act}_WorldMap`)
  actNames[a.act] = { en: w.en, zh: w.zh }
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

// ---- 區域等級 / 建議等級(2026-12-11 使用者提供的試算表,scripts/poe2-campaign/area-levels.tsv):依繁中名對 GGPK 區域 ----
// 同名的劇情前後版本(G2_3 / G2_3a …)都記同一筆;城鎮只有區域等級(沒有建議等級,小卡不顯示)。
const LEVELS_FILE = path.join(ROOT, 'scripts/poe2-campaign/area-levels.tsv')
const levelsRaw = fs.readFileSync(LEVELS_FILE)
/** 試算表寫法 ≠ GGPK 名稱 */
const LEVEL_NAME_FIX = /** @type {Record<string, string>} */ ({ 絲克馬試煉: '絲克瑪試煉', 挖掘: '挖掘場' /* 1.0.0.5 GGPK 改名 */ })
/** @type {Record<string, { lv: number, min?: number, rec?: number }>} */
const areaLevels = {}
for (const raw of levelsRaw.toString('utf8').split(/\r?\n/)) {
  if (!raw.trim() || raw.startsWith('#')) continue
  const [act, name0, lv, min, rec] = raw.split('\t').map(s => s.trim())
  const name = LEVEL_NAME_FIX[name0] ?? name0
  const ids = [...ggpk].filter(([id, v]) => v.zh === name && id.startsWith(`G${act.replace(/\D/g, '')}_`)).map(([id]) => id)
  if (!ids.length) { errors.push(`area-levels.tsv:${name0} GGPK 沒有這個區域`); continue }
  /** @type {{ lv: number, min?: number, rec?: number }} */
  const v = { lv: Number(lv) }
  if (min) v.min = Number(min)
  if (rec) v.rec = Number(rec)
  for (const id of ids) areaLevels[id] = v
}
if (errors.length) { console.error(errors.join('\n')); process.exit(1) }

// ---- 寶石(2026-12-11,流派計畫用):PoB2 Data/Gems.lua(顏色 / 輔助 / 階級)+ GGPK baseitemtypes 名稱 ----
// key = PoB2 的鍵(`Metadata/Items/Gems/…`)去掉 `Metadata/Items/`(同 PoE1);名稱以 gameId(GGPK 的實際 Id,有的是 `Metadata/Items/Gem/`、小寫 items)查;`lv` = PoB2 的 Tier(PoE2 寶石沒有需求等級,階級 = 要用幾級的未切割寶石;0 = 沒有階級)。
const GEMS_LUA = path.join(POB_DATA, 'Gems.lua')
const gemsLua = fs.readFileSync(GEMS_LUA)
/** @type {Map<string, { en: string, tc: string | null }>} */
const baseNames = new Map()
for (const r of /** @type {Array<{ id: string, column: string, en: string, tc: string | null }>} */ (JSON.parse(fs.readFileSync(path.join(OUT_DIR, 'tables/baseitemtypes.json'), 'utf8')))) {
  if (r.column === 'Name') baseNames.set(r.id, { en: r.en, tc: r.tc })
}
const hasCjk = (/** @type {string | null | undefined} */ s) => !!s && /[㐀-鿿]/.test(s)
/** @type {Record<string, { en: string, zh: string | null, lv: number, attr?: string, support?: true }>} */
const gems = {}
for (const m of gemsLua.toString('utf8').matchAll(/\n\t\["([^"]+)"\] = \{([\s\S]*?)\n\t\},/g)) {
  const body = m[2]
  const key = m[1]
  const gameId = /\n\t\tgameId = "([^"]+)"/.exec(body)?.[1]
  // 武器預設攻擊(PlayerDefault*)不是拿得到的寶石
  if (!key.startsWith('Metadata/Items/Gems/') || !gameId || /PlayerDefault/.test(key)) continue
  const b = baseNames.get(gameId)
  const en = (b?.en ?? /\n\t\tname = "([^"]+)"/.exec(body)?.[1] ?? '').trim()
  if (!en || en.startsWith('[')) continue
  const num = (/** @type {string} */ k) => Number(new RegExp(`\\n\\t\\t${k} = (\\d+)`).exec(body)?.[1] ?? 0)
  /** @type {{ en: string, zh: string | null, lv: number, attr?: string, support?: true }} */
  const rec = { en, zh: hasCjk(b?.tc) ? /** @type {string} */ (b?.tc).trim() : null, lv: num('Tier') }
  const req = /** @type {Array<[string, number]>} */ ([['str', num('reqStr')], ['dex', num('reqDex')], ['int', num('reqInt')]])
  const top = req.reduce((a, c) => c[1] > a[1] ? c : a)
  if (top[1] > 0) rec.attr = top[0]
  if (/\n\t\t\tsupport = true,/.test(body)) rec.support = true
  gems[key.replace(/^Metadata\/Items\//, '')] = rec
}
const sortedGems = Object.fromEntries(Object.entries(gems).sort((a, b) => a[0] < b[0] ? -1 : 1))

// ---- 職業(流派計畫的職業標示):GGPK characters,PoE2 可選的十個(1.0 新增決鬥者、暗影刺客) ----
const CLASS_IDS = ['Warrior', 'Ranger', 'Huntress', 'Mercenary', 'Sorceress', 'Witch', 'Monk', 'Druid', 'Duelist', 'Shadow']
/** @type {Record<string, { en: string, zh: string | null }>} */
const classes = {}
for (const r of /** @type {Array<{ id: string, column: string, en: string, tc: string | null }>} */ (JSON.parse(fs.readFileSync(path.join(OUT_DIR, 'tables/characters.json'), 'utf8')))) {
  if (r.column === 'Name' && CLASS_IDS.includes(r.en) && !classes[r.en]) classes[r.en] = { en: r.en, zh: hasCjk(r.tc) ? r.tc : null }
}
const sortedClasses = Object.fromEntries(CLASS_IDS.filter(c => classes[c]).map(c => [c, classes[c]]))

// ---- 區域資訊(2026-12-11,小卡地名懸停小視窗):GGPK mappins / worldareas ----
// 節點 = 沒有上層節點且帶區域的 mappins(劇情前後同名的地區各自一個節點)。
// 頭目(1.0 起):worldareas 的頭目(monstervarieties 名稱 = 血條上的名字);那一區沒有才退回 mappins 子節點裡的頭目類
//   (沒打 / 打完各一列,只取沒打的那列;mappins 的頭目節點常是地點名,例:第五章「宴會廳」「盛大典禮」)。
//   1.0 的征服者支線節點(id 含 Conquerors)也用頭目圖示,不算。
const BOSS_KIND = /^WorldMapContent(Boss|ActBoss)(Upgrade|Sanctum|Ultimatum)?$/
const PY = process.env.PYTHON ?? 'python'
const pinsRaw = execFileSync(PY, ['-X', 'utf8', path.join(ROOT, 'scripts/poe2-campaign/dump_mappins.py'), path.join(path.resolve(from), 'tools/ggpk2_zh')], { maxBuffer: 64 << 20 })
/** @type {{ areas: Record<string, { wp: boolean, town: boolean, act: number, lv: number, bosses: number[] }>, pins: Array<{ row: number, id: string, act: number, areas: string[], parent: number | null, kind: string, done: boolean, name: { en: string, zh: string }, flavour: { en: string, zh: string } }> }} */
const pinData = JSON.parse(pinsRaw.toString('utf8'))
const txt = (/** @type {{ en: string, zh: string }} */ v) => ({ en: v.en, zh: hasCjk(v.zh) ? v.zh : null })
/** @type {Map<number, { en: string, zh: string }>} */
const monsters = new Map()
for (const r of /** @type {Array<{ row: number, column: string, en: string, tc: string | null }>} */ (JSON.parse(fs.readFileSync(path.join(OUT_DIR, 'tables/monstervarieties.json'), 'utf8')))) {
  if (r.column === 'Name') monsters.set(r.row, { en: r.en.trim(), zh: (r.tc ?? '').trim() })
}
/** worldareas 的頭目(同英文名只留一個) */
const areaBosses = (/** @type {string} */ id) => {
  /** @type {Array<{ en: string, zh: string | null }>} */
  const out = []
  for (const k of pinData.areas[id]?.bosses ?? []) {
    const m = monsters.get(k)
    if (m?.en && !out.some(b => b.en === m.en)) out.push(txt(m))
  }
  return out
}
/** @type {Record<string, { wp?: true, bosses?: Array<{ en: string, zh: string | null }>, flavour?: { en: string, zh: string | null } }>} */
const areaInfo = {}
for (const pin of pinData.pins) {
  if (pin.parent != null || !pin.areas.length) continue
  const pinBosses = []
  for (const c of pinData.pins) {
    if (c.parent !== pin.row || c.done || !BOSS_KIND.test(c.kind) || !c.name.en || /Conquerors/.test(c.id)) continue
    if (!pinBosses.some(b => b.en === c.name.en)) pinBosses.push(txt(c.name))
  }
  for (const id of pin.areas) {
    if (!ggpk.has(id) || /WorldMap$/.test(id)) continue
    /** @type {{ wp?: true, bosses?: Array<{ en: string, zh: string | null }>, flavour?: { en: string, zh: string | null } }} */
    const rec = areaInfo[id] ?? {}
    if (pinData.areas[id]?.wp) rec.wp = true
    const wb = areaBosses(id)
    const bosses = wb.length ? wb : pinBosses
    if (bosses.length && !rec.bosses) rec.bosses = bosses
    if (pin.flavour.en && !rec.flavour) rec.flavour = txt(pin.flavour)
    if (Object.keys(rec).length) areaInfo[id] = rec
  }
}
for (const [id, a] of Object.entries(pinData.areas)) {
  if (a.wp && ggpk.has(id) && !/WorldMap$/.test(id)) (areaInfo[id] ??= {}).wp = true
}

// 路線上沒有試算表等級的區域(第 5、6 章、無畏隊的軌跡):區域等級取 GGPK(沒有建議 / 最低等級)
for (const id of routeAreas) {
  const lv = pinData.areas[id]?.lv
  if (!areaLevels[id] && lv > 0) areaLevels[id] = { lv }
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
  source: { route: 'scripts/poe2-campaign/route.txt(第 1–4 章 = 使用者提供的繁中攻略,2026-12-23 依攻略站修正;第 5–6 章由攻略站整理)', ggpk: `PoE2 worldareas ${meta.game_version}` },
  startArea: 'G1_1',
  conditions: [],
  templates: {},
  classes: sortedClasses,
  classByName: {},
  areas,
  towns,
  areaAlias,
  actNames,
  areaLevels: Object.fromEntries(Object.entries(areaLevels).sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }))),
  areaInfo: Object.fromEntries(Object.entries(areaInfo).sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }))),
  quests: {},
  items: {},
  gems: sortedGems,
  npcs: {},
  lines,
  acts: acts.map(a => ({ act: a.act, steps: a.steps }))
}
fs.mkdirSync(path.dirname(OUT), { recursive: true })
fs.writeFileSync(OUT, JSON.stringify(out) + '\n')
const nSteps = acts.reduce((n, a) => n + a.steps.length, 0)
console.log(`寫入 ${path.relative(ROOT, OUT)}:${acts.length} 章、${nSteps} 步、${Object.keys(areas).length} 個區域、別名 ${Object.keys(areaAlias).length}、區域等級 ${Object.keys(areaLevels).length}、區域資訊 ${Object.keys(areaInfo).length}、寶石 ${Object.keys(gems).length}、待辦 ${acts.reduce((n, a) => n + a.steps.reduce((k, s) => k + (s.todo?.length ?? 0), 0), 0)}(台詞 ${Object.keys(lines).length} 句)(GGPK ${meta.game_version})`)

if (!args.includes('--no-manifest')) {
  const balance = path.join(from, 'tools/ggpk2_zh/cache/data/balance')
  const pinsSha = sha(Buffer.concat(['mappins.datc64', 'traditional chinese/mappins.datc64', 'worldareas.datc64'].map(f => fs.readFileSync(path.join(balance, f)))))
  const routeSha = sha(fs.readFileSync(ROUTE))
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/verify-data-manifest.mjs'), '--write', '--prefix', 'data/poe2/campaign',
    '--source', `scripts/poe2-campaign/route.txt(第 1–4 章使用者提供的繁中攻略、第 5–6 章由攻略站整理,sha256 ${routeSha})+ area-levels.tsv(使用者提供的建議等級,sha256 ${sha(levelsRaw)})+ PoE2 GGPK worldareas / baseitemtypes / characters ${meta.game_version}(worldareas sha256 ${sha(areasRaw)})+ GGPK npctextaudio(英 / 繁 sha256 ${sha(Buffer.concat(audioRaw))},待辦自動打勾的台詞)+ GGPK mappins / worldareas(cache datc64,mappins 英 / 繁 + worldareas sha256 ${pinsSha})+ PoB2 Data/Gems.lua(sha256 ${sha(gemsLua)});scripts/sync-campaign-guide-poe2.mjs 產生`,
    '--path', 'tools-local/ggpk-engine/tools/ggpk2_zh/out/poe2/tables/worldareas.json(維護者本機 GGPK 抽取,不進 git)',
    '--fetched-at', meta.generated_at], { stdio: 'inherit' })
}
