// @ts-check
// PoE2 賽季資料更新:依規則更新 data/poe2/{en,cmn-Hant}/stats.ndjson、items.ndjson 與繁中 app_i18n.json(規則見 lib.mjs 與 CLAUDE.md 規則 1)。
// 2026-11-18 起 data/poe2 由本專案維護(底 = ee2-patched fc7de73),不再從 ee2-patched 同步。
//
//   node scripts/poe2-season/update.mjs                       → 只印摘要(不寫任何檔)
//   node scripts/poe2-season/update.mjs --write               → 寫資料 + 重建索引 + 重寫 MANIFEST data/poe2
//   node scripts/poe2-season/update.mjs --from <pob-zh-engine 絕對路徑> [--write]
//     → 另跑與 PoE1 共用的通用規則(planGeneric):GGPK = <from>/tools/ggpk2_zh/db/ggpk2_zh.sqlite 最新兩個完整版本,
//       交易站 = data/poe2/trade/intl/stats.json(scripts/fetch-poe2-trade-data.mjs 先更新)。只有一個版本時通用規則不動。
//
// 跑到摘要全 0 為止。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { planCondForms, planZhForms, planStatText, planTradeText, toMatcherText, planNewStats, cmpKey, betterOf } from '../poe1-season/lib.mjs'
import { applyAppI18nFixes, applyGenericReplace, applyItemPlan, applyStatPlan, applyTradeIdPlan, dropStaleUniqueSpellings, planExtraZh, renameItemDropIds, planGeneric, planItemNames, planLeadingNumber, planNewItems, forgedBases, exchangeOnlyItems, siblingIcon, planTradeIds, planAllocates, applyAllocates, planPrefixedTexts, staleUniqueKeys, applyZhStatFixes, planNewTradeStats, applyNewTradeStats, planTrapGrants, ggpkForSharedRules, withNameRange, planUntranslated, planTwTexts, planTradeStatic, planParseOnly, applyAffinities, applyRandomKeystones, applyPassiveOptions, applyUniqueStatSkills, grantedSkills, grantedSkillsText, planGrantedSkillZh, EXTRA_ITEM_ZH, promoteTranslated, applyHomonyms, planRadiusForms, applyMissingNegate, applyInverted, applySignFixes, applyMonsterMods, planRuneOverrides, uniqueNamesText, applyAugments, applyMissingZhStats, applyCurrentMarks, applyFixedValues, planSlotForms, planRelicForms } from './lib.mjs'
import { setGameVersion } from '../season/lib.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const args = process.argv.slice(2)
const flag = (/** @type {string} */ n) => args.includes(n) ? args[args.indexOf(n) + 1] : undefined
const LANGS = /** @type {const} */ (['en', 'cmn-Hant'])
const file = (/** @type {string} */ lang) => path.join(ROOT, 'data/poe2', lang, 'stats.ndjson')
const text = Object.fromEntries(LANGS.map(lang => [lang, fs.readFileSync(file(lang), 'utf8')]))
const rows = (/** @type {string} */ t) => t.split(/\r?\n/).filter(l => l.trim()).map(l => JSON.parse(l))
// 繁中寫錯的詞綴逐條修正(ZH_STAT_FIXES;先修,後面的規則看修好的文字)
const zhFix = applyZhStatFixes(text['cmn-Hant'])
text['cmn-Hant'] = zhFix.text

const zhStats = rows(text['cmn-Hant'])
const leading = planLeadingNumber({ zhStats })
const extra = planExtraZh({ zhStats })
const adds = [...leading.adds, ...extra.adds]

// 通用規則(--from,與 PoE1 共用的設計):2026-12-06 補回 —— 合併 fac5bbf 時這段被丟掉,`generic` / `ggpk` 沒定義,--write 會 ReferenceError
let ggpk = null
/** @type {any} */ let itemsGgpk = null
let generic = { adds: [], replace: [], remove: [] }
/** @type {{ adds: any[], rejects: string[] }} */ let prefixed = { adds: [], rejects: [] }
/** @type {{ a: { adds: any[], rejects: any[] }, b: { adds: any[], rejects: any[] } }} */ let shared = { a: { adds: [], rejects: [] }, b: { adds: [], rejects: [] } }
if (flag('--from')) {
  const db = path.join(path.resolve(String(flag('--from'))), 'tools/ggpk2_zh/db/ggpk2_zh.sqlite')
  const tmp = path.join(os.tmpdir(), `poe2-season-${process.pid}.json`)
  execFileSync(flag('--python') ?? 'python', [path.join(ROOT, 'scripts/poe1-season/dump_ggpk.py'), db, tmp], { stdio: 'inherit' })
  ggpk = JSON.parse(fs.readFileSync(tmp, 'utf8'))
  fs.rmSync(tmp)
  const tradeStats = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/poe2/trade/intl/stats.json'), 'utf8')).result.flatMap((/** @type {any} */ g) => g.entries)
  if (ggpk.old.id !== ggpk.new.id) generic = planGeneric({ enStats: rows(text.en), zhStats, ggpkOld: ggpk.stats.old, ggpkNew: ggpk.stats.new, tradeStats })
  adds.push(...generic.adds)
  // PoE1 的規則 A(GGPK 同鍵改字)/ B(交易站另一句、GGPK 新版有)直接用在 PoE2(2026-12-11 1.0.0.1:planGeneric 拿含 {0} 的
  // GGPK 原文逐字比 matcher,帶數值的句子一句都比不到;PoE1 的版本先轉成 matcher 寫法再比)。新句與舊句 superseded 的寫法相同
  if (ggpk.old.id !== ggpk.new.id) {
    shared = {
      a: planStatText({ enStats: rows(text.en), zhStats, ggpkOld: ggpk.stats.old, ggpkNew: ggpk.stats.new }),
      b: planTradeText({ enStats: rows(text.en), zhStats, tradeStats, ggpkNew: ggpk.stats.new, ggpkOld: ggpk.stats.old })
    }
    adds.push(...shared.a.adds, ...shared.b.adds)
    prefixed = planPrefixedTexts({ enStats: rows(text.en), zhStats, tradeStats, ggpkNew: ggpk.stats.new, enItems: rows(fs.readFileSync(path.join(ROOT, 'data/poe2/en/items.ndjson'), 'utf8')), zhItems: rows(fs.readFileSync(path.join(ROOT, 'data/poe2/cmn-Hant/items.ndjson'), 'utf8')), skills: ggpk.skills ?? [], toMatcherText })
    adds.push(...prefixed.adds)
  }
  // 物品規則 P6 / P7(2026-12-11):dump_items.py 讀版本庫兩個版本的名字 + 新版抽取快取的種類 / 格子 / 標籤
  const tmpItems = path.join(os.tmpdir(), `poe2-season-items-${process.pid}.json`)
  execFileSync(flag('--python') ?? 'python', ['-X', 'utf8', path.join(ROOT, 'scripts/poe2-season/dump_items.py'), path.join(path.resolve(String(flag('--from'))), 'tools/ggpk2_zh'), tmpItems], { stdio: 'inherit' })
  itemsGgpk = JSON.parse(fs.readFileSync(tmpItems, 'utf8'))
  fs.rmSync(tmpItems)
}

// 規則 P3:交易站沒有的舊拼法傳奇列(交易站 items 快照 data/poe2/trade/intl/items.json)
const itemsFile = (/** @type {string} */ lang) => path.join(ROOT, 'data/poe2', lang, 'items.ndjson')
const tradeItems = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/poe2/trade/intl/items.json'), 'utf8')).result
const tradeUniques = new Set(tradeItems.flatMap((/** @type {any} */ g) => g.entries).filter((/** @type {any} */ e) => e.flags?.unique).map((/** @type {any} */ e) => `${e.name}|${e.type}`))
const stale = staleUniqueKeys(fs.readFileSync(itemsFile('cmn-Hant'), 'utf8'), tradeUniques)

// 規則 P6 / P7:物品名稱跟著 GGPK、交易站有而資料沒有的物品補列(要 --from)
const enItems = rows(fs.readFileSync(itemsFile('en'), 'utf8'))
const itemNames = itemsGgpk ? planItemNames({ items: enItems, zhItems: rows(fs.readFileSync(itemsFile('cmn-Hant'), 'utf8')), ggpk: itemsGgpk, tradeUniques }) : { edits: new Map(), merged: [], rejects: [] }
const renamedItems = enItems.map((r, i) => {
  const e = itemNames.edits.get(i)
  return e ? { ...r, refName: e.refName ?? r.refName, ...(e.base ? { unique: { ...r.unique, base: e.base } } : {}) } : r
})
// 規則 P15:大宗兌換代碼與通貨圖示跟著交易站 static 清單;清單有而資料沒有的物品併進 P7 補列
const tradeStatic = planTradeStatic({ items: renamedItems, tradeStatic: JSON.parse(fs.readFileSync(path.join(ROOT, 'data/poe2/trade/intl/static.json'), 'utf8')).result })
for (const [i, e] of tradeStatic.edits) itemNames.edits.set(i, { ...itemNames.edits.get(i), ...e })
// 物品繁中名的實機修正(EXTRA_ITEM_ZH,GGPK 還沒有譯名)
const zhItemRows = rows(fs.readFileSync(itemsFile('cmn-Hant'), 'utf8'))
enItems.forEach((r, i) => { const x = EXTRA_ITEM_ZH.find(x => x.refName === r.refName); if (x && zhItemRows[i].name !== x.zh) itemNames.edits.set(i, { ...itemNames.edits.get(i), zh: x.zh }) })
const listed = new Set(tradeItems.flatMap((/** @type {any} */ g) => g.entries).map((/** @type {any} */ e) => e.type))
const newItems = itemsGgpk ? planNewItems({ items: renamedItems, ggpk: itemsGgpk, tradeItems: [...tradeItems, { id: 'currency', entries: tradeStatic.missing.filter(t => !listed.has(t)).map(type => ({ type })) }, { id: 'armour', entries: forgedBases(itemsGgpk) }, { id: 'currency', entries: exchangeOnlyItems(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/poe2/exchange-ids.json'), 'utf8')).ids, renamedItems) }] }) : { rows: [], rejects: [] }
for (const row of newItems.rows) {
  const s = row.en.namespace !== 'UNIQUE' && row.en.craftable?.category !== 'Map' && tradeStatic.staticOf(row.en.refName)
  if (s) for (const r of [row.en, row.zh]) Object.assign(r, { tradeTag: s.tradeTag }, s.icon ? { icon: s.icon } : {})
  const icon = row.en.icon === '%NOT_FOUND%' && siblingIcon(row.en.refName, renamedItems)
  if (icon) for (const r of [row.en, row.zh]) r.icon = icon
}
const renameCount = [...itemNames.edits.values()].filter(e => e.refName).length
const nameEdits = [...itemNames.edits.values()].filter(e => e.refName || e.zh || e.base).length

// 規則 P4:交易站 id 跟著國際服快照(開季先跑 scripts/fetch-poe2-trade-data.mjs 更新快照)
const intlTradeStats = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/poe2/trade/intl/stats.json'), 'utf8')).result.flatMap((/** @type {any} */ g) => g.entries)
const ids = planTradeIds({ enStats: rows(text.en), tradeStats: intlTradeStats })
// 規則 P8:「Allocates X」新天賦的選項(要 --from:繁中名取 GGPK passiveskills)
// 有塗油配方的天賦不等交易站列出(要有人掛才會出現;2026-12-13 實測國際服收清單外的選項,沒人賣 = 0 筆)
const ALLOCATES_ID = 'enchant.stat_2954116742|'
const allocateOptions = [...intlTradeStats.filter((/** @type {any} */ e) => e.id.includes('.stat_2954116742|')),
  ...Object.keys(itemsGgpk?.anoints ?? {}).filter(id => itemsGgpk.passiveIds[id]?.en).map(id => ({ id: ALLOCATES_ID + id, text: `Allocates ${itemsGgpk.passiveIds[id].en.trim()}` }))]
const allocates = itemsGgpk ? planAllocates({ enStats: rows(text.en), tradeStats: allocateOptions, passives: itemsGgpk.passives ?? {}, zhStats: rows(text['cmn-Hant']), passiveIds: itemsGgpk.passiveIds, anoints: itemsGgpk.anoints }) : { adds: [], rejects: [] }
const renames = Object.fromEntries(LANGS.map(lang => [lang, applyAllocates(text[lang], lang, { ...itemsGgpk, tradeValues: new Set(allocateOptions.map(e => Number(e.id.split('|')[1]))) })]))
adds.push(...allocates.adds)
// 規則 P30:元素轉換符文嵌入後物品上印的另一句(要 --from)
const runeTexts = planRuneOverrides({ enStats: rows(text.en), zhStats: rows(text['cmn-Hant']), overrides: itemsGgpk?.runeOverrides })
adds.push(...runeTexts.adds)
console.log(`符文嵌入後的句子(規則 P30):新增 ${runeTexts.adds.length}、拒收 ${runeTexts.rejects.length}`, runeTexts.rejects.join(';'))
// 技能英文名 → 繁中(資料的寶石列優先,再補 GGPK activeskills 英文唯一對到一個繁中的;P10 的「Grants Skill」用)
function skillNames () {
  /** @type {Map<string, Set<string>>} */ const ggpkZh = new Map()
  for (const k of ggpk?.skills ?? []) if (k.en && k.zh) (ggpkZh.get(k.en) ?? ggpkZh.set(k.en, new Set()).get(k.en)).add(k.zh)
  const out = new Map([...ggpkZh].filter(([, z]) => z.size === 1).map(([en, z]) => [en, [...z][0]]))
  const zhItems = rows(fs.readFileSync(itemsFile('cmn-Hant'), 'utf8'))
  // 寶石列的繁中名還是英文(底材表沒譯名)→ 不蓋掉 activeskills 的譯名(影蔽防護,GitHub issue #164)
  enItems.forEach((r, i) => { if (r.namespace === 'GEM' && zhItems[i]?.refName === r.refName && (zhItems[i].name !== r.refName || !out.has(r.refName))) out.set(r.refName, zhItems[i].name) })
  return out
}
// 規則 P10:交易站有、資料完全沒有的詞綴 → 新增一列(要 --from:句子與繁中取 GGPK 新版)
const filled = new Set(Object.values(ids.fill).flatMap(t => Object.values(t).flat()))
const newStats = ggpk
  ? planNewTradeStats({ enStats: rows(text.en), zhStats: rows(text['cmn-Hant']), ggpkNew: ggpk.stats.new, tradeStats: intlTradeStats.filter((/** @type {any} */ e) => !filled.has(e.id)), names: skillNames(), planNewStats, toMatcherText, cmpKey, betterOf })
  : { rows: [], twins: {}, adds: [], drops: [], rejects: [] }
adds.push(...newStats.adds)
const trapGrants = ggpk ? planTrapGrants({ skills: ggpk.skills, have: new Set(rows(text.en).map((/** @type {any} */ r) => r.ref)) }) : []
newStats.rows.push(...trapGrants)
// 規則 P16:物品上會出現、交易站沒有 id 的詞綴(只解析)與熔爐標記
const texts = (/** @type {string} */ lang) => new Set([...rows(text[lang]), ...newStats.rows.map((/** @type {any} */ r) => ({ matchers: lang === 'en' ? r.en : r.zh }))].flatMap((/** @type {any} */ r) => r.matchers.map((/** @type {any} */ m) => m.string)))
const parseOnly = ggpk ? planParseOnly({ ggpkNew: ggpk.stats.new, haveEn: texts('en'), haveZh: texts('cmn-Hant'), tradeIds: new Set(intlTradeStats.map((/** @type {any} */ e) => e.id)), toMatcherText }) : { rows: [], rejects: [] }
newStats.rows.push(...parseOnly.rows)
console.log(`只解析的詞綴(規則 P16):新增 ${parseOnly.rows.length} 列、拒收 ${parseOnly.rejects.length}`, parseOnly.rejects.join(';'))
console.log(`大宗兌換代碼(規則 P15):移除 ${[...tradeStatic.edits.values()].filter(e => e.tradeTag === null).length}、補上 ${[...tradeStatic.edits.values()].filter(e => e.tradeTag).length}、補圖示 ${[...tradeStatic.edits.values()].filter(e => e.icon).length}`)
console.log(`陷阱固定賦予技能(規則 P11,只解析):新增 ${trapGrants.length} 列`)
for (const [ref, types] of Object.entries(newStats.twins)) for (const [type, list] of Object.entries(types)) ((ids.fill[ref] ??= {})[type] ??= []).push(...list)

// 前面各規則的結果(--write 寫這份)
const final = Object.fromEntries(LANGS.map(lang => [lang, applyNewTradeStats(applyTradeIdPlan(applyGenericReplace(applyStatPlan(renames[lang].text, lang, { adds }), lang, generic.replace), ids), lang, newStats)]))
// 規則 P12(2026-12-12,以市集真實掛單比對出來的):同一條詞綴依數值有好幾種寫法(「擊中會穿刺冰凍敵人」/「…3 次」、更多 / 更少、
// 100% 時另一句),資料只有交易站那一種 → 用 PoE1 規則 21 補齊(物品描述檔:PoE2 副檔名 .csd、地圖 = endgame_map_stat_descriptions)
// 規則 P13:英文現行句在 GGPK 對到的繁中句,繁中資料完全沒有(= 繁中客戶端未解析)→ 補上(PoE1 規則 20)
const zhForms = ggpk ? planZhForms({ enStats: rows(final.en), zhStats: rows(final['cmn-Hant']), ggpkNew: ggpkForSharedRules(ggpk.stats.new) }) : { adds: [], rejects: [] }
zhForms.adds = withNameRange(zhForms.adds, rows(final['cmn-Hant']))
final['cmn-Hant'] = applyStatPlan(final['cmn-Hant'], 'cmn-Hant', { adds: zhForms.adds })
const cond = ggpk ? planCondForms({ enStats: rows(final.en), zhStats: rows(final['cmn-Hant']), ggpkNew: ggpkForSharedRules(ggpk.stats.new, { skipTimeless: true }) }) : { adds: [], rejects: [] }
for (const lang of LANGS) final[lang] = applyStatPlan(final[lang], lang, { adds: cond.adds })
// 規則 P38:同一組 stat 依哪幾個有數值印不同句子(要 --from;元素之章)
const slotForms = ggpk ? planSlotForms({ enStats: rows(final.en), zhStats: rows(final['cmn-Hant']), ggpkNew: ggpk.stats.new, toMatcherText }) : { adds: [], rejects: [] }
for (const lang of LANGS) final[lang] = applyStatPlan(final[lang], lang, { adds: slotForms.adds })
console.log(`多數值詞綴的其他句子(規則 P38):en +${slotForms.adds.filter(a => a.lang === 'en').length} / 繁中 +${slotForms.adds.filter(a => a.lang !== 'en').length}、拒收 ${slotForms.rejects.length}`, slotForms.rejects.join(';'))
// 規則 P39:聖物描述檔裡同一條詞綴的其他寫法(要 --from;issue #223)
const relicForms = ggpk ? planRelicForms({ enStats: rows(final.en), zhStats: rows(final['cmn-Hant']), ggpkNew: ggpk.stats.new, tradeStats: intlTradeStats, toMatcherText }) : { adds: [], rejects: [] }
for (const lang of LANGS) final[lang] = applyStatPlan(final[lang], lang, { adds: relicForms.adds })
console.log(`聖物詞綴的其他寫法(規則 P39):en +${relicForms.adds.filter(a => a.lang === 'en').length} / 繁中 +${relicForms.adds.filter(a => a.lang !== 'en').length}、拒收 ${relicForms.rejects.length}`, relicForms.rejects.join(';'))
// 規則 P14:還沒翻譯的句子、改字後與別列同字的 id
const loose = ggpk ? planUntranslated({ enStats: rows(final.en), zhStats: rows(final['cmn-Hant']), ggpkNew: ggpkForSharedRules(ggpk.stats.new), tradeStats: intlTradeStats, toMatcherText }) : { zhAdds: [], fill: {} }
for (const lang of LANGS) final[lang] = applyTradeIdPlan(applyStatPlan(final[lang], lang, { adds: loose.zhAdds }), { fill: loose.fill })
// 規則 P18:台服交易站的繁中寫法(不用 GGPK)
const twTradeStats = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/poe2/trade/tw/stats.json'), 'utf8')).result.flatMap((/** @type {any} */ g) => g.entries)
const twTexts = planTwTexts({ zhStats: rows(final['cmn-Hant']), twStats: twTradeStats })
final['cmn-Hant'] = applyStatPlan(final['cmn-Hant'], 'cmn-Hant', { adds: twTexts.adds })
// 規則 P34:繁中整列沒有的詞綴(要 --from:以 GGPK 佐證)
const missingZh = applyMissingZhStats(final['cmn-Hant'], { enStats: rows(final.en), twStats: twTradeStats, ggpkZh: new Set((ggpk?.stats.new ?? []).filter((/** @type {any} */ r) => r.zh).map((/** @type {any} */ r) => toMatcherText(r.zh).trim())) })
final['cmn-Hant'] = missingZh.text
console.log(`繁中缺的詞綴列(規則 P34):+${missingZh.added}`)
// 規則 P19:「賦予 <等階> X 親和」選項;譯文排到暫放的英文前面
const affinities = Object.fromEntries(LANGS.map(lang => [lang, applyAffinities(final[lang], lang, { intl: intlTradeStats, tw: twTradeStats, ggpk: itemsGgpk?.affinities })]))
for (const lang of LANGS) final[lang] = affinities[lang].text
// 規則 P21:隨機基石珠寶的繁中基石名(GGPK passiveskills;要 --from)
// 沒有 --from 就沒有譯名,不跑(否則會把英文基石名塞進繁中資料)
const keystones = Object.fromEntries(LANGS.map(lang => [lang, itemsGgpk ? applyRandomKeystones(final[lang], lang, { intl: intlTradeStats, passives: itemsGgpk.passives }) : { text: final[lang], added: 0 }]))
for (const lang of LANGS) final[lang] = keystones[lang].text
console.log(`隨機基石珠寶(規則 P21):en +${keystones.en.added} / 繁中 +${keystones['cmn-Hant'].added}`)
// 規則 P28:選項名是天賦名的選項型詞綴,交易站有、資料沒有的選項(要 --from:繁中名取 GGPK passiveskills)
const passiveOpts = Object.fromEntries(LANGS.map(lang => [lang, itemsGgpk ? applyPassiveOptions(final[lang], lang, { intl: intlTradeStats, passives: itemsGgpk.passives }) : { text: final[lang], added: 0 }]))
for (const lang of LANGS) final[lang] = passiveOpts[lang].text
console.log(`天賦名選項(規則 P28):en +${passiveOpts.en.added} / 繁中 +${passiveOpts['cmn-Hant'].added}`)
// 規則 P29:獵首附魔「偷取<怪物詞綴>時…」的名稱(要 --from)
const monster = Object.fromEntries(LANGS.map(lang => [lang, applyMonsterMods(final[lang], lang, { monsterMods: itemsGgpk?.monsterMods })]))
for (const lang of LANGS) final[lang] = monster[lang].text
console.log(`怪物詞綴名(規則 P29):en +${monster.en.added} / 繁中 +${monster['cmn-Hant'].added}`)
// 規則 P22:「全部 X 技能等級」交易站還沒列出的新選項(GGPK skillgemsforuniquestat;要 --from)
// 底材表還沒譯名的寶石 → 用同名主動技能的譯名
const granted = itemsGgpk ? grantedSkills(itemsGgpk.activeSkills) : null
const grantedZh = new Map((granted ?? []).filter(s => s.zh.length === 1).map(s => [s.en, s.zh[0]]))
const uniqueStatSkills = (itemsGgpk?.uniqueStatSkills ?? []).map((/** @type {any} */ k) => ({ ...k, zh: k.zh || grantedZh.get(k.en) || null }))
const uss = Object.fromEntries(LANGS.map(lang => [lang, applyUniqueStatSkills(final[lang], lang, { skills: uniqueStatSkills })]))
for (const lang of LANGS) final[lang] = uss[lang].text
console.log(`全部 X 技能等級(規則 P22):en +${uss.en.added} / 繁中 +${uss['cmn-Hant'].added}`)
// 規則 P25:賦予技能的名稱表(granted-skills.json)與既有列的繁中名
const grantedAdds = granted ? planGrantedSkillZh({ zhStats: rows(final['cmn-Hant']), skills: granted }) : []
final['cmn-Hant'] = applyStatPlan(final['cmn-Hant'], 'cmn-Hant', { adds: grantedAdds })
const grantedFile = path.join(ROOT, 'data/poe2/granted-skills.json')
const grantedText = granted && grantedSkillsText(granted)
const grantedChanged = !!grantedText && (!fs.existsSync(grantedFile) || fs.readFileSync(grantedFile, 'utf8') !== grantedText)
console.log(`賦予技能名稱表(規則 P25):${granted?.length ?? 0} 個技能${grantedChanged ? '(有變)' : ''}、既有列繁中 +${grantedAdds.length}`)
// 規則 P23:「範圍內天賦也會賦予 X」跟著 X 本身那一列的其他寫法(GitHub issue #154)
const radius = planRadiusForms({ enStats: rows(final.en), zhStats: rows(final['cmn-Hant']) })
for (const lang of LANGS) final[lang] = applyStatPlan(final[lang], lang, { adds: radius })
console.log(`範圍內天賦組合句(規則 P23):en +${radius.filter(a => a.lang === 'en').length} / 繁中 +${radius.filter(a => a.lang === 'cmn-Hant').length}`)
// 規則 P24:「減少 / reduced」寫法漏了負號
const negates = Object.fromEntries(LANGS.map(lang => [lang, applyMissingNegate(final[lang])]))
for (const lang of LANGS) final[lang] = negates[lang].text
console.log(`減少寫法補負號(規則 P24):en ${negates.en.changed} / 繁中 ${negates['cmn-Hant'].changed}`)
// 規則 P27:負號補完後,交易站以正數記錄的「減少」句要標 inverted(issue #171)
const signs = Object.fromEntries(LANGS.map(lang => [lang, applySignFixes(final[lang])]))
for (const lang of LANGS) final[lang] = signs[lang].text
const inverted = applyInverted(final.en, final['cmn-Hant'], new Map(intlTradeStats.map((/** @type {any} */ e) => [e.id, e.text])))
for (const lang of LANGS) final[lang] = inverted[lang].text
console.log(`交易站正負號(規則 P27):en ${inverted.en.changed} / 繁中 ${inverted['cmn-Hant'].changed};逐條修正 en ${signs.en.changed} / 繁中 ${signs['cmn-Hant'].changed}`)
const promoted = promoteTranslated(final['cmn-Hant'])
final['cmn-Hant'] = promoted.text
// 規則 P35 / P36:新舊寫法標反的、固定數值漏標 value 的(P35 要 --from:以 GGPK 新版佐證;英文對國際服、繁中對台服交易站文字)
if (ggpk) {
  // 只認物品非進階畫面會印的描述檔(進階複製、技能說明、怪物…的句子不算佐證)
  const display = ggpk.stats.new.filter((/** @type {any} */ r) => /\|((endgame_)?map_|tablet_)?stat_descriptions\.csd\|/.test(r.key))
  const skillTexts = { en: (granted ?? []).map(s => `Grants Skill: Level # ${s.en}`), 'cmn-Hant': (granted ?? []).flatMap(s => s.zh.map(z => `賦予技能: 等級 # ${z}`)) }
  for (const lang of LANGS) {
    const r = applyCurrentMarks(final[lang], { ggpkTexts: [...display.map((/** @type {any} */ x) => (lang === 'en' ? x.en : x.zh) ?? ''), ...skillTexts[/** @type {'en' | 'cmn-Hant'} */ (lang)]], trade: lang === 'en' ? intlTradeStats : twTradeStats })
    final[lang] = r.text
    console.log(`新舊寫法標反(規則 P35)${lang}:對調 ${r.changed.length} 條${r.changed.length ? `:${r.changed.join(';')}` : ''}`)
  }
}
const fixedValues = applyFixedValues(final['cmn-Hant'], rows(final.en))
final['cmn-Hant'] = fixedValues.text
console.log(`固定數值漏標(規則 P36):繁中 ${fixedValues.changed.length} 條${fixedValues.changed.length ? `:${fixedValues.changed.join(';')}` : ''}`)
console.log(`親和選項(規則 P19):en +${affinities.en.added} / 繁中 +${affinities['cmn-Hant'].added};譯文排到英文前面 ${promoted.changed} 條`)
for (const a of twTexts.adds) console.log('台服交易站寫法(規則 P18) +', a.ref, '=>', a.matcher.string)
if (args.includes('--verbose')) { for (const a of loose.zhAdds) console.log('P14 +', a.ref, '=>', JSON.stringify(a.matcher)); console.log('P14 fill', JSON.stringify(loose.fill)); for (const a of zhForms.adds) console.log('P13 +', a.ref, '=>', JSON.stringify(a.matcher)); for (const a of cond.adds) console.log('P12 +', a.lang, a.ref, '=>', JSON.stringify(a.matcher)); for (const r of cond.rejects) console.log('P12 x', r.reason, r.lang, r.ref, '=>', r.to) }

// 規則 P5:繁中介面字串的譯文修正(GitHub issue #96)
const i18nFile = path.join(ROOT, 'data/poe2/cmn-Hant/app_i18n.json')
const i18n = applyAppI18nFixes(fs.readFileSync(i18nFile, 'utf8'))

const summary = [
  `數字移到前面(規則 P1):繁中 +${leading.adds.length} 個 matcher`,
  `另一種繁中寫法(規則 P2):繁中 +${extra.adds.length} 個 matcher`,
  `交易站沒有的舊拼法傳奇(規則 P3):兩語各刪 ${stale.size} 列${stale.size ? `(${[...stale].join('、')})` : ''}`,
  `交易站 id(規則 P4):失效替換 ${Object.keys(ids.replace).length} / 移除 ${ids.remove.length}(判不準 ${ids.rejects.length})、補 id ${Object.keys(ids.fill).length} 條`,
  `繁中詞綴寫錯修正(ZH_STAT_FIXES):${zhFix.changed} 處`,
  `繁中介面字串譯文(規則 P5):改 ${i18n.applied.length} 處(已是新譯文 ${i18n.already.length}、對不上 ${i18n.rejects.length})`,
  ...(ggpk
    ? [`GGPK ${ggpk.old.gameVersion}(v${ggpk.old.id})→ ${ggpk.new.gameVersion}(v${ggpk.new.id})${ggpk.old.id === ggpk.new.id ? ':只有一個版本,通用規則不動' : ''}`,
        `通用規則(與 PoE1 共用):改字 +${generic.adds.length} 個 matcher、英文換句 ${generic.replace.length}、GGPK 拿掉的句子 ${generic.remove.length}(只報告,不刪)`,
        `組合句(規則 P9:Bonded / Grants Skill):+${prefixed.adds.length} 個 matcher、判不準 ${prefixed.rejects.length}`,
        `PoE1 規則 A / B(GGPK 同鍵改字 / 交易站另一句):候選 ${shared.a.adds.length} / ${shared.b.adds.length}(已有的不重複加)、拒收 ${shared.a.rejects.length + shared.b.rejects.length}`]
    : []),
  ...(itemsGgpk
    ? [`物品名稱(規則 P6):改名 ${renameCount}、繁中名 / 底材 ${nameEdits - renameCount}、撞名不換 ${itemNames.merged.length}、判不準 ${itemNames.rejects.length}`,
        `交易站有、資料沒有的物品(規則 P7):補 ${newItems.rows.length} 列、拒收 ${newItems.rejects.length}`,
        `交易站有、資料沒有的詞綴(規則 P10):新增 ${newStats.rows.length} 列、同文雙 id 掛上 ${Object.values(newStats.twins).flatMap(t => Object.values(t).flat()).length} 個、刪掉被新列取代的固定值寫法 ${newStats.drops.length}、拒收 ${newStats.rejects.length}`,
        `繁中缺的寫法(規則 P13):繁中 +${zhForms.adds.length}、拒收 ${zhForms.rejects.length}`,
        `同一條詞綴的其他寫法(規則 P12):en +${cond.adds.filter(a => a.lang === 'en').length} / 繁中 +${cond.adds.filter(a => a.lang !== 'en').length}、拒收 ${cond.rejects.length}`,
        `還沒翻譯的句子(規則 P14):繁中 +${loose.zhAdds.length}、同字別列補 id ${Object.keys(loose.fill).length} 列`,
        `配置天賦選項(規則 P8):en +${allocates.adds.filter(a => a.lang === 'en').length} / 繁中 +${allocates.adds.filter(a => a.lang !== 'en').length} 個 matcher、判不準 ${allocates.rejects.length}`]
    : [])
]
console.log(summary.join('\n'))
if (ids.remove.length) console.log('失效 id 移除:', ids.remove.join(' '))
if (ids.rejects.length) console.log('失效 id 判不準(移除,候選不唯一):', JSON.stringify(ids.rejects, null, 1))
if (newStats.rows.length) console.log('新增詞綴:', newStats.rows.map((/** @type {any} */ r) => r.ref).join(';'))
if (Object.keys(newStats.twins).length) console.log('同文雙 id:', JSON.stringify(newStats.twins))
if (newStats.rejects.length) console.log('新增詞綴拒收:', newStats.rejects.join(';'))
if (prefixed.rejects.length) console.log('組合句判不準:', prefixed.rejects.join(';'))
if (shared.a.rejects.length + shared.b.rejects.length) console.log('規則 A / B 拒收:', JSON.stringify([...shared.a.rejects, ...shared.b.rejects]))
if (generic.replace.length) console.log('英文換句:', JSON.stringify(generic.replace))
if (itemNames.merged.length) console.log('改名撞名(沒換):', itemNames.merged.join(';'))
if (itemNames.rejects.length) console.log('物品名稱判不準:', itemNames.rejects.join(';'))
for (const lang of LANGS) console.log(`配置天賦改名(規則 P8)${lang}:${renames[lang].renamed.length} 個、補塗油配方 ${renames[lang].oils} 個`)
if (allocates.rejects.length) console.log('配置天賦判不準:', allocates.rejects.join(';'))
if (newItems.rejects.length) console.log('補物品拒收:', newItems.rejects.join(';'))
if (i18n.rejects.length) console.log('介面字串目前值既不是舊譯文也不是新譯文(不動,請人工看):', JSON.stringify(i18n.rejects))

const finalItems = Object.fromEntries(LANGS.map(lang => [lang, dropStaleUniqueSpellings(applyItemPlan(fs.readFileSync(itemsFile(lang), 'utf8'), lang, { edits: itemNames.edits, rows: newItems.rows }), tradeUniques, stale)]))
// 規則 P20:繁中同名的不同物品填分辨條件(要 --from;只動繁中檔)。複合技能寶石的種類在 GGPK 沒有名稱,當成技能寶石
if (itemsGgpk) {
  const classes = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/poe2/item-classes/item-classes.json'), 'utf8')).classes
  const classZh = { 'Meta Skill Gem': '技能寶石', ...Object.fromEntries(classes.map((/** @type {any} */ c) => [c.id, c.zh])) }
  const h = applyHomonyms(finalItems['cmn-Hant'], { bases: itemsGgpk.bases.new, info: itemsGgpk.info, supportTexts: itemsGgpk.supportTexts, classZh })
  finalItems['cmn-Hant'] = h.text
  console.log(`繁中同名物品(規則 P20):填分辨條件 ${h.changed} 列、分不出來 ${h.open.length}${h.open.length ? `:${h.open.join(';')}` : ''}`)
}

// 規則 P37:符文 / 靈魂核心 / 魔偶的效果整張由 GGPK 重建(要 --from)
if (itemsGgpk) {
  const r = applyAugments({ en: finalItems.en, 'cmn-Hant': finalItems['cmn-Hant'] }, { augments: itemsGgpk.augments, stats: { en: rows(final.en), 'cmn-Hant': rows(final['cmn-Hant']) } })
  Object.assign(finalItems, r.text)
  console.log(`符文效果(規則 P37):${r.changed} 列有變、對不到交易站詞綴 ${r.rejects.length} 條${r.rejects.length ? `:${r.rejects.join(';').replace(/\n/g, ' ')}` : ''}`)
}
// 規則 P31:交易站還沒列出的傳奇名稱表(要 --from)
const uniqueFile = path.join(ROOT, 'data/poe2/unique-names.json')
const uniqueText = itemsGgpk && uniqueNamesText(itemsGgpk.uniqueNames, new Set(rows(finalItems.en).filter((/** @type {any} */ r) => r.unique && r.refName).map((/** @type {any} */ r) => r.refName)))
const uniqueChanged = !!uniqueText && (!fs.existsSync(uniqueFile) || fs.readFileSync(uniqueFile, 'utf8') !== uniqueText)
console.log(`未列出的傳奇名稱表(規則 P31):${uniqueText ? JSON.parse(uniqueText).names.length : 0} 個${uniqueChanged ? '(有變)' : ''}`)

if (!args.includes('--write')) {
  console.log('(沒帶 --write,沒有寫任何資料檔)')
  process.exit(0)
}
if (generic.remove.length) console.log('GGPK 拿掉的句子(matcher 只加不刪,請人工看):', JSON.stringify(generic.remove, null, 1))
for (const lang of LANGS) fs.writeFileSync(file(lang), final[lang])
for (const lang of LANGS) fs.writeFileSync(itemsFile(lang), finalItems[lang])
if (grantedChanged && grantedText) fs.writeFileSync(grantedFile, grantedText)
if (uniqueChanged && uniqueText) fs.writeFileSync(uniqueFile, uniqueText)
// 相關物品(item-drop.json)的 id 跟著改名(規則 P6;id 用英文 refName,所以只看英文資料的同一列)
{
  const dropFile = path.join(ROOT, 'data/poe2/item-drop.json')
  const drop = renameItemDropIds(fs.readFileSync(dropFile, 'utf8'), enItems.map((r, i) => /** @type {[any, any]} */ ([r, renamedItems[i]])))
  if (drop.renamed.length) {
    fs.writeFileSync(dropFile, drop.text)
    console.log(`相關物品 id 跟著改名 ${drop.renamed.length}:`, drop.renamed.join(';'))
  }
}
if (i18n.applied.length) fs.writeFileSync(i18nFile, i18n.text)
const node = (/** @type {string[]} */ a) => execFileSync(process.execPath, a, { cwd: ROOT, stdio: 'inherit' })
node(['scripts/make-index-files.mjs', '--game', 'poe2'])
node(['scripts/verify-data-manifest.mjs', '--write', '--prefix', 'data/poe2',
  '--source', 'ExileAppraiser 自己維護(底 = ee2-patched fc7de73;scripts/poe2-season/update.mjs 依實機樣本更新)',
  '--path', 'data/poe2', '--fetched-at', new Date().toISOString()])
if (ggpk && ggpk.old.id !== ggpk.new.id) {
  const gv = path.join(ROOT, 'renderer/src/web/settings/game-versions.ts')
  fs.writeFileSync(gv, setGameVersion(fs.readFileSync(gv, 'utf8'), 'poe2', ggpk.new.gameVersion))
  console.log(`關於頁支援遊戲版本 poe2 = ${ggpk.new.gameVersion}`)
}
