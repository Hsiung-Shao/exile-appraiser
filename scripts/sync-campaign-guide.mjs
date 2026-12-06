// @ts-check
// 章節助手(2026-12-06,使用者核准設計):PoE1 劇情路線 → data/poe1/campaign/guide.json(+ MANIFEST `data/poe1/campaign`)。
//   node scripts/sync-campaign-guide.mjs --routes <exile-leveling common/data/routes 目錄> --commit <exile-leveling commit>
//        --ggpk <pob-zh-engine/tools/ggpk_zh/db/ggpk_rows_<版本>.sqlite> [--out <檔>] [--report <檔>]
// 來源:
//   - 步驟順序:HeartofPhos/exile-leveling(MIT)`common/data/routes/act-N.txt`。只取 token(區域 id、任務 id、名稱),
//     步驟句型用下方 TEMPLATES(本專案自己的介面字串,中英各一);`#sub` 社群英文提示原樣保留(只有英文,不翻)。
//   - 名稱與獎勵:本機 GGPK row 資料庫(中英成對):worldareas / quest / queststaticrewards / questrewardoffers / questrewards /
//     characters / ascendancy / baseitemtypes / monstervarieties / npcs / chests / mappins / clientstrings。
//     遊戲名詞的繁中一律取 GGPK;找不到唯一繁中的保留英文並列在報告。
//   - 盜賊獎勵的屬性句取自本專案 data/poe1/{en,cmn-Hant}/stats.ndjson(同一個 ref)。
// 輸出不含時間戳:同一份來源重跑逐位元組相同。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const flag = (/** @type {string} */ name) => {
  const i = args.indexOf(name)
  return i === -1 ? undefined : args[i + 1]
}
const USAGE = '用法:node scripts/sync-campaign-guide.mjs --routes <目錄> --commit <sha> --ggpk <sqlite> [--out <檔>] [--report <檔>]'
const need = (/** @type {string} */ name) => {
  const v = flag(name)
  if (!v) { console.error(USAGE); process.exit(1) }
  return v
}
const ROUTES = need('--routes')
const COMMIT = need('--commit')
const GGPK = need('--ggpk')
const OUT = flag('--out') ?? path.join(ROOT, 'data/poe1/campaign/guide.json')
const REPORT = flag('--report')

// ---------- GGPK ----------
const db = new DatabaseSync(GGPK, { readOnly: true })
/** @param {string} tbl */
function rows (tbl) {
  const list = db.prepare('select en, zh_tw from row where tbl = ? order by row_ix').all(tbl)
  if (!list.length) throw new Error(`GGPK 資料庫沒有 ${tbl} 表`)
  return list.map(r => ({ en: JSON.parse(String(r.en)), zh: r.zh_tw ? JSON.parse(String(r.zh_tw)) : {} }))
}
const hasCjk = (/** @type {unknown} */ s) => typeof s === 'string' && /[㐀-鿿]/.test(s)
/** @param {string} s */
const norm = s => s.trim().replace(/\s+/g, ' ')

/** 英文名 → 繁中 → 出現次數(各表各自一份) */
function nameMap (/** @type {string} */ tbl, /** @type {string[]} */ fields, /** @type {(id: string) => boolean} */ skip = () => false) {
  /** @type {Map<string, Map<string, number>>} */
  const m = new Map()
  for (const r of rows(tbl)) {
    if (typeof r.en.Id === 'string' && skip(r.en.Id)) continue
    for (const f of fields) {
      const en = r.en[f]; const zh = r.zh[f]
      if (typeof en !== 'string' || !en.trim() || !hasCjk(zh)) continue
      const k = norm(en).toLowerCase()
      const c = m.get(k) ?? new Map()
      m.set(k, c)
      c.set(norm(zh), (c.get(norm(zh)) ?? 0) + 1)
    }
  }
  return m
}
const MAPS = {
  // 劇情路線不會提到輿圖 / 收藏館 / 強化版的怪物(The Weaver:劇情「巨蛛之母」、獸獵收藏館「織網者」)
  monster: nameMap('monstervarieties', ['Name'], id => /Menagerie|Atlas|Uber|\/Map[A-Z_]|Synthesis|Delirium|Harvest/i.test(id)),
  npc: nameMap('npcs', ['Name', 'ShortName']),
  item: nameMap('baseitemtypes', ['Name']),
  chest: nameMap('chests', ['Name']),
  pin: nameMap('mappins', ['Name']),
  area: nameMap('worldareas', ['Name']),
  cs: nameMap('clientstrings', ['Text']),
  /** NPC 對話選項(Wraeclast、Gemling Legionnaires、Deshret 等只出現在這裡) */
  talk: nameMap('npctalk', ['DialogueOption']),
  /** 成就項目名稱(Kitava's Torments 等) */
  ach: nameMap('achievementitems', ['Name'])
}
/** 依種類決定查表順序 */
const LOOKUP_ORDER = {
  kill: ['monster', 'npc', 'talk', 'ach'],
  arena: ['area', 'pin', 'cs'],
  quest_text: ['item', 'chest', 'pin', 'cs', 'npc', 'monster', 'talk', 'ach'],
  generic: ['npc', 'chest', 'item', 'pin', 'cs', 'area', 'talk'],
  word: ['area', 'npc', 'cs', 'talk']
}
/** 同一組任務物品繁中名的共同前綴 / 後綴(路線寫泛稱:Glyph = 三個「雕紋：…」、Platinum Bust = 三個「…的半身像」) */
function commonZh (/** @type {string} */ idPrefix, /** @type {'prefix'|'suffix'} */ side) {
  const names = rows('baseitemtypes').filter(r => typeof r.en.Id === 'string' && r.en.Id.startsWith(idPrefix) && hasCjk(r.zh.Name)).map(r => norm(r.zh.Name))
  if (names.length < 2) throw new Error(`baseitemtypes ${idPrefix} 少於兩個繁中名`)
  const rev = (/** @type {string} */ x) => [...x].reverse().join('')
  const list = side === 'prefix' ? names : names.map(rev)
  let out = list[0]
  for (const n of list) while (!n.startsWith(out)) out = out.slice(0, -1)
  out = side === 'prefix' ? out : rev(out)
  out = out.replace(/^[的：:\s]+|[的：:\s]+$/g, '')
  if (!hasCjk(out)) throw new Error(`baseitemtypes ${idPrefix} 沒有共同的繁中${side}`)
  return out
}
/**
 * 路線名稱的特例(逐條列依據):
 * - `en`:上游拼錯 → 改查正確英文;
 * - `zh` 來自 GGPK 同一組物品的共同字;
 * - `ui: true`:路線的口語描述,不是遊戲名詞 → 本專案的介面字串。
 * @type {Record<string, { en: string } | { zh: string, ui?: true }>}
 */
const ROUTE_ALIASES = {
  "The Bring King's Throne": { en: "The Brine King's Throne" }, // exile-leveling act-6 拼錯
  Glyph: { zh: commonZh('Metadata/Items/QuestItems/Glyphs/', 'prefix') },
  'Platinum Bust': { zh: commonZh('Metadata/Items/QuestItems/Busts/', 'suffix') },
  Boat: { zh: '船', ui: true },
  Everything: { zh: '所有怪物', ui: true },
  'Pillar Push': { zh: '烽塔的機關', ui: true }
}
/** @type {Map<string, string>} */
const unresolved = new Map()
/** @param {keyof typeof LOOKUP_ORDER} kind @param {string} en */
function lookupZh (kind, en) {
  const alias = ROUTE_ALIASES[en]
  if (alias && 'zh' in alias) return alias.zh
  const k = norm(alias?.en ?? en).toLowerCase()
  // 路線寫的是複數 / 單數(Gemling Legionnaires、Kitava's Torment)→ 兩種都試
  const bases = [k, k.replace(/s$/, ''), `${k}s`]
  const tries = bases.flatMap(b => [b, b.replace(/^the /, ''), `the ${b}`])
  for (const src of LOOKUP_ORDER[kind]) {
    const m = MAPS[/** @type {keyof typeof MAPS} */ (src)]
    for (const t of tries) {
      // 同一個英文名有好幾個繁中(頭目的劇情版 / 地圖版)→ 取出現最多次的;並列第一 = 判不準
      const c = m.get(t)
      if (!c) continue
      const ranked = [...c.entries()].sort((a, b) => b[1] - a[1])
      if (ranked.length === 1 || ranked[0][1] > ranked[1][1]) return ranked[0][0]
    }
  }
  unresolved.set(`${kind}|${en}`, en)
  return null
}

const worldAreas = new Map(rows('worldareas').map(r => [r.en.Id, { en: norm(r.en.Name), zh: hasCjk(r.zh.Name) ? norm(r.zh.Name) : null }]))
/** @param {string} id */
function areaName (id) {
  const a = worldAreas.get(id)
  if (!a) throw new Error(`worldareas 沒有區域 ${id}`)
  return a
}

const questRows = rows('quest')
const quests = new Map(questRows.map(r => [r.en.Id, { en: norm(r.en.Name), zh: hasCjk(r.zh.Name) ? norm(r.zh.Name) : null, act: r.en.Act }]))
const characters = rows('characters')
const baseItems = rows('baseitemtypes')

// 盜賊屬性獎勵:GGPK stat id → stats.ndjson 的 ref
const STAT_REFS = {
  'base_movement_velocity_+%': '#% increased Movement Speed',
  'base_resist_all_elements_%': '+#% to all Elemental Resistances',
  base_maximum_life: '+# to maximum Life',
  'base_chaos_damage_resistance_%': '+#% to Chaos Resistance'
}
/** @param {'en'|'cmn-Hant'} lang @param {string} ref */
function statLine (lang, ref) {
  const lines = fs.readFileSync(path.join(ROOT, `data/poe1/${lang}/stats.ndjson`), 'utf8').split('\n')
  for (const l of lines) {
    if (!l.includes(JSON.stringify(ref))) continue
    const o = JSON.parse(l)
    if (o.ref === ref) return String(o.matchers.find((/** @type {any} */ m) => !m.negate && !m.superseded)?.string ?? o.matchers[0].string)
  }
  throw new Error(`stats.ndjson(${lang})沒有 ${ref}`)
}
const statsTbl = rows('stats')

/** @type {Record<string, { skill: number, respec: number, stats: { en: string, zh: string }[] }>} */
const staticRewards = {}
for (const r of rows('queststaticrewards')) {
  const q = questRows[r.en.QuestKey]?.en.Id
  if (!q) continue
  const stats = r.en.StatsKeys.map((/** @type {number} */ k, /** @type {number} */ i) => {
    const id = statsTbl[k].en.Id
    const ref = STAT_REFS[/** @type {keyof typeof STAT_REFS} */ (id)]
    if (!ref) throw new Error(`queststaticrewards ${q} 有沒對照的屬性 ${id}(補 STAT_REFS)`)
    // ref 以 + 開頭的句子 # 含正負號(資料的 matcher 是「#% 混沌抗性」);基塔弗的懲罰是 -30
    const n = Number(r.en.StatValues[i])
    const v = ref.startsWith('+') ? (n >= 0 ? `+${n}` : String(n)) : String(Math.abs(n))
    return { en: statLine('en', ref).replace('#', v), zh: statLine('cmn-Hant', ref).replace('#', v) }
  })
  // col@16 = 天賦點數、col@88 = 洗點點數(對照:An End to Hunger 2 點、Fallen from Grace / Fastis Fortuna 只有洗點)
  staticRewards[q] = { skill: Number(r.en['col@16']) || 0, respec: Number(r.en['col@88']) || 0, stats }
}

/** 職業:基礎職業 7 個 + 昇華;Client.txt 升級行括號裡是目前職業(昇華後是昇華名) */
const CLASS_IDS = characters.map(c => String(c.en.Name))
/** @type {Record<string, string>} */
const classByName = {}
characters.forEach(c => { classByName[norm(c.en.Name)] = String(c.en.Name); if (hasCjk(c.zh.Name)) classByName[norm(c.zh.Name)] = String(c.en.Name) })
for (const a of rows('ascendancy')) {
  const base = characters[a.en.Character]?.en.Name
  if (!base) continue
  classByName[norm(a.en.Name)] = String(base)
  if (hasCjk(a.zh.Name)) classByName[norm(a.zh.Name)] = String(base)
}
const classes = Object.fromEntries(characters.map(c => [String(c.en.Name), { en: norm(c.en.Name), zh: hasCjk(c.zh.Name) ? norm(c.zh.Name) : null }]))

/** 任務獎勵(依獎勵選項):offer id → 依職業的物品 */
const offers = rows('questrewardoffers')
/** @type {Map<number, { quest: string, id: string }>} */
const offerByIx = new Map()
offers.forEach((o, i) => { const q = questRows[o.en.QuestKey]?.en.Id; if (q) offerByIx.set(i, { quest: q, id: String(o.en.Id) }) })
/** @type {Record<string, Record<string, Record<string, string[]>>>} quest → offer → class → 物品 key */
const questItems = {}
/** @type {Record<string, { en: string, zh: string | null, gem: boolean }>} */
const items = {}
for (const r of rows('questrewards')) {
  const off = offerByIx.get(r.en.RewardOffer)
  if (!off) continue
  const b = baseItems[r.en.Reward]
  if (!b) continue
  const key = String(b.en.Id).replace(/^Metadata\/Items\//, '')
  items[key] ??= { en: norm(b.en.Name), zh: hasCjk(b.zh.Name) ? norm(b.zh.Name) : null, gem: key.startsWith('Gems/') }
  const byClass = ((questItems[off.quest] ??= {})[off.id] ??= {})
  const chars = r.en.Characters.length ? r.en.Characters : characters.map((_, i) => i)
  for (const ci of chars) {
    const cls = CLASS_IDS[ci]
    if (!cls) continue
    const list = (byClass[cls] ??= [])
    if (!list.includes(key)) list.push(key)
  }
}

// ---------- 步驟句型(本專案介面字串;{0} {1} … = 依序的 token) ----------
// 鍵 = 路線行去掉 token 參數後的樣子;新句型沒在這裡 → 產生失敗(補這張表)。
/** @type {Record<string, { en: string, zh: string }>} */
const TEMPLATES = {
  '➞ {enter}': { en: '➞ {0}', zh: '➞ {0}' },
  '{waypoint}': { en: '{0}', zh: '{0}' },
  'Hand in {quest}': { en: 'Hand in {0}', zh: '交付任務 {0}' },
  'Get {crafting}': { en: 'Get {0}', zh: '取得{0}' },
  '{logout}': { en: '{0}', zh: '{0}' },
  '➞ {arena}, kill {kill}': { en: '➞ {0}, kill {1}', zh: '➞ {0},擊殺 {1}' },
  'Get {waypoint_get}': { en: 'Get {0}', zh: '取得{0}' },
  'Find and kill {kill}, take {quest_text}': { en: 'Find and kill {0}, take {1}', zh: '找到並擊殺 {0},拿取 {1}' },
  'Complete {trial}': { en: 'Complete {0}', zh: '完成{0}' },
  'Talk to {generic}': { en: 'Talk to {0}', zh: '與 {0} 交談' },
  'Find and take {quest_text}': { en: 'Find and take {0}', zh: '找到並拿取 {0}' },
  'Kill {kill}, take {quest_text}': { en: 'Kill {0}, take {1}', zh: '擊殺 {0},拿取 {1}' },
  '➞ {arena}, kill {kill}, take {quest_text}': { en: '➞ {0}, kill {1}, take {2}', zh: '➞ {0},擊殺 {1},拿取 {2}' },
  'Kill {kill}': { en: 'Kill {0}', zh: '擊殺 {0}' },
  'Find and kill {kill}': { en: 'Find and kill {0}', zh: '找到並擊殺 {0}' },
  '{portal}': { en: '{0}', zh: '{0}' },
  '➞ {arena}': { en: '➞ {0}', zh: '➞ {0}' },
  'Take {quest_text}, activate {quest_text}': { en: 'Take {0}, activate {1}', zh: '拿取 {0},啟動 {1}' },
  'Poison the {quest_text} ➞ {enter}': { en: 'Poison the {0} ➞ {1}', zh: '對 {0} 下毒 ➞ {1}' },
  'Hand in {quest}, take {quest_text}': { en: 'Hand in {0}, take {1}', zh: '交付任務 {0},拿取 {1}' },
  '{ascend}': { en: '{0}', zh: '{0}' },
  'Take {portal}': { en: 'Take {0}', zh: '進入{0}' },
  'Help {kill}, take {quest_text}': { en: 'Help {0}, take {1}', zh: '協助 {0},拿取 {1}' },
  '➞ {enter}, get {waypoint_get}': { en: '➞ {0}, get {1}', zh: '➞ {0},取得{1}' },
  '➞ {arena}, kill {kill} & {kill}': { en: '➞ {0}, kill {1} & {2}', zh: '➞ {0},擊殺 {1} 與 {2}' },
  '➞ {arena}, get {crafting}': { en: '➞ {0}, get {1}', zh: '➞ {0},取得{1}' },
  '➞ {arena}, activate {generic}': { en: '➞ {0}, activate {1}', zh: '➞ {0},啟動 {1}' },
  '➞ {arena}, Kill {kill}': { en: '➞ {0}, kill {1}', zh: '➞ {0},擊殺 {1}' },
  'Talk to {generic}, take {quest_text}': { en: 'Talk to {0}, take {1}', zh: '與 {0} 交談,拿取 {1}' },
  'Talk to {generic}, sail to {enter}': { en: 'Talk to {0}, sail to {1}', zh: '與 {0} 交談,航向 {1}' },
  'Talk to {generic}, kill {kill}': { en: 'Talk to {0}, kill {1}', zh: '與 {0} 交談,擊殺 {1}' },
  'Talk to {generic}, Set Sail from Oriath': { en: 'Talk to {0}, set sail from [[Oriath]]', zh: '與 {0} 交談,從 [[Oriath]] 出航' },
  'Talk to {generic}, Sail to Wraeclast': { en: 'Talk to {0}, sail to [[Wraeclast]]', zh: '與 {0} 交談,航向 [[Wraeclast]]' },
  'Talk to {generic} ➞ {enter}': { en: 'Talk to {0} ➞ {1}', zh: '與 {0} 交談 ➞ {1}' },
  'Talk to {generic} ➞ {arena}, kill {kill}': { en: 'Talk to {0} ➞ {1}, kill {2}', zh: '與 {0} 交談 ➞ {1},擊殺 {2}' },
  'Take {quest_text}': { en: 'Take {0}', zh: '拿取 {0}' },
  'Take the {generic} ➞ {enter}': { en: 'Take the {0} ➞ {1}', zh: '搭乘 {0} ➞ {1}' },
  'Select {generic}': { en: 'Select {0}', zh: '選擇 {0}' },
  'Place {portal} in the plaza': { en: 'Place {0} in the plaza', zh: '在廣場放{0}' },
  'Open {generic} ➞ {enter}': { en: 'Open {0} ➞ {1}', zh: '打開 {0} ➞ {1}' },
  'Light the {quest_text}, throw in {quest_text}': { en: 'Light the {0}, throw in {1}', zh: '點燃 {0},丟入 {1}' },
  'Kill {kill} & {kill}': { en: 'Kill {0} & {1}', zh: '擊殺 {0} 與 {1}' },
  'Help and talk to {generic}': { en: 'Help and talk to {0}', zh: '協助並與 {0} 交談' },
  'Free {quest_text}': { en: 'Free {0}', zh: '解救 {0}' },
  'Find {waypoint_get}': { en: 'Find {0}', zh: '找到{0}' },
  'Find {quest_text}, take {quest_text}': { en: 'Find {0}, take {1}', zh: '找到 {0},拿取 {1}' },
  'Find {generic} ➞ {enter}': { en: 'Find {0} ➞ {1}', zh: '找到 {0} ➞ {1}' },
  'Find {generic} to next floor': { en: 'Find {0} to next floor', zh: '找到 {0} 前往下一層' },
  'Find {generic}': { en: 'Find {0}', zh: '找到 {0}' },
  'Find {area}, place {portal}': { en: 'Find {0}, place {1}', zh: '找到 {0},放{1}' },
  'Find and take 7x{quest_text}': { en: 'Find and take 7× {0}', zh: '找到並拿取 7 個 {0}' },
  'Find and help {kill}, take {quest_text}': { en: 'Find and help {0}, take {1}', zh: '找到並協助 {0},拿取 {1}' },
  'Find and Kill {kill}, take {quest_text}': { en: 'Find and kill {0}, take {1}', zh: '找到並擊殺 {0},拿取 {1}' },
  'Find 4x{quest_text}': { en: 'Find 4× {0}', zh: '找到 4 個 {0}' },
  'Find 3x{quest_text}, search in the corners of the map': { en: 'Find 3× {0}, search in the corners of the map', zh: '找到 3 個 {0}(在地圖角落找)' },
  'Find 3x{quest_text}': { en: 'Find 3× {0}', zh: '找到 3 個 {0}' },
  'Find 2x{quest_text}': { en: 'Find 2× {0}', zh: '找到 2 個 {0}' },
  'Find 1x{quest_text}': { en: 'Find 1× {0}', zh: '找到 1 個 {0}' },
  'Complete {quest_text}': { en: 'Complete {0}', zh: '完成 {0}' },
  'Burn the {quest_text}': { en: 'Burn the {0}', zh: '燒掉 {0}' },
  'Break {quest_text}': { en: 'Break {0}', zh: '打破 {0}' },
  'Before {waypoint}, complete {trial}': { en: 'Before the {0}, complete {1}', zh: '在{0}之前完成{1}' },
  'Activate {quest_text}, use {quest_text}': { en: 'Activate {0}, use {1}', zh: '啟動 {0},使用 {1}' },
  'Activate {quest_text} with {quest_text}': { en: 'Activate {0} with {1}', zh: '用 {1} 啟動 {0}' }
}

/** 本專案介面字串(token 本身不是遊戲名詞的部分) */
const WORDS = {
  waypoint: { en: 'Waypoint', zh: '傳送點' },
  waypointTo: { en: 'Waypoint ➞ {0}', zh: '傳送點 ➞ {0}' },
  logout: { en: 'Logout (back to town)', zh: '登出(回到城鎮)' },
  portalSet: { en: 'Set a portal', zh: '放傳送門' },
  portalUse: { en: 'Use the portal', zh: '使用傳送門' },
  portal: { en: 'Portal', zh: '傳送門' },
  crafting: { en: 'crafting recipe', zh: '工藝配方' },
  trial: { en: 'the Trial of Ascendancy', zh: '昇華試煉' },
  ascend: { en: 'Ascend: {0} Labyrinth', zh: '昇華:{0}迷宮' },
  normal: { en: 'Normal', zh: '普通' },
  cruel: { en: 'Cruel', zh: '殘酷' },
  merciless: { en: 'Merciless', zh: '無情' }
}
const DIRS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖']

// ---------- 路線 ----------
/** @typedef {{ en: string, zh: string | null, k?: string }} Text */
/** @typedef {{ area: string, cond?: string[], t: string, p: Text[], q?: { id: string, offer?: string }, sub?: string[] }} Step */

/** @param {string} line */
function patternOf (line) {
  return line.replace(/\{([a-z_]+)(?:\|[^}]*)?\}/g, '{$1}')
}

const TOKEN_RE = /\{([a-z_]+)(?:\|([^}]*))?\}/g
/**
 * @param {string} kind @param {string[]} params
 * @param {{ current: string, lastTown: string, portal: string | null }} st
 * @param {Step | null} step
 * @returns {Text}
 */
function tokenText (kind, params, st, step) {
  const p0 = params[0]
  switch (kind) {
    case 'enter': case 'area': return areaName(p0)
    case 'waypoint':
      if (!p0) return WORDS.waypoint
      return { en: WORDS.waypointTo.en.replace('{0}', areaName(p0).en), zh: WORDS.waypointTo.zh.replace('{0}', areaName(p0).zh ?? areaName(p0).en) }
    case 'waypoint_get': return WORDS.waypoint
    case 'logout': return WORDS.logout
    case 'portal': return p0 === 'set' ? WORDS.portalSet : p0 === 'use' ? WORDS.portalUse : WORDS.portal
    case 'quest': {
      const q = quests.get(p0)
      if (!q) throw new Error(`quest 沒有 ${p0}`)
      if (step) step.q = params[1] ? { id: p0, offer: params[1] } : { id: p0 }
      return { en: q.en, zh: q.zh }
    }
    case 'crafting': return WORDS.crafting
    case 'trial': return WORDS.trial
    case 'ascend': {
      const lv = WORDS[/** @type {'normal'|'cruel'|'merciless'} */ (p0)] ?? { en: p0, zh: p0 }
      return { en: WORDS.ascend.en.replace('{0}', lv.en), zh: WORDS.ascend.zh.replace('{0}', lv.zh) }
    }
    case 'dir': return { en: DIRS[Math.round(Number(p0) / 45) % 8], zh: DIRS[Math.round(Number(p0) / 45) % 8] }
    case 'kill': case 'arena': case 'quest_text': case 'generic': {
      return { en: p0, zh: lookupZh(kind, p0) }
    }
    case 'copy': return { en: p0, zh: p0 }
    default: throw new Error(`不認得的 token ${kind}`)
  }
}

/** 一行裡的區域移動(照 exile-leveling 的 RouteState) */
function applyMoves (/** @type {string} */ line, /** @type {{ current: string, lastTown: string, portal: string | null }} */ st) {
  for (const m of line.matchAll(TOKEN_RE)) {
    const [, kind, raw] = m
    const p0 = (raw ?? '').split('|')[0]
    if (kind === 'enter' || (kind === 'waypoint' && p0)) {
      st.current = p0
      if (/_town$/.test(p0)) st.lastTown = p0
    } else if (kind === 'logout') {
      st.current = st.lastTown
    } else if (kind === 'portal' && p0 === 'set') {
      st.portal = st.current
    } else if (kind === 'portal' && p0 === 'use') {
      if (/_town$/.test(st.current) && st.portal) st.current = st.portal
      else { st.portal = st.current; st.current = st.lastTown }
    }
  }
}

/** token → 名稱種類(小卡分色:要殺的紅、要拿的綠、區域 / 傳送點 / 任務各自的顏色;其他沒有種類 = 一般字色) */
const PARAM_KIND = /** @type {Record<string, string>} */ ({
  kill: 'kill', arena: 'area', enter: 'area', area: 'area',
  waypoint: 'waypoint', waypoint_get: 'waypoint', quest_text: 'item', quest: 'quest', trial: 'trial'
})

/** [[英文]] → GGPK 名稱 */
function fillWords (/** @type {string} */ s, /** @type {'en'|'zh'} */ lang) {
  return s.replace(/\[\[([^\]]+)\]\]/g, (_, w) => lang === 'en' ? w : (lookupZh('word', w) ?? w))
}

/** @type {Record<string, { en: string, zh: string }>} */
const usedTemplates = {}
/** @type {{ act: number, steps: Step[] }[]} */
const acts = []
const st = { current: '1_1_1', lastTown: '1_1_town', portal: /** @type {string | null} */ (null) }
for (let n = 1; n <= 10; n++) {
  const src = fs.readFileSync(path.join(ROUTES, `act-${n}.txt`), 'utf8').split(/\r\n|\r|\n/)
  /** @type {Step[]} */
  const steps = []
  /** @type {string[]} */
  const conds = []
  let last = /** @type {Step | null} */ (null)
  for (const raw of src) {
    const line = raw.trim()
    if (!line || /^#section/.test(line)) continue
    let m
    if ((m = /^#ifdef\s+(\S+)/.exec(line))) { conds.push(m[1]); continue }
    if ((m = /^#ifndef\s+(\S+)/.exec(line))) { conds.push(`!${m[1]}`); continue }
    if (/^#endif/.test(line)) { conds.pop(); continue }
    if ((m = /^#sub\s*(.*)/.exec(line))) {
      if (!last) throw new Error(`act-${n}:#sub 前沒有步驟`)
      const hint = m[1].replace(/\s+#[^{}]*$/, '').replace(TOKEN_RE, (_, kind, p) => tokenText(kind, (p ?? '').split('|'), st, null).en).trim()
      ;(last.sub ??= []).push(hint)
      continue
    }
    if (line.startsWith('#')) throw new Error(`act-${n}:不認得的指令 ${line}`)
    const body = line.replace(/\s+#[^{}]*$/, '').trim() // 行尾 #註解(區域英文名)
    const key = patternOf(body)
    const tpl = TEMPLATES[key]
    if (!tpl) throw new Error(`act-${n}:沒有對應句型「${key}」(補 TEMPLATES)`)
    usedTemplates[key] = { en: fillWords(tpl.en, 'en'), zh: fillWords(tpl.zh, 'zh') }
    /** @type {Step} */
    const step = { area: st.current, t: key, p: [] }
    if (conds.length) step.cond = [...conds]
    for (const tm of body.matchAll(TOKEN_RE)) {
      const t = { ...tokenText(tm[1], (tm[2] ?? '').split('|'), st, step) }
      const k = PARAM_KIND[tm[1]]
      if (k) t.k = k
      step.p.push(t)
    }
    steps.push(step)
    last = step
    applyMoves(body, st)
  }
  acts.push({ act: n, steps })
}

// 只留路線用到的任務獎勵
/** @type {Record<string, any>} */
const questOut = {}
for (const a of acts) {
  for (const s of a.steps) {
    if (!s.q) continue
    const q = quests.get(s.q.id)
    const rec = questOut[s.q.id] ??= { en: q?.en, zh: q?.zh, act: q?.act }
    const sr = staticRewards[s.q.id]
    if (sr) { if (sr.skill) rec.skill = sr.skill; if (sr.respec) rec.respec = sr.respec; if (sr.stats.length) rec.stats = sr.stats }
    if (questItems[s.q.id]) rec.offers = questItems[s.q.id]
  }
}
/** @type {Record<string, any>} */
const itemOut = {}
for (const q of Object.values(questOut)) {
  for (const off of Object.values(q.offers ?? {})) for (const list of Object.values(off)) for (const k of /** @type {string[]} */ (list)) itemOut[k] = items[k]
}
const areaOut = Object.fromEntries([...new Set(acts.flatMap(a => a.steps.map(s => s.area)))].sort().map(id => [id, areaName(id)]))

const out = {
  schema: 1,
  source: { route: `HeartofPhos/exile-leveling@${COMMIT}`, ggpk: path.basename(GGPK) },
  conditions: ['LEAGUE_START', 'BANDIT_KILL', 'BANDIT_ALIRA', 'BANDIT_KRAITYN', 'BANDIT_OAK', 'LIBRARY'],
  templates: Object.fromEntries(Object.entries(usedTemplates).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)),
  classes,
  classByName: Object.fromEntries(Object.entries(classByName).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)),
  areas: areaOut,
  quests: Object.fromEntries(Object.entries(questOut).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)),
  items: Object.fromEntries(Object.entries(itemOut).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)),
  acts
}
fs.mkdirSync(path.dirname(OUT), { recursive: true })
fs.writeFileSync(OUT, JSON.stringify(out) + '\n')
const stepCount = acts.reduce((n, a) => n + a.steps.length, 0)
const noZh = [...unresolved.values()]
console.log(`[campaign] ${OUT}:${stepCount} 步、${Object.keys(questOut).length} 個任務、${Object.keys(itemOut).length} 個獎勵物品;找不到繁中 ${noZh.length} 個名稱(保留英文)`)
if (REPORT) {
  const md = ['# 章節助手:找不到唯一繁中的名稱', '', `來源 exile-leveling ${COMMIT}、GGPK ${path.basename(GGPK)}。這些名稱在繁中介面顯示英文。`, '',
    ...[...unresolved.keys()].sort().map(k => `- ${k.replace('|', ':')}`), '']
  fs.writeFileSync(REPORT, md.join('\n'))
}
