// @ts-check
// PoE1 賽季資料更新:依 GGPK 新舊兩版 + 國際服交易站現況,更新 data/poe1/{en,cmn-Hant}/{stats,items}.ndjson。
// 2026-11-14 起 PoE1 資料由本專案自己維護(不再從 apt-patched 同步)。規則見 lib.mjs 與 docs/dev/season-poe1.md。
//
//   node scripts/poe1-season/update.mjs --from <pob-zh-engine 絕對路徑>            → 只印摘要(不寫任何檔)
//   node scripts/poe1-season/update.mjs --from <...> --report docs/poe1-season/3.30-report.md
//   node scripts/poe1-season/update.mjs --from <...> --write                        → 寫資料 + 重建索引 + 重寫 MANIFEST data/poe1
//     [--trade-dir <dir>]  改讀已存檔的 stats.json / static.json / items.json(離線重跑;省略 = 連線抓國際服)
//     [--save-trade <dir>] 連線抓到的三個回應原樣存到 <dir>(之後給 --trade-dir 用)
//     [--old N --new N]    指定 GGPK 快照(省略 = 最新兩個完整快照)   [--python python]
//
// 輸入的 GGPK 資料庫是維護者本機檔(<from>/tools/ggpk_zh/db/ggpk_zh.sqlite,不在任何版控)。只讀、不送任何使用者資料。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { BETTER_OVERRIDES, eachStat, applyItemPlan, applyStatPlan, planDeadIds, planGems, planItems, planMercenaryBuilds, planMercenarySkills, planSplitStats, planExtraZh, planNamedSlots, planTimelessJewels, planFixedCase, planFlagMerge, planIndexableSkills, planDropNoIdStats, planZhForms, planCondForms, planEffectStats, planFillIds, planGrantsSkill, planMinionDoubled, planRandomSkillGem, planCitadel, planUniqueZhNames, planBaseZhNames, planNewStats, planStatText, planSupportGemNames, planGrownPassives, planPassiveRenames, planForbiddenNotables, planMergeDuplicates, planSharedZh, planPresenceForms, planRoomNames, planTypeIds, planTradeBases, planTradeTags, planTradeText, planOtherTradeTexts, planUniques } from './lib.mjs'
import { CATALOG_FILE, writeTradeCatalog } from './dump-trade-catalog.mjs'
import { setGameVersion } from '../season/lib.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '../..')
const TRADE_STATS_FILE = path.join(ROOT, 'poe1/test/docs/trade-stats.json')
const args = process.argv.slice(2)
const flag = (/** @type {string} */ name) => {
  const i = args.indexOf(name)
  return i === -1 ? undefined : args[i + 1]
}
const FROM = path.resolve(ROOT, flag('--from') ?? '../Pob2/pob-zh-engine')
const DB = path.join(FROM, 'tools/ggpk_zh/db/ggpk_zh.sqlite')
const LANGS = /** @type {const} */ (['en', 'cmn-Hant'])
const TRADE = 'https://www.pathofexile.com/api/trade/data/'
// 交易站沒有瀏覽器 UA 會回 403(不是要登入)
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'

if (!fs.existsSync(DB)) {
  console.error(`找不到 GGPK 資料庫:${DB}\n用 --from 指定 pob-zh-engine 的路徑(在 worktree 裡要給絕對路徑)`)
  process.exit(2)
}

// ---- 輸入 ----
const tmp = path.join(os.tmpdir(), `poe1-season-${process.pid}.json`)
execFileSync(flag('--python') ?? 'python', [path.join(HERE, 'dump_ggpk.py'), DB, tmp,
  ...(flag('--old') ? ['--old', String(flag('--old'))] : []), ...(flag('--new') ? ['--new', String(flag('--new'))] : [])], { stdio: 'inherit' })
const ggpk = JSON.parse(fs.readFileSync(tmp, 'utf8'))
fs.rmSync(tmp)

/** 交易站回應原文(`--write` 時寫成測試用的快照) */
const tradeBody = /** @type {Record<string, any>} */ ({})
async function trade (/** @type {string} */ name, optional = false) {
  const dir = flag('--trade-dir')
  if (dir) {
    const f = path.join(dir, `${name}.json`)
    if (optional && !fs.existsSync(f)) return null
    tradeBody[name] = JSON.parse(fs.readFileSync(f, 'utf8'))
    return tradeBody[name].result
  }
  const res = await fetch(TRADE + name, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`交易站 ${name} 回 ${res.status}`)
  const body = await res.json()
  if (flag('--save-trade')) {
    fs.mkdirSync(String(flag('--save-trade')), { recursive: true })
    fs.writeFileSync(path.join(String(flag('--save-trade')), `${name}.json`), JSON.stringify(body))
  }
  tradeBody[name] = body
  return body.result
}
const tradeStats = (await trade('stats')).flatMap(g => g.entries)
const tradeStatic = (await trade('static')).flatMap(g => g.entries)
const tradeItems = (await trade('items')).flatMap(g => g.entries.map(e => ({ ...e, group: g.id })))
await trade('filters', true) // 只給 trade-catalog.json 用;舊的 --trade-dir 存檔沒有就跳過
const fetchedAt = flag('--trade-dir') ? fs.statSync(path.join(String(flag('--trade-dir')), 'stats.json')).mtime.toISOString() : new Date().toISOString()

const file = (lang, name) => path.join(ROOT, 'data/poe1', lang, `${name}.ndjson`)
const text = Object.fromEntries(LANGS.flatMap(lang => ['stats', 'items'].map(name => [`${lang}/${name}`, fs.readFileSync(file(lang, name), 'utf8')])))
const rows = (/** @type {string} */ t) => t.split(/\r?\n/).filter(l => l.trim()).map(l => JSON.parse(l))

// ---- 計畫:改字(A)→ 套進記憶體 → 改字補漏(B)→ 失效 id → 新詞綴 → 物品 ----
const ruleA = planStatText({ enStats: rows(text['en/stats']), zhStats: rows(text['cmn-Hant/stats']), ggpkOld: ggpk.stats.old, ggpkNew: ggpk.stats.new })
const afterA = Object.fromEntries(LANGS.map(lang => [lang, rows(applyStatPlan(text[`${lang}/stats`], lang, { adds: ruleA.adds }))]))
const ruleB = planTradeText({ enStats: afterA.en, zhStats: afterA['cmn-Hant'], tradeStats, ggpkNew: ggpk.stats.new, ggpkOld: ggpk.stats.old })
const gemNames = planSupportGemNames({ enStats: afterA.en, zhStats: afterA['cmn-Hant'], ggpkNew: ggpk.stats.new, ggpkOld: ggpk.stats.old, baseNew: ggpk.base.new })
const minions = planMinionDoubled({ enStats: afterA.en, zhStats: afterA['cmn-Hant'], ggpkNew: ggpk.stats.new })
const skillGems = planRandomSkillGem({ enStats: afterA.en, zhStats: afterA['cmn-Hant'] })
const grants = planGrantsSkill({ enStats: afterA.en, zhStats: afterA['cmn-Hant'], skills: ggpk.skills, template: ggpk.strings?.ModGrantsEffectWithLevel })
const citadels = planCitadel({ enStats: afterA.en, zhStats: afterA['cmn-Hant'], ggpkNew: ggpk.stats.new })
const extraZh = planExtraZh({ zhStats: afterA['cmn-Hant'], ggpkNew: ggpk.stats.new })
const namedSlots = planNamedSlots({ enStats: afterA.en, zhStats: afterA['cmn-Hant'], ggpkOld: ggpk.stats.old, ggpkNew: ggpk.stats.new })
const timeless = planTimelessJewels({ zhStats: afterA['cmn-Hant'], enStats: afterA.en, ggpkNew: ggpk.stats.new, conquerors: ggpk.conquerors ?? [], factions: ggpk.factions, tradeStats })
const fixedCase = planFixedCase({ enStats: afterA.en, ggpkNew: ggpk.stats.new })
const flagMerge = planFlagMerge({ enStats: afterA.en, zhStats: afterA['cmn-Hant'] })
const roomNames = planRoomNames({ zhStats: afterA['cmn-Hant'], enStats: afterA.en, rooms: ggpk.rooms ?? [], renames: ggpk.renames ?? [] })
const passiveRenames = planPassiveRenames({ zhStats: afterA['cmn-Hant'], renames: ggpk.passiveRenames ?? [] })
// 規則 36 的基底要先扣掉規則 35 會刪的句子(「生命恢復率」不再是 Life Regeneration 的寫法)
const presence = planPresenceForms({ zhStats: afterA['cmn-Hant'], drops: planSharedZh({ enStats: afterA.en, zhStats: afterA['cmn-Hant'], ggpkNew: ggpk.stats.new }).drops })
const adds = [...presence.adds, ...passiveRenames.adds, ...ruleA.adds, ...ruleB.adds, ...gemNames.adds, ...minions.adds, ...skillGems.adds, ...citadels.adds, ...extraZh.adds, ...grants.adds, ...roomNames.adds, ...namedSlots.adds, ...timeless.adds, ...fixedCase.adds, ...flagMerge.adds]
const effects = planEffectStats({ enStats: rows(applyStatPlan(text['en/stats'], 'en', { adds })), zhStats: rows(applyStatPlan(text['cmn-Hant/stats'], 'cmn-Hant', { adds })), tradeStats, skills: ggpk.skills, supports: ggpk.supports ?? [], strings: ggpk.strings, taken: Object.values(planFillIds({ enStats: rows(applyStatPlan(text['en/stats'], 'en', { adds })), tradeStats })).flatMap(t => Object.values(t).flat()) })
adds.push(...effects.adds)
// 規則 20 排最後、看得到這一輪其他規則加的句子:它加的句子一律標 superseded,排前面會讓後面想把同一句當現行的規則被「已經有了」擋掉
const zhForms = planZhForms({ enStats: rows(applyStatPlan(text['en/stats'], 'en', { adds })), zhStats: rows(applyStatPlan(text['cmn-Hant/stats'], 'cmn-Hant', { adds })), ggpkNew: ggpk.stats.new })
adds.push(...zhForms.adds)
// 規則 21 在規則 20 之後(同理:它加的句子也標 superseded)
const condForms = planCondForms({ enStats: rows(applyStatPlan(text['en/stats'], 'en', { adds })), zhStats: rows(applyStatPlan(text['cmn-Hant/stats'], 'cmn-Hant', { adds })), ggpkNew: ggpk.stats.new })
adds.push(...condForms.adds)
// 規則 27 最後(它加的句子也標 superseded)
const otherTexts = planOtherTradeTexts({ enStats: rows(applyStatPlan(text['en/stats'], 'en', { adds })), zhStats: rows(applyStatPlan(text['cmn-Hant/stats'], 'cmn-Hant', { adds })), tradeStats, ggpkNew: ggpk.stats.new })
adds.push(...otherTexts.adds)
const afterB = rows(applyStatPlan(text['en/stats'], 'en', { adds }))
const dead = planDeadIds({ enStats: afterB, tradeStats })
const newStats = [...planNewStats({ enStats: afterB, zhStats: afterA['cmn-Hant'], ggpkOld: ggpk.stats.old, ggpkNew: ggpk.stats.new, tradeStats }), ...effects.newStats]
const items = planItems({ enItems: rows(text['en/items']), baseOld: ggpk.base.old, baseNew: ggpk.base.new, tradeStatic })
const bases = planTradeBases({ enItems: rows(text['en/items']), baseOld: ggpk.base.old, baseNew: ggpk.base.new, tradeItems })
const uniques = planUniques({ enItems: rows(applyItemPlan(text['en/items'], 'en', { bases: bases.adds })), tradeItems, words: ggpk.words })
const gems = planGems({ enItems: rows(text['en/items']), tradeItems, gems: ggpk.gems, skills: ggpk.skills })
const builds = planMercenaryBuilds({ enItems: rows(text['en/items']), builds: ggpk.builds ?? [], tradeItems })
const zhNames = planUniqueZhNames({ zhItems: rows(text['cmn-Hant/items']), words: ggpk.words })
const baseZhNames = planBaseZhNames({ zhItems: rows(text['cmn-Hant/items']), baseOld: ggpk.base.old, baseNew: ggpk.base.new })
const tradeTags = planTradeTags({ enItems: rows(text['en/items']), tradeStatic })
const itemPlan = { ...items, tags: tradeTags, bases: bases.adds, uniques: uniques.adds, gems: gems.adds, zhNames: [...zhNames, ...baseZhNames], builds: builds.adds }
const betterFix = [...eachStat(afterB)].filter(s => s.ref in BETTER_OVERRIDES && s.better !== BETTER_OVERRIDES[s.ref]).length
const fill = planFillIds({ enStats: afterB, tradeStats })
const typeIds = planTypeIds({ enStats: afterB, zhStats: afterA['cmn-Hant'], tradeStats, ggpkNew: ggpk.stats.new })
const grown = planGrownPassives({ enStats: afterB, zhStats: afterA['cmn-Hant'], tradeStats })
newStats.push(...grown.newStats)
const forbidden = planForbiddenNotables({ enStats: afterB, zhStats: afterA['cmn-Hant'], tradeStats, passives: ggpk.passives ?? [] })
newStats.push(...forbidden.newStats, ...timeless.newStats)
const indexableSkills = planIndexableSkills({ enStats: afterB, tradeStats, ggpkNew: ggpk.stats.new, skills: ggpk.indexableSkills ?? [] })
newStats.push(...indexableSkills.newStats)
const mercSkills = planMercenarySkills({ enStats: afterB, tradeStats, skills: ggpk.mercSkills ?? [] })
newStats.push(...mercSkills.newStats)
const splits = planSplitStats({ enStats: afterB, zhStats: afterA['cmn-Hant'], ggpkNew: ggpk.stats.new, lookups: ggpk.lookupNames ?? {} })
newStats.push(...splits.newStats)
const extraIds = { ...typeIds.extra }
for (const [ref, ids] of [...Object.entries(grown.extra), ...Object.entries(mercSkills.extra)]) for (const [type, list] of Object.entries(ids)) ((extraIds[ref] ??= {})[type] ??= []).push(...list)
const merges = planMergeDuplicates({ enStats: afterB, zhStats: rows(applyStatPlan(text['cmn-Hant/stats'], 'cmn-Hant', { adds })) })
const statPlan = { adds, replace: dead.replace, remove: dead.remove, newStats, better: BETTER_OVERRIDES, fill, extra: extraIds, option: roomNames.option, merge: merges.merge, drop: planDropNoIdStats({ enStats: afterB, keep: [...Object.keys(fill), ...Object.keys(extraIds)] }).drop }
// 規則 35 最後做:看得到這一輪全部規則(含規則 36 標成 superseded 的舊句)加完的結果
const shared = Object.fromEntries(LANGS.map(lang => [lang, planSharedZh({ enStats: rows(applyStatPlan(text['en/stats'], 'en', statPlan)), zhStats: rows(applyStatPlan(text[`${lang}/stats`], lang, statPlan)), ggpkNew: lang === 'en' ? [] : ggpk.stats.new })]))
const rejects = [...ruleA.rejects.map(r => ({ rule: '改字 A', ...r })), ...ruleB.rejects.map(r => ({ rule: '改字 B', ...r })), ...dead.rejects.map(r => ({ rule: '失效 id', ...r })), ...gemNames.rejects.map(r => ({ rule: '輔助寶石名', ...r })), ...grants.rejects.map(r => ({ rule: '賦予技能', ...r })), ...zhForms.rejects.map(r => ({ rule: 'GGPK 繁中句子', ...r })), ...namedSlots.rejects.map(r => ({ rule: '帶入名稱的句型', ...r })), ...timeless.rejects.map(r => ({ rule: '永恆珠寶征服者', ...r })), ...condForms.rejects.map(r => ({ rule: 'GGPK 數值寫法', ...r })), ...otherTexts.rejects.map(r => ({ rule: '交易站另一句', ...r })), ...effects.rejects.map(r => ({ rule: 'effect 新 id', ...r })), ...typeIds.rejects.map(r => ({ rule: '掛上缺的類型 id', ...r })), ...grown.rejects.map(r => ({ rule: '洗出的塗油天賦', ...r })), ...forbidden.rejects.map(r => ({ rule: '禁忌珠寶新天賦', ...r })), ...indexableSkills.rejects.map(r => ({ rule: '隨機技能寶石等級', ...r })), ...passiveRenames.rejects.map(r => ({ rule: '天賦改名', ...r })), ...bases.rejects.map(r => ({ rule: '新底材', ...r })), ...uniques.rejects.map(r => ({ rule: '新傳奇', ...r })), ...gems.rejects.map(r => ({ rule: '新變異寶石', ...r })), ...builds.rejects.map(r => ({ rule: '傭兵流派', ...r })), ...mercSkills.rejects.map(r => ({ rule: '傭兵技能', ...r })), ...splits.rejects.map(r => ({ rule: '合併 stat 拆成單欄', ...r }))]

const count = (list, lang) => list.filter(a => a.lang === lang).length
const summary = [
  `GGPK ${ggpk.old.gameVersion}(v${ggpk.old.id})→ ${ggpk.new.gameVersion}(v${ggpk.new.id},build ${ggpk.new.ggpkBuild});交易站 ${flag('--trade-dir') ? '讀存檔' : fetchedAt}`,
  `兌換代碼過期(規則 38):換新代碼 ${Object.values(tradeTags).filter(Boolean).length}、拿掉 ${Object.values(tradeTags).filter(v => v === null).length}`,
  `改字 A(GGPK 鍵):en +${count(ruleA.adds, 'en')} / 繁中 +${count(ruleA.adds, 'cmn-Hant')} 個 matcher,涉及 ${new Set(ruleA.adds.map(a => a.ref)).size} 條詞綴`,
  `改字 B(交易站現行文字):en +${count(ruleB.adds, 'en')} / 繁中 +${count(ruleB.adds, 'cmn-Hant')} 個 matcher`,
  `賦予技能(規則 13):en +${count(grants.adds, 'en')} / 繁中 +${count(grants.adds, 'cmn-Hant')} 個 matcher`,
  `effect 新 id(規則 15):新增 ${effects.newStats.length} 列、舊詞綴加新寫法 ${new Set(effects.adds.map(a => a.ref)).size} 條、拒收 ${effects.rejects.length}`,
  `掛上缺的類型 id(規則 16):${Object.values(typeIds.extra).flatMap(x => Object.values(x)).flat().length} 個 id、${Object.keys(typeIds.extra).length} 條詞綴、拒收 ${typeIds.rejects.length}`,
  `洗出的塗油天賦(規則 18):新增 ${grown.newStats.length} 列、掛到既有詞綴 ${Object.keys(grown.extra).length} 條、拒收 ${grown.rejects.length}`,
  `天賦繁中改名(規則 25):繁中 +${passiveRenames.adds.length} 個 matcher、拒收 ${passiveRenames.rejects.length}`,
  `禁忌珠寶新天賦(規則 26):新增 ${forbidden.newStats.length} 列、拒收 ${forbidden.rejects.length}`,
  `史記房間名(規則 17,含改名):+${roomNames.adds.length} 個 matcher、標成選項型 ${roomNames.option.length} 列`,
  `壁壘地圖(規則 19):en +${count(citadels.adds, 'en')} / 繁中 +${count(citadels.adds, 'cmn-Hant')} 個 matcher`,
  `輔助寶石名(規則 8):en +${count(gemNames.adds, 'en')} / 繁中 +${count(gemNames.adds, 'cmn-Hant')} 個 matcher`,
  `永恆珠寶征服者(規則 28):en +${count(timeless.adds, 'en')} / 繁中 +${count(timeless.adds, 'cmn-Hant')}、新增 ${timeless.newStats.length} 列、拒收 ${timeless.rejects.length};數值寫死只差大小寫(規則 29):en +${count(fixedCase.adds, 'en')}`,
  `帶入名稱的句型(規則 22):en +${count(namedSlots.adds, 'en')} / 繁中 +${count(namedSlots.adds, 'cmn-Hant')} 個 matcher、拒收 ${namedSlots.rejects.length}`,
  `合併 stat 的單欄寫法(規則 34):新增 ${splits.newStats.length} 列、拒收 ${splits.rejects.length}`,
  `GGPK 數值寫法(規則 21):en +${count(condForms.adds, 'en')} / 繁中 +${count(condForms.adds, 'cmn-Hant')} 個 matcher、拒收 ${condForms.rejects.length}`,
  `GGPK 繁中句子(規則 20):+${zhForms.adds.length} 個 matcher、拒收 ${zhForms.rejects.length}`,
  `交易站同 id 的另一句(規則 27):en +${count(otherTexts.adds, 'en')} / 繁中 +${count(otherTexts.adds, 'cmn-Hant')} 個 matcher、拒收 ${otherTexts.rejects.length}`,
  `隨機技能寶石等級新列(規則 32):新增 ${indexableSkills.newStats.length} 列、拒收 ${indexableSkills.rejects.length}`,
  `flag-merge 旗標句補進數值列(規則 31):en +${count(flagMerge.adds, 'en')} / 繁中 +${count(flagMerge.adds, 'cmn-Hant')}`,
  `同句兩列併成一列(規則 30):${merges.merge.length} 組`,
  `失效 id:替換 ${Object.keys(dead.replace).length}、移除 ${dead.remove.length}`,
  `新詞綴:${newStats.length} 列;方向校正 ${betterFix} 條;補交易站 id ${Object.keys(fill).length} 條`,
  `傭兵技能(規則 24):新增 ${mercSkills.newStats.length} 列、掛到既有技能 ${Object.keys(mercSkills.extra).length} 條、拒收 ${mercSkills.rejects.length}`,
  `物品:改名 ${items.renames.length}、新增 ${items.adds.length}、新底材 ${bases.adds.length}、新傳奇 ${uniques.adds.length}、新變異寶石 ${gems.adds.length}、傭兵流派 ${builds.adds.length}、傳奇繁中改名 ${zhNames.length}、底材繁中改名 ${baseZhNames.length}`,
  `頭目面前跟基底(規則 36):繁中 +${presence.adds.length}`,
  `共用同一句(規則 35):刪 en ${shared.en.drops.length} / 繁中 ${shared['cmn-Hant'].drops.length} 句;判不準(兩個 id 都送)en ${shared.en.ambiguous.length} / 繁中 ${shared['cmn-Hant'].ambiguous.length}`,
  `拒收(沒改資料):${rejects.length}`
]
console.log(summary.join('\n'))

if (flag('--report')) {
  const esc = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ⏎ ')
  const table = (head, list) => list.length ? [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...list.map(r => `| ${r.map(esc).join(' | ')} |`)].join('\n') : '(無)'
  const md = [
    `# PoE1 賽季資料更新報告(${ggpk.new.gameVersion})`, '',
    '> 由 `scripts/poe1-season/update.mjs --report` 產生,勿手改。', '', ...summary.map(s => `- ${s}`), '',
    '## 物品改名', table(['舊名', '新名', '繁中', 'tradeTag'], items.renames.map(r => [r.from, r.to, r.zh, r.tradeTag])), '',
    '## 物品新增', table(['英文', '繁中', 'tradeTag'], items.adds.map(r => [r.refName, r.zh, r.tradeTag])), '',
    '## 兌換代碼過期(規則 38)', table(['過期代碼', '新代碼(空 = 拿掉,改走一般搜尋)'], Object.entries(tradeTags).map(([k, v]) => [k, v ?? ''])), '',
    '## 新底材', table(['英文', '繁中', '類別'], bases.adds.map(r => [r.refName, r.zh, r.category])), '',
    '## 新傳奇', table(['英文', '繁中', '底材'], uniques.adds.map(r => [r.refName, r.zh, r.base])), '',
    '## 新變異寶石', table(['英文', '繁中', '原版', '分支'], gems.adds.map(r => [r.refName, r.zh, r.normal, r.disc])), '',
    '## 新詞綴', table(['ref', '繁中', 'id'], newStats.map(s => [s.ref, s.zh.map(m => m.string).join(' / '), Object.values(s.ids).flat().join(' ')])), '',
    '## 失效 id:替換', table(['舊 id', '新 id'], Object.entries(dead.replace)), '',
    '## 失效 id:移除', dead.remove.length ? dead.remove.map(i => `\`${i}\``).join(' ') : '(無)', '',
    '## 新增 matcher', table(['語系', 'ref', '新 matcher', '旗標'], adds.map(a => [a.lang, a.ref, a.matcher.string, [a.matcher.negate && 'negate', a.matcher.value !== undefined && `value ${a.matcher.value}`].filter(Boolean).join(' ')])), '',
    '## 共用同一句:刪掉的', table(['語系', 'ref', '句子'], LANGS.flatMap(lang => shared[lang].drops.map(d => [lang, d.ref, d.string]))), '',
    '## 共用同一句:判不準(兩個 id 都送)', table(['語系', '句子', '詞綴'], LANGS.flatMap(lang => shared[lang].ambiguous.map(a => [lang, a.string, a.refs.join(' / ')]))), '',
    '## 拒收(沒改資料,需要人看)', table(['規則', '原因', 'ref / id', '語系', '內容'], rejects.map(r => [r.rule, r.reason, r.ref ?? r.id, r.lang, r.to ?? (r.candidates ?? []).join(' ')])), ''
  ].join('\n')
  const out = path.resolve(ROOT, String(flag('--report')))
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, md)
  console.log(`報告:${path.relative(ROOT, out)}`)
}

if (!args.includes('--write')) {
  console.log('(沒帶 --write,沒有寫任何資料檔)')
  process.exit(0)
}
// 物品詞綴數值頁改名對照要拿寫入前的資料比(regex/scripts/gen-renamed-entry-ids.ts)
const before = fs.mkdtempSync(path.join(os.tmpdir(), 'poe1-season-before-'))
for (const lang of LANGS) fs.cpSync(file(lang, 'stats'), path.join(before, 'poe1', lang, 'stats.ndjson'))
fs.cpSync(path.join(ROOT, 'data/regex/item-mod-forms.json'), path.join(before, 'regex/item-mod-forms.json'))

for (const lang of LANGS) {
  fs.writeFileSync(file(lang, 'stats'), applyStatPlan(text[`${lang}/stats`], lang, { ...statPlan, dropMatchers: shared[lang].drops }))
  fs.writeFileSync(file(lang, 'items'), applyItemPlan(text[`${lang}/items`], lang, itemPlan))
}
const node = (/** @type {string[]} */ a) => execFileSync(process.execPath, a, { cwd: ROOT, stdio: 'inherit' })
node(['scripts/make-index-files.mjs'])
node(['scripts/verify-data-manifest.mjs', '--write', '--prefix', 'data/poe1',
  '--source', `ExileAppraiser 自己維護(底 = apt-patched 384d1c5;scripts/poe1-season/update.mjs 以 GGPK ${ggpk.new.gameVersion} build ${ggpk.new.ggpkBuild} + 國際服交易站資料更新)`,
  '--path', 'data/poe1', '--fetched-at', fetchedAt])

// ---- 跟著資料一起要更新的檔(2026-11-25 起自動,原本人工)----
const auto = []
fs.writeFileSync(TRADE_STATS_FILE, JSON.stringify(tradeBody.stats))
auto.push(`交易站 stats 快照 ${path.relative(ROOT, TRADE_STATS_FILE)}`)
if (tradeBody.filters) {
  const day = fetchedAt.slice(0, 10)
  writeTradeCatalog(tradeBody.items, tradeBody.filters, day, day, tradeBody.static)
  auto.push(`交易站類別 / 基底 ${path.relative(ROOT, CATALOG_FILE)}`)
} else auto.push('(--trade-dir 沒有 filters.json,trade-catalog.json 沒更新)')
node(['regex/scripts/gen-item-mod-forms.mjs'])
// 來源是仲裁檔(不隨賽季變),fetchedAt 沿用 MANIFEST 原值;其他欄位 verify-data-manifest 自己沿用
const formsAt = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/MANIFEST.json'), 'utf8')).sources['data/regex/item-mod-forms.json']?.fetchedAt ?? fetchedAt
node(['scripts/verify-data-manifest.mjs', '--write', '--prefix', 'data/regex/item-mod-forms.json', '--fetched-at', formsAt])
auto.push('物品詞綴數值頁多種寫法 data/regex/item-mod-forms.json')
execFileSync(process.execPath, [path.join(ROOT, 'node_modules/tsx/dist/cli.mjs'), 'regex/scripts/gen-renamed-entry-ids.ts', '--game', 'poe1', '--before', path.join(before, 'regex')], { cwd: ROOT, stdio: 'inherit' })
fs.rmSync(before, { recursive: true, force: true })
auto.push('物品詞綴數值頁改名對照 regex/src/pages/renamed-entry-ids.ts')
const gv = path.join(ROOT, 'renderer/src/web/settings/game-versions.ts')
fs.writeFileSync(gv, setGameVersion(fs.readFileSync(gv, 'utf8'), 'poe1', ggpk.new.gameVersion))
auto.push(`關於頁支援遊戲版本 poe1 = ${ggpk.new.gameVersion}`)

const gemRejects = gems.rejects.filter(r => /NEW_GEM_MAX_LEVEL/.test(r.reason)).map(r => r.id)
console.log(['', '自動更新的檔:', ...auto.map(s => `  - ${s}`), '',
  '需要人工看:',
  `  - 拒收 ${rejects.length} 條(--report 看明細)`,
  gemRejects.length ? `  - 新的一般寶石要補等級上限 NEW_GEM_MAX_LEVEL:${gemRejects.join('、')}` : '  - NEW_GEM_MAX_LEVEL:沒有要補的',
  `  - EXTRA_ZH_MATCHERS / LIVE_TWIN_IDS 等例外表維持人工(另一種寫法、同文另一個 id 要實測:scripts/season/probe-twin-ids.mjs)`
].join('\n'))
