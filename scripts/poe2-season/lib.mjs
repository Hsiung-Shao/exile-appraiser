// PoE2 賽季資料更新的純函式(update.mjs 用;測試 poe2/test/season-update.test.ts)。
// 2026-11-18 起 data/poe2 由本專案維護(底 = ee2-patched fc7de73);PoE1 的對應腳本在 scripts/poe1-season。
// 這一版沒有新的 PoE2 GGPK 快照可比(使用者 2026-11-18:PoE2 目前沒有更新,以現有資料調整),
// 規則只依實機樣本(GitHub issue 的剪貼簿)與資料本身的佐證;matcher 只加不刪,判不準的不改。
// 另有與 PoE1 共用的 planGeneric(2026-11-25),本機有兩個 PoE2 GGPK 版本時才生效。

import { cmpKey, planFillIds } from '../poe1-season/lib.mjs'

/**
 * PoE2 資料檔的序列化格式 = Python `json.dumps(obj, ensure_ascii=False)`(ee2-patched 的產生器):
 * 分隔是「, 」與「: 」、中文不跳脫。只重寫有變動的列,其餘逐字保留。
 * shortcut: Python 的整數值浮點(items 的 `"values": [4.0]`)JSON.parse 後分不出來,會寫成 4;
 * stats 沒有這種值(測試逐列驗過),所以只拿來重寫 stats。要改 items 時先處理這點。
 */
export function pyDumps (v) {
  if (Array.isArray(v)) return `[${v.map(pyDumps).join(', ')}]`
  if (v && typeof v === 'object') return `{${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${pyDumps(x)}`).join(', ')}}`
  return JSON.stringify(v)
}

/**
 * 規則 P1:數字移到前面。PoE2 的「全部X技能等級」實機已是「+3全部法術技能等級」(GitHub issue #24 #25:法術、冰冷法術),
 * 資料是「全部法術技能等級#」→ 同一族(句型「全部…技能等級#」)補「#全部…技能等級」。
 * 本機 PoE2 GGPK 只有 0.5.5e(還是舊寫法),其餘同族是推論同樣改了;新句標 superseded(篩選列與正則頁不變,舊寫法照常解析)。
 * 「命定: 全部…技能等級#」沒有樣本、前綴放哪看不出來,不動。
 * @returns {{ adds: any[] }}
 */
export function planLeadingNumber ({ zhStats }) {
  const adds = []
  for (const stat of zhStats) {
    for (const m of stat.matchers ?? []) {
      const hit = /^全部(.+)技能等級#$/.exec(m.string)
      if (!hit || m.negate || m.value !== undefined) continue
      const string = `#全部${hit[1]}技能等級`
      if (stat.matchers.some(x => x.string === string)) continue
      adds.push({ lang: 'cmn-Hant', ref: stat.ref, matcher: { string, superseded: true } })
    }
  }
  return { adds }
}

/**
 * 同一條詞綴的另一種繁中寫法,逐條列出依據。`current: true` = 新句是現行寫法、`old` 那句標 superseded。
 * - 賦予技能: 舉盾(GitHub issue #3 史瓦林):同一技能帶等級的寫法資料裡已是「賦予技能: 等級 # 舉盾」,不帶等級的還是舊譯名「展開護盾」
 */
export const EXTRA_ZH_MATCHERS = [
  { ref: 'Grants Skill: Raise Shield', zh: '賦予技能: 舉盾', current: true, old: '賦予技能: 展開護盾', evidence: 'GitHub issue #3 + 資料「賦予技能: 等級 # 舉盾」' }
]

/** 規則 P2:`EXTRA_ZH_MATCHERS` → 繁中多一個 matcher @returns {{ adds: any[] }} */
export function planExtraZh ({ zhStats }) {
  const adds = []
  for (const x of EXTRA_ZH_MATCHERS) {
    const have = zhStats.filter(s => s.ref === x.ref)
    if (!have.length || have.every(s => s.matchers.some(m => m.string === x.zh))) continue
    adds.push(x.current
      ? { lang: 'cmn-Hant', ref: x.ref, matcher: { string: x.zh }, supersedes: x.old }
      : { lang: 'cmn-Hant', ref: x.ref, matcher: { string: x.zh, superseded: true } })
  }
  return { adds }
}

/**
 * 套用詞綴計畫到一份 stats.ndjson 文字:只改有變動的列(PoE2 格式重新序列化),保留行尾。
 * @param {string} fileText
 * @param {'en' | 'cmn-Hant'} lang
 * @param {{ adds?: any[] }} [plan]
 */
export function applyStatPlan (fileText, lang, { adds = [] } = {}) {
  const mine = adds.filter(a => a.lang === lang)
  const eol = fileText.includes('\r\n') ? '\r\n' : '\n'
  return fileText.split(eol).map(line => {
    if (!line.trim()) return line
    const stat = JSON.parse(line)
    let changed = false
    for (const a of mine.filter(a => a.ref === stat.ref)) {
      if (stat.matchers.some(m => m.string === a.matcher.string)) continue
      if (a.supersedes) for (const m of stat.matchers) if (m.string === a.supersedes) m.superseded = true
      stat.matchers.push(a.matcher)
      changed = true
    }
    return changed ? pyDumps(stat) : line
  }).join(eol)
}

/**
 * 規則 P3:同名同底材的傳奇有兩種英文拼法(Brynabas / Byrnabas、Splinter of Loratta / Lorrata,上游留下的舊拼法列),
 * 一列在國際服交易站 items、另一列不在 → 刪掉不在的那列(名稱查詢收齊同名後會取到它,查不到掛單;2026-11-27 code review)。
 * 交易站沒有同名同底材的拼法時不刪(那是交易站缺的傳奇,不是舊拼法)。只刪整行,其他行逐字不變。
 * 要刪哪幾列以繁中檔算(英文檔兩種拼法的 name 不同),兩語刪同一批 `refName|底材`。
 * @param {string} fileText items.ndjson
 * @param {Set<string>} trade 交易站傳奇 `名稱|底材`
 * @param {Set<string>} [stale] 要刪的 `refName|底材`;省略 = 用這份檔自己的名稱算
 */
export function dropStaleUniqueSpellings (fileText, trade, stale = staleUniqueKeys(fileText, trade)) {
  const eol = fileText.includes('\r\n') ? '\r\n' : '\n'
  return fileText.split(eol).filter(l => {
    const r = l.trim() ? JSON.parse(l) : null
    return !(r?.unique && stale.has(`${r.refName}|${r.unique.base}`))
  }).join(eol)
}

/** @param {string} fileText @param {Set<string>} trade @returns {Set<string>} */
export function staleUniqueKeys (fileText, trade) {
  const rows = fileText.split(/\r?\n/).filter(l => l.trim()).map(l => JSON.parse(l)).filter(r => r.unique)
  const key = (/** @type {any} */ r) => `${r.refName}|${r.unique.base}`
  const live = new Set(rows.filter(r => trade.has(key(r))).map(r => `${r.name}|${r.unique.base}`))
  return new Set(rows.filter(r => !trade.has(key(r)) && live.has(`${r.name}|${r.unique.base}`)).map(key))
}

/**
 * 通用規則 planGeneric(S13,PoE1 / PoE2 共用的設計):新舊兩版 GGPK 同一個 key 的文字變了,資料要跟著。
 * - 繁中變了(zh):新句**加**進同一條詞綴,舊句標 superseded(只加不刪,同 planExtraZh 的寫法)。
 * - 英文變了(en):英文是 GGPK 的比對鍵,舊句要**換掉** → replace(from → to)。
 * - key 只在舊版出現(GGPK 拿掉了):列在 remove。只報告、不自動刪(matcher 只加不刪是專案規則)。
 * 只處理有交易站 id 的詞綴(id 在 tradeStats 找得到):沒有 id 搜不到,改了也沒有用。新舊版相同 → 全部空。
 * @param {{ enStats: any[], zhStats: any[], ggpkOld: Array<{key:string,en:string,zh:string}>, ggpkNew: Array<{key:string,en:string,zh:string}>, tradeStats: Array<{id:string}> }} o
 * @returns {{ adds: any[], replace: any[], remove: any[] }}
 */
export function planGeneric ({ enStats, zhStats, ggpkOld, ggpkNew, tradeStats }) {
  const plan = { adds: [], replace: [], remove: [] }
  const tradeIds = new Set(tradeStats.map(t => t.id))
  const newByKey = new Map(ggpkNew.map(r => [r.key, r]))
  const enRefs = (/** @type {string} */ text) => enStats.filter(s => s.matchers.some((/** @type {any} */ m) => m.string === text)).map(s => s.ref)
  const searchable = (/** @type {string} */ ref) => {
    const s = enStats.find(x => x.ref === ref)
    return Object.values(s?.trade?.ids ?? {}).flat().some(id => tradeIds.has(/** @type {string} */ (id)))
  }
  for (const o of ggpkOld) {
    const n = newByKey.get(o.key)
    if (n && o.en === n.en && o.zh === n.zh) continue
    for (const ref of enRefs(o.en)) {
      if (!searchable(ref)) continue
      if (!n) {
        plan.remove.push({ lang: 'en', ref, string: o.en })
        const zh = zhStats.find(s => s.ref === ref && s.matchers.some((/** @type {any} */ m) => m.string === o.zh))
        if (zh) plan.remove.push({ lang: 'cmn-Hant', ref, string: o.zh })
        continue
      }
      if (o.en !== n.en) plan.replace.push({ lang: 'en', ref, from: o.en, to: n.en })
      if (o.zh !== n.zh) {
        const zh = zhStats.find(s => s.ref === ref && s.matchers.some((/** @type {any} */ m) => m.string === o.zh))
        if (zh && !zh.matchers.some((/** @type {any} */ m) => m.string === n.zh)) plan.adds.push({ lang: 'cmn-Hant', ref, matcher: { string: n.zh }, supersedes: o.zh })
      }
    }
  }
  return plan
}

/**
 * 套用 planGeneric 的 replace 到一份 stats.ndjson 文字(只改有變動的列,保留行尾)。
 * 新句已經存在於同一條詞綴 → 不替換,舊句改標 superseded(避免同一條詞綴出現兩句一樣的寫法)。
 * @param {string} fileText
 * @param {'en' | 'cmn-Hant'} lang
 * @param {Array<{lang: string, ref: string, from: string, to: string}>} replace
 */
export function applyGenericReplace (fileText, lang, replace) {
  const mine = replace.filter(r => r.lang === lang)
  if (!mine.length) return fileText
  const eol = fileText.includes('\r\n') ? '\r\n' : '\n'
  return fileText.split(eol).map(line => {
    if (!line.trim()) return line
    const stat = JSON.parse(line)
    let changed = false
    for (const r of mine.filter(r => r.ref === stat.ref)) {
      const from = stat.matchers.find((/** @type {any} */ m) => m.string === r.from)
      if (!from) continue
      if (stat.matchers.some((/** @type {any} */ m) => m.string === r.to)) from.superseded = true
      else from.string = r.to
      changed = true
    }
    return changed ? pyDumps(stat) : line
  }).join(eol)
}

/**
 * 規則 P4(2026-12-06,為 1.0 開季準備):交易站 id 跟著國際服快照 `data/poe2/trade/intl/stats.json`。
 * PoE2 交易站把選項型詞綴列成 `id|N`(「Allocates X」等),資料存的是不帶選項的 id → 只要有任何 `id|N` 也算還在
 * (PoE1 的 planDeadIds 不認這種寫法,直接拿來用會把 12 個選項型 id 誤判成失效)。
 * - 失效 id:同類型(explicit / rune …)有文字相同且唯一的現行 id → 替換;否則移除(同 PoE1 規則 3)。
 * - 補 id:沒有任何交易站 id 的詞綴、交易站有同文字還沒被用的 id → 補上(重用 PoE1 planFillIds,已有 id 的只補 `effect_`)。
 * @param {{ enStats: any[], tradeStats: Array<{id: string, text: string}> }} o
 * @returns {{ replace: Record<string, string>, remove: string[], rejects: any[], fill: Record<string, Record<string, string[]>> }}
 */
export function planTradeIds ({ enStats, tradeStats }) {
  const exact = new Set(tradeStats.map(e => e.id))
  const withOptions = new Set(tradeStats.filter(e => e.id.includes('|')).map(e => e.id.slice(0, e.id.indexOf('|'))))
  const live = (/** @type {string} */ id) => exact.has(id) || withOptions.has(id)
  const typeOf = (/** @type {string} */ id) => id.slice(0, id.indexOf('.'))
  /** @type {Map<string, string[]>} */
  const byTypeText = new Map()
  for (const e of tradeStats) {
    if (e.id.includes('|')) continue
    const k = `${typeOf(e.id)}\n${cmpKey(e.text.replace(/ \(Local\)$/, ''))}`
    byTypeText.set(k, [...(byTypeText.get(k) ?? []), e.id])
  }
  /** @type {Record<string, string>} */
  const replace = {}
  const remove = new Set()
  const rejects = []
  for (const stat of enStats) {
    const texts = new Set([cmpKey(stat.ref), ...(stat.matchers ?? []).map((/** @type {any} */ m) => cmpKey(m.string))])
    for (const id of Object.values(stat.trade?.ids ?? {}).flat()) {
      const bare = String(id)
      if (live(bare) || bare in replace || remove.has(bare)) continue
      const cands = [...new Set([...texts].flatMap(t => byTypeText.get(`${typeOf(bare)}\n${t}`) ?? []))]
      if (cands.length === 1) replace[bare] = cands[0]
      else {
        remove.add(bare)
        if (cands.length > 1) rejects.push({ id: bare, ref: stat.ref, reason: 'ambiguous', candidates: cands })
      }
    }
  }
  return { replace, remove: [...remove], rejects, fill: planFillIds({ enStats, tradeStats: tradeStats.filter(e => !e.id.includes('|')) }) }
}

/**
 * 套用 planTradeIds 到一份 stats.ndjson 文字(兩語 trade.ids 相同,同一份計畫兩語各套一次)。只改有變動的列(PoE2 格式重新序列化),保留行尾。
 * 替換後與同類型既有 id 重複的去重;某類型清空就拿掉那個鍵。
 * @param {string} fileText
 * @param {{ replace?: Record<string, string>, remove?: string[], fill?: Record<string, Record<string, string[]>> }} plan
 */
export function applyTradeIdPlan (fileText, { replace = {}, remove = [], fill = {} } = {}) {
  const gone = new Set(remove)
  const eol = fileText.includes('\r\n') ? '\r\n' : '\n'
  return fileText.split(eol).map(line => {
    if (!line.trim()) return line
    const stat = JSON.parse(line)
    const ids = stat.trade?.ids
    let changed = false
    if (ids) {
      for (const [type, list] of Object.entries(ids)) {
        const next = [...new Set(/** @type {string[]} */ (list).filter(id => !gone.has(id)).map(id => replace[id] ?? id))]
        if (next.length !== /** @type {string[]} */ (list).length || next.some((id, i) => id !== /** @type {string[]} */ (list)[i])) {
          changed = true
          if (next.length) ids[type] = next
          else delete ids[type]
        }
      }
    }
    for (const [type, add] of Object.entries(fill[stat.ref] ?? {})) {
      stat.trade ??= { ids: {} }
      stat.trade.ids ??= {}
      const cur = stat.trade.ids[type] ?? []
      const next = [...cur, ...add.filter(id => !cur.includes(id))]
      if (next.length !== cur.length) { stat.trade.ids[type] = next; changed = true }
    }
    return changed ? pyDumps(stat) : line
  }).join(eol)
}

/**
 * 規則 P5:PoE2 繁中介面字串 `data/poe2/cmn-Hant/app_i18n.json` 的譯文修正(GitHub issue #96;ee2-patched 帶進來的錯字)。
 * 鍵是以「.」串起的巢狀路徑;只在目前值 = `from` 時換成 `to`(已是 `to` 不動,兩者都不是 → 報告、不動)。依據逐條列。
 */
export const APP_I18N_FIXES = [
  { key: 'filters.tag_implicit', from: '隨機', to: '固定', evidence: '英文 implicit;與 tag_explicit「隨機」同字 → 查價標籤分不出固定 / 隨機;PoE1 同鍵與 item.mod_implicit「固定詞綴」' },
  { key: 'item_category.weapon_staff', from: '法杖', to: '長杖', evidence: 'GGPK itemclasses Staff = 長杖(data/poe2/item-classes);與 weapon_wand「法杖」同字' },
  { key: 'item.aps', from: '攻擊次數：{0}', to: '每秒攻擊次數：{0}', evidence: '英文 Attacks per Second;PoE2 繁中剪貼簿屬性行「每秒攻擊次數」' },
  { key: 'item.open_on_craftofexile', from: '已褻瀆', to: '在 Craft of Exile 開啟這個底材', evidence: '英文 Open base item on Craft of Exile;PoE1 同鍵' },
  { key: 'item_category.armour_focus', from: '法器2', to: '法器', evidence: 'GGPK itemclasses Focus = 法器' },
  { key: 'item.mod_explicit', from: '隨機詞墜', to: '隨機詞綴', evidence: '錯字;同區 mod_implicit「固定詞綴」' },
  // 交易類別名(查價面板「類別：X」= 送出的交易站類別)以台服交易站 /api/trade2/data/filters 的類別篩選為準(2026-12-08 抓)。
  // 下面四個 GGPK itemclasses 與台服交易站相同、只有資料不同;長鋒 / 釣竿 / 頭盔 與 GGPK(長矛 / 魚竿 / 頭部)不同,但與台服交易站相同 → 不改
  { key: 'item_category.armour_chest', from: '身體護甲', to: '胸甲', evidence: '台服交易站 armour.chest、GGPK itemclasses Body Armour、PoE2 繁中剪貼簿「物品種類: 胸甲」' },
  { key: 'item_category.armour_shield', from: '盾牌', to: '盾', evidence: '台服交易站 armour.shield、GGPK itemclasses Shield' },
  { key: 'item_category.weapon_warstaff', from: '征戰長杖', to: '細杖', evidence: '台服交易站 weapon.warstaff、GGPK itemclasses Warstaff(Quarterstaves)' },
  { key: 'item_category.flask_charm', from: '阿茲麥麗符咒', to: '護符', evidence: '台服交易站 flask.charm、GGPK itemclasses Charm' }
]

/**
 * 依 `APP_I18N_FIXES` 改 app_i18n.json 的文字。逐行處理(上游檔的縮排 2 / 4 格混用,整檔重新序列化會改到其他行),
 * 只改值等於 `from` 的那一行,其他位元組不動。
 * @param {string} text
 * @param {{ key: string, from: string, to: string }[]} [fixes]
 * @returns {{ text: string, applied: string[], already: string[], rejects: { key: string, found: unknown }[] }}
 */
export function applyAppI18nFixes (text, fixes = APP_I18N_FIXES) {
  const byKey = new Map(fixes.map(f => [f.key, f]))
  /** @type {string[]} */ const stack = []
  /** @type {Map<string, unknown>} */ const found = new Map()
  const applied = []
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const out = text.split(eol).map(line => {
    const open = /^\s*"((?:[^"\\]|\\.)*)": \{\s*$/.exec(line)
    if (open) { stack.push(JSON.parse(`"${open[1]}"`)); return line }
    if (/^\s*\},?\s*$/.test(line)) { stack.pop(); return line }
    const leaf = /^(\s*"((?:[^"\\]|\\.)*)": )("(?:[^"\\]|\\.)*")(,?\s*)$/.exec(line)
    if (!leaf) return line
    const key = [...stack, JSON.parse(`"${leaf[2]}"`)].join('.')
    const fix = byKey.get(key)
    if (!fix) return line
    const value = JSON.parse(leaf[3])
    found.set(key, value)
    if (value !== fix.from) return line
    applied.push(key)
    return leaf[1] + JSON.stringify(fix.to) + leaf[4]
  }).join(eol)
  const already = fixes.filter(f => found.get(f.key) === f.to).map(f => f.key)
  const rejects = fixes.filter(f => !applied.includes(f.key) && !already.includes(f.key)).map(f => ({ key: f.key, found: found.get(f.key) }))
  return { text: out, applied, already, rejects }
}
