// PoE2 賽季資料更新的純函式(update.mjs 用;測試 poe2/test/season-update.test.ts)。
// 2026-11-18 起 data/poe2 由本專案維護(底 = ee2-patched fc7de73);PoE1 的對應腳本在 scripts/poe1-season。
// 這一版沒有新的 PoE2 GGPK 快照可比(使用者 2026-11-18:PoE2 目前沒有更新,以現有資料調整),
// 規則只依實機樣本(GitHub issue 的剪貼簿)與資料本身的佐證;matcher 只加不刪,判不準的不改。
// 另有與 PoE1 共用的 planGeneric(2026-11-25),本機有兩個 PoE2 GGPK 版本時才生效。

import { cmpKey, planFillIds, toMatcherText } from '../poe1-season/lib.mjs'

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
 * 補的時候本機 PoE2 GGPK 只有 0.5.5e(還是舊寫法),新句先標 superseded;1.0 的 GGPK 與實機都是數字在前,由規則 P35 對調成現行寫法。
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
 * 同一條詞綴的另一種繁中寫法,逐條列出依據。`current: true` = 新句是現行寫法、`old` 那句標 superseded;`negate: true` = 「減少」寫法,數值取負。
 * `printed: true` = 有實機剪貼簿、而且 GGPK 的現行寫法也還會出現(同一條詞綴遊戲印兩種,#127 對 #122)→ 正則「物品詞綴數值」頁兩種都要命中:
 *   `regex/scripts/gen-item-mod-forms.mjs` 讀這個欄位寫進 `data/regex/item-mod-forms.json` 的 `printed`(改完要重跑)。推論出來的句子不標。
 * - 賦予技能: 舉盾(GitHub issue #3 史瓦林):同一技能帶等級的寫法資料裡已是「賦予技能: 等級 # 舉盾」,不帶等級的還是舊譯名「展開護盾」
 */
export const EXTRA_ZH_MATCHERS = [
  { ref: 'Grants Skill: Raise Shield', zh: '賦予技能: 舉盾', current: true, old: '賦予技能: 展開護盾', evidence: 'GitHub issue #3 + 資料「賦予技能: 等級 # 舉盾」' },
  { ref: '#% increased Light Radius', zh: '照亮範圍增加#%', printed: true, evidence: 'GitHub issue #122 實機剪貼簿(1.0.0.3 的 GGPK 仍是「增加#%照亮範圍」,沒有這個寫法)' },
  { ref: '#% chance to double Projectiles of Merging Skills', zh: '融合技能有#%機率會使投射物數量變為兩倍', printed: true, evidence: 'GitHub issue #129 實機剪貼簿(秘傳十字弓固定詞綴;#114 等的「有#%機率會使融合技能的…」也是實機寫法,兩種並存)' },
  { ref: '#% chance to double Projectiles of Merging Skills', zh: '有#%機率會使融合技能的投射物數量變為兩倍', printed: true, evidence: 'GitHub issue #114 #116 #118 實機剪貼簿(規則 P18 已補,這裡只標 printed)' },
  { ref: '#% chance to Pierce an Enemy', zh: '有+#%滿溢機率穿透一個目標', printed: true, evidence: 'GitHub issue #131 #133 #141 實機剪貼簿(1.0 箭袋後綴;資料原本是「有#%滿溢機率穿透一名敵人」)' },
  { ref: '#% of Damage taken during effect Recouped as Life', zh: '效果期間內#%的承受傷害會補償為生命', evidence: 'GitHub issue #138 實機剪貼簿(戰士之血)' },
  // 1.0.0.5 碑牌:遊戲印的寫法在 GGPK 描述檔(含 tablet_stat_descriptions)都找不到(資料是「增加#%地圖內的怪物群大小」等)
  { ref: '#% increased Pack Size in Map', zh: '增加 #% 地圖內的怪物群大小', printed: true, evidence: 'GitHub issue #151 實機剪貼簿(探險碑牌,數字兩側有空白)' },
  { ref: 'Map contains #% increased number of Runic Monster Markers', zh: '增加 #% 地圖中含有的符文怪物印記的數量', printed: true, evidence: 'GitHub issue #151 實機剪貼簿(探險碑牌)' },
  { ref: 'Map has # additional random Modifier', zh: '地圖有#個額外隨機詞綴', printed: true, evidence: 'GitHub issue #158 實機剪貼簿(輻照碑牌;資料是「地圖有#個額外詞綴」「…額外變動詞綴」)' },
  // 2026-12-26:解析器已容忍數字旁的空白與「地圖中 / 地圖內」(stat-translations.ts looseChineseForms),#215 是給正則頁用的(遊戲搜尋要逐字);#216 不標 printed:英文句太長,物品詞綴數值頁本來就沒收這條(碑牌頁搜得到)
  { ref: '#% increased Rarity of Items found', zh: '增加 #% 地圖內找到的物品稀有度', printed: true, evidence: 'GitHub issue #215 實機剪貼簿(神廟碑牌,數字兩側有空白)' },
  { ref: '#% increased Stack size of Simulacrum Splinters found in Map', zh: '增加#%地圖中掉落的幻像斷片數量', evidence: 'GitHub issue #216 實機剪貼簿(譫妄碑牌;GGPK 1.0.1.2 是「地圖內掉落」)' },
  { ref: 'Purifies on Killing Blow', zh: '最後一擊時淨化', evidence: 'GitHub issue #288 實機剪貼簿(固定詞綴;資料與台服交易站是「致命一擊時淨化」)' },
  { ref: '#% chance to gain an additional Crystal from Vaal Beacons in Map', zh: '#%機率從地圖中的瓦爾烽塔獲得額外一個額外水晶', printed: true, evidence: 'GitHub issue #267 實機剪貼簿(神廟碑牌;資料是「有#%機率從地圖內的…」)' },
  // 2026-12-23:以下三條在 1.0.0.5.3 客戶端的 GGPK 描述檔與台服交易站都沒有這種寫法,只有實機剪貼簿;「減少 / 增加」的另一句是推論
  { ref: '#% increased Quantity of Waystones found in Map', zh: '增加 #% 地圖中找到的換界石數量', printed: true, evidence: 'GitHub issue #178 實機剪貼簿(探險碑牌,數字兩側有空白)' },
  { ref: '#% reduced Magnitude of Ignite on you', zh: '減少#%你身上的點燃幅度', negate: true, evidence: 'GitHub issue #180 實機剪貼簿(銅鬚;資料是「減少#%你身上的點燃效果」)' },
  { ref: '#% reduced Magnitude of Ignite on you', zh: '增加#%你身上的點燃幅度', evidence: '由 #180 同一條詞綴推論' },
  { ref: '#% increased Damage with Hits against Rare and Unique Enemies', zh: '擊中對稀有和傳奇敵人增加#%傷害', printed: true, evidence: 'GitHub issue #182 實機剪貼簿(普洛斯彼羅之幣;資料是「擊中對稀有和傳奇增加#%傷害」)' },
  { ref: '#% increased Damage with Hits against Rare and Unique Enemies', zh: '擊中對稀有和傳奇敵人減少#%傷害', negate: true, evidence: '由 #182 同一條詞綴推論' },
  { ref: 'Minions deal #% increased Damage with Command Skills', zh: '召喚物的號令技能增加#%造成的傷害', printed: true, evidence: 'GitHub issue #213 實機剪貼簿(精良腰帶前綴;1.0.1.2 的 GGPK 與台服交易站仍是「增加#%召喚物的號令技能造成的傷害」)' },
  { ref: 'Minions deal #% increased Damage with Command Skills', zh: '召喚物的號令技能減少#%造成的傷害', negate: true, evidence: '由 #213 同一條詞綴推論' }
]

/** 規則 P2:`EXTRA_ZH_MATCHERS` → 繁中多一個 matcher @returns {{ adds: any[] }} */
export function planExtraZh ({ zhStats }) {
  const adds = []
  for (const x of EXTRA_ZH_MATCHERS) {
    const have = zhStats.filter(s => s.ref === x.ref)
    if (!have.length || have.every(s => s.matchers.some(m => m.string === x.zh))) continue
    const matcher = { string: x.zh, ...(x.negate ? { negate: true } : {}) }
    adds.push(x.current
      ? { lang: 'cmn-Hant', ref: x.ref, matcher, supersedes: x.old }
      : { lang: 'cmn-Hant', ref: x.ref, matcher: { ...matcher, superseded: true } })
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
 * 規則 P8(2026-12-11,1.0.0.1):「Allocates X」(配置 X)天賦的選項。交易站把每個天賦列成 `<類型>.stat_H|<圖 id>`,
 * 資料以帶 `value` = 圖 id 的 matcher 表示一個選項(`{"string": "Allocates Void", "value": 3492}` / 繁中「配置虛空」)。
 * 交易站有、資料沒有這個 value 的選項 → 兩語各補一個 matcher;繁中名取 GGPK 新版 passiveskills(英文唯一對到一個繁中名才收)。
 * 只處理資料裡已掛了這個 stat_H 的那一列(找不到或不只一列 = 不動)。
 * 同名天賦(Strike True 有兩個、繁中不同)以圖 id 分辨(`passiveIds`:圖 id → 英文 / 繁中名)。
 * `anoints`(圖 id → 塗油配方)有的一併寫進 `oils`。已有的選項改名 / 缺配方由 `applyAllocates` 處理。
 * @param {{ enStats: any[], tradeStats: Array<{ id: string, text: string }>, passives: Record<string, string | null>, zhStats?: any[], passiveIds?: Record<string, { en: string, zh: string | null }>, anoints?: Record<string, string> }} o
 */
export function planAllocates ({ enStats, tradeStats, passives, zhStats = [], passiveIds = {}, anoints = {} }) {
  /** @type {any[]} */
  const adds = []
  /** @type {string[]} */
  const rejects = []
  /** @type {Set<string>} */
  const seen = new Set()
  // 圖 id 已改名的舊句不算「被用掉」(1.0.1.1:Prospero's Pact 從 27417 換到 9609,27417 改叫 Explosives Expert)
  const taken = (/** @type {any[] | undefined} */ matchers, /** @type {string} */ string, /** @type {'en' | 'zh'} */ lang) => matchers?.some(x => {
    const now = passiveIds[x.value]?.[lang]?.trim()
    return x.string === string && (!now || string === (lang === 'en' ? `Allocates ${now}` : `配置${now}`))
  })
  for (const e of tradeStats) {
    const bar = e.id.indexOf('|')
    const m = /^Allocates (.+)$/.exec(e.text)
    if (bar < 0 || !m) continue
    const base = e.id.slice(0, bar)
    const value = Number(e.id.slice(bar + 1))
    const own = enStats.filter(s => Object.values(s.trade?.ids ?? {}).flat().includes(base))
    if (own.length !== 1 || !/^Allocates #$/.test(own[0].ref)) continue
    const stat = own[0]
    const key = `${stat.ref}|${value}`
    if (seen.has(key) || stat.matchers.some((/** @type {any} */ x) => x.value === value)) continue
    seen.add(key)
    const zh = passives[m[1]] ?? (passiveIds[value]?.en === m[1] ? passiveIds[value].zh : passives[m[1]])
    if (!zh) { rejects.push(`${m[1]}(${value}):GGPK ${zh === null ? '同名有兩種繁中' : '找不到'}`); continue }
    const matcher = (/** @type {string} */ string) => ({ string, value, ...(anoints[value] ? { oils: anoints[value] } : {}) })
    // 同名天賦:英文同一句已指到另一個圖 id(分不出來,不加),只補繁中;繁中也有了就不動
    if (!taken(stat.matchers, `Allocates ${m[1]}`, 'en')) adds.push({ lang: 'en', ref: stat.ref, matcher: matcher(`Allocates ${m[1]}`) })
    else if (zhStats.find(s => s.ref === stat.ref)?.matchers.some((/** @type {any} */ x) => x.value === value)) continue
    // 繁中同一句已是別的選項(遊戲本身同名):加不進去,不列
    if (!taken(zhStats.find(s => s.ref === stat.ref)?.matchers, `配置${zh}`, 'zh')) adds.push({ lang: 'cmn-Hant', ref: stat.ref, matcher: matcher(`配置${zh}`) })
  }
  return { adds, rejects }
}

/**
 * 規則 P8 的另一半(2026-12-13,使用者回報):資料已有的天賦選項跟著 GGPK 新版改名。1.0 有 56 個圖 id 換了名字
 * (6229「乘勝追擊」→「細劍」,而「乘勝追擊」現在是 45013),只看「value 有沒有」會留著舊名 → 新名未解析、舊名查成別的天賦。
 * - 名字不同 → 新名放在舊名前面(配方照抄),舊名標 superseded;舊名現在是別的選項的名字(資料已有,或 `tradeValues` / `anoints`
 *   列了、這一輪才要補)→ 直接拿掉,已經標 superseded 的也拿掉(否則那一句會查成別的天賦)。
 * - 新名已經是別的選項的現行名(遊戲本身同名)→ 不加第二個。
 * - 缺塗油配方的補上。
 * - 沒有配方、交易站也沒列(`tradeValues`)的舊選項與還有效的選項同名 → 拿掉(63579「氣勢」舊圖 id,現在是 44765)。
 * @param {string} fileText
 * @param {'en' | 'cmn-Hant'} lang
 * @param {{ passiveIds?: Record<string, { en: string, zh: string | null }>, anoints?: Record<string, string>, tradeValues?: Set<number> }} o
 * @returns {{ text: string, renamed: string[], oils: number }}
 */
export function applyAllocates (fileText, lang, { passiveIds = {}, anoints = {}, tradeValues = new Set() }) {
  /** @type {string[]} */
  const renamed = []
  let oils = 0
  const eol = fileText.includes('\r\n') ? '\r\n' : '\n'
  const nameOf = (/** @type {number} */ value) => {
    const name = passiveIds[value]?.[lang === 'en' ? 'en' : 'zh']?.trim()
    return name ? (lang === 'en' ? `Allocates ${name}` : `配置${name}`) : null
  }
  /** @type {Map<string, Set<number>>} 現在叫這個名字的圖 id(交易站或塗油配方列了的) */
  const listed = new Map()
  for (const v of new Set([...tradeValues, ...Object.keys(anoints).map(Number)])) {
    const n = nameOf(v)
    if (n) (listed.get(n) ?? listed.set(n, new Set()).get(n))?.add(v)
  }
  const movedAway = (/** @type {any} */ m) => { const now = nameOf(m.value); return Boolean(now && now !== m.string && listed.has(m.string) && !listed.get(m.string)?.has(m.value)) }
  const text = fileText.split(eol).map(line => {
    if (!line.includes('"ref": "Allocates #"')) return line
    const stat = JSON.parse(line)
    if (stat.ref !== 'Allocates #') return line
    const before = JSON.stringify(stat.matchers)
    const live = (/** @type {any} */ m) => m.value in anoints || tradeValues.has(m.value)
    const liveNames = new Set(stat.matchers.filter((/** @type {any} */ m) => !m.superseded && live(m)).map((/** @type {any} */ m) => nameOf(m.value)))
    stat.matchers = stat.matchers.filter((/** @type {any} */ m) => live(m) || !liveNames.has(m.string))
    /** @type {any[]} */ const current = stat.matchers.filter((/** @type {any} */ m) => !m.superseded)
    const owners = new Map(current.map(m => [nameOf(m.value) ?? m.string, m.value]).reverse())
    const kept = new Set(current.filter(m => nameOf(m.value) === m.string).map(m => m.string))
    stat.matchers = stat.matchers.flatMap((/** @type {any} */ m) => {
      if (m.value != null && !m.oils && anoints[m.value]) { m = { ...m, oils: anoints[m.value] }; oils++ }
      if (m.superseded) return movedAway(m) ? [] : [m]
      const want = nameOf(m.value)
      if (!want || want === m.string) return [m]
      renamed.push(`${m.value}:${m.string} → ${want}`)
      const old = (owners.has(m.string) && owners.get(m.string) !== m.value) || movedAway(m) ? [] : [{ ...m, superseded: true }]
      if (kept.has(want)) return old
      kept.add(want)
      return [{ ...m, string: want }, ...old]
    })
    return JSON.stringify(stat.matchers) === before ? line : pyDumps(stat)
  }).join(eol)
  return { text, renamed, oils }
}

/**
 * 去掉 GGPK 文字的關鍵字標記:`[Attack|攻擊]` → `攻擊`、`[Sprint]` → `Sprint`;字面的 `\\n` 換成真的換行(資料的多行詞綴存真換行)。
 * @param {string} t
 */
export function stripGgpkMarkup (t) {
  return typeof t === 'string' ? t.replace(/\[([^\]|]*)\|([^\]]*)\]/g, '$2').replace(/\[([^\]|]*)\]/g, '$1').replace(/\\n/g, '\n') : t
}

/**
 * 通用規則 planGeneric(S13,PoE1 / PoE2 共用的設計):新舊兩版 GGPK 同一個 key 的文字變了,資料要跟著。
 * - 繁中變了(zh):新句**加**進同一條詞綴,舊句標 superseded(只加不刪,同 planExtraZh 的寫法)。
 * - 英文變了(en):英文是 GGPK 的比對鍵 → replace(from → to):新句放在舊句前面,舊句留著標 superseded
 *   (2026-12-11 1.0.0.1 起,原本是直接換掉;舊版剪貼簿樣本與中英成對測試靠舊句,留著沒有壞處)。
 * - key 只在舊版出現(GGPK 拿掉了):列在 remove。只報告、不自動刪(matcher 只加不刪是專案規則)。
 * 只處理有交易站 id 的詞綴(id 在 tradeStats 找得到):沒有 id 搜不到,改了也沒有用。新舊版相同 → 全部空。
 * @param {{ enStats: any[], zhStats: any[], ggpkOld: Array<{key:string,en:string,zh:string}>, ggpkNew: Array<{key:string,en:string,zh:string}>, tradeStats: Array<{id:string}> }} o
 * @returns {{ adds: any[], replace: any[], remove: any[] }}
 */
export function planGeneric ({ enStats, zhStats, ggpkOld, ggpkNew, tradeStats }) {
  // 1.0.0.1 起 GGPK 句子帶關鍵字標記「[Sprint]」「[Projectile|投射物]」,剪貼簿印的是去掉標記的字 → 比對前先去掉
  const plain = (/** @type {{key:string,en:string,zh:string}} */ r) => ({ ...r, en: stripGgpkMarkup(r.en), zh: stripGgpkMarkup(r.zh) })
  ggpkOld = ggpkOld.map(plain)
  ggpkNew = ggpkNew.map(plain)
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
      // 已換過(新句在、舊句標 superseded)不再列
      const done = enStats.some(s => s.ref === ref && s.matchers.some((/** @type {any} */ m) => m.string === n.en) && s.matchers.some((/** @type {any} */ m) => m.string === o.en && m.superseded))
      if (o.en !== n.en && !done) plan.replace.push({ lang: 'en', ref, from: o.en, to: n.en })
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
      if (!stat.matchers.some((/** @type {any} */ m) => m.string === r.to)) {
        const { superseded, ...rest } = from
        stat.matchers.splice(stat.matchers.indexOf(from), 0, { ...rest, string: r.to })
      }
      if (from.superseded) continue
      from.superseded = true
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
  // 同文找不到時的後援:交易站把 # 寫成數字(1.0.0.5:`explicit.stat_175767143`「Recover 4 Life for every # …」換成
  // `explicit.stat_2262081212`「… for every 0.5 …」)。只收同類型、沒被任何詞綴用掉的 id,候選要唯一
  const used = new Set(enStats.flatMap(s => Object.values(s.trade?.ids ?? {}).flat().map(id => String(id).split('|')[0])))
  const NUM = '[+-]?\\d+(?:\\.\\d+)?'
  const literalCands = (/** @type {Set<string>} */ texts, /** @type {string} */ type) => {
    const res = [...texts].filter(t => t.includes('#')).map(t => new RegExp(`^${t.split('#').map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(NUM)}$`))
    if (!res.length) return []
    return [...new Set(tradeStats.filter(e => !e.id.includes('|') && typeOf(e.id) === type && !used.has(e.id) &&
      res.some(re => re.test(cmpKey(e.text.replace(/ \(Local\)$/, ''))))).map(e => e.id))]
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
      let cands = [...new Set([...texts].flatMap(t => byTypeText.get(`${typeOf(bare)}\n${t}`) ?? []))]
      if (!cands.length) cands = literalCands(texts, typeOf(bare))
      if (cands.length === 1) replace[bare] = cands[0]
      else {
        remove.add(bare)
        if (cands.length > 1) rejects.push({ id: bare, ref: stat.ref, reason: 'ambiguous', candidates: cands })
      }
    }
  }
  const fill = planFillIds({ enStats, tradeStats: tradeStats.filter(e => !e.id.includes('|')) })
  for (const [ref, byType] of Object.entries(planSameHashIds({ enStats, tradeStats }))) {
    fill[ref] ??= {}
    for (const [type, ids] of Object.entries(byType)) fill[ref][type] = [...new Set([...(fill[ref][type] ?? []), ...ids])]
  }
  return { replace, remove: [...remove], rejects, fill }
}

/**
 * 補 id(同雜湊另一種類型):詞綴已有 `<類型>.stat_H`,交易站另有同一個 stat_H 的別種類型
 * (1.0.0.1:`fractured.stat_731781020` 藥劑每秒充能、`rune.stat_1992191903` 標記技能等級),文字與詞綴相同、
 * 沒被任何詞綴用掉,且這個雜湊只屬於這一條詞綴 → 掛上。選項型 id(`|N`)只收選項型詞綴(`trade.option`)的:
 * 選項 N 的文字要等於 value N 的寫法,掛上的是不帶 `|N` 的 id(2026-12-14:`fractured.stat_264262054|4` Legacy of Diamond)。
 * @param {{ enStats: any[], tradeStats: Array<{ id: string, text: string }> }} input
 * @returns {Record<string, Record<string, string[]>>} ref → 類型 → 要加的 id
 */
export function planSameHashIds ({ enStats, tradeStats }) {
  const hashOf = (/** @type {string} */ id) => id.slice(id.indexOf('.') + 1)
  const typeOf = (/** @type {string} */ id) => id.slice(0, id.indexOf('.'))
  const used = new Set(enStats.flatMap(s => Object.values(s.trade?.ids ?? {}).flat().map(id => String(id).split('|')[0])))
  /** @type {Map<string, any[]>} */
  const owners = new Map()
  for (const s of enStats) {
    for (const h of new Set(Object.values(s.trade?.ids ?? {}).flat().map(id => hashOf(String(id).split('|')[0])))) {
      owners.set(h, [...(owners.get(h) ?? []), s])
    }
  }
  /** @type {Record<string, Record<string, string[]>>} */
  const out = {}
  for (const e of tradeStats) {
    const [id, option] = e.id.split('|')
    if (id.startsWith('pseudo.') || used.has(id)) continue
    const own = owners.get(hashOf(id))
    if (own?.length !== 1) continue
    const stat = own[0]
    if (option !== undefined) {
      const match = stat.trade.option && (stat.matchers ?? []).some((/** @type {any} */ m) => m.value === Number(option) && cmpKey(m.string) === cmpKey(e.text))
      const list = match ? ((out[stat.ref] ??= {})[typeOf(id)] ??= []) : undefined
      if (list && !list.includes(id)) list.push(id)
      continue
    }
    const texts = new Set([cmpKey(stat.ref), ...(stat.matchers ?? []).map((/** @type {any} */ m) => cmpKey(m.string))])
    if (!texts.has(cmpKey(e.text.replace(/ \((?:Local|Global)\)$/, '')))) continue
    ;((out[stat.ref] ??= {})[typeOf(e.id)] ??= []).push(e.id)
  }
  return out
}

/**
 * 套用 planTradeIds 到一份 stats.ndjson 文字(兩語 trade.ids 相同,同一份計畫兩語各套一次)。只改有變動的列(PoE2 格式重新序列化),保留行尾。
 * 替換後與同類型既有 id 重複的去重;某類型清空時**留下空清單**(2026-12-11:解析器看「這個類型的鍵在不在」決定認不認得,
 * 拿掉鍵 = 詞綴變成未解析;空清單 = 認得但不送查詢,同 PoE1 規則 34)。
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
          ids[type] = next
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

// ---------------------------------------------------------------------------
// 物品規則(2026-12-11,PoE2 1.0 開季):items.ndjson 的名稱跟著 GGPK,交易站有、資料沒有的物品補列。
// GGPK = scripts/poe2-season/dump_items.py 的輸出(版本庫最新兩個完整版本 + 新版抽取快取)。

const DNT = (/** @type {string} */ s) => /^\[DNT/.test(s)
/**
 * 物品繁中名的實機修正(逐條列依據):GGPK 還沒有譯名、遊戲已經印繁中的(線上修補帶來的翻譯,本機 GGPK 沒有)。
 * 在規則 P6 之後套用;GGPK 之後有了一樣的譯名就是重複,不同的話以這裡為準(要人工看)。
 */
export const EXTRA_ITEM_ZH = [
  { refName: 'Caged Mammoth', zh: '囚籠猛獸', evidence: 'GitHub issue #139 #140 #143 #144 實機剪貼簿(GGPK 1.0.0.3.3 words 沒有繁中,資料原本是英文名)' }
]
/** 交易站物品群組(查價會遇到的;sanctum / wombgift / map 另有處理,不在這裡補) */
export const TRADE_ITEM_GROUPS = ['accessory', 'armour', 'weapon', 'flask', 'jewel', 'currency', 'gem']
/** GGPK 物品種類 → 資料的 craftable.category,資料本身推不出來時用(寶石類資料用的名字與 GGPK 不同) */
// AssassinCoin:1.0 普洛斯彼羅之幣(交易站沒有類別,以底材名查)。TrapTool:1.0.0.2 新武器種類「陷阱」,資料還沒有任何一列可投票(交易站類別 weapon.trap,parser ItemCategory.Trap)
const CATEGORY_FALLBACK = { 'Meta Skill Gem': 'MetaSkillGem', 'Active Skill Gem': 'Active Skill Gem', 'Support Skill Gem': 'Support Skill Gem', TrapTool: 'Trap', AssassinCoin: 'AssassinCoin' }
const GEM_CATEGORIES = new Set(['Active Skill Gem', 'Support Skill Gem', 'MetaSkillGem'])

/**
 * 規則 P6:物品改名與繁中名(依 GGPK 的語言無關鍵)。
 * - 底材 / 寶石(ITEM、GEM):資料的英文名 = 舊版某個 Metadata Id 的名字 → 換成同一個 Id 新版的英文與繁中名
 *   (1.0 雙手劍、輔助寶石大量改名;名字互換的(Falchion ↔ Dark Blade)照 Id 各自換,不會亂)。
 *   舊版找不到時,英文名等於新版某個 Id 的名字 → 只對齊繁中名。同名多個 Id 但新名不一致 → 不動。
 * - 傳奇(UNIQUE):words 以內部名 Text 為鍵,顯示名 Text2 改了就跟著換(Kingsguard → The Biting Gale)。
 *   unique.base 跟著底材改名。
 * - 改名後與既有列撞名(三種穿透輔助併成 Elemental Penetration)→ 只換第一列,其餘不動、列進 merged。
 * - [DNT 開頭的新名一律不換(遊戲裡拿不到)。
 * @param {{ items: any[], zhItems: any[], ggpk: any, tradeUniques: Set<string> }} o  items / zhItems = 英文 / 繁中 items.ndjson 的列(逐列對應);
 *   tradeUniques = 交易站傳奇的「名字|底材」
 * @returns {{ edits: Map<number, { refName?: string, zh?: string, base?: string }>, merged: string[], rejects: string[] }}
 */
export function planItemNames ({ items, zhItems, ggpk, tradeUniques }) {
  const { bases, words } = ggpk
  /** @param {Record<string, {en:string,zh:string}>} m */
  const byEn = m => {
    /** @type {Map<string, string[]>} */ const r = new Map()
    for (const [id, v] of Object.entries(m)) { if (!r.has(v.en)) r.set(v.en, []); r.get(v.en)?.push(id) }
    return r
  }
  const oldBy = byEn(bases.old); const newBy = byEn(bases.new)
  const oldWord = byEn(words.old); const newWord = byEn(words.new)
  /** @param {string[]} ids @param {Record<string, {en:string,zh:string}>} to */
  const same = (ids, to) => {
    const v = ids.map(i => to[i]).filter(Boolean)
    return v.length && v.every(x => x.en === v[0].en && x.zh === v[0].zh) ? v[0] : null
  }
  /** 底材英文名 → 新版名(給 unique.base 用) */
  /** @type {Map<string, string>} */ const baseRename = new Map()
  for (const [en, ids] of oldBy) {
    const n = same(ids.filter(i => bases.new[i]), bases.new)
    if (n && n.en !== en && !DNT(n.en)) baseRename.set(en, n.en)
  }
  const rejects = []
  // 第一輪:每列的目標名字
  const targets = items.map((r, i) => {
    if (!r.refName) return null
    if (r.namespace === 'UNIQUE') {
      // 已是新版名字 → 只看繁中;否則找舊版顯示名,再退回內部名(The Immortan 在 0.5.5.10 已顯示 The Road Warrior)
      const key = newWord.get(r.refName) ?? oldWord.get(r.refName) ?? (words.new[r.refName] ? [r.refName] : null)
      return key && key.length === 1 ? (words.new[key[0]] ?? null) : null
    }
    if (r.namespace !== 'ITEM' && r.namespace !== 'GEM') return null
    // 已是新版名字(繁中也對得上)→ 不動:名字互換時(Falchion ↔ Dark Blade)舊版名會指到另一個 Id,重跑會換回去
    // (同一個英文名在新版可以有兩個繁中名:Studded Boots = 鉚釘長靴 / 鑲釘長靴,任一個對得上就算)
    const cur = (newBy.get(r.refName) ?? []).map(id => bases.new[id]).find(v => v.zh === zhItems[i].name)
    if (cur) return cur
    const old = (oldBy.get(r.refName) ?? []).filter(id => bases.new[id])
    const t = old.length ? same(old, bases.new) : same(newBy.get(r.refName) ?? [], bases.new)
    if (old.length && !t) rejects.push(`${r.refName}:舊版同名的 Id 在新版名字不一致`)
    return t && !DNT(t.en) ? t : null
  })
  // 第二輪:改名後的最終名字撞在一起(三種穿透 → Elemental Penetration)只留第一列;名字互換(Falchion ↔ Dark Blade)不算撞
  const keyOf = (/** @type {any} */ r, /** @type {string} */ name) => `${r.namespace}|${name}|${r.unique?.base ?? ''}`
  /** @type {Map<string, number>} */ const final = new Map()
  const merged = []
  items.forEach((r, i) => {
    if (!r.refName) return
    const t = targets[i]
    const k = keyOf(r, t?.en ?? r.refName)
    if (!final.has(k)) { final.set(k, i); return }
    if (t && t.en !== r.refName) { merged.push(`${r.refName} → ${t.en}(已有同名列,不換)`); targets[i] = null; final.set(keyOf(r, r.refName), i) }
  })
  /** @type {Map<number, any>} */ const edits = new Map()
  items.forEach((r, i) => {
    const t = targets[i]; const e = {}
    if (t) {
      if (t.en !== r.refName) { e.refName = t.en; e.zh = t.zh } else if (zhItems[i].name !== t.zh) e.zh = t.zh
    }
    // 傳奇的底材:同樣有互換,以交易站為準 —— 現在的「名字|底材」交易站沒有、改名後的有才換
    const nb = r.unique?.base && baseRename.get(r.unique.base)
    const name = e.refName ?? r.refName
    if (nb && !tradeUniques.has(`${name}|${r.unique.base}`) && tradeUniques.has(`${name}|${nb}`)) e.base = nb
    if (Object.keys(e).length) edits.set(i, e)
  })
  return { edits, merged, rejects }
}

/**
 * 規則 P7:交易站(國際服 /api/trade2/data/items)列出、資料沒有的物品補一列(P6 改名之後再看)。
 * - 底材 / 寶石:英文名 = 交易站 type,在 GGPK 新版唯一(排除 [DNT)→ 繁中名、物品種類、格子、標籤取 GGPK;
 *   物品種類 → craftable.category 由資料現有列推(同一種類的列用的名字),推不出就拒收。圖示沒有來源(%NOT_FOUND%)。
 * - 傳奇:名字在 words 新版唯一 → 繁中名;底材 = 交易站 type,標籤 / 格子抄資料裡的那個底材列;底材沒有就拒收。
 * @param {{ items: any[], ggpk: any, tradeItems: Array<{id:string, entries:Array<{name?:string,type:string}>}> }} o
 * @returns {{ rows: Array<{ en: any, zh: any }>, rejects: string[] }}
 */
export function planNewItems ({ items, ggpk, tradeItems }) {
  const { bases, words, info } = ggpk
  const refs = new Set(items.filter(r => r.namespace !== 'UNIQUE').map(r => r.refName))
  const uniq = new Set(items.filter(r => r.namespace === 'UNIQUE').map(r => `${r.refName}|${r.unique.base}`))
  /** @type {Map<string, any>} */ const baseRow = new Map(items.filter(r => r.namespace === 'ITEM').map(r => [r.refName, r]))
  // 物品種類 → category:資料列的英文名在 GGPK 新版唯一時投票
  /** @type {Map<string, Map<string, number>>} */ const votes = new Map()
  const newBy = new Map()
  for (const [id, v] of Object.entries(bases.new)) { if (!newBy.has(v.en)) newBy.set(v.en, []); newBy.get(v.en).push(id) }
  for (const r of items) {
    const ids = r.craftable && newBy.get(r.refName)
    if (!ids || ids.length !== 1) continue
    const cls = info[ids[0]]?.cls
    if (!cls) continue
    if (!votes.has(cls)) votes.set(cls, new Map())
    const m = votes.get(cls); m?.set(r.craftable.category, (m.get(r.craftable.category) ?? 0) + 1)
  }
  /** @param {string} cls */
  const category = cls => {
    const m = votes.get(cls)
    if (m) return [...m].sort((a, b) => b[1] - a[1])[0][0]
    return CATEGORY_FALLBACK[/** @type {keyof typeof CATEGORY_FALLBACK} */ (cls)] ?? null
  }
  const wordBy = new Map()
  for (const v of Object.values(words.new)) { if (!wordBy.has(v.en)) wordBy.set(v.en, []); wordBy.get(v.en).push(v) }
  const rows = []; const rejects = []
  const entries = tradeItems.filter(g => TRADE_ITEM_GROUPS.includes(g.id)).flatMap(g => g.entries)
  // 先補底材、再補傳奇(傳奇的底材可能是這一輪才補的,例:Radiant Grief 的 Runemastered Lace Hood)
  for (const e of [...entries.filter(e => !e.name), ...entries.filter(e => e.name)]) {
    {
      if (e.name) {
        if (uniq.has(`${e.name}|${e.type}`)) continue
        const w = wordBy.get(e.name) ?? []
        const base = baseRow.get(e.type)
        if (w.length !== 1 || new Set(w.map(x => x.zh)).size !== 1) { rejects.push(`傳奇 ${e.name}:words 找不到唯一的名字`); continue }
        if (!base) { rejects.push(`傳奇 ${e.name}:資料沒有底材 ${e.type}`); continue }
        const row = { namespace: 'UNIQUE', unique: { base: e.type }, icon: '%NOT_FOUND%', tags: base.tags, w: base.w, h: base.h }
        rows.push({ en: { name: e.name, refName: e.name, ...row }, zh: { name: w[0].zh ?? e.name, refName: e.name, ...row } })
        uniq.add(`${e.name}|${e.type}`)
        continue
      }
      if (refs.has(e.type)) continue
      const found = (newBy.get(e.type) ?? []).filter(id => !DNT(bases.new[id].en) && info[id])
      // 同名的任務物品版本(瑟薇拉圖印)→ 有一般版本就用一般版本
      const ids = found.some(id => !id.includes('/QuestItems/')) ? found.filter(id => !id.includes('/QuestItems/')) : found
      const zhs = new Set(ids.map(id => bases.new[id].zh))
      // 符鍛 / 符煉:同一個英文名可以有兩個繁中名(Runemastered Vampiric Longsword)→ 各一列,名稱索引以 refName::name 為鍵
      if (!ids.length || (zhs.size !== 1 && !FORGED.test(e.type))) { rejects.push(`${e.type}:GGPK 找不到唯一的底材(${ids.length} 個 Id)`); continue }
      const it = info[ids[0]]
      const cat = category(it.cls)
      if (!cat) { rejects.push(`${e.type}:物品種類 ${it.cls} 對不到資料的 category`); continue }
      const gem = GEM_CATEGORIES.has(cat)
      const row = { namespace: gem ? 'GEM' : 'ITEM', icon: '%NOT_FOUND%', tags: it.tags, craftable: { category: cat }, w: it.w, h: it.h, ...(gem ? { gem: { awakened: false, transfigured: false } } : {}) }
      for (const zh of zhs) rows.push({ en: { name: e.type, refName: e.type, ...row }, zh: { name: zh ?? e.type, refName: e.type, ...row } }) // 遊戲還沒翻譯 → 繁中客戶端顯示英文名
      refs.add(e.type)
      if (!gem) baseRow.set(e.type, row)
    }
  }
  return { rows, rejects }
}

const FORGED = /^Rune(forged|mastered) /

/**
 * 規則 P17:符鍛 / 符煉底材(Runeforged / Runemastered)不等交易站。交易站有人掛才會列出新底材,等清單 = 每種都要有人
 * 撿到、查不了價、回報才補;GGPK 已有完整名單 → 直接當成 P7 的候選(種類 / 格子 / 繁中名照 P7 取)。其他沒上架的底材不收:
 * 多半是沒開放的(爪、Four*Unique*、Demigods)。
 * @param {{ bases: any, info: any }} ggpk
 */
export function forgedBases ({ bases, info }) {
  return [...new Set(Object.entries(bases.new).filter(([id, v]) => info[id] && FORGED.test(v.en ?? '')).map(([, v]) => v.en))].map(type => ({ type }))
}

/**
 * 規則 P26:官方通貨交易所買賣得到(`exchange-ids.json`)、資料沒有的物品也當 P7 的候選 —— 交易站清單要有人掛單才會列出
 * (2026-12-19:Mark of Silas、Thaumaturgic Flux Level 5–7)。名稱 / 種類照 P7 取自 GGPK;帶等級的沿用同系列的圖示。
 * @param {Record<string, string[]>} ids @param {any[]} items
 */
export function exchangeOnlyItems (ids, items) {
  const refs = new Set(items.map(r => r.refName))
  return Object.keys(ids).filter(n => !refs.has(n)).map(type => ({ type }))
}
const LEVELLED = /^(.+) \(Level \d+\)$/
/** @param {string} refName @param {any[]} items */
export function siblingIcon (refName, items) {
  const base = LEVELLED.exec(refName)?.[1]
  if (!base) return undefined
  const icons = new Set(items.filter(r => LEVELLED.exec(r.refName)?.[1] === base && r.icon !== '%NOT_FOUND%').map(r => r.icon))
  return icons.size === 1 ? [...icons][0] : undefined
}

/**
 * 把 P6 / P7 寫進 items.ndjson。改名只動 name / refName / unique.base 三個字串(逐字替換,不重新序列化:
 * 列裡有 Python 浮點 `4.0`,JSON.parse 再寫回會變 4);新列以 pyDumps 接在檔尾(索引由 make-index-files 重建)。
 * @param {string} fileText @param {'en'|'cmn-Hant'} lang
 * @param {{ edits: Map<number, { refName?: string, zh?: string, base?: string, icon?: string, tradeTag?: string | null }>, rows: Array<{ en: any, zh: any }> }} plan
 */
export function applyItemPlan (fileText, lang, { edits, rows }) {
  const eol = fileText.includes('\r\n') ? '\r\n' : '\n'
  const lines = fileText.split(eol)
  let i = -1
  const out = lines.map(l => {
    if (!l.trim()) return l
    i++
    const e = edits.get(i)
    // 以前補的列在 GGPK 還沒有繁中名時寫成 null → 用英文名
    if (!e) return l.replace(/^\{"name": null, "refName": ("[^"]*")/, '{"name": $1, "refName": $1')
    const r = JSON.parse(l)
    const sub = (/** @type {string} */ s, /** @type {string} */ field, /** @type {string} */ from, /** @type {string} */ to) => {
      const a = `${JSON.stringify(field)}: ${pyDumps(from)}`
      if (!s.includes(a)) throw new Error(`items 第 ${i} 列找不到 ${a}`)
      return s.replace(a, `${JSON.stringify(field)}: ${pyDumps(to)}`)
    }
    let s = l
    const name = lang === 'en' ? e.refName : e.zh
    if (name && name !== r.name) s = sub(s, 'name', r.name, name)
    if (e.refName) s = sub(s, 'refName', r.refName, e.refName)
    if (e.base) s = sub(s, 'base', r.unique.base, e.base)
    if (e.icon) s = sub(s, 'icon', r.icon, e.icon)
    if (e.tradeTag !== undefined) {
      s = s.replace(/, "tradeTag": "[^"]*"/, '')
      if (e.tradeTag) s = s.replace(/"tags": \[[^\]]*\]/, m => `${m}, "tradeTag": ${pyDumps(e.tradeTag)}`)
    }
    return s
  })
  const tail = rows.map(r => pyDumps(lang === 'en' ? r.en : r.zh))
  while (out.length && !out[out.length - 1].trim()) out.pop()
  return [...out, ...tail].join(eol) + eol
}

/**
 * 物品改名後跟著改 `data/poe2/item-drop.json`(相關物品)的 id。
 * id 格式:`ITEM::<refName>`、`GEM::<refName>`、`UNIQUE::<refName> // <底材>`。
 * `pairs` = 同一列改名前後(`applyItemPlan` 原地改列,所以英文資料同一個列號就是同一個物品)。
 * 只換整個字串完全相同的 id,檔案其餘位元組不動。
 * @param {string} text item-drop.json 原文
 * @param {Array<[any, any]>} pairs [改名前的列, 改名後的列]
 * @returns {{ text: string, renamed: string[] }}
 */
export function renameItemDropIds (text, pairs) {
  /** @param {any} r */
  const idOf = r => r.namespace === 'UNIQUE' ? `UNIQUE::${r.refName} // ${r.unique?.base}` : `${r.namespace}::${r.refName}`
  /** @type {Map<string, string>} */
  const map = new Map()
  for (const [a, b] of pairs) {
    const from = idOf(a)
    const to = idOf(b)
    if (from !== to && !map.has(from)) map.set(from, to)
  }
  /** @type {string[]} */
  const renamed = []
  const out = text.replace(/"((?:ITEM|GEM|UNIQUE)::(?:[^"\\]|\\.)*)"/g, (m, id) => {
    const key = JSON.parse(`"${id}"`)
    const to = map.get(key)
    if (to === undefined) return m
    renamed.push(`${key} → ${to}`)
    return JSON.stringify(to)
  })
  return { text: out, renamed }
}

/**
 * 規則 P9(2026-12-11,1.0.0.1):組合句的交易站文字變了、資料還是舊寫法 → 兩語補新寫法、舊句標 superseded。
 * GGPK 裡沒有整句(前綴是另外接上的),規則 A / B 都比不到:
 * - `Bonded: <子句>`(繁中「命定: <子句>」):子句在 GGPK 新版有一句(轉成 matcher 寫法)等於交易站子句 → 繁中子句取同一列;
 * - `Grants Skill: Level # <技能>`(繁中「賦予技能: 等級 # <技能>」):技能名是資料裡的寶石(GEM)英文名 → 繁中取同一列的寶石名;
 *   不是寶石的(傳奇專屬技能 Spiralling Conspiracy)取 GGPK activeskills 顯示名(英文唯一對到一個繁中才收)。
 * 只看交易站 id 在這一列、交易站文字(去 (Local))不在這一列英文 matcher 裡的;判不準不動。
 * @param {{ enStats: any[], zhStats: any[], tradeStats: Array<{id:string,text:string}>, ggpkNew: Array<{en:string,zh:string}>, enItems: any[], zhItems: any[], skills?: Array<{en:string,zh:string}>, toMatcherText: (t: string) => string }} o
 */
export function planPrefixedTexts ({ enStats, zhStats, tradeStats, ggpkNew, enItems, zhItems, skills = [], toMatcherText }) {
  const PREFIX = [
    { en: 'Bonded: ', zh: '命定: ', kind: 'ggpk' },
    { en: 'Small Passive Skills in Radius also grant ', zh: '範圍內小型天賦也會賦予 ', kind: 'ggpk' },
    { en: 'Notable Passive Skills in Radius also grant ', zh: '範圍內核心天賦也會賦予 ', kind: 'ggpk' },
    { en: 'Grants Skill: Level # ', zh: '賦予技能: 等級 # ', kind: 'gem' }
  ]
  /** @type {Map<string, string[]>} */ const zhByEn = new Map()
  for (const r of ggpkNew) {
    if (!r.en) continue
    const k = toMatcherText(r.en)
    // 遊戲還沒翻譯(繁中空的)→ 繁中客戶端印英文子句
    zhByEn.set(k, [...new Set([...(zhByEn.get(k) ?? []), toMatcherText(r.zh || r.en)])])
  }
  /** @type {Map<string, string>} */ const gemZh = new Map()
  /** @type {Map<string, Set<string>>} */ const skillZh = new Map()
  for (const k of skills) if (k.en && k.zh) skillZh.set(k.en, new Set([...(skillZh.get(k.en) ?? []), k.zh]))
  for (const [en, zh] of skillZh) if (zh.size === 1) gemZh.set(en, [...zh][0])
  enItems.forEach((r, i) => { if (r.namespace === 'GEM' && zhItems[i]?.refName === r.refName) gemZh.set(r.refName, zhItems[i].name) })
  const byId = new Map()
  for (const e of tradeStats) if (!e.id.includes('|')) byId.set(e.id, e.text.replace(/ \(Local\)$/, ''))
  const adds = []
  const rejects = []
  for (const stat of enStats) {
    const p = PREFIX.find(x => stat.ref.startsWith(x.en))
    if (!p) continue
    const have = new Set(stat.matchers.map((/** @type {any} */ m) => m.string))
    const texts = [...new Set(Object.values(stat.trade?.ids ?? {}).flat().map(id => byId.get(id)).filter(Boolean))]
    if (!texts.length || texts.some(t => have.has(t))) continue
    if (texts.length !== 1 || !texts[0].startsWith(p.en)) { rejects.push(`${stat.ref}:交易站文字 ${JSON.stringify(texts)}`); continue }
    const sub = texts[0].slice(p.en.length)
    const zhSub = p.kind === 'gem' ? (gemZh.get(sub) ? [gemZh.get(sub)] : []) : (zhByEn.get(sub) ?? [])
    if (zhSub.length !== 1) { rejects.push(`${stat.ref}:${sub} 的繁中${zhSub.length ? '不唯一' : '找不到'}`); continue }
    const zhRow = zhStats.find(s => s.ref === stat.ref)
    const liveEn = stat.matchers.filter((/** @type {any} */ m) => !m.superseded && m.value === undefined && !m.negate)
    const liveZh = (zhRow?.matchers ?? []).filter((/** @type {any} */ m) => !m.superseded && m.value === undefined && !m.negate)
    adds.push({ lang: 'en', ref: stat.ref, matcher: { string: texts[0] }, ...(liveEn.length === 1 ? { supersedes: liveEn[0].string } : {}) })
    const zh = p.zh + zhSub[0]
    if (!zhRow?.matchers.some((/** @type {any} */ m) => m.string === zh)) {
      adds.push({ lang: 'cmn-Hant', ref: stat.ref, matcher: { string: zh }, ...(liveZh.length === 1 ? { supersedes: liveZh[0].string } : {}) })
    }
  }
  return { adds, rejects }
}

/**
 * 繁中詞綴寫錯(對到另一條詞綴的句子)的逐條修正。只在該列有這個舊句時換掉;依據逐條寫。
 * - Strike 技能寶石等級:資料的繁中寫成「風暴」(GGPK 1.0.0.1 strike_skill_gem_level_+ 是「打擊」,「風暴」是 storm_skill_gem_level_+),
 *   1.0 交易站新開 Storm 的符文 id 後,繁中「#全部風暴技能寶石等級」會被認成打擊。
 */
export const ZH_STAT_FIXES = [
  { ref: '# to Level of all Strike Skill Gems', from: '#全部風暴技能寶石等級', to: '#全部打擊技能寶石等級' }
]
/** @param {string} fileText */
export function applyZhStatFixes (fileText, fixes = ZH_STAT_FIXES) {
  const eol = fileText.includes('\r\n') ? '\r\n' : '\n'
  let n = 0
  const out = fileText.split(eol).map(line => {
    if (!line.trim()) return line
    const stat = JSON.parse(line)
    let changed = false
    for (const f of fixes) {
      if (f.ref !== stat.ref) continue
      for (const m of stat.matchers ?? []) if (m.string === f.from) { m.string = f.to; changed = true; n++ }
    }
    return changed ? pyDumps(stat) : line
  }).join(eol)
  return { text: out, changed: n }
}

/**
 * 規則 P10(2026-12-11,1.0.0.1 交易站重新調查):交易站有、資料完全沒有的詞綴 → 新增一列(兩語)。
 * 先用 PoE1 規則 4 `planNewStats`(GGPK 新版有同文字、繁中不與既有句同形;PoE2 不分新舊 stat:舊 stat 這季才給 rune / explicit id 的也收),
 * 再補它擋掉的三種:
 * - 英文逐字等於別列的固定值寫法(帶 value 的 matcher;1.0 Hrimnor 的「Slam Skills you use yourself cause an additional Aftershock」
 *   原本是機率詞綴 100% 的寫法,1.0 那條只剩 Surpassing 句)→ 新增並把舊列那個固定值寫法刪掉(`drops`);
 * - 只差寫死數字的同形句(Recover 4 Life / 舊的 Recover 1 Life;解析器先試保留原數字,精確句先比中);
 * - 組合句(GGPK 沒有整句,前綴另外接):「Small Passive Skills in Radius also grant <子句>」→「範圍內小型天賦也會賦予 <子句>」、
 *   「Bonded: <子句>」→「命定: <子句>」(子句在 GGPK 新版),「Grants Skill: Level # <技能>」→「賦予技能: 等級 # <技能>」
 *   (技能名查 `names`:資料的寶石列 + GGPK activeskills,英文唯一對到一個繁中才收;1.0.0.2 Sand Blink)。
 * 選項型 id(`id|N`)不收;繁中不唯一 / 逐字撞到既有句的拒收。
 * 英文逐字等於既有詞綴現行寫法的另一個 id(雜湊不同、遊戲文字相同,解析分不出來)→ `twins` 掛到那一列(兩語都掛,查詢成 count 群組)。
 * @param {{ enStats: any[], zhStats: any[], ggpkNew: any[], tradeStats: any[], names?: Map<string, string>, planNewStats: Function, toMatcherText: (t: string) => string, cmpKey: (t: string) => string, betterOf: (t: string) => number }} o
 */
export function planNewTradeStats ({ enStats, zhStats, ggpkNew, tradeStats, names = new Map(), planNewStats, toMatcherText, cmpKey, betterOf }) {
  const base = planNewStats({ enStats, zhStats, ggpkOld: [], ggpkNew, tradeStats }).filter((/** @type {any} */ r) => !Object.values(r.ids).flat().some(id => String(id).includes('|')))
  const used = new Set(enStats.flatMap(s => Object.values(s.trade?.ids ?? {}).flat()))
  for (const r of base) for (const id of Object.values(r.ids).flat()) used.add(id)
  /** @type {Map<string, Set<string>>} */ const zhOf = new Map()
  for (const r of ggpkNew) {
    if (!r.zh || !r.en) continue
    const k = cmpKey(r.en)
    ;(zhOf.get(k) ?? zhOf.set(k, new Set()).get(k)).add(toMatcherText(r.zh).trim())
  }
  // 遊戲還沒翻譯的新句(GGPK 繁中是空的)→ 繁中客戶端印英文
  for (const r of base) if (!r.zh.length) r.zh = r.en.map((/** @type {any} */ m) => ({ ...m }))
  /** @type {Map<string, { stat: any, m: any }>} */ const zhExact = new Map()
  for (const s of zhStats) for (const m of s.matchers ?? []) zhExact.set(m.string, { stat: s, m })
  /** @type {Map<string, { ref: string, m: any }>} */ const enExact = new Map()
  for (const s of enStats) for (const m of s.matchers ?? []) if (!m.superseded) enExact.set(m.string, { ref: s.ref, m })
  const PREFIXES = [
    { en: 'Small Passive Skills in Radius also grant ', zh: '範圍內小型天賦也會賦予 ' },
    { en: 'Notable Passive Skills in Radius also grant ', zh: '範圍內核心天賦也會賦予 ' },
    { en: 'Bonded: ', zh: '命定: ' },
    { en: 'Grants Skill: Level # ', zh: '賦予技能: 等級 # ', name: true }
  ]
  const rows = [...base]
  /** @type {Record<string, Record<string, string[]>>} */ const twins = {}
  /** @type {any[]} */ const adds = []
  /** @type {any[]} */ const drops = []
  const rejects = []
  for (const e of tradeStats) {
    if (e.id.includes('|') || e.id.startsWith('pseudo.') || used.has(e.id)) continue
    const text = e.text.replace(/ \(Local\)$/, '')
    // 同一句的另一種類型 id(explicit / fractured / desecrated)→ 併進已規劃的那一列
    const same = rows.find(r => r.ref === text)
    if (same) {
      const type = e.id.slice(0, e.id.indexOf('.'))
      if (!(same.ids[type] ??= []).includes(e.id)) same.ids[type].push(e.id)
      used.add(e.id)
      continue
    }
    // 英文逐字等於既有詞綴的現行寫法、雜湊不同(1.0.0.2:同一句「#% increased Critical Hit Chance」兩個 stat)→ 掛在那一列、查詢兩個都送
    const twin = enExact.get(text)
    if (twin && twin.m.value === undefined && !twin.m.negate) {
      const type = e.id.slice(0, e.id.indexOf('.'))
      ;((twins[twin.ref] ??= {})[type] ??= []).push(e.id)
      used.add(e.id)
      continue
    }
    const pre = PREFIXES.find(p => text.startsWith(p.en))
    const rest = pre ? text.slice(pre.en.length) : text
    const zhs = pre?.name
      ? (names.get(rest) ? [pre.zh + names.get(rest)] : [])
      : [...(zhOf.get(cmpKey(rest)) ?? [])].map(z => pre ? pre.zh + z : z)
    if (!zhs.length) continue
    // 同一句英文 GGPK 有好幾種繁中 → 都收(第一句當現行、其餘 superseded);其中有別列在用的就不收
    if (zhs.length > 1 && zhs.some(z => zhExact.has(z))) { rejects.push(`${e.id} ${text}:繁中不唯一 ${zhs.join(' / ')}`); continue }
    const clash = enExact.get(text)
    const taken = zhExact.get(zhs[0])
    if (taken) {
      const dead = !Object.values(taken.stat.trade?.ids ?? {}).flat().length
      if (dead && taken.stat.matchers.length > 1 && !clash) {
        // 那一列的 id 交易站已拿掉(規則 P4 留空清單)= 這條是接手的新 stat → 繁中句讓給新列
        drops.push({ lang: 'cmn-Hant', ref: taken.stat.ref, string: zhs[0], value: taken.m.value })
        // 英文的舊寫法(superseded,不在 enExact)也要讓,否則英文物品仍解析到沒有 id 的那一列
        const old = enStats.find(s => s.ref === taken.stat.ref)?.matchers.find((/** @type {any} */ m) => m.string === text)
        if (old) drops.push({ lang: 'en', ref: taken.stat.ref, string: text, value: old.value })
      } else if (!dead && !clash && taken.m.value === undefined && !taken.m.negate) {
        // 遊戲繁中本身同字(「風暴技能上限」與「技能上限」)→ 併進那一列:英文加寫法、查詢兩個 id 都送
        const type = e.id.slice(0, e.id.indexOf('.'))
        ;((twins[taken.stat.ref] ??= {})[type] ??= []).push(e.id)
        adds.push({ lang: 'en', ref: taken.stat.ref, matcher: { string: text, superseded: true } })
        used.add(e.id)
        continue
      } else if (taken.stat.trade?.option && taken.m.superseded && taken.m.value !== undefined && clash?.m.advanced) {
        // 隨機基石詞綴(#(Ancestral Bond-Zealot's Oath))借用的一般句 → 讓給獨立的基石詞綴(同 Blood Magic;英文的選項另有進階寫法,不動)
        drops.push({ lang: 'cmn-Hant', ref: taken.stat.ref, string: zhs[0], value: taken.m.value })
      } else { rejects.push(`${e.id} ${text}:繁中「${zhs[0]}」已是別列的寫法`); continue }
    }
    if (clash && clash.m.value === undefined) { rejects.push(`${e.id} ${text}:英文已是「${clash.ref}」的寫法`); continue }
    if (clash && !clash.m.advanced) drops.push({ lang: 'en', ref: clash.ref, string: text, value: clash.m.value })
    used.add(e.id)
    rows.push({ ref: text, better: betterOf(text), en: [{ string: text }], zh: zhs.map((z, i) => ({ string: z, ...(i ? { superseded: true } : {}) })), ids: { [e.id.slice(0, e.id.indexOf('.'))]: [e.id] } })
  }
  return { rows, twins, adds, drops, rejects }
}

/**
 * 套用 planNewTradeStats:新列接在檔尾(索引由 make-index-files 重建);drops 只動英文(繁中寫法本來就不同)。
 * @param {string} fileText
 * @param {string} lang
 * @param {{ rows?: any[], drops?: any[] }} plan
 */
export function applyNewTradeStats (fileText, lang, { rows = [], drops = [] }) {
  const eol = fileText.includes('\r\n') ? '\r\n' : '\n'
  const have = new Set()
  const lines = fileText.split(eol).map(line => {
    if (!line.trim()) return line
    const stat = JSON.parse(line)
    have.add(stat.ref)
    const mine = drops.filter(d => (d.lang ?? 'en') === lang && d.ref === stat.ref)
    if (!mine.length) return line
    const keep = stat.matchers.filter((/** @type {any} */ m) => !mine.some(d => d.string === m.string && d.value === m.value))
    if (keep.length === stat.matchers.length || !keep.length) return line
    stat.matchers = keep
    return pyDumps(stat)
  })
  const add = rows.filter(r => !have.has(r.ref)).map(r => pyDumps({ ref: r.ref, better: r.better, matchers: lang === 'en' ? r.en : r.zh, trade: { ids: r.ids } }))
  if (!add.length) return lines.join(eol)
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  return [...lines, ...add, ''].join(eol)
}

/**
 * 規則 P11:陷阱底材(1.0.0.2 新武器種類)的固定「賦予技能: <陷阱技能>」(不帶等級)。
 * 交易站沒有這種 id(同盾牌的「賦予技能: 舉盾」)→ 只解析、不送查詢(`ids: null`)。
 * 技能名取 GGPK 技能表英文以 Trap / Traps 結尾、繁中唯一的(GitHub issue #103 破片陷阱)。
 * @param {{ skills: { en: string, zh: string }[], have: Set<string> }} p
 */
export function planTrapGrants ({ skills, have }) {
  const zhOf = new Map()
  for (const s of skills) {
    if (!/ Traps?$/.test(s.en) || /DNT/.test(s.en) || !s.zh) continue
    if (!zhOf.has(s.en)) zhOf.set(s.en, new Set())
    zhOf.get(s.en).add(s.zh.trim())
  }
  const rows = []
  for (const [en, zhs] of [...zhOf].sort((a, b) => a[0].localeCompare(b[0]))) {
    const ref = `Grants Skill: ${en}`
    if (zhs.size !== 1 || have.has(ref)) continue
    rows.push({ ref, better: 0, en: [{ string: ref }], zh: [{ string: `賦予技能: ${[...zhs][0]}` }], ids: null })
  }
  return rows
}

/**
 * 規則 P21(2026-12-16,GitHub issue #134):隨機基石珠寶(`#(Ancestral Bond-Zealot's Oath)`,選項型 `explicit.stat_3831171903|N`)
 * 的繁中寫法跟 GGPK `passiveskills` 的基石名(遊戲印「荒野湧浪咒(...)」;資料原本只有暫放的英文名與 0.x 的舊譯名)。
 * 每個交易站選項:英文缺就補 `{string: 名稱, advanced: 名稱(Ancestral Bond-Zealot's Oath), value}`;繁中有 GGPK 譯名就放一條現行寫法
 * (帶 `(...)` 的進階寫法),同 value 其他沒標的 matcher 標 superseded。GGPK 沒有譯名(或同名多譯)的選項繁中照英文。只加不刪。
 * @param {string} fileText @param {string} lang
 * @param {{ intl: Array<{id:string,text:string}>, passives?: Record<string, string | null> }} o
 * @returns {{ text: string, added: number }}
 */
/**
 * 規則 P22(2026-12-16,GitHub issue #135):「全部 X 技能等級」(`# to Level of all # Skills`,選項型 `explicit.stat_448592698|N`)
 * 的選項取 GGPK `skillgemsforuniquestat`(dump_items.py `uniqueStatSkills`;1.0.0.3.3 的 244 筆 = 交易站 1–244 逐一相同)。
 * 交易站還沒列出的新選項(1.0.0.4.2 增為 301 筆,潛影撤離 = 278)兩語補帶 `value` 的 matcher:
 * 英文「# to Level of all X Skills」、繁中「全部X技能#等級」(同資料既有寫法)。已有的 value 不動(名稱以交易站為準),名稱帶 `{0}` 的不收。
 * @param {string} fileText @param {string} lang @param {{ skills?: Array<{value:number,en:string,zh:string|null}> }} o
 * @returns {{ text: string, added: number }}
 */
export function applyUniqueStatSkills (fileText, lang, { skills = [] }) {
  const eol = fileText.includes('\r\n') ? '\r\n' : '\n'
  let added = 0
  const text = fileText.split(eol).map(line => {
    if (!line.includes('"ref": "# to Level of all # Skills"')) return line
    const stat = JSON.parse(line)
    if (stat.ref !== '# to Level of all # Skills') return line
    const have = new Set(stat.matchers.map((/** @type {any} */ m) => m.value))
    for (const k of [...skills].sort((a, b) => a.value - b.value)) {
      if (/[{}]/.test(k.en)) continue
      const name = lang === 'en' ? k.en : (k.zh || k.en)
      if (have.has(k.value)) {
        // 暫放的英文名現在有譯名了 → 補譯名、英文那句標 superseded
        const stub = lang !== 'en' && k.zh && k.zh !== k.en && stat.matchers.find((/** @type {any} */ m) => m.value === k.value && !m.superseded && m.string === `全部${k.en}技能#等級`)
        if (!stub) continue
        stub.superseded = true
      }
      stat.matchers.push({ string: lang === 'en' ? `# to Level of all ${name} Skills` : `全部${name}技能#等級`, value: k.value })
      added++
    }
    return added ? pyDumps(stat) : line
  }).join(eol)
  return { text, added }
}

/**
 * 規則 P25(2026-12-19,GitHub issue #161 #163 #164):賦予技能的名稱表,由 GGPK `activeskills` 產生 `data/poe2/granted-skills.json`。
 * 交易站的技能詞綴 id 就是 `skill.<activeskills.Id>`,但要有人掛單才會列出;國際服收「GGPK 有、清單還沒列」的 id(實測回 200、0 筆),
 * 亂編的 id 才拒絕。所以解析器(stat-translations.ts `grantedSkillStat`)認句型「賦予技能: 等級 N <技能名>」+ 這張表,
 * 不必等交易站列出、也不必逐條補 stats.ndjson。
 * - 同一個英文名的 Id 併成一列;`[DNT` / `WIP` / 帶 `<<` 或 `{` 的不收;
 * - `alias` = 舊版名稱(台服改版較慢),與任何現行名稱相同的不收。
 * @param {Array<[number, string, string | null, string | null]>} rows dump_items.py `activeSkills`(舊版在前)
 * @returns {Array<{ en: string, zh: string[], ids: string[], alias?: string[] }>}
 */
export function grantedSkills (rows) {
  const ok = (/** @type {string | null} */ s) => !!s && !/\[DNT|^WIP$|<<|[{}]/.test(s)
  const last = Math.max(...rows.map(r => r[0]))
  /** @type {Map<string, { en: string, zh: string[], ids: string[], alias?: string[] }>} */ const byEn = new Map()
  /** @type {Map<string, any>} */ const byId = new Map()
  for (const [v, id, en, zh] of rows) {
    if (v !== last || !ok(en)) continue
    const name = String(en).trim()
    const s = byEn.get(name) ?? { en: name, zh: [], ids: [] }
    byEn.set(name, s)
    byId.set(id, s)
    s.ids.push(id)
    const z = ok(zh) ? String(zh).trim() : ''
    if (z && z !== name && !s.zh.includes(z)) s.zh.push(z)
  }
  const current = new Set([...byEn.values()].flatMap(s => [s.en, ...s.zh]))
  for (const [v, id, en, zh] of rows) {
    const s = byId.get(id)
    if (v === last || !s) continue
    for (const n of [en, zh]) {
      if (!ok(n) || current.has(String(n).trim()) || s.alias?.includes(String(n).trim())) continue
      ;(s.alias ??= []).push(String(n).trim())
    }
  }
  return [...byEn.values()].sort((a, b) => a.en < b.en ? -1 : 1)
}

/** 技能名稱表的檔案內容:一個技能一行,改版時 diff 看得出哪些技能變了。 @param {ReturnType<typeof grantedSkills>} skills */
export const grantedSkillsText = skills => `{"schema":1,"skills":[\n${skills.map(s => JSON.stringify(s)).join(',\n')}\n]}\n`

/**
 * 規則 P30(2026-12-24,GitHub issue #184):元素轉換符文(阿德爾的熱情 / 吐息 / 聖怒 / 背叛)嵌入後,物品上印的不是符文效果那句,
 * 而是 clientstrings2 的「由阿德爾的熱情所鍛造」→ 掛到同一個 stat(資料列 id `dummy_display_stat_rune_<元素>_convert`),標 superseded。
 * @param {{ enStats: any[], zhStats: any[], overrides?: Record<string, { en: string, zh: string | null }> }} o
 */
export function planRuneOverrides ({ enStats, zhStats, overrides = {} }) {
  const adds = []; const rejects = []
  for (const [element, text] of Object.entries(overrides)) {
    const id = `dummy_display_stat_rune_${element}_convert`
    for (const [lang, stats, string] of /** @type {const} */ ([['en', enStats, text.en], ['cmn-Hant', zhStats, text.zh]])) {
      const own = stats.filter(s => s.id === id)
      if (!string || own.length !== 1) { rejects.push(`${lang} ${id}:${string ? `資料有 ${own.length} 列` : '沒有譯文'}`); continue }
      if (!own[0].matchers.some((/** @type {any} */ m) => m.string === string)) adds.push({ lang, ref: own[0].ref, matcher: { string, superseded: true } })
    }
  }
  return { adds, rejects }
}

/** 武術武器 / 護甲的物品種類(與 items.ndjson 既有符文的清單、順序相同) */
const MARTIAL = ['Bow', 'Claw', 'Crossbow', 'Dagger', 'Flail', 'One Hand Axe', 'One Hand Mace', 'One Hand Sword', 'Spear', 'Talisman', 'Two Hand Axe', 'Two Hand Mace', 'Two Hand Sword', 'Warstaff']
const ARMOUR = ['Helmet', 'Body Armour', 'Boots', 'Gloves', 'Buckler', 'Focus', 'Shield']
/** GGPK 物品種類 → 解析器的種類。圓盾只跟著小圓盾的部位(Buckler or Targe)不列:解析器分不出圓盾與其他盾,列了會套到塔盾上 */
const augmentCategories = (/** @type {{ group: number | 'All', classes: string[] }} */ { group, classes }) => {
  if (group === 'All') return [...MARTIAL, 'Staff', 'Wand', ...ARMOUR, 'Sceptre', 'Trap']
  const own = classes.filter(c => c !== 'Targe' || classes.includes('TowerShield')).map(c => /Shield$|^Targe$/.test(c) ? 'Shield' : c === 'TrapTool' ? 'Trap' : c)
  return [...new Set([...(group === 0 ? MARTIAL : group === 5 ? ARMOUR : []), ...own])]
}

/**
 * 規則 P37(2026-12-24):符文 / 靈魂核心 / 魔偶的效果整張由 GGPK 重建(兩語;取代同一天的 P32 武術武器、P33 繁中缺漏)。
 * ee2-patched 帶來的停在 1.0 以前:數值(低階沙漠符文放法杖 6% → 12%)、效果、部位、句子、單位(每分鐘 24% 當成每秒)都有舊的,
 * 選單顯示錯、插槽裡的符文認不出來、空插槽套用符文查成錯的數值。
 * 句子對到交易站有 rune id 的那一列詞綴;存法照舊:`string` 用帶 # 的正向寫法、數值帶正負,同一個部位的效果共用一份 `values`
 * (依效果順序接起來,沒有 # 的句子佔一格)。對不到的效果不收、列在 rejects;整顆都對不到就沒有 `augment`。
 * @param {Record<'en' | 'cmn-Hant', string>} texts 兩語 items.ndjson
 * @param {{ augments: any[], stats: Record<'en' | 'cmn-Hant', any[]> }} o dump_items.py `augments`、兩語詞綴
 */
export function applyAugments (texts, { augments, stats }) {
  const runeIds = (/** @type {any} */ s) => s.trade?.ids?.rune ?? []
  const holes = (/** @type {string} */ s) => s.split('#').length - 1
  const bare = (/** @type {string} */ s) => s.replaceAll('+#', '#') // 少數詞綴的寫法留著「+#」
  /** @type {Map<string, any[]>} */ const enRows = new Map()
  for (const s of stats.en) if (runeIds(s).length) for (const string of new Set(s.matchers.map((/** @type {any} */ m) => bare(m.string)))) enRows.set(string, [...(enRows.get(string) ?? []), s])
  /** @type {Map<string, any[]>} */ const zhRows = new Map()
  for (const s of stats['cmn-Hant']) for (const id of runeIds(s)) zhRows.set(id, [...(zhRows.get(id) ?? []), s])
  /** 遊戲印的句子 → 帶 # 的正向寫法 + 帶正負的數值 */
  const canonical = (/** @type {any} */ row, /** @type {string} */ text, /** @type {number[]} */ values) => {
    const own = row.matchers.find((/** @type {any} */ m) => bare(m.string) === text)
    if (!own) return null
    const plain = row.matchers.find((/** @type {any} */ m) => !m.negate && !m.superseded && m.value === undefined && holes(m.string) === 1)
    if (own.negate && values.length === 1 && plain) return { string: plain.string, values: [-values[0]] }
    if (!holes(text)) return own.value !== undefined && plain ? { string: plain.string, values: [own.value] } : { string: own.string, values: [own.value ?? 1] }
    return { string: own.string, values }
  }
  /** @type {Map<string, Record<'en' | 'cmn-Hant', any[]>>} */ const built = new Map(); const rejects = []
  for (const a of augments) {
    const out = built.get(a.name) ?? { en: [], 'cmn-Hant': [] }
    built.set(a.name, out)
    const found = []
    for (const e of a.effects) {
      const rows = enRows.get(e.en) ?? []
      const en = rows.length === 1 && canonical(rows[0], e.en, e.enValues)
      const zhRow = en && (zhRows.get(runeIds(rows[0])[0]) ?? [])
      const zh = en && zhRow.length === 1 && canonical(zhRow[0], e.zh ?? '', e.zhValues)
      if (en && zh) found.push({ en, 'cmn-Hant': zh, tradeId: runeIds(rows[0]) })
      else rejects.push(`${a.name}:${e.en}${en ? ` / ${e.zh}` : ''}`)
    }
    const categories = augmentCategories(a)
    for (const lang of /** @type {const} */ (['en', 'cmn-Hant'])) {
      const values = found.flatMap(f => f[lang].values)
      out[lang].push(...found.map(f => ({ categories, string: f[lang].string, values, tradeId: f.tradeId })))
    }
  }
  let changed = 0
  const text = /** @type {typeof texts} */ (Object.fromEntries(Object.entries(texts).map(([lang, file]) => [lang, file.split('\n').map(line => {
    const item = line.trim() && JSON.parse(line)
    const effects = item && item.craftable?.category === 'SoulCore' && built.get(item.refName)
    if (!effects) return line
    const { augment: old, ...rest } = item
    const socketBound = Boolean(old?.[0]?.socketBound)
    const augment = effects[/** @type {'en' | 'cmn-Hant'} */ (lang)].map((/** @type {any} */ e) => ({ ...e, socketBound }))
    if (pyDumps(augment) === pyDumps(old ?? [])) return line
    changed++
    return pyDumps(augment.length ? { ...item, augment } : rest) + (line.endsWith('\r') ? '\r' : '')
  }).join('\n')])))
  return { text, changed, rejects }
}

/**
 * 規則 P34(2026-12-24,GitHub issue #184 同類掃描):英文資料有、繁中整列沒有的詞綴(阿茲里靈魂核心「汙染的結果總會是改變」),
 * 台服交易站有同一個 id 的譯文、GGPK 新版也有逐字相同的句子(= 客戶端真的印這句;沒有佐證寧可留缺口)→ 補列。id 已掛在別的繁中列(遊戲改句後兩語 ref 不同)、譯文已是別列的寫法、# 個數不同的不補。
 * @param {string} zhText 繁中 stats.ndjson @param {{ enStats: any[], twStats: Array<{ id: string, text: string }>, ggpkZh?: Set<string> }} o
 */
export function applyMissingZhStats (zhText, { enStats, twStats, ggpkZh = new Set() }) {
  const eol = zhText.includes('\r\n') ? '\r\n' : '\n'
  const zh = zhText.split(eol).filter(Boolean).map(l => JSON.parse(l))
  const refs = new Set(zh.map(s => s.ref)); const ids = new Set(zh.flatMap(s => Object.values(s.trade?.ids ?? {}).flat()))
  const taken = new Set(zh.flatMap(s => s.matchers.map((/** @type {any} */ m) => m.string)))
  const tw = new Map(twStats.map(e => [e.id, e.text.replace(/\+#/g, '#').trim()]))
  const count = (/** @type {string} */ s) => s.split('#').length
  const added = []
  for (const s of enStats) {
    const own = /** @type {string[]} */ (Object.values(s.trade?.ids ?? {}).flat())
    if (refs.has(s.ref) || !own.length || own.some(id => ids.has(id))) continue
    const string = own.map(id => tw.get(id)).find(t => t && ggpkZh.has(t) && /[\u4e00-\u9fff]/.test(t))
    if (!string || taken.has(string) || count(string) !== count(s.ref)) continue
    added.push(pyDumps({ ...s, matchers: [{ string }] }))
  }
  return { text: added.length ? [zhText.trimEnd(), ...added, ''].join(eol) : zhText, added: added.length }
}

/**
 * 規則 P31(2026-12-24,GitHub issue #193–#195 #197 破門者):交易站要有人掛才會列出新傳奇,規則 P7 在那之前補不了,整件變「無法解析」。
 * GGPK 傳奇名稱表裡、物品資料還沒有的名字 → `data/poe2/unique-names.json`,解析器(Parser.ts `unlistedUnique`)配上物品文字的底材就認得。
 * 名稱表含 PoE1 遺留的名字(不會出現在 PoE2 物品上,留著無害);`[DNT` 等開發用的不收。
 * @param {Array<[string, string | null]>} names dump_items.py `uniqueNames` @param {Set<string>} have 物品資料已有的傳奇英文名
 */
export function uniqueNamesText (names, have) {
  const ok = (/** @type {string | null} */ s) => !!s && !/\[DNT|\[UNUSED|^WIP$|[{}]/.test(s)
  const byEn = new Map(names.filter(([en]) => ok(en) && !have.has(en.trim())).map(([en, zh]) => [en.trim(), ok(zh) ? String(zh).trim() : '']))
  const rows = [...byEn].sort((a, b) => a[0] < b[0] ? -1 : 1).map(([en, zh]) => JSON.stringify(zh && zh !== en ? { en, zh } : { en }))
  return `{"schema":1,"names":[\n${rows.join(',\n')}\n]}\n`
}

/**
 * 規則 P25:stats.ndjson 既有的「賦予技能: 等級 # X」列,繁中還沒有 GGPK 現行譯名 → 補上、原句標 superseded。
 * (P10 新增列時寶石列還沒譯名就先放英文,之後沒有規則回頭換:影蔽防護)
 * @param {{ zhStats: any[], skills: ReturnType<typeof grantedSkills> }} o
 */
export function planGrantedSkillZh ({ zhStats, skills }) {
  const byId = new Map(skills.flatMap(s => s.ids.map(id => [`skill.${id}`, s])))
  const taken = new Set(zhStats.flatMap(s => s.matchers.map((/** @type {any} */ m) => m.string)))
  const adds = []
  for (const stat of zhStats) {
    if (!stat.ref.startsWith('Grants Skill: Level # ')) continue
    const s = (stat.trade?.ids?.skill ?? []).map((/** @type {string} */ id) => byId.get(id)).find(Boolean)
    if (s?.zh.length !== 1) continue
    const string = `賦予技能: 等級 # ${s.zh[0]}`
    if (taken.has(string)) continue
    const live = stat.matchers.filter((/** @type {any} */ m) => !m.superseded)
    adds.push({ lang: 'cmn-Hant', ref: stat.ref, matcher: { string }, ...(live.length === 1 ? { supersedes: live[0].string } : {}) })
  }
  return adds
}

export const RANDOM_KEYSTONE = { ref: "#(Ancestral Bond-Zealot's Oath)", id: 'explicit.stat_3831171903' }
export function applyRandomKeystones (fileText, lang, { intl, passives = {} }) {
  const eol = fileText.includes('\r\n') ? '\r\n' : '\n'
  let added = 0
  const options = intl.filter(e => e.id.startsWith(RANDOM_KEYSTONE.id + '|')).map(e => ({ value: Number(e.id.split('|')[1]), en: e.text.trim() }))
  const text = fileText.split(eol).map(line => {
    if (!line.includes(JSON.stringify(RANDOM_KEYSTONE.ref).slice(1, -1))) return line
    const stat = JSON.parse(line)
    if (stat.ref !== RANDOM_KEYSTONE.ref) return line
    const before = JSON.stringify(stat.matchers)
    for (const { value, en } of options.sort((a, b) => a.value - b.value)) {
      // 天賦表沒譯名、資料已有中文寫法(詞綴描述檔有譯名,特拉特斯叛軍之技)→ 用它,不改回英文
      const known = stat.matchers.filter((/** @type {any} */ m) => m.value === value && /\p{Script=Han}/u.test(m.string))
      const zh = lang === 'en' ? null : passives[en]?.trim() || (known.find((/** @type {any} */ m) => !m.superseded) ?? known[0])?.string
      const name = zh || en
      const advanced = zh ? `${zh}(...)` : `${en}(Ancestral Bond-Zealot's Oath)`
      if (stat.matchers.some((/** @type {any} */ m) => m.value === value && m.string === name && !m.superseded)) continue
      const same = stat.matchers.find((/** @type {any} */ m) => m.value === value && m.string === name)
      for (const m of stat.matchers) if (m.value === value && !m.superseded) m.superseded = true
      if (same) { delete same.superseded; same.advanced = advanced } else stat.matchers.push({ string: name, advanced, value })
      added++
    }
    return JSON.stringify(stat.matchers) === before ? line : pyDumps(stat)
  }).join(eol)
  return { text, added }
}

/**
 * 規則 P28(2026-12-21,GitHub issue #172 從無到有):選項型詞綴(`explicit.stat_H|N`)的選項名是天賦名,交易站有、資料沒有的選項補上。
 * 1.0 起交易站列出新基石(緊急援助、阿卡迪亞箭術等 5 個),資料停在 33 個 → 「範圍緊急援助內的天賦…」未解析。
 * 英文 = 交易站原文;繁中 = 同一列既有寫法的句型(至少兩個既有選項以 GGPK passiveskills 譯名推出同一個句型)代入天賦譯名。
 * 只收 ref 只有一個 #、只有一個交易站 id、選項名在 GGPK 天賦表有譯名的列(英文也要求,兩語才會同步)。只加不刪。
 * @param {string} fileText @param {string} lang
 * @param {{ intl: Array<{id:string,text:string}>, passives?: Record<string, string | null> }} o
 */
export function applyPassiveOptions (fileText, lang, { intl, passives = {} }) {
  /** @type {Map<string, Map<number, string>>} */
  const options = new Map()
  for (const e of intl) {
    const [h, n] = e.id.split('|')
    if (!n || !/^\d+$/.test(n)) continue
    const m = options.get(h) ?? options.set(h, new Map()).get(h)
    m?.set(Number(n), e.text)
  }
  const eol = fileText.includes('\r\n') ? '\r\n' : '\n'
  let added = 0
  const text = fileText.split(eol).map(line => {
    if (!line.includes('"option": true')) return line
    const stat = JSON.parse(line)
    const ids = Object.values(stat.trade?.ids ?? {}).flat()
    const parts = stat.ref.split('#')
    const opts = ids.length === 1 ? options.get(String(ids[0])) : undefined
    if (!opts || parts.length !== 2) return line
    const [pre, post] = parts
    const nameOf = (/** @type {string|undefined} */ t) => t && t.length > pre.length + post.length && t.startsWith(pre) && t.endsWith(post) ? t.slice(pre.length, t.length - post.length) : null
    const zhOf = (/** @type {string|null} */ n) => (n && passives[n]?.trim()) || null
    let template = pre + '\0' + post
    if (lang !== 'en') {
      const seen = new Set()
      let count = 0
      for (const m of stat.matchers) {
        if (m.superseded || m.value == null) continue
        const zh = zhOf(nameOf(opts.get(m.value)))
        if (!zh || m.string.split(zh).length !== 2) continue
        seen.add(m.string.replace(zh, '\0'))
        count++
      }
      if (seen.size !== 1 || count < 2) return line
      template = [...seen][0]
    }
    const before = stat.matchers.length
    for (const [value, t] of [...opts].sort((a, b) => a[0] - b[0])) {
      if (stat.matchers.some((/** @type {any} */ m) => m.value === value)) continue
      const n = nameOf(t)
      const zh = zhOf(n)
      if (!n || !zh) continue
      const string = template.replace('\0', lang === 'en' ? n : zh)
      if (stat.matchers.some((/** @type {any} */ m) => m.string === string)) continue
      stat.matchers.push({ string, value })
      added++
    }
    return stat.matchers.length === before ? line : pyDumps(stat)
  }).join(eol)
  return { text, added }
}

/**
 * 規則 P19:「賦予 <等階> X 親和」(1.0 傳奇珠寶,選項型 `explicit.stat_H|N`)。親和名稱 GGPK `affinities` 還沒有繁中檔,
 * 遊戲與台服交易站都印「賦予Moderate Flow Affinity」→ 名稱照英文;台服交易站有那個選項時用它的文字(之後翻譯了會跟著換)。
 * 交易站要有人掛單才會列出選項 → 還沒列的用 GGPK `affinities` 補(`ggpk`);該等階只要有一個選項與 GGPK 對不上就整個等階不補。
 * 每個等階(= 一個雜湊)一列,同 `Allocates #`:每個選項一個帶 `value` 的 matcher。只加不刪,已有的值不重複加。
 * @param {string} fileText @param {string} lang
 * @param {{ intl: Array<{id:string,text:string}>, tw: Array<{id:string,text:string}>, ggpk?: Array<{value:number,en:string}> }} trade
 */
export function applyAffinities (fileText, lang, { intl, tw, ggpk = [] }) {
  const twText = new Map(tw.map(e => [e.id, e.text]))
  /** @type {Map<string, { id: string, matchers: any[] }>} */
  const byRef = new Map()
  const AFFINITY = /^Grants (Lesser|Moderate|Greater) (.+) Affinity$/
  const options = intl.filter(e => e.id.includes('|') && AFFINITY.test(e.text))
  for (const tier of ['Lesser', 'Moderate', 'Greater']) {
    const listed = options.filter(e => e.text.startsWith(`Grants ${tier} `))
    const table = ggpk.filter(a => a.en.startsWith(`${tier} `)).map(a => ({ id: `${listed[0]?.id.split('|')[0]}|${a.value}`, text: `Grants ${a.en}` }))
    const text = new Map(table.map(a => [a.id, a.text]))
    if (!listed.length || text.size !== table.length || listed.some(e => text.get(e.id) !== e.text)) continue
    options.push(...table.filter(a => !listed.some(e => e.id === a.id)))
  }
  for (const e of options) {
    const m = AFFINITY.exec(e.text)
    const [id, n] = e.id.split('|')
    if (!m || !n) continue
    const ref = `Grants ${m[1]} # Affinity`
    /** @type {any} */ const row = byRef.get(ref) ?? byRef.set(ref, { id, matchers: [] }).get(ref)
    const string = lang === 'en' ? e.text : twText.get(e.id) ?? e.text.replace(/^Grants /, '賦予')
    row.matchers.push({ string, value: Number(n) })
  }
  const eol = fileText.includes('\r\n') ? '\r\n' : '\n'
  let added = 0
  const lines = fileText.split(eol).map(line => {
    const stat = line.trim() ? JSON.parse(line) : null
    const row = stat && byRef.get(stat.ref)
    if (!row) return line
    byRef.delete(stat.ref)
    const fresh = row.matchers.filter(m => !stat.matchers.some((/** @type {any} */ x) => x.value === m.value && x.string === m.string))
    if (!fresh.length) return line
    added += fresh.length
    stat.matchers.push(...fresh)
    return pyDumps(stat)
  })
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  for (const [ref, r] of byRef) {
    added += r.matchers.length
    lines.push(pyDumps({ ref, better: 0, matchers: r.matchers.sort((a, b) => a.value - b.value), trade: { ids: { explicit: [r.id] }, option: true } }))
  }
  return { text: [...lines, ''].join(eol), added }
}

/** 規則 P20:種類相同、也沒有說明文字可比的同名底材,用力量需求分辨(PoB2 Bases:Taut 45 / Tense 9;「減少 #% 能力值需求」也不會跨過門檻)。 */
export const HOMONYM_DISC = {
  'Taut Crossbow': { minStr: 20 },
  'Tense Crossbow': { maxStr: 19 }
}

/**
 * 規則 P20:繁中同名、實際是不同物品(瀆神 = Blasphemy / Profanity、目眩 = Daze / Dazzle、詛咒之刃 = 匕首 / 雙手劍…)。
 * 沒有 `disc` 時 ITEM_BY_TRANSLATED 只回第一筆 → 後面那件永遠查成別的物品。填 `disc.sectionText`(剪貼簿含這段字才選它):
 * 物品種類不同 → 「物品種類: X」;都是輔助寶石 → GGPK 說明文字(去標記;標記巢狀拆不乾淨時只取到前一個句號);其餘看 HOMONYM_DISC。
 * GGPK 說明改字時跟著更新;分不出來的不寫、列進 open。傳奇照底材分辨,不在這裡。
 * @param {string} fileText cmn-Hant items.ndjson
 * @param {{ bases: Record<string, {en:string}>, info: Record<string, {cls:string}>, supportTexts: Record<string, string>, classZh: Record<string, string> }} p
 */
export function applyHomonyms (fileText, { bases, info, supportTexts, classZh }) {
  const eol = fileText.includes('\r\n') ? '\r\n' : '\n'
  const lines = fileText.split(eol)
  /** @type {Map<string, Array<{ i: number, r: any }>>} */
  const groups = new Map()
  lines.forEach((l, i) => {
    if (!l.trim()) return
    const r = JSON.parse(l)
    if (r.namespace === 'UNIQUE' || !r.refName) return
    const k = `${r.namespace}|${r.name}`
    groups.set(k, [...(groups.get(k) ?? []), { i, r }])
  })
  /** @type {Map<string, string[]>} */
  const idsOf = new Map()
  for (const [id, b] of Object.entries(bases)) idsOf.set(b.en, [...(idsOf.get(b.en) ?? []), id])
  const one = (/** @type {any[]} */ xs) => { const s = new Set(xs.filter(Boolean)); return s.size === 1 ? [...s][0] : undefined }
  const distinct = (/** @type {any[]} */ xs) => xs.every(Boolean) && xs.every((x, i) => xs.every((y, j) => i === j || !y.includes(x)))
  const sentence = (/** @type {string} */ raw) => {
    const t = stripGgpkMarkup(raw), bad = t.search(/[[\]|\n]/)
    return bad < 0 ? t.trim() : t.slice(0, t.lastIndexOf('。', bad) + 1)
  }
  const open = []; let changed = 0
  for (const [k, rs] of groups) {
    if (new Set(rs.map(x => x.r.refName)).size < 2) continue
    const ids = rs.map(x => idsOf.get(x.r.refName) ?? [])
    const cls = ids.map(a => classZh[one(a.map(id => info[id]?.cls))])
    const byClass = cls.map(c => c && `物品種類: ${c}`)
    const byText = ids.map(a => sentence(one(a.map(id => supportTexts[id])) ?? ''))
    const byList = rs.map(x => /** @type {Record<string, any>} */ (HOMONYM_DISC)[x.r.refName])
    const discs = [byClass, byText].find(distinct)?.map(sectionText => ({ sectionText })) ?? (byList.every(Boolean) ? byList : null)
    // 不是本規則寫的 disc(防禦值、地圖階級…)不動
    const foreign = rs.some(x => Object.keys(x.r.disc ?? {}).some(p => !['sectionText', 'minStr', 'maxStr'].includes(p)))
    if (!discs || foreign) { open.push(k); continue }
    rs.forEach(({ i, r }, n) => {
      const next = `, "disc": ${pyDumps(discs[n])}}`
      if (r.disc && pyDumps(r.disc) === pyDumps(discs[n])) return
      lines[i] = r.disc ? lines[i].replace(`, "disc": ${pyDumps(r.disc)}}`, () => next) : lines[i].replace(/\}\s*$/, () => next)
      changed++
    })
  }
  return { text: lines.join(eol), changed, open }
}

/**
 * 繁中資料暫放英文的詞綴,遊戲翻譯了之後(其他規則把譯文加在後面)→ 譯文排前面、英文標 superseded。
 * 第一個 matcher 是現行寫法(褻瀆表、正則頁、畫面文字都看它)。帶 `value` 的選項型不動。
 * @param {string} fileText cmn-Hant stats.ndjson
 */
export function promoteTranslated (fileText) {
  const han = /\p{Script=Han}/u
  const eol = fileText.includes('\r\n') ? '\r\n' : '\n'
  let changed = 0
  const text = fileText.split(eol).map(line => {
    if (!line.trim()) return line
    const stat = JSON.parse(line)
    const ms = stat.matchers ?? []
    if (!ms.length || han.test(ms[0].string) || ms.some((/** @type {any} */ m) => m.value !== undefined)) return line
    const zh = ms.filter((/** @type {any} */ m) => han.test(m.string))
    if (!zh.some((/** @type {any} */ m) => !m.superseded)) return line
    stat.matchers = [...zh, ...ms.filter((/** @type {any} */ m) => !han.test(m.string)).map((/** @type {any} */ m) => ({ ...m, superseded: true }))]
    changed++
    return pyDumps(stat)
  }).join(eol)
  return { text, changed }
}

/**
 * 規則 P12 / P13 用:PoE2 的 GGPK 列改成 PoE1 規則(planZhForms / planCondForms)認得的樣子。
 * - 描述檔副檔名 .csd → .txt,換界石的 endgame_map_stat_descriptions 當成 map_stat_descriptions;
 * - 兩個 stat 的整組寫法逐字相同(武器固定詞綴的 local_… 與天賦的同一句,例:準備姿態移動速度懲罰)→ 只留第一組,
 *   否則規則以「不知道是哪一組」略過;
 * - `skipTimeless`:永恆珠寶用數值選征服者(每個征服者是不同的交易站選項),不是同一條詞綴的其他寫法。
 * @param {any[]} rows @param {{ skipTimeless?: boolean }} [o]
 */
export function ggpkForSharedRules (rows, { skipTimeless = false } = {}) {
  const out = rows
    .filter(r => !(skipTimeless && r.key.startsWith('local_unique_jewel_alternate_tree_version')))
    .map(r => ({ ...r, key: r.key.replace('|endgame_map_stat_descriptions.csd|', '|map_stat_descriptions.txt|').replace(/\.csd\|/, '.txt|') }))
  /** @type {Map<string, any[]>} */ const groups = new Map()
  for (const r of out) {
    const parts = r.key.split('|')
    const g = `${parts[0]}|${parts.find((/** @type {string} */ p) => p.endsWith('.txt'))}`
    ;(groups.get(g) ?? groups.set(g, []).get(g))?.push(r)
  }
  const seen = new Set(); const drop = new Set()
  for (const [g, list] of groups) {
    const sig = `${g.slice(g.lastIndexOf('|'))}\n${list.map(r => `${r.key.split('|').slice(1, -2).join('|')}=${r.en}=${r.zh}=${JSON.stringify(r.handlers)}`).sort().join('\n')}`
    if (seen.has(sig)) list.forEach(r => drop.add(r))
    seen.add(sig)
  }
  return out.filter(r => !drop.has(r))
}

/**
 * 規則 P13 補充:去掉只差正負號的;永恆珠寶新寫法的進階複製在征服者名後面帶「(首位-末位)」;資料舊句已有這段(全形括號)→ 搬到新句的 `advanced`。
 * @param {any[]} adds @param {any[]} zhStats
 */
export function withNameRange (adds, zhStats) {
  const byRef = new Map(zhStats.map(s => [s.ref, s]))
  // 只差 # 前面的正負號 = 既有寫法已經接得住(「#%-#%」寫成「#%#%」會把範圍的連字號當成負號,九尾貓荊棘 8%-12%)→ 不加
  const bare = (/** @type {string} */ t) => t.replace(/[+-](?=#)/g, '')
  return adds.filter(a => !byRef.get(a.ref)?.matchers.some((/** @type {any} */ m) => bare(m.string) === bare(a.matcher.string))).map(a => {
    const old = byRef.get(a.ref)?.matchers.map((/** @type {any} */ m) => /（([^（）]+)-([^（）]+)）/.exec(m.string) && m.string).find(Boolean)
    const m = old && /（([^（）]+-[^（）]+)）/.exec(old)
    if (!old || !m) return a
    // 名稱 = 新句與舊句括號前共有的最長結尾
    const head = old.slice(0, m.index)
    let name = ''
    for (let i = head.length - 1; i >= 0 && a.matcher.string.includes(head.slice(i)); i--) name = head.slice(i)
    return name ? { ...a, matcher: { ...a.matcher, advanced: a.matcher.string.replace(name, `${name}(${m[1]})`) } } : a
  })
}

/**
 * 規則 P14(2026-12-12,市集比對):
 * - `zhAdds`:物品描述檔裡還沒翻譯的句子(GGPK 繁中全空,1.0「#% Surpassing chance to Pierce a target」)→ 繁中客戶端印英文,
 *   英文現行句補進繁中那一列(superseded);
 * - `fill`:交易站 id 掛在甲列、它現在的文字卻是乙列的現行寫法(1.0「chance to cause Bleeding on Hit」改字後與通用那條同字)
 *   → 英文客戶端會解析成乙列,把 id 也掛到乙列(兩語都掛,兩個都送)。
 * @param {{ enStats: any[], zhStats: any[], ggpkNew: any[], tradeStats: Array<{ id: string, text: string }>, toMatcherText: (t: string) => string }} o
 */
export function planUntranslated ({ enStats, zhStats, ggpkNew, tradeStats, toMatcherText }) {
  /** @type {Map<string, boolean>} */ const untranslated = new Map()
  for (const r of ggpkNew) {
    if (!r.en || !/\|(map_)?stat_descriptions\.txt\|/.test(r.key)) continue
    const k = toMatcherText(r.en).trim()
    untranslated.set(k, (untranslated.get(k) ?? true) && !r.zh)
  }
  const zhRefs = new Set(zhStats.map(s => s.ref))
  const zhTexts = new Set(zhStats.flatMap(s => s.matchers.map((/** @type {any} */ m) => m.string)))
  const zhAdds = []
  /** @type {Map<string, any[]>} */ const owner = new Map()
  /** @type {Map<string, any[]>} */ const byText = new Map()
  const push = (/** @type {Map<string, any[]>} */ map, /** @type {string} */ k, /** @type {any} */ v) => { (map.get(k) ?? map.set(k, []).get(k))?.push(v) }
  for (const s of enStats) {
    for (const id of Object.values(s.trade?.ids ?? {}).flat()) push(owner, /** @type {string} */ (id), s)
    for (const m of s.matchers) {
      if (!m.superseded) push(byText, m.string, s)
      if (m.superseded || !zhRefs.has(s.ref) || !untranslated.get(m.string.trim()) || zhTexts.has(m.string)) continue
      zhTexts.add(m.string)
      zhAdds.push({ lang: 'cmn-Hant', ref: s.ref, matcher: { ...m, superseded: true } })
    }
  }
  /** @type {Record<string, Record<string, string[]>>} */ const fill = {}
  for (const e of tradeStats) {
    if (e.id.startsWith('pseudo.') || e.id.includes('|')) continue
    const own = owner.get(e.id); const rows = byText.get(e.text.replace(/ \((Local|Global)\)$/, ''))
    if (!own || !rows || rows.length !== 1 || own.includes(rows[0])) continue
    ;((fill[rows[0].ref] ??= {})[e.id.slice(0, e.id.indexOf('.'))] ??= []).push(e.id)
  }
  return { zhAdds, fill }
}

/**
 * 規則 P18(2026-12-13,GitHub issue #114):台服交易站同一個 id 的繁中寫法,資料沒有 → 補上。
 * GGPK 還沒翻譯的句子(繁中那一列只有英文)→ 台服那句當現行寫法、英文標 superseded;已有繁中的 → 多一種寫法(superseded)。
 * 只收含中文、至少一個 #、# 個數與該列相同、沒有寫死數字的;只差「+」的算已有;聖域 / 區域專用的列(帶 sanctum id)不收
 * (台服寫「#%全部最大抗性」,裝備詞綴會被認成區域詞綴);交易站附註「(部分)」「（珠寶）」先去掉;別的詞綴已有的句子不搶。
 * @param {{ zhStats: any[], twStats: Array<{ id: string, text: string }> }} o
 */
export function planTwTexts ({ zhStats, twStats }) {
  const cjk = /[\u4e00-\u9fff]/
  const count = (/** @type {string} */ s) => s.split('#').length - 1
  const twById = new Map(twStats.filter(e => !e.id.startsWith('pseudo.') && !e.id.includes('|') && cjk.test(e.text))
    .map(e => [e.id, e.text.replace(/\s*[(（][^()（）]*[)）]$/, '').replace(/\+#/g, '#').trim()]))
  const taken = new Set(zhStats.flatMap(s => s.matchers.map((/** @type {any} */ m) => m.string.replace(/\+#/g, '#'))))
  /** @type {any[]} */ const adds = []
  for (const s of zhStats) {
    if (s.trade?.ids?.sanctum) continue
    const current = s.matchers.find((/** @type {any} */ m) => !m.superseded) ?? s.matchers[0]
    for (const text of new Set(Object.values(s.trade?.ids ?? {}).flat().map(id => twById.get(/** @type {string} */ (id))))) {
      if (!text || taken.has(text) || !count(text) || count(text) !== count(s.ref) || /\d|-#/.test(text)) continue
      taken.add(text)
      adds.push(cjk.test(current.string)
        ? { lang: 'cmn-Hant', ref: s.ref, matcher: { string: text, superseded: true } }
        : { lang: 'cmn-Hant', ref: s.ref, matcher: { string: text }, supersedes: current.string })
    }
  }
  return { adds }
}

/**
 * 規則 P15(2026-12-12):大宗兌換代碼 `tradeTag` 與通貨圖示跟著國際服 `/api/trade2/data/static` 快照。
 * 有 `tradeTag` 的物品查價走 `/exchange`,代碼不在清單裡 → HTTP 400「No valid exchange `want` tags were found.」,整件查不到:
 * - 資料有、清單沒有(1.0 開季拿掉整組傳承輔助寶石與傳承符文)→ 移除 tradeTag,改走一般搜尋;
 * - 清單有、資料沒有代碼(熔爐標記材料、子宮贈禮、深淵凝視…)→ 補上;換界石除外(照詞綴查);
 * - 圖示是 %NOT_FOUND% 而清單有 → 補圖示。
 * `missing` = 清單有、資料整列都沒有的名字(交給 planNewItems 補列,再用 `staticOf` 帶代碼與圖示)。
 * @param {{ items: any[], tradeStatic: Array<{ id: string, entries: Array<{ id: string, text: string, image?: string }> }> }} o
 */
export function planTradeStatic ({ items, tradeStatic }) {
  const entries = tradeStatic.flatMap(g => g.entries).filter(e => e.id !== 'sep')
  const byText = new Map(entries.map(e => [e.text, e])); const ids = new Set(entries.map(e => e.id))
  const icon = (/** @type {any} */ e) => e.image ? `https://web.poecdn.com${e.image}` : undefined
  /** @type {Map<number, { icon?: string, tradeTag?: string | null }>} */ const edits = new Map()
  items.forEach((r, i) => {
    if (r.namespace === 'UNIQUE') return
    const e = byText.get(r.refName)
    /** @type {{ icon?: string, tradeTag?: string | null }} */ const edit = {}
    if (r.tradeTag && !ids.has(r.tradeTag)) edit.tradeTag = e ? e.id : null
    else if (!r.tradeTag && e && r.craftable?.category !== 'Map') edit.tradeTag = e.id
    if (e && r.icon === '%NOT_FOUND%' && icon(e)) edit.icon = icon(e)
    if (Object.keys(edit).length) edits.set(i, edit)
  })
  const have = new Set(items.filter(r => r.namespace !== 'UNIQUE').map(r => r.refName))
  return {
    edits,
    missing: [...byText.keys()].filter(t => !have.has(t)),
    staticOf: (/** @type {string} */ name) => { const e = byText.get(name); return e && { tradeTag: e.id, icon: icon(e) } }
  }
}

/**
 * 規則 P16(2026-12-12):物品上會出現、交易站卻沒有 id 的詞綴 → 只解析不送查詢(explicit / implicit 都是空清單),
 * 否則整行列成「未解析」。來源 = GGPK mods 表裡骰得出來(有權重)或掛在底材固定詞綴、而資料一句都沒有的 stat
 * (PoE1 遺留的珠寶、釣竿、地圖詞綴不收)。
 */
export const PARSE_ONLY_STATS = [
  // 底材固定詞綴
  'number_of_crossbow_bolts_+%', 'local_charm_trigger_when_cursed', 'shield_parry_mantains_readied_stance_state', 'local_hand_wraps_ward_per_2_levels',
  'fangs_of_agnar_attacks_inflict_bleeding_on_hit', 'sand_disk_damage_+%_final_against_frozen_enemies', 'map_reliquary_set',
  // 普洛斯彼羅之幣
  'consume_all_power_charges_on_entering_stealth_to_gain_reapers_touch_per_power_charge_consumed',
  'maximum_fire_resistance_+1_per_X_corresponding_support', 'maximum_lightning_resistance_+1_per_X_corresponding_support', 'maximum_cold_resistance_+1_per_X_corresponding_support',
  'gain_a_frenzy_charge_when_you_deflect_if_you_havent_gained_a_frenzy_charge_recently', 'lightning_damage_cannot_shock', 'regenerate_mana_equal_to_x%_of_life_per_minute',
  'skills_used_by_totem_cost_efficiency_+%', 'ascendancy_spell_deja_vu_spell_%_chance_to_reoccur_an_additional_time', 'equipped_jewellery_effect_of_bonuses_+%',
  'real_weapon_attack_added_physical_damage_%_of_weapon_item_accuracy', 'can_gain_combo_from_any_attack_hit', 'share_combo_across_weapon_sets_and_weapon_types', 'small_passives_effect_+%',
  // 探險日誌
  'map_expedition2_remnants_have_at_least_x_slots', 'map_logbook_has_at_least_1_expedition2_remnant_with_at_least_x_slots',
  'map_logbook_has_at_least_1_expedition2_remnant_with_a_power_rune', 'map_expedition2_remnant_generation_has_x_lucky_rolls', 'map_logbook_expedition_remnants_+'
]
/**
 * 熔爐標記:描述不在 stat_descriptions 裡。英文 = 交易站 `explicit.forgemarked|N` 的文字與國際服掛單上印的那一行,
 * 繁中 = GGPK keywordpopups 的詞(Forgemark / UpgradingForgemark / Bloodmark Term 與說明文字;**沒有繁中實機樣本**)。
 * 交易站有 id 的兩種依部位分開列(武器 / 護甲 / 飾品),全部掛上、任一個成立就算。
 */
export const FORGEMARK_ROWS = [
  { en: 'Forgemark', zh: '熔爐標記', options: [1, 4, 7] },
  { en: 'Upgrading Forgemark', zh: '升級熔爐標記', options: [16, 17, 18, 19] },
  { en: 'Greater Forgemark', zh: '高階熔爐標記', options: [] },
  { en: 'Perfect Forgemark', zh: '完美熔爐標記', options: [] },
  { en: 'Bloodmark', zh: '鮮血標記', options: [] }
]
/** @param {{ ggpkNew: any[], haveEn: Set<string>, haveZh: Set<string>, tradeIds: Set<string>, toMatcherText: (t: string) => string, keys?: string[] }} o */
export function planParseOnly ({ ggpkNew, haveEn, haveZh, tradeIds, toMatcherText, keys = PARSE_ONLY_STATS }) {
  const rows = []; const rejects = []
  for (const key of keys) {
    const group = ggpkNew.filter(r => r.en && r.key.startsWith(`${key}|`) && r.key.includes('|stat_descriptions.csd|'))
    const en = [...new Set(group.map(r => toMatcherText(r.en).trim()))]; const zh = [...new Set(group.map(r => toMatcherText(r.zh || r.en).trim()))]
    if (!group.length) { rejects.push(`${key}:GGPK 沒有這組`); continue }
    if (en.some(t => haveEn.has(t))) continue
    const clash = zh.find(t => haveZh.has(t))
    if (clash) { rejects.push(`${key}:繁中「${clash}」已是別列的寫法`); continue }
    const form = (/** @type {string} */ t, /** @type {number} */ i) => ({ string: t, ...(i ? { superseded: true } : {}) })
    rows.push({ ref: en[0], better: 0, en: en.map(form), zh: zh.map(form), ids: { explicit: [], implicit: [] } })
  }
  for (const f of FORGEMARK_ROWS) {
    if (haveEn.has(f.en)) continue
    rows.push({ ref: f.en, better: 0, en: [{ string: f.en }], zh: [{ string: f.zh }], ids: { explicit: f.options.map(n => `explicit.forgemarked|${n}`).filter(id => tradeIds.has(id)) } })
  }
  return { rows, rejects }
}

/**
 * 規則 P23(2026-12-18,GitHub issue #154):「Notable / Small Passive Skills in Radius also grant X」組合句只收了交易站那一句(增加),
 * X 本身那一列的其他寫法(減少 / 舊寫法)沒有 → 時迭珠寶「範圍內核心天賦也會賦予 減少2(5-2)%…」認不得。
 * 組合句 = 前綴 + X 的某一句(旗標相同);前綴唯一、X 恰好一列時,把 X 的其他寫法加上同一個前綴(旗標照抄),
 * 新句已是別列的寫法就不加。兩語各自處理。
 * @returns {Array<{ lang: string, ref: string, matcher: any }>}
 */
export function planRadiusForms ({ enStats, zhStats }) {
  const adds = []
  const same = (/** @type {any} */ a, /** @type {any} */ b) => Boolean(a.negate) === Boolean(b.negate) && a.value === b.value
  for (const [lang, stats] of /** @type {const} */ ([['en', enStats], ['cmn-Hant', zhStats]])) {
    const byRef = new Map()
    for (const s of stats) byRef.set(s.ref, [...(byRef.get(s.ref) ?? []), s])
    const owner = new Map()
    for (const s of stats) for (const m of s.matchers ?? []) if (!owner.has(m.string)) owner.set(m.string, s.ref)
    for (const s of stats) {
      const m = /^(?:Notable|Small) Passive Skills in Radius also grant (.+)$/.exec(s.ref)
      const bases = m ? byRef.get(m[1]) : undefined
      if (!bases || bases.length !== 1 || (byRef.get(s.ref) ?? []).length !== 1) continue
      const base = bases[0]
      const prefixes = new Set()
      for (const cm of s.matchers) for (const bm of base.matchers) if (cm.string.length > bm.string.length && cm.string.endsWith(bm.string) && same(cm, bm)) prefixes.add(cm.string.slice(0, -bm.string.length))
      if (prefixes.size !== 1) continue
      const [prefix] = prefixes
      const current = s.matchers.filter((/** @type {any} */ x) => !x.superseded)
      for (const bm of base.matchers) {
        const string = prefix + bm.string
        if (s.matchers.some((/** @type {any} */ x) => x.string === string) || owner.has(string)) continue
        // 同方向(旗標相同)已有現行寫法 → 只供解析(標 superseded),否則正則物品詞綴數值頁當成多種寫法而排除
        const superseded = bm.superseded || current.some((/** @type {any} */ x) => same(x, bm))
        const matcher = { string, ...(bm.negate ? { negate: true } : {}), ...(bm.value !== undefined ? { value: bm.value } : {}), ...(superseded ? { superseded: true } : {}) }
        if (!superseded) current.push(matcher)
        adds.push({ lang, ref: s.ref, matcher })
      }
    }
  }
  return adds
}

/**
 * 規則 P38(2026-12-26,GitHub issue #214 元素之章):一條詞綴由好幾個 stat 組成,GGPK 依「哪幾個有數值」印不同句子
 * (只有點燃 / 只有感電 / 三種都有…),交易站只有一個 id、只列其中一句 → 其餘句子掛到同一列(標 superseded)。
 * 規則 P12 對這種「用到的數值不同」一律拒收(同一個 id 的數值怎麼算看不出來),所以只收實測過的組:
 * 元素地面那組的交易站數值 = 印出來的數值平均(匿名搜尋 min 47 max 48 的 10 件核對)。
 */
export const SLOT_FORM_STATS = [
  'wind_skills_count_as_empowered_by_ignited_ground_chance_% wind_skills_count_as_empowered_by_shocked_ground_chance_% wind_skills_count_as_empowered_by_chilled_ground_chance_%'
]
/** @param {{ enStats: any[], zhStats: any[], ggpkNew: any[], toMatcherText: (t: string) => string, keys?: string[] }} o @returns {{ adds: any[], rejects: string[] }} */
export function planSlotForms ({ enStats, zhStats, ggpkNew, toMatcherText, keys = SLOT_FORM_STATS }) {
  /** @type {any[]} */ const adds = []; /** @type {string[]} */ const rejects = []
  const owners = (/** @type {any[]} */ stats) => {
    /** @type {Map<string, Set<string>>} */ const m = new Map()
    for (const s of stats) for (const x of s.matchers ?? []) m.set(x.string, (m.get(x.string) ?? new Set()).add(s.ref))
    return m
  }
  const en = owners(enStats); const zh = owners(zhStats)
  for (const key of keys) {
    const forms = ggpkNew.filter(r => r.en && r.key.startsWith(`${key}|`) && r.key.includes('|stat_descriptions.csd|'))
      .map(r => ({ en: toMatcherText(r.en).trim(), zh: r.zh && toMatcherText(r.zh).trim() }))
    const refs = new Set(forms.flatMap(f => [...(en.get(f.en) ?? [])]))
    // 掛哪一列:資料裡 ref 就是其中一句的那列,要唯一
    const own = [...refs].filter(ref => forms.some(f => f.en === ref))
    if (own.length !== 1 || (en.get(own[0])?.size ?? 0) !== 1) { rejects.push(`${key}:資料裡對到 ${own.length} 列`); continue }
    const [ref] = own
    for (const f of forms) {
      const other = [...(en.get(f.en) ?? []), ...(f.zh ? zh.get(f.zh) ?? [] : [])].find(r => r !== ref)
      if (!f.zh || other) { rejects.push(`${f.en}:${f.zh ? `已是「${other}」的寫法` : '沒有繁中'}`); continue }
      if (!en.has(f.en)) adds.push({ lang: 'en', ref, matcher: { string: f.en, superseded: true } })
      if (!zh.has(f.zh)) adds.push({ lang: 'cmn-Hant', ref, matcher: { string: f.zh, superseded: true } })
    }
  }
  return { adds, rejects }
}

/**
 * 規則 P39(2026-12-27,GitHub issue #223 香爐聖物「減少#%怪物造成的傷害」):絲克瑪試煉聖物的詞綴寫在自己的描述檔
 * (sanctum_relic_stat_descriptions),規則 P12 / P13 只讀物品描述檔 → 聖物專用的寫法一直補不到。
 * 交易站每個 `sanctum.stat_*` 的英文句子在聖物描述檔找到唯一一組 stat → 那一組的句子都掛到擁有這個 id 的列(交易站現在用的那句是現行寫法,其餘標 superseded)。
 * 正負號以交易站那句為準:交易站那句的 GGPK negate 與這句不同就相反。沒有 # 的(固定值)、多個 stat 的、句子已屬於別列的不收。
 * @param {{ enStats: any[], zhStats: any[], ggpkNew: any[], tradeStats: Array<{ id: string, text: string }>, toMatcherText: (t: string) => string }} o
 * @returns {{ adds: any[], rejects: string[] }}
 */
export function planRelicForms ({ enStats, zhStats, ggpkNew, tradeStats, toMatcherText }) {
  /** @type {any[]} */ const adds = []; /** @type {string[]} */ const rejects = []
  const text = (/** @type {string | null} */ t) => t ? toMatcherText(stripGgpkMarkup(t)).trim() : ''
  const rows = ggpkNew.filter(r => r.en && r.key.includes('|sanctum_relic_stat_descriptions.csd|') && !r.key.split('|')[0].includes(' '))
    .map(r => ({ stat: r.key.split('|')[0], en: text(r.en), zh: text(r.zh), neg: (r.handlers ?? []).some((/** @type {any} */ h) => h[0] === 'negate') }))
  const sides = [{ lang: 'en', stats: enStats }, { lang: 'cmn-Hant', stats: zhStats }].map(({ lang, stats }) => {
    /** @type {Map<string, Set<string>>} */ const owner = new Map()
    for (const s of stats) for (const m of s.matchers ?? []) owner.set(m.string, (owner.get(m.string) ?? new Set()).add(s.ref))
    return { lang: /** @type {'en' | 'cmn-Hant'} */ (lang), owner }
  })
  for (const e of tradeStats) {
    if (!e.id.startsWith('sanctum.stat_')) continue
    const own = enStats.filter(s => s.trade?.ids?.sanctum?.includes(e.id))
    const bases = rows.filter(r => r.en === text(e.text))
    if (own.length !== 1 || new Set(bases.map(b => b.stat)).size !== 1) continue
    const [stat] = own; const [base] = bases
    // 內部值的正負:交易站那句在資料裡帶 negate(交易站存正數)時,跟著翻
    const flip = Boolean(stat.matchers.find((/** @type {any} */ m) => m.string === base.en)?.negate)
    for (const r of rows.filter(r => r.stat === base.stat && r.en.includes('#'))) {
      for (const { lang, owner } of sides) {
        const string = lang === 'en' ? r.en : r.zh
        if (!string || owner.get(string)?.has(stat.ref)) continue
        if (owner.has(string)) { rejects.push(`${string}:已是「${[...(owner.get(string) ?? [])][0]}」的寫法`); continue }
        owner.set(string, new Set([stat.ref]))
        adds.push({ lang, ref: stat.ref, matcher: { string, ...((r.neg !== base.neg) !== flip ? { negate: true } : {}), ...(r === base ? {} : { superseded: true }) } })
      }
    }
  }
  return { adds, rejects }
}

/** 組合句的前綴:GGPK 只有後面那句(命定、範圍內天賦) */
const COMPOSED = /^(命定:|Bonded:|範圍內(核心|小型)天賦也會賦予|(Notable|Small) Passive Skills in Radius also grant)\s*/
const bareText = (/** @type {string} */ t) => toMatcherText(t).replace(/[\s+]/g, '')
/**
 * 規則 P35(2026-12-24,GitHub issue #198 審查):`superseded` 標反了的校正。早期規則沒有新版 GGPK 可比,把新寫法補在後面並標 superseded
 * (「#全部法術技能等級」:1.0 實機與 GGPK 都是數字在前),現行句反而是舊的 → 正則物品詞綴數值頁拿舊句當模板、浮窗顯示舊句。
 * 同一個方向 / 數值的寫法裡,沒標的在 GGPK 新版都找不到,而標了的其中一句在 GGPK、且等於交易站同一個 id 的文字 → 對調。
 * `ggpkTexts` 只給物品描述檔的句子與「賦予技能: 等級 # <技能現行名>」(技能名在 activeskills,不在描述檔)(永恆珠寶名稱後的「（首位-末位）」只在進階複製的檔出現)。順序不動,找不到佐證的不改。
 * @param {string} fileText
 * @param {{ ggpkTexts: string[], trade: Array<{ id: string, text: string }> }} o
 * @returns {{ text: string, changed: string[] }}
 */
export function applyCurrentMarks (fileText, { ggpkTexts, trade }) {
  const known = new Set(ggpkTexts.map(bareText))
  const inGame = (/** @type {string} */ t) => known.has(bareText(t)) || known.has(bareText(t.replace(COMPOSED, '')))
  const tradeText = new Map(trade.map(e => [e.id, bareText(e.text)]))
  const eol = fileText.includes('\r\n') ? '\r\n' : '\n'
  /** @type {string[]} */ const changed = []
  const text = fileText.split(eol).map(line => {
    if (!line.includes('"superseded"')) return line
    const stat = JSON.parse(line)
    /** @type {Map<string, any[]>} */ const groups = new Map()
    for (const m of stat.matchers) {
      const key = `${Boolean(m.negate)}|${m.value ?? ''}`
      ;(groups.get(key) ?? groups.set(key, []).get(key))?.push(m)
    }
    let hit = false
    for (const list of groups.values()) {
      const current = list.filter(m => !m.superseded)
      if (!current.length || current.length === list.length || current.some(m => inGame(m.string))) continue
      const suffix = stat.trade?.option ? `|${list[0].value}` : ''
      const official = new Set(Object.values(stat.trade?.ids ?? {}).flat().map(id => tradeText.get(id + suffix)))
      if (current.some(m => official.has(bareText(m.string)))) continue
      const next = list.find(m => m.superseded && official.has(bareText(m.string)) && inGame(m.string))
      if (!next) continue
      for (const m of current) m.superseded = true
      delete next.superseded
      changed.push(`${stat.ref} => ${next.string}`)
      hit = true
    }
    return hit ? pyDumps(stat) : line
  }).join(eol)
  return { text, changed }
}

/**
 * 規則 P36(同上):繁中現行句把數字寫死、卻沒標 `value`(「戰吼賦能額外1次攻擊」對「…額外#次攻擊」)→ 解析不到數值、
 * 別的數值也會顯示成這句。英文同一列同方向的固定值寫法只有一個 value 時照它補。
 * @param {string} zhText @param {any[]} enStats @returns {{ text: string, changed: string[] }}
 */
export function applyFixedValues (zhText, enStats) {
  const byRef = new Map(enStats.map(s => [s.ref, s]))
  const eol = zhText.includes('\r\n') ? '\r\n' : '\n'
  /** @type {string[]} */ const changed = []
  const text = zhText.split(eol).map(line => {
    if (!line.trim()) return line
    const stat = JSON.parse(line)
    if (stat.trade?.option) return line
    let hit = false
    for (const m of stat.matchers ?? []) {
      if (m.superseded || m.value !== undefined || m.string.includes('#')) continue
      const same = (/** @type {any} */ x) => Boolean(x.negate) === Boolean(m.negate)
      if (!stat.matchers.some((/** @type {any} */ x) => same(x) && !x.superseded && x.value === undefined && x.string.includes('#'))) continue
      const values = new Set((byRef.get(stat.ref)?.matchers ?? []).filter((/** @type {any} */ x) => same(x) && !x.string.includes('#') && x.value !== undefined).map((/** @type {any} */ x) => x.value))
      if (values.size !== 1) continue
      m.value = [...values][0]
      changed.push(`${stat.ref} => ${m.string}(${m.value})`)
      hit = true
    }
    return hit ? pyDumps(stat) : line
  }).join(eol)
  return { text, changed }
}

/**
 * 規則 P24(2026-12-18):「減少 / 更少 / reduced / less」寫法漏了負號(專案最初從 EE2 帶來的資料:
 * 「減少#%地圖內的怪物群大小」「#% reduced Effectiveness of Monsters in your Maps」沒有 negate,數值讀成正的)。
 * 同一列有一句只差在「增加 / 更多 / increased / more」、本身沒負號也沒固定值 → 這句補 `negate: true`(明寫 false 也改)。
 * 沒有對應句的不動(「隨飛行距離減少」只是說明文字)。
 * @returns {{ text: string, changed: number }}
 */
export function applyMissingNegate (fileText) {
  /** 英文要整個字(less 不能比到 unless / lessened),中文直接比字 */
  const swaps = [['減少', '增加'], ['更少', '更多'], ['reduced', 'increased'], ['less', 'more']]
    .map(([r, i]) => ({ re: new RegExp(/^[a-z]/.test(r) ? `\\b${r}\\b` : r, 'g'), i }))
  const eol = fileText.includes('\r\n') ? '\r\n' : '\n'
  let n = 0
  const text = fileText.split(eol).map(line => {
    if (!line.trim()) return line
    const stat = JSON.parse(line)
    const plain = new Set((stat.matchers ?? []).filter((/** @type {any} */ m) => !m.negate && m.value === undefined).map((/** @type {any} */ m) => m.string))
    let changed = false
    for (const m of stat.matchers ?? []) {
      if (m.negate || m.value !== undefined) continue
      const swap = swaps.find(w => { w.re.lastIndex = 0; return w.re.test(m.string) })
      if (!swap) continue
      if (!plain.has(m.string.replace(swap.re, swap.i))) continue
      m.negate = true
      changed = true
      n++
    }
    return changed ? pyDumps(stat) : line
  }).join(eol)
  return { text: n ? text : fileText, changed: n }
}

/**
 * 規則 P27 的逐條修正(PoE2 沿用 EE2 的資料,正負號 / 好壞方向寫錯):
 * `NEGATE_FIXES` = 這句顯示的數字就是內部值、不該帶負號;`LOWER_IS_BETTER` = 內部值越小越好(「加快 / 減少…對你的效果」這類帶負號的好詞綴,
 * 沒標會預設找 ≤,只找到更差的)。後者以 PoE1 同句的方向與規則 P24 之前的行為為準。
 */
export const NEGATE_FIXES = new Set([
  '#% slower Curse Activation', '詛咒啟動速度減緩#%',
  '#% increased chance to Avoid Resolve Loss from Enemy Projectile Hits',
  '#%增加包含的探險放置距離', '若你近期沒有偏斜擊中，\n避免#%來自偏斜擊中的傷害'
])
export const LOWER_IS_BETTER = new Set([
  '#% faster Curse Activation', '#% Resolve Mitigation from Enemy Hits',
  "#% chance to Avoid Honour loss from Enemy Hits if you've been Hit Recently",
  "#% reduced Slowing Potency of Debuffs on You if you've used a Charm Recently", '#% reduced effect of Curses on you',
  '#% to Fire Resistance while on Low Life', '# to all Attributes per Level', 'Undead Minions have #% reduced Reservation',
  'Players gain #% reduced Flask Charges', 'Players have #% less Recovery Rate of Life and Energy Shield',
  '#% less effect of Curses on Monsters', '#% increased Poison Duration on you'
])
export function applySignFixes (/** @type {string} */ fileText) {
  const eol = fileText.includes('\r\n') ? '\r\n' : '\n'
  let changed = 0
  const out = fileText.split(eol).map(line => {
    if (!line.trim()) return line
    const s = JSON.parse(line)
    let hit = false
    for (const m of s.matchers ?? []) if (m.negate && NEGATE_FIXES.has(m.string)) { delete m.negate; hit = true }
    if (LOWER_IS_BETTER.has(s.ref) && s.better !== -1) { s.better = -1; hit = true }
    if (hit) changed++
    return hit ? pyDumps(s) : line
  }).join(eol)
  return { text: changed ? out : fileText, changed }
}

/**
 * 規則 P27(2026-12-20,GitHub issue #171):交易站把「減少#%冰緩效果」這類詞綴以**正數**記錄,資料要標 `trade.inverted`
 * 查詢才會把負的內部值轉正;漏標 = 送負數、0 筆。規則 P24 補負號後 22 條沒跟著標(v0.8.1 起查不到)。
 * 判斷:交易站那個 id 的英文句子 = 我們帶 `negate` 的寫法 → 要標;= 不帶 `negate` 的寫法 → 不能標。對不上或互相矛盾的不動。
 * (PoE1 資料 5,174 條以同一條件比對全部一致。)繁中列跟著英文同 ref、同 id 的結果。
 * @param {string} enText @param {string} zhText @param {Map<string, string>} site 交易站 id → 英文句子
 */
export function applyInverted (enText, zhText, site) {
  const norm = (/** @type {string} */ t) => t.replace(/ \(Local\)/g, '').toLowerCase()
  const key = (/** @type {any} */ s) => s.ref + '|' + JSON.stringify(Object.values(s.trade?.ids ?? {}).flat().sort())
  /** @type {Map<string, boolean>} */
  const want = new Map()
  for (const line of enText.split(/\r?\n/)) {
    if (!line.trim()) continue
    const s = JSON.parse(line)
    const seen = new Set()
    for (const id of Object.values(s.trade?.ids ?? {}).flat()) {
      const t = site.get(id)
      if (!t?.includes('#')) continue
      for (const m of s.matchers ?? []) if (norm(m.string) === norm(t)) seen.add(!!m.negate)
    }
    if (seen.size === 1) want.set(key(s), [...seen][0])
  }
  const run = (/** @type {string} */ text) => {
    const eol = text.includes('\r\n') ? '\r\n' : '\n'
    let changed = 0
    const out = text.split(eol).map(line => {
      if (!line.trim()) return line
      const s = JSON.parse(line)
      const w = want.get(key(s))
      if (w === undefined || w === !!s.trade.inverted) return line
      if (w) s.trade.inverted = true
      else delete s.trade.inverted
      changed++
      return pyDumps(s)
    }).join(eol)
    return { text: changed ? out : text, changed }
  }
  return { en: run(enText), 'cmn-Hant': run(zhText) }
}

/** 怪物詞綴編號的詞綴(獵首附魔,GGPK handler `headhunter_indexable_monster_mod_name`):交易站文字只有「#」 */
const MONSTER_MOD_REF = /^When stealing #, instead /

/**
 * 規則 P29(2026-12-23,GitHub issue #179 獵首):獵首附魔「When stealing #, instead …」五條,交易站的 # 是怪物詞綴編號(1–73),
 * 物品上印的是名稱(「偷取迷霧之體時…」)→ 以現行的帶 # 句型代入 GGPK 怪物詞綴名,每個名稱一個寫法、`value` = 編號。
 * - `better` 改 0(不能比大小):查詢送 min = max = 編號(實測 2026-12-23:id 51 筆、52–52 1 筆、≥ 74 0 筆)。
 * - 同一個語言裡名稱對到兩個編號(迷霧之體 52 / 69 等)→ 不帶 `value`,只送 id。
 * 帶 # 的原句保留(交易站全句覆蓋測試、篩選列文字)。只加不刪。
 * @param {string} fileText @param {string} lang
 * @param {{ monsterMods?: Array<{ value: number, en: string, zh: string | null }> }} o
 */
export function applyMonsterMods (fileText, lang, { monsterMods = [] }) {
  /** @type {Map<string, number[]>} */ const byName = new Map()
  for (const k of monsterMods) {
    const name = (lang === 'en' ? k.en : k.zh)?.trim()
    if (name) byName.set(name, [...(byName.get(name) ?? []), k.value])
  }
  const eol = fileText.includes('\r\n') ? '\r\n' : '\n'
  let added = 0
  const text = fileText.split(eol).map(line => {
    if (!byName.size || !line.includes('"When stealing #')) return line
    const stat = JSON.parse(line)
    if (!MONSTER_MOD_REF.test(stat.ref)) return line
    const template = stat.matchers.find((/** @type {any} */ m) => !m.superseded && m.value == null && m.string.includes('#'))
    if (!template) return line
    const before = JSON.stringify(stat)
    stat.better = 0
    for (const [name, values] of byName) {
      const string = template.string.replace('#', () => name)
      if (stat.matchers.some((/** @type {any} */ m) => m.string === string)) continue
      stat.matchers.push(values.length === 1 ? { string, value: values[0] } : { string })
      added++
    }
    return JSON.stringify(stat) === before ? line : pyDumps(stat)
  }).join(eol)
  return { text, added }
}
