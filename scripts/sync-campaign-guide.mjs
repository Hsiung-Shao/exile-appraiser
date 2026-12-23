// @ts-check
// 章節助手(2026-12-06,使用者核准設計):PoE1 劇情路線 → data/poe1/campaign/guide.json(+ MANIFEST `data/poe1/campaign`)。
//   node scripts/sync-campaign-guide.mjs --routes <exile-leveling common/data/routes 目錄> --commit <exile-leveling commit>
//        --ggpk <pob-zh-engine/tools/ggpk_zh/db/ggpk_rows_<版本>.sqlite> --el-json <exile-leveling common/data/json 目錄> [--out <檔>] [--report <檔>]
// 來源:
//   - 步驟順序:HeartofPhos/exile-leveling(MIT)`common/data/routes/act-N.txt`。只取 token(區域 id、任務 id、名稱),
//     步驟句型用下方 TEMPLATES(本專案自己的介面字串,中英各一);`#sub` 社群提示句型在 HINT_TEMPLATES。
//   - 寶石計畫:同一個 commit 的 `common/data/json/{gems,quests}.json`(寶石屬性 / 各任務完成後商人開賣的寶石與職業);
//     寶石與商人的繁中名一律取 GGPK。
//   - 名稱與獎勵:本機 GGPK row 資料庫(中英成對):worldareas / quest / queststaticrewards / questrewardoffers / questrewards /
//     characters / ascendancy / baseitemtypes / monstervarieties / npcs / chests / mappins / clientstrings。
//     遊戲名詞的繁中一律取 GGPK;找不到唯一繁中的保留英文並列在報告。
//   - 盜賊獎勵的屬性句取自本專案 data/poe1/{en,cmn-Hant}/stats.ndjson(同一個 ref)。
// 輸出不含時間戳:同一份來源重跑逐位元組相同。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { addNewGems } from './poe1-campaign/new-gems.mjs'
import { addAreaLevels, addTodoSignals, npcTextOf } from './poe1-campaign/todo-signals.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const flag = (/** @type {string} */ name) => {
  const i = args.indexOf(name)
  return i === -1 ? undefined : args[i + 1]
}
const USAGE = '用法:node scripts/sync-campaign-guide.mjs --routes <目錄> --commit <sha> --ggpk <sqlite> --el-json <目錄> [--out <檔>] [--report <檔>]'
const need = (/** @type {string} */ name) => {
  const v = flag(name)
  if (!v) { console.error(USAGE); process.exit(1) }
  return v
}
const ROUTES = need('--routes')
const COMMIT = need('--commit')
const GGPK = need('--ggpk')
const EL_JSON = need('--el-json')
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
  generic: ['npc', 'chest', 'item', 'pin', 'cs', 'area', 'talk', 'ach'],
  word: ['area', 'npc', 'cs', 'talk']
}
/** GGPK 某表某列(ident)某欄的繁中 */
function gameText (/** @type {string} */ tbl, /** @type {string} */ ident, /** @type {string} */ field) {
  const r = db.prepare('select zh_tw from row where tbl = ? and ident = ?').get(tbl, ident)
  const zh = r?.zh_tw ? JSON.parse(String(r.zh_tw))[field] : null
  if (!hasCjk(zh)) throw new Error(`GGPK ${tbl} ${ident} ${field} 沒有繁中`)
  return norm(zh)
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
  // 社群提示裡的名稱(GGPK 組字:Hidden Gem = chests TrialHiddenChest01、物品名;Corrupted Unique = clientstrings 已汙染 + 傳奇)
  "Hidden Gem: Facetor's Lens": { zh: `${gameText('chests', 'Metadata/Chests/Trial/TrialHiddenChest01', 'Name')}:${gameText('baseitemtypes', 'Metadata/Items/Currency/CurrencyAddGemExperience', 'Name')}` },
  'Hidden Gem: Quality': { zh: `${gameText('chests', 'Metadata/Chests/Trial/TrialHiddenChest01', 'Name')}:${gameText('clientstrings', 'Quality', 'Text')}` },
  'Hidden Gem: Transfigured': { zh: `${gameText('chests', 'Metadata/Chests/Trial/TrialHiddenChest01', 'Name')}:${gameText('clientstrings', 'ItemPopupAlternateGemItem', 'Text')}` },
  'Corrupted Unique': { zh: `${gameText('clientstrings', 'ItemPopupCorrupted', 'Text')}${gameText('clientstrings', 'ItemDisplayStringUnique', 'Text')}` },
  '/passives': { zh: '/passives', ui: true }, // 聊天指令,原樣輸入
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
/** @typedef {{ area: string, cond?: string[], t: string, p: Text[], q?: { id: string, offer?: string }, sub?: (Text & { dir?: true })[] }} Step */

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

/**
 * 社群提示(exile-leveling `#sub`)的句型:英文樣式(token 換成 {種類})→ 繁中(本專案介面字串;{0}… = 提示裡第 N 個 token,
 * 名稱照樣取 GGPK)。新路線多出沒列的句型 → 產生失敗,補這裡。
 */
const HINT_TEMPLATES = /** @type {Record<string, string>} */ ({
  "Go {dir}": "往 {0} 走",
  "Follow the road": "沿著道路走",
  "Look for 2 pillars near {waypoint}, follow the trail": "在 {0} 附近找 2 根柱子,沿著小徑走",
  "Follow the trail in the direction of the torch": "往火把的方向沿著小徑走",
  "Search opposite direction of the encampment entrance": "往營地入口的反方向找",
  "Go {dir} look for the torch touching the road": "往 {0} 走,找貼著道路的火把",
  "Follow the road {dir}": "沿著道路往 {0} 走",
  "{dir} or {dir}": "{0} 或 {1}",
  "Search {dir} side": "找 {0} 那一側",
  "Loop around clockwise": "順時針繞一圈",
  "Go {dir} counter-clockwise spiral": "往 {0} 走,逆時針繞圈",
  "Go in same direction as {waypoint}": "跟 {0} 同一個方向走",
  "Go down the ledge next to the road": "從道路旁的邊坡走下去",
  "Follow the water": "沿著水邊走",
  "Follow the dead guards by doorways": "沿著門口倒地的守衛走",
  "{dir} corner of area, normally by a house": "在區域 {0} 的角落,通常在房子旁邊",
  "Vendor {generic} + {generic} + Normal {generic}": "賣給商人:{0} + {1} + 普通的{2}",
  "Vendor {generic} + {generic} + Movement Speed {generic}": "賣給商人:{0} + {1} + 有移動速度的{2}",
  "Usually {dir}": "通常在 {0}",
  "Usually form a triangle, but will rarely form a line": "通常排成三角形,少數情況排成一直線",
  "Typically bridges spawn in the opposite diagonal corners": "橋通常出現在對角的兩個角落",
  "Type {generic} in chat to confirm that you have all 24 passives from quests": "在聊天輸入 {0} 確認任務的 24 點天賦都拿到了",
  "Type {generic} in chat to confirm that you have all 23 passives from quests": "在聊天輸入 {0} 確認任務的 23 點天賦都拿到了",
  "Try go {dir}, if it's blocked go {dir}": "先往 {0} 走,被擋住就往 {1}",
  "Stairs spawn in one of the corners": "樓梯在其中一個角落",
  "Search {dir}": "往 {0} 找",
  "Search the side of road opposite {waypoint}": "找道路上 {0} 對面那一側",
  "Search opposite the entrance": "往入口的對面找",
  "S shape or L shape leads to exit": "S 形或 L 形的路通往出口",
  "Remaining floors will have the exit diagonally across from the entrance": "之後各層的出口都在入口的對角",
  "Recommended Level: 8": "建議等級:8",
  "Recommended Level: 4": "建議等級:4",
  "Recommended Level: 20-22": "建議等級:20-22",
  "Recommended Level: 16": "建議等級:16",
  "Recommended Level: 14-15": "建議等級:14-15",
  "Recommended Level: 12": "建議等級:12",
  "Put currency needed to buy skill gems in inventory": "把買技能寶石要用的通貨放進背包",
  "Loop around counter-clockwise": "逆時針繞一圈",
  "Loop around clockwise to go {dir}": "順時針繞一圈往 {0} 走",
  "Look for the torch touching the road": "找貼著道路的火把",
  "Look for the long hallway": "找長走廊",
  "Look for the large empty room": "找空曠的大房間",
  "Look for the hidden switch halfway to {generic} in the corner opposite the entrance to access {generic}": "在往 {0} 的半路、入口對面的角落找隱藏開關,打開 {1}",
  "Look for map icon, access with nearby switch": "找小地圖上的圖示,用附近的開關打開",
  "Look for barricades": "找路障",
  "Look for a sewer grate leading to {arena}, it is attached to the cart tracks": "找通往 {0} 的下水道柵欄,就在礦車軌道旁",
  "Look for a candle in a narrow corridor": "在狹窄的走廊找蠟燭",
  "Look for a book icon": "找書本圖示",
  "Look around nearby": "在附近找找",
  "Little streams connect the 3 Rhoa nests": "3 個恐喙鳥巢之間有小溪相連",
  "Interact with the switch just before the zig-zagging walls, go to the opposite side to access {generic}": "啟動之字形牆前面的開關,到對面打開 {0}",
  "In the room with a central pit, look {dir} or {dir} for a side area containing a {generic}": "在中央有坑的房間,往 {0} 或 {1} 找有 {2} 的側間",
  "If you find a ledge, turn around and go {dir}": "看到邊坡就回頭往 {0} 走",
  "High chance for {generic}": "很可能有 {0}",
  "Go {dir} until you find the hanged Karui": "往 {0} 走,直到看見被吊起的卡魯人",
  "Go {dir} until you find the cliff": "往 {0} 走,直到看見懸崖",
  "Go {dir} look for petrified soldiers": "往 {0} 走,找石化的士兵",
  "Go {dir} from {quest_text}": "從 {1} 往 {0} 走",
  "Go {dir} follow the exits keeping {dir}": "往 {0} 走,出口一路保持在 {1}",
  "Go {dir} follow cart tracks": "往 {0} 走,沿著礦車軌道",
  "Go {dir} find the plaza": "往 {0} 走,找廣場",
  "Go {dir} as much as possible": "盡量往 {0} 走",
  "Go right of the bridge": "走橋的右邊",
  "Follow {dir} wall": "沿著 {0} 的牆走",
  "Follow the shore": "沿著海岸走",
  "Follow the road, look for the broken {waypoint}": "沿著道路走,找壞掉的{0}",
  "Follow the road until {waypoint}": "沿著道路走到 {0}",
  "Follow the road until it ends": "沿著道路走到盡頭",
  "Follow stairs that are going up": "沿著往上的樓梯走",
  "Follow edges of the zone and cross bridges in the corners": "沿著區域邊緣走,在角落過橋",
  "Follow Stairs": "沿著樓梯走",
  "Follow Bridges": "沿著橋走",
  "First floor exit will be in one of the 3 corners": "第一層的出口在其中 3 個角落之一",
  "Find the switch hidden behind {generic} to access {generic}": "在 {0} 後面找隱藏開關,打開 {1}",
  "Find and kill the pack of monster on the island {dir} for a {generic}": "擊殺 {0} 島上的那群怪物,拿 {1}",
  "Farm Level: 58-62": "練等建議:58-62",
  "Farm Level: 40-42": "練等建議:40-42",
  "Black splashes of paint on ground points to the right direction to go": "地上黑色的油漆痕跡會指出該走的方向",
  "At the fork in the road with wagons, go the route with 1 wagon, not 2": "岔路上有馬車:選只有 1 台馬車的路(不是 2 台)",
})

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
/** @type {Set<string>} */
const usedHints = new Set()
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
      const body = m[1].replace(/\s+#[^{}]*$/, '').trim()
      const key = patternOf(body)
      const zhTpl = HINT_TEMPLATES[key]
      if (zhTpl == null) throw new Error(`act-${n}:社群提示沒有對應句型「${key}」(補 HINT_TEMPLATES)`)
      const params = [...body.matchAll(TOKEN_RE)].map(tm => tokenText(tm[1], (tm[2] ?? '').split('|'), st, null))
      usedHints.add(key)
      const en = body.replace(TOKEN_RE, (_, kind, p) => tokenText(kind, (p ?? '').split('|'), st, null).en)
      const zh = zhTpl.replace(/\{(\d+)\}/g, (_, i) => { const x = params[Number(i)]; if (!x) throw new Error(`act-${n}:提示句型 ${key} 沒有第 ${i} 個 token`); return x.zh ?? x.en })
      // 帶方向({dir})的提示依地圖佈局可能不同(使用者 2026-12-06):標 dir,小卡加「≈」、可整個隱藏
      ;(last.sub ??= []).push(/\{dir\|/.test(body) ? { en, zh, dir: true } : { en, zh })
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
// ---------- 寶石計畫(exile-leveling gems / quests json;名稱取 GGPK) ----------
const elGems = JSON.parse(fs.readFileSync(path.join(EL_JSON, 'gems.json'), 'utf8'))
const elQuests = JSON.parse(fs.readFileSync(path.join(EL_JSON, 'quests.json'), 'utf8'))
const baseById = new Map(rows('baseitemtypes').map(r => [String(r.en.Id), r]))
const ATTR = /** @type {Record<string, string>} */ ({ strength: 'str', dexterity: 'dex', intelligence: 'int' })
const GEM_SKIP = /Royale$|\/SkillGemPlaytest|\/SkillGemCaptureMonster$/
/** @type {Record<string, { en: string, zh: string | null, attr?: string, support?: true, lv: number, alt?: string }>} */
const gemOut = {}
for (const [id, gm] of Object.entries(elGems)) {
  const b = baseById.get(id)
  if (!b) continue // GGPK 沒有這個底材(上游資料舊)
  // 只收技能 / 輔助寶石(上游也列了移植物、傭兵命令);GGPK 標 [UNUSED] 的停用寶石不收
  if (!id.startsWith('Metadata/Items/Gems/') || /^\[/.test(String(b.en.Name)) || /^\.+$/.test(String(b.en.Name))) continue
  // 2026-12-06 使用者回報選單裡不該有的:大逃殺(…Royale,與一般寶石同名)、測試用(Playtest*)、「去吧!捕獸網」(Capture Monster)
  if (GEM_SKIP.test(id)) continue
  const g = /** @type {any} */ (gm)
  const rec = /** @type {{ en: string, zh: string | null, attr?: string, support?: true, lv: number }} */ ({ en: norm(b.en.Name), zh: hasCjk(b.zh.Name) ? norm(b.zh.Name) : null, lv: Number(g.required_level) || 1 })
  if (ATTR[g.primary_attribute]) rec.attr = ATTR[g.primary_attribute]
  if (g.is_support) rec.support = true
  gemOut[id.replace(/^Metadata\/Items\//, '')] = rec
}
// 變異寶石(2026-12-06 使用者要求:帝王迷宮的神聖之泉可以把寶石變異):GGPK skillgems.GemVariants → gemeffects,
// 第一個是原本的效果,其後有名稱(不是 [DNT] 開頭)的才是遊戲裡拿得到的變異版。key = `Gems/Alt/<gemeffects Id>`,
// `alt` = 原本寶石的 key(要先有原本那顆才能變異);需求等級 / 顏色照原本寶石(GGPK 沒有另外的值)。
const gemEffects = rows('gemeffects')
const baseRows = rows('baseitemtypes')
let altCount = 0
for (const sg of rows('skillgems')) {
  const baseId = baseRows[sg.en.BaseItemTypesKey]?.en.Id
  const baseKey = typeof baseId === 'string' ? baseId.replace(/^Metadata\/Items\//, '') : null
  const base = baseKey ? gemOut[baseKey] : null
  if (!base || base.support) continue
  for (const ix of /** @type {number[]} */ (sg.en.GemVariants ?? []).slice(1)) {
    const e = gemEffects[ix]
    const en = typeof e?.en.Name === 'string' ? norm(e.en.Name) : ''
    if (!en || en.startsWith('[') || !/Alt[XYZ]\d*$/.test(String(e.en.Id))) continue
    if (en === base.en) continue // 瓦爾寶石的變異效果與原本同名,不是另一顆寶石
    const rec = /** @type {{ en: string, zh: string | null, attr?: string, lv: number, alt: string }} */ ({ en, zh: hasCjk(e.zh.Name) ? norm(e.zh.Name) : null, lv: base.lv, alt: baseKey })
    if (base.attr) rec.attr = base.attr
    gemOut[`Gems/Alt/${e.en.Id}`] = rec
    altCount++
  }
}
console.log(`變異寶石 ${altCount} 顆`)
const gemLabels = {
  transfigured: { en: 'Transfigured', zh: gameText('clientstrings', 'ItemPopupAlternateGemItem', 'Text') },
  divineFont: { en: 'Divine Font', zh: gameText('clientstrings', 'LabyrinthCraftingWindowTitle', 'Text') }
}

/** @type {Record<string, { en: string, zh: string | null }>} */
const npcOut = {}
function npcName (/** @type {string} */ en) {
  if (npcOut[en]) return
  npcOut[en] = { en, zh: lookupZh('generic', en) } // 「Petarus and Vanja」GGPK npcs 本身就是一列
}
for (const [qid, rec] of Object.entries(questOut)) {
  const src = elQuests[qid]
  if (!src) continue
  /** @type {Record<string, Record<string, { npc: string, cls?: string[] }>>} */
  const vend = {}
  for (const [offer, o] of Object.entries(/** @type {Record<string, any>} */ (src.reward_offers))) {
    for (const [id, v] of Object.entries(/** @type {Record<string, any>} */ (o.vendor ?? {}))) {
      const key = id.replace(/^Metadata\/Items\//, '')
      if (!gemOut[key]) continue
      npcName(v.npc)
      ;(vend[offer] ??= {})[key] = v.classes.length ? { npc: v.npc, cls: v.classes } : { npc: v.npc }
    }
  }
  if (Object.keys(vend).length) rec.vendor = vend
}
const sortObj = (/** @type {Record<string, any>} */ o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))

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
  gems: sortObj(gemOut),
  gemLabels,
  npcs: sortObj(npcOut),
  acts
}
addNewGems(out)
addTodoSignals(out, npcTextOf(db))
addAreaLevels(out, db)
fs.mkdirSync(path.dirname(OUT), { recursive: true })
fs.writeFileSync(OUT, JSON.stringify(out) + '\n')
const stepCount = acts.reduce((n, a) => n + a.steps.length, 0)
const noZh = [...unresolved.values()]
const unusedHints = Object.keys(HINT_TEMPLATES).filter(k => !usedHints.has(k))
if (unusedHints.length) console.warn(`[campaign] 沒用到的社群提示句型 ${unusedHints.length} 個(路線改了?):` + unusedHints.map(k => `
  ${k}`).join(''))
console.log(`[campaign] ${OUT}:${stepCount} 步、${Object.keys(questOut).length} 個任務、${Object.keys(itemOut).length} 個獎勵物品;找不到繁中 ${noZh.length} 個名稱(保留英文)`)
if (REPORT) {
  const md = ['# 章節助手:找不到唯一繁中的名稱', '', `來源 exile-leveling ${COMMIT}、GGPK ${path.basename(GGPK)}。這些名稱在繁中介面顯示英文。`, '',
    ...[...unresolved.keys()].sort().map(k => `- ${k.replace('|', ':')}`), '']
  fs.writeFileSync(REPORT, md.join('\n'))
}
