import * as fs from 'node:fs'
import * as path from 'node:path'
import { describe, expect, it } from 'vitest'
import { DATA_DIR } from './vitest.setup'
import { planItemNames, planNewItems, forgedBases, exchangeOnlyItems, siblingIcon, applyItemPlan, renameItemDropIds, applyAllocates, planAllocates, planSameHashIds, stripGgpkMarkup, planGeneric, pyDumps, planPrefixedTexts, planNewTradeStats, applyNewTradeStats, applyZhStatFixes, ggpkForSharedRules, planUntranslated, planTwTexts, withNameRange, planTradeStatic, planParseOnly, applyAffinities, promoteTranslated, applyHomonyms, planRadiusForms, applyMissingNegate, applyPassiveOptions, applyMonsterMods, planRuneOverrides, uniqueNamesText, applyAugments, applyMissingZhStats, applyCurrentMarks, applyFixedValues, applyRandomKeystones, planSlotForms, planRelicForms } from '../../scripts/poe2-season/lib.mjs'
import { toMatcherText, cmpKey, betterOf, planNewStats } from '../../scripts/poe1-season/lib.mjs'

/** 2026-12-11 PoE2 1.0.0.1 開季加的賽季規則(P6 / P7 / P8、同雜湊補 id、GGPK 標記、相關物品改名),合成輸入。 */
const item = (refName: string, extra: any = {}) => ({ name: refName, refName, namespace: 'ITEM', icon: 'x', tags: [], craftable: { category: 'Boots' }, w: 2, h: 2, ...extra })
const zh = (r: any, name: string) => ({ ...r, name })
const ggpk = (old: Record<string, [string, string]>, now: Record<string, [string, string]>, extra: any = {}) => {
  const m = (o: Record<string, [string, string]>) => Object.fromEntries(Object.entries(o).map(([k, [en, z]]) => [k, { en, zh: z }]))
  return { bases: { old: m(old), new: m(now) }, words: { old: {}, new: {} }, info: {}, ...extra }
}

describe('planItemNames(規則 P6:物品名稱跟著 GGPK)', () => {
  it('同一個 Metadata Id 改名 → 兩語改名;已是新版名字(含同英文名的第二個譯名)不動', () => {
    const g = ggpk(
      { A: ['Steeltoe Boots', '鐵趾長靴'], B: ['Studded Boots', '鑲釘長靴'] },
      { A: ['Studded Boots', '鉚釘長靴'], B: ['Studded Boots', '鑲釘長靴'] })
    const items = [item('Steeltoe Boots'), item('Studded Boots')]
    const r = planItemNames({ items, zhItems: [zh(items[0], '鐵趾長靴'), zh(items[1], '鑲釘長靴')], ggpk: g, tradeUniques: new Set() })
    expect([...r.edits]).toEqual([[0, { refName: 'Studded Boots', zh: '鉚釘長靴' }]])
    // 改完重跑不再動(互換 / 同名兩譯名不會來回翻)
    const after = [item('Studded Boots'), item('Studded Boots')]
    expect(planItemNames({ items: after, zhItems: [zh(after[0], '鉚釘長靴'), zh(after[1], '鑲釘長靴')], ggpk: g, tradeUniques: new Set() }).edits.size).toBe(0)
  })

  it('改名後撞到既有的列 → 不換、列在 merged', () => {
    const g = ggpk({ A: ['Fire Penetration I', '火焰穿透 I'], B: ['Elemental Penetration', '元素穿透'] },
      { A: ['Elemental Penetration', '元素穿透'], B: ['Elemental Penetration', '元素穿透'] })
    const items = [item('Elemental Penetration'), item('Fire Penetration I')]
    const r = planItemNames({ items, zhItems: [zh(items[0], '元素穿透'), zh(items[1], '火焰穿透 I')], ggpk: g, tradeUniques: new Set() })
    expect(r.edits.size).toBe(0)
    expect(r.merged).toHaveLength(1)
  })
})

describe('planNewItems(規則 P7:交易站有、資料沒有的底材)', () => {
  it('英文在 GGPK 新版唯一 → 補一列,category 由同物品種類的既有列投票', () => {
    const g = ggpk({}, { A: ['Old Boots', '舊靴'], N: ['New Boots', '新靴'] },
      { info: { A: { cls: 'Boots', w: 2, h: 2, tags: ['t'] }, N: { cls: 'Boots', w: 2, h: 2, tags: ['t'] } } })
    const r = planNewItems({ items: [item('Old Boots')], ggpk: g, tradeItems: [{ id: 'armour', entries: [{ type: 'Old Boots' }, { type: 'New Boots' }] }] })
    expect(r.rows.map(x => [x.en.refName, x.zh.name, x.en.craftable])).toEqual([['New Boots', '新靴', { category: 'Boots' }]])
    expect(r.rows[0].en.icon).toBe('%NOT_FOUND%')
  })

  it('規則 P26:通貨交易所有、交易站清單沒有的物品也補;帶等級的沿用同系列圖示', () => {
    const cls = { cls: 'StackableCurrency', w: 1, h: 1, tags: [] }
    const g = ggpk({}, { A: ['Flux (Level 8)', '熔劑（等級8）'], B: ['Flux (Level 7)', '熔劑（等級7）'], C: ['Mark of Silas', '賽拉斯之印'] }, { info: { A: cls, B: cls, C: cls } })
    const items = [{ ...item('Flux (Level 8)'), icon: 'flux.png' }]
    const entries = exchangeOnlyItems({ 'Flux (Level 8)': ['a'], 'Flux (Level 7)': ['b'], 'Mark of Silas': ['c'] }, items)
    expect(entries.map(e => e.type)).toEqual(['Flux (Level 7)', 'Mark of Silas'])
    const r = planNewItems({ items, ggpk: g, tradeItems: [{ id: 'currency', entries }] })
    expect(r.rows.map(x => x.zh.name)).toEqual(['熔劑（等級7）', '賽拉斯之印'])
    expect(siblingIcon('Flux (Level 7)', items)).toBe('flux.png')
    expect(siblingIcon('Mark of Silas', items)).toBeUndefined()
  })

  it('GGPK 還沒有繁中名 → 繁中列用英文名(不寫 null)', () => {
    const g = ggpk({}, { A: ['Old Boots', '舊靴'], N: ['New Boots', null as any] }, { info: { A: { cls: 'Boots', w: 2, h: 2, tags: [] }, N: { cls: 'Boots', w: 2, h: 2, tags: [] } } })
    const r = planNewItems({ items: [item('Old Boots')], ggpk: g, tradeItems: [{ id: 'armour', entries: [{ type: 'New Boots' }] }] })
    expect(r.rows.map(x => x.zh.name)).toEqual(['New Boots'])
  })

  it('規則 P17:符鍛 / 符煉底材不等交易站就補;同一個英文名有兩個繁中名 → 各一列;其他沒上架的底材不收', () => {
    const info = Object.fromEntries(['A', 'F', 'V1', 'V2', 'C'].map(k => [k, { cls: 'Boots', w: 2, h: 2, tags: [] }]))
    const g = ggpk({}, { A: ['Old Boots', '舊靴'], F: ['Runeforged Old Boots', '符鍛舊靴'], V1: ['Runemastered Old Boots', '符鍛老靴'], V2: ['Runemastered Old Boots', '符煉老靴'], C: ['Golden Caligae', '黃金纏鞋'] }, { info })
    const entries = forgedBases(g)
    expect(entries.map(e => e.type)).toEqual(['Runeforged Old Boots', 'Runemastered Old Boots'])
    const r = planNewItems({ items: [item('Old Boots')], ggpk: g, tradeItems: [{ id: 'armour', entries }] })
    expect(r.rejects).toEqual([])
    expect(r.rows.map(x => x.zh.name)).toEqual(['符鍛舊靴', '符鍛老靴', '符煉老靴'])
  })

  it('規則 P8:同名天賦以圖 id 分辨繁中', () => {
    const enStats = [{ ref: 'Allocates #', matchers: [], trade: { ids: { enchant: ['enchant.stat_1'] } } }]
    const r = planAllocates({ enStats, tradeStats: [{ id: 'enchant.stat_1|7', text: 'Allocates Strike True' }], passives: { 'Strike True': null }, passiveIds: { 7: { en: 'Strike True', zh: '打的好' } } })
    expect(r.adds.map(a => a.matcher)).toEqual([{ string: 'Allocates Strike True', value: 7 }, { string: '配置打的好', value: 7 }])
  })
})

describe('applyItemPlan / renameItemDropIds', () => {
  it('只改 name / refName / base 三個欄位,其餘位元組(含 Python 浮點 4.0)不動;新列接在最後', () => {
    const line = '{"name": "鐵趾長靴", "refName": "Steeltoe Boots", "namespace": "ITEM", "w": 4.0}'
    const out = applyItemPlan(line + '\r\n', 'cmn-Hant', { edits: new Map([[0, { refName: 'Studded Boots', zh: '鉚釘長靴' }]]), rows: [{ en: { name: 'X' }, zh: { name: '新' } }] })
    expect(out).toBe('{"name": "鉚釘長靴", "refName": "Studded Boots", "namespace": "ITEM", "w": 4.0}\r\n' + pyDumps({ name: '新' }) + '\r\n')
  })

  it('相關物品的 id 跟著改名(含傳奇的「名稱 // 底材」),只換完全相同的字串', () => {
    const text = '[\r\n  "UNIQUE::Kingsguard // Full Plate",\r\n  "ITEM::Kingsguard Fragment",\r\n  "GEM::A"\r\n]'
    const r = renameItemDropIds(text, [
      [{ namespace: 'UNIQUE', refName: 'Kingsguard', unique: { base: 'Full Plate' } }, { namespace: 'UNIQUE', refName: 'The Biting Gale', unique: { base: 'Full Plate' } }],
      [{ namespace: 'GEM', refName: 'A' }, { namespace: 'GEM', refName: 'A' }],
    ])
    expect(r.text).toBe(text.replace('Kingsguard // Full Plate', 'The Biting Gale // Full Plate'))
    expect(r.renamed).toHaveLength(1)
  })
})

describe('planAllocates(規則 P8:「Allocates X」新天賦選項)', () => {
  const stats = [{ ref: 'Allocates #', matchers: [{ string: 'Allocates Void', value: 3492 }], trade: { ids: { explicit: ['explicit.stat_2954116742'], enchant: ['enchant.stat_2954116742'] } } }]
  it('交易站有、資料沒有的圖 id → 兩語各一個帶 value 的 matcher;同一天賦的別種類型只加一次;GGPK 同名兩種繁中 = 判不準', () => {
    const r = planAllocates({
      enStats: stats,
      tradeStats: [
        { id: 'explicit.stat_2954116742|3492', text: 'Allocates Void' },
        { id: 'explicit.stat_2954116742|56366', text: 'Allocates Perandus Heirloom' },
        { id: 'enchant.stat_2954116742|56366', text: 'Allocates Perandus Heirloom' },
        { id: 'explicit.stat_2954116742|1', text: 'Allocates Twin' },
      ],
      passives: { 'Perandus Heirloom': '普蘭德斯傳家寶', Twin: null },
    })
    expect(r.adds).toEqual([
      { lang: 'en', ref: 'Allocates #', matcher: { string: 'Allocates Perandus Heirloom', value: 56366 } },
      { lang: 'cmn-Hant', ref: 'Allocates #', matcher: { string: '配置普蘭德斯傳家寶', value: 56366 } },
    ])
    expect(r.rejects).toHaveLength(1)
  })
})

describe('planSameHashIds(同雜湊的另一種類型 id)', () => {
  it('文字相同、雜湊只屬於一條詞綴、沒被用過 → 掛上;選項型、文字不同不收', () => {
    const enStats = [
      { ref: 'Flasks gain # charges per Second', matchers: [{ string: 'Flasks gain # charges per Second' }], trade: { ids: { explicit: ['explicit.stat_7'] } } },
      { ref: 'Other', matchers: [{ string: 'Other' }], trade: { ids: { explicit: ['explicit.stat_8'] } } },
    ]
    expect(planSameHashIds({ enStats, tradeStats: [
      { id: 'fractured.stat_7', text: 'Flasks gain # charges per Second' },
      { id: 'rune.stat_8', text: 'Something else' },
      { id: 'enchant.stat_8|1', text: 'Other' },
      { id: 'explicit.stat_7', text: 'Flasks gain # charges per Second' },
    ] })).toEqual({ 'Flasks gain # charges per Second': { fractured: ['fractured.stat_7'] } })
  })

  it('選項型詞綴:選項編號與文字都對得上 → 掛不帶 |N 的 id 一次;編號對不上、不是選項型的不收', () => {
    const matchers = [{ string: 'Legacy of Diamond', value: 4 }, { string: 'Legacy of Granite', value: 6 }]
    const row = (option?: true) => [{ ref: 'Legacy of #', matchers, trade: { ids: { explicit: ['explicit.stat_9'] }, ...(option && { option }) } }]
    const both = [{ id: 'fractured.stat_9|4', text: 'Legacy of Diamond' }, { id: 'fractured.stat_9|6', text: 'Legacy of Granite' }]
    expect(planSameHashIds({ enStats: row(true), tradeStats: both })).toEqual({ 'Legacy of #': { fractured: ['fractured.stat_9'] } })
    expect(planSameHashIds({ enStats: row(true), tradeStats: [{ id: 'fractured.stat_9|4', text: 'Legacy of Granite' }] })).toEqual({})
    expect(planSameHashIds({ enStats: row(), tradeStats: both })).toEqual({})
  })
})

describe('GGPK 文字標記(1.0.0.1 起句子帶 [關鍵字])', () => {
  it('stripGgpkMarkup:[A|顯示] → 顯示、[A] → A、字面 \\n → 換行', () => {
    expect(stripGgpkMarkup('[Projectile|投射物][Attack|攻擊]會額外[Chain|連鎖]一次')).toBe('投射物攻擊會額外連鎖一次')
    expect(stripGgpkMarkup('You cannot [Sprint]')).toBe('You cannot Sprint')
    expect(stripGgpkMarkup('a that\\nstay')).toBe('a that\nstay')
  })

  it('planGeneric:只差標記的句子不算改字', () => {
    const enStats = [{ ref: 'You cannot Sprint', matchers: [{ string: 'You cannot Sprint' }], trade: { ids: { explicit: ['explicit.stat_1'] } } }]
    const zhStats = [{ ref: 'You cannot Sprint', matchers: [{ string: '你無法衝刺' }], trade: { ids: { explicit: ['explicit.stat_1'] } } }]
    const plan = planGeneric({
      enStats, zhStats,
      ggpkOld: [{ key: 'k', en: 'You cannot Sprint', zh: '你無法衝刺' }],
      ggpkNew: [{ key: 'k', en: 'You cannot [Sprint]', zh: '你無法[Sprint|衝刺]' }],
      tradeStats: [{ id: 'explicit.stat_1' }],
    })
    expect(plan).toEqual({ adds: [], replace: [], remove: [] })
  })
})

describe('planPrefixedTexts(規則 P9:命定 / 賦予技能組合句改字)', () => {
  const st = (ref: string, ids: string[], ms: string[] = [ref]) => ({ ref, matchers: ms.map(string => ({ string })), trade: { ids: { rune: ids } } })
  const gem = (refName: string, name: string) => ({ name, refName, namespace: 'GEM' })
  it('子句在 GGPK 新版 / 技能名是寶石 → 兩語補新句、舊句 superseded;已有或判不準不動', () => {
    const enStats = [
      st('Bonded: #% Old Plant', ['rune.a']),
      st('Grants Skill: Level # Old Gem', ['rune.b']),
      st('Bonded: #% Same', ['rune.c']),
      st('Bonded: #% Unknown', ['rune.d'])
    ]
    const zhStats = [st('Bonded: #% Old Plant', ['rune.a'], ['命定: 舊植物#%']), st('Grants Skill: Level # Old Gem', ['rune.b'], ['賦予技能: 等級 # 舊寶石'])]
    const tradeStats = [
      { id: 'rune.a', text: 'Bonded: #% New Plant' }, { id: 'rune.b', text: 'Grants Skill: Level # New Gem' },
      { id: 'rune.c', text: 'Bonded: #% Same' }, { id: 'rune.d', text: 'Bonded: #% Nowhere' }
    ]
    const r = planPrefixedTexts({
      enStats, zhStats, tradeStats, ggpkNew: [{ en: '{0}% New Plant', zh: '新植物{0}%' }],
      enItems: [gem('New Gem', 'New Gem')], zhItems: [gem('New Gem', '新寶石')], toMatcherText
    })
    expect(r.adds).toEqual([
      { lang: 'en', ref: 'Bonded: #% Old Plant', matcher: { string: 'Bonded: #% New Plant' }, supersedes: 'Bonded: #% Old Plant' },
      { lang: 'cmn-Hant', ref: 'Bonded: #% Old Plant', matcher: { string: '命定: 新植物#%' }, supersedes: '命定: 舊植物#%' },
      { lang: 'en', ref: 'Grants Skill: Level # Old Gem', matcher: { string: 'Grants Skill: Level # New Gem' }, supersedes: 'Grants Skill: Level # Old Gem' },
      { lang: 'cmn-Hant', ref: 'Grants Skill: Level # Old Gem', matcher: { string: '賦予技能: 等級 # 新寶石' }, supersedes: '賦予技能: 等級 # 舊寶石' }
    ])
    expect(r.rejects).toEqual(['Bonded: #% Unknown:#% Nowhere 的繁中找不到'])
  })
})

describe('planNewTradeStats(規則 P10:交易站有、資料沒有的詞綴)與 ZH_STAT_FIXES', () => {
  const st = (ref: string, ms: any[], ids: Record<string, string[]>) => ({ ref, better: 1, matchers: ms, trade: { ids } })
  const deps = { planNewStats, toMatcherText, cmpKey, betterOf }
  it('固定值寫法撞到 → 新列 + 刪舊固定值;只差寫死數字的同形句照收;小型天賦組合句;選項 id 與繁中撞句拒收', () => {
    const enStats = [
      st('#% chance for Slam', [{ string: '#% chance for Slam' }, { string: 'Slam Always', value: 100 }], { explicit: ['explicit.a'] }),
      st('Recover 1 Life per #', [{ string: 'Recover 1 Life per #' }], { explicit: [] }),
      st('Taken Zh', [{ string: 'Taken Zh' }], { explicit: ['explicit.t'] })
    ]
    const zhStats = [st('#% chance for Slam', [{ string: '重擊#%' }], {}), st('Recover 1 Life per #', [{ string: '每#恢復1生命' }], {}), st('Taken Zh', [{ string: '撞句' }], {})]
    const ggpkNew = [
      { key: 'k1|#|stat_descriptions.csd|0', en: 'Slam Always', zh: '重擊必定' },
      { key: 'k2|#|stat_descriptions.csd|0', en: 'Recover 4 Life per {0}', zh: '每{0}恢復4生命' },
      { key: 'k3|#|stat_descriptions.csd|0', en: 'Gain {0} Thing', zh: '獲得{0}東西' },
      { key: 'k4|#|stat_descriptions.csd|0', en: 'Other Text', zh: '撞句' }
    ]
    const tradeStats = [
      { id: 'explicit.new1', text: 'Slam Always' }, { id: 'explicit.new2', text: 'Recover 4 Life per #' },
      { id: 'explicit.new3', text: 'Small Passive Skills in Radius also grant Gain # Thing' },
      { id: 'explicit.opt|3', text: 'Gain # Thing' }, { id: 'explicit.new4', text: 'Other Text' }
    ]
    const r = planNewTradeStats({ enStats, zhStats, ggpkNew, tradeStats, ...deps })
    expect(r.rows.map((x: any) => [x.ref, x.zh[0].string, Object.values(x.ids).flat()])).toEqual([
      ['Slam Always', '重擊必定', ['explicit.new1']],
      ['Recover 4 Life per #', '每#恢復4生命', ['explicit.new2']],
      ['Small Passive Skills in Radius also grant Gain # Thing', '範圍內小型天賦也會賦予 獲得#東西', ['explicit.new3']]
    ])
    expect(r.drops).toEqual([{ lang: 'en', ref: '#% chance for Slam', string: 'Slam Always', value: 100 }])
    expect(r.rejects).toEqual(['explicit.new4 Other Text:繁中「撞句」已是別列的寫法'])
    const file = enStats.map(s => pyDumps(s)).join('\r\n') + '\r\n'
    const out = applyNewTradeStats(file, 'en', r).split('\r\n').filter(Boolean).map((l: string) => JSON.parse(l))
    expect(out[0].matchers).toEqual([{ string: '#% chance for Slam' }])
    expect(out.slice(3).map((x: any) => x.ref)).toEqual(r.rows.map((x: any) => x.ref))
    expect(applyNewTradeStats(applyNewTradeStats(file, 'en', r), 'en', r)).toBe(applyNewTradeStats(file, 'en', r))
  })

  it('ZH_STAT_FIXES 只換指定列的舊句;已修好不再動', () => {
    const line = pyDumps(st('# to Level of all Strike Skill Gems', [{ string: '#全部風暴技能寶石等級' }], { rune: ['rune.x'] }))
    const once = applyZhStatFixes(line)
    expect(once.changed).toBe(1)
    expect(JSON.parse(once.text).matchers[0].string).toBe('#全部打擊技能寶石等級')
    expect(applyZhStatFixes(once.text).changed).toBe(0)
  })
})

describe('planNewTradeStats 1.0.0.2 補充', () => {
  const deps = { planNewStats, toMatcherText, cmpKey, betterOf }
  it('命定 / 賦予技能組合句;同一句的其他類型 id 併進同一列(不重複新增)', () => {
    const ggpkNew = [{ key: 'k|#|stat_descriptions.csd|0', en: '{0}% increased Rage', zh: '增加{0}%盛怒' }]
    const tradeStats = [
      { id: 'rune.r1', text: 'Bonded: #% increased Rage' },
      { id: 'skill.s1', text: 'Grants Skill: Level # Sand Blink' },
      { id: 'explicit.e1', text: 'Small Passive Skills in Radius also grant #% increased Rage' },
      { id: 'fractured.e1', text: 'Small Passive Skills in Radius also grant #% increased Rage' }
    ]
    const r = planNewTradeStats({ enStats: [], zhStats: [], ggpkNew, tradeStats, names: new Map([['Sand Blink', '沙影之瞬']]), ...deps })
    expect(r.rows.map((x: any) => [x.ref, x.zh[0].string, x.ids])).toEqual([
      ['Bonded: #% increased Rage', '命定: 增加#%盛怒', { rune: ['rune.r1'] }],
      ['Grants Skill: Level # Sand Blink', '賦予技能: 等級 # 沙影之瞬', { skill: ['skill.s1'] }],
      ['Small Passive Skills in Radius also grant #% increased Rage', '範圍內小型天賦也會賦予 增加#%盛怒', { explicit: ['explicit.e1'], fractured: ['fractured.e1'] }]
    ])
  })

  it('繁中同字:id 已失效的舊列讓出句子、還活著的列併 id;繁中空的用英文', () => {
    const ggpkNew = [
      { key: 'a|#|stat_descriptions.csd|0', en: 'Storm Skills have +{0} to Limit', zh: '技能上限+{0}' },
      { key: 'b|#|stat_descriptions.csd|0', en: 'Enemies have double Power', zh: '敵人擁有兩倍強度' }
    ]
    const enStats = [
      { ref: 'Skills have +# to Limit', matchers: [{ string: 'Skills have +# to Limit' }], trade: { ids: { explicit: ['explicit.live'] } } },
      { ref: 'old', matchers: [{ string: 'old' }, { string: 'old2' }], trade: { ids: { explicit: [] } } }
    ]
    const zhStats = [
      { ...enStats[0], matchers: [{ string: '技能上限#' }] },
      { ...enStats[1], matchers: [{ string: '舊' }, { string: '敵人擁有兩倍強度', value: 100 }] }
    ]
    const r = planNewTradeStats({ enStats, zhStats, ggpkNew, tradeStats: [{ id: 'explicit.s', text: 'Storm Skills have +# to Limit' }, { id: 'explicit.p', text: 'Enemies have double Power' }], ...deps })
    expect(r.twins).toEqual({ 'Skills have +# to Limit': { explicit: ['explicit.s'] } })
    expect(r.adds).toEqual([{ lang: 'en', ref: 'Skills have +# to Limit', matcher: { string: 'Storm Skills have +# to Limit', superseded: true } }])
    expect(r.drops).toEqual([{ lang: 'cmn-Hant', ref: 'old', string: '敵人擁有兩倍強度', value: 100 }])
    expect(r.rows.map((x: any) => x.ref)).toEqual(['Enemies have double Power'])
  })

  it('P12 / P13 用的 GGPK 列:副檔名改成共用規則認得的、永恆珠寶略過、整組相同只留一組', () => {
    const rows = [
      { key: 'x|1|#|stat_descriptions.csd|0', en: 'A', zh: '甲', handlers: [] },
      { key: 'local_x|1|#|stat_descriptions.csd|3', en: 'A', zh: '甲', handlers: [] },
      { key: 'm|#|endgame_map_stat_descriptions.csd|0', en: 'M', zh: '圖', handlers: [] },
      { key: 'local_unique_jewel_alternate_tree_version z|1 #|stat_descriptions.csd|0', en: 'T', zh: '永', handlers: [] }
    ]
    expect(ggpkForSharedRules(rows, { skipTimeless: true }).map((r: any) => r.key)).toEqual(['x|1|#|stat_descriptions.txt|0', 'm|#|map_stat_descriptions.txt|0'])
  })

  it('P13 補充:只差正負號的不加、征服者名稱範圍搬到 advanced', () => {
    const zhStats = [
      { ref: 'thorns', matchers: [{ string: '最大生命#%-#%的荊棘' }] },
      { ref: 'jewel', matchers: [{ string: '將#個靈魂獻祭給骷髏馬克（阿姆納姆-烏拉曼）以示榮耀' }] }
    ]
    expect(withNameRange([
      { ref: 'thorns', matcher: { string: '最大生命#%#%的荊棘' } },
      { ref: 'jewel', matcher: { string: '以#個靈魂榮耀骷髏馬克之名' } }
    ], zhStats)).toEqual([{ ref: 'jewel', matcher: { string: '以#個靈魂榮耀骷髏馬克之名', advanced: '以#個靈魂榮耀骷髏馬克(阿姆納姆-烏拉曼)之名' } }])
  })

  it('P14:沒翻譯的句子補英文進繁中、改字後與別列同字的 id 掛過去', () => {
    const enStats = [
      { ref: 'pierce', matchers: [{ string: '#% Surpassing chance' }], trade: { ids: { explicit: ['explicit.a'] } } },
      { ref: 'bleed', matchers: [{ string: '#% chance to inflict Bleeding on Hit' }], trade: { ids: { explicit: ['explicit.b'] } } },
      { ref: 'local bleed', matchers: [{ string: '#% chance to cause Bleeding on Hit' }], trade: { ids: { explicit: ['explicit.c'] } } }
    ]
    const zhStats = enStats.map(s => ({ ...s, matchers: [{ string: `${s.ref} 中` }] }))
    const r = planUntranslated({ enStats, zhStats, toMatcherText, ggpkNew: [{ key: 'p|#|stat_descriptions.txt|0', en: '{0}% Surpassing chance', zh: null }], tradeStats: [{ id: 'explicit.c', text: '#% chance to inflict Bleeding on Hit' }] })
    expect(r.zhAdds).toEqual([{ lang: 'cmn-Hant', ref: 'pierce', matcher: { string: '#% Surpassing chance', superseded: true } }])
    expect(r.fill).toEqual({ bleed: { explicit: ['explicit.c'] } })
  })

  it('P15:清單沒有的代碼拿掉、缺的補上(換界石除外)、補圖示、列出整列都沒有的', () => {
    const items = [
      { refName: 'Dead Gem', namespace: 'GEM', tradeTag: 'dead-gem', icon: 'x', tags: [] },
      { refName: 'Iron', namespace: 'ITEM', icon: '%NOT_FOUND%', tags: ['a'], craftable: { category: 'Currency' } },
      { refName: 'Waystone (Tier 1)', namespace: 'ITEM', icon: 'x', tags: [], craftable: { category: 'Map' } },
      { refName: 'Chaos Orb', namespace: 'ITEM', icon: 'x', tags: [], tradeTag: 'chaos' }
    ]
    const tradeStatic = [{ id: 'c', entries: [{ id: 'sep', text: '' }, { id: 'chaos', text: 'Chaos Orb' }, { id: 'iron', text: 'Iron', image: '/i.png' }, { id: 'waystone-1', text: 'Waystone (Tier 1)' }, { id: 'new', text: 'New One' }] }]
    const r = planTradeStatic({ items, tradeStatic })
    expect([...r.edits]).toEqual([[0, { tradeTag: null }], [1, { tradeTag: 'iron', icon: 'https://web.poecdn.com/i.png' }]])
    expect(r.missing).toEqual(['New One'])
    const out = applyItemPlan(items.map(i => pyDumps(i)).join('\n') + '\n', 'en', { edits: r.edits, rows: [] }).split('\n').filter(Boolean).map((l: string) => JSON.parse(l))
    expect(out[0].tradeTag).toBeUndefined()
    expect(out[1]).toMatchObject({ tradeTag: 'iron', icon: 'https://web.poecdn.com/i.png', tags: ['a'] })
    expect(planTradeStatic({ items: out, tradeStatic }).edits.size).toBe(0)
  })

  it('P16:交易站沒有 id 的詞綴只解析(空清單),已有的不重複、繁中撞句拒收', () => {
    const ggpkNew = [
      { key: 'a|1|#|stat_descriptions.csd|0', en: 'More {0}', zh: '更多{0}' }, { key: 'a|#|-1|stat_descriptions.csd|0', en: 'Less {0}', zh: '更少{0}' },
      { key: 'b|#|stat_descriptions.csd|0', en: 'B', zh: '撞句' }
    ]
    const r = planParseOnly({ ggpkNew, haveEn: new Set(['Forgemark', 'Greater Forgemark', 'Perfect Forgemark', 'Bloodmark']), haveZh: new Set(['撞句']), tradeIds: new Set(['explicit.forgemarked|17']), toMatcherText, keys: ['a', 'b'] })
    expect(r.rows.map((x: any) => [x.ref, x.zh.length, x.ids])).toEqual([['More #', 2, { explicit: [], implicit: [] }], ['Upgrading Forgemark', 1, { explicit: ['explicit.forgemarked|17'] }]])
    expect(r.rejects).toHaveLength(1)
  })
})

describe('applyAllocates(規則 P8:已有的天賦選項改名 / 補塗油配方)', () => {
  const row = (matchers: any[]) => pyDumps({ ref: 'Allocates #', matchers })
  const read = (t: string) => JSON.parse(t).matchers
  const passiveIds = {
    6229: { en: 'Rapier', zh: '細劍' }, 45013: { en: 'Press the Advantage', zh: '乘勝追擊' }, 1: { en: 'Same', zh: '同名' }, 2: { en: 'Same', zh: '同名' }, 3: { en: 'Shuriken ', zh: '手裏劍' }
  }

  it('改名:新名在前、配方照抄、舊名 superseded;舊名已是別的選項的名字 → 拿掉', () => {
    const r = applyAllocates(row([{ string: '配置乘勝追擊', value: 6229, oils: '1,2,3' }, { string: '配置終結之擊', value: 45013, oils: '4,5,6' }]), 'cmn-Hant', { passiveIds })
    expect(read(r.text)).toEqual([
      { string: '配置細劍', value: 6229, oils: '1,2,3' },
      { string: '配置乘勝追擊', value: 45013, oils: '4,5,6' },
      { string: '配置終結之擊', value: 45013, oils: '4,5,6', superseded: true }
    ])
    expect(applyAllocates(r.text, 'cmn-Hant', { passiveIds }).text).toBe(r.text)
  })

  // 失敗代表:1.0.1.1 圖 id 27417 改名、舊名換到新圖 id 9609 → 「配置普洛斯彼羅的協議」查成爆破專家
  it('舊名換到資料還沒有的圖 id:同一輪拿掉舊名並補上新選項;已經標 superseded 的舊名也拿掉;跑第二輪不再變', () => {
    const ids = { 27417: { en: 'Explosives Expert', zh: '爆破專家' }, 9609: { en: "Prospero's Pact", zh: '普洛斯彼羅的協議' }, 5: { en: 'New', zh: '新' } }
    const o = { passiveIds: ids, anoints: { 27417: '9,4,4', 9609: '5,5,1' }, tradeValues: new Set([27417, 9609, 5]) }
    const start = { en: [{ string: "Allocates Prospero's Pact", value: 27417, oils: '9,4,4' }, { string: 'Allocates Old', value: 5, superseded: true }], zh: [{ string: '配置普洛斯彼羅的協議', value: 27417, oils: '9,4,4' }] }
    const stat = (matchers: any[]) => ({ ref: 'Allocates #', matchers, trade: { ids: { enchant: ['enchant.stat_1'] } } })
    const plan = (en: any[], zh: any[]) => planAllocates({ enStats: [stat(en)], zhStats: [stat(zh)], tradeStats: [{ id: 'enchant.stat_1|9609', text: "Allocates Prospero's Pact" }], passives: { "Prospero's Pact": '普洛斯彼羅的協議' }, ...o })
    expect(plan(start.en, start.zh).adds).toEqual([
      { lang: 'en', ref: 'Allocates #', matcher: { string: "Allocates Prospero's Pact", value: 9609, oils: '5,5,1' } },
      { lang: 'cmn-Hant', ref: 'Allocates #', matcher: { string: '配置普洛斯彼羅的協議', value: 9609, oils: '5,5,1' } }
    ])
    const en = read(applyAllocates(row(start.en), 'en', o).text)
    const zh = read(applyAllocates(row(start.zh), 'cmn-Hant', o).text)
    // 舊名(Old)沒有別的選項用 → 留著
    expect(en).toEqual([{ string: 'Allocates Explosives Expert', value: 27417, oils: '9,4,4' }, { string: 'Allocates Old', value: 5, superseded: true, oils: undefined }].map(({ oils, ...m }) => oils ? { ...m, oils } : m))
    expect(zh).toEqual([{ string: '配置爆破專家', value: 27417, oils: '9,4,4' }])
    const stale = [...zh, { string: '配置普洛斯彼羅的協議', value: 27417, oils: '9,4,4', superseded: true }]
    expect(read(applyAllocates(row(stale), 'cmn-Hant', o).text)).toEqual(zh)
    const done = [...zh, { string: '配置普洛斯彼羅的協議', value: 9609, oils: '5,5,1' }]
    expect(read(applyAllocates(row(done), 'cmn-Hant', o).text)).toEqual(done)
    expect(plan([...en, { string: "Allocates Prospero's Pact", value: 9609 }], done).adds).toEqual([])
  })

  it('反例:名字相同不動、GGPK 沒有的圖 id 不動、新名與別的選項同名不加第二個;名字尾端空白去掉', () => {
    const same = row([{ string: '配置細劍', value: 6229 }, { string: '配置不明', value: 99 }])
    expect(applyAllocates(same, 'cmn-Hant', { passiveIds }).text).toBe(same)
    expect(read(applyAllocates(row([{ string: '配置同名', value: 1 }, { string: '配置舊', value: 2 }]), 'cmn-Hant', { passiveIds }).text))
      .toEqual([{ string: '配置同名', value: 1 }, { string: '配置舊', value: 2, superseded: true }])
    expect(read(applyAllocates(row([{ string: 'Allocates Old', value: 3 }]), 'en', { passiveIds }).text)[0].string).toBe('Allocates Shuriken')
  })

  it('已失效的圖 id(沒配方、交易站沒列)與有效的選項同名 → 拿掉;沒有同名的留著', () => {
    const t = row([{ string: '配置同名', value: 1 }, { string: '配置舊', value: 2 }, { string: '配置不明', value: 99 }])
    expect(read(applyAllocates(t, 'cmn-Hant', { passiveIds, tradeValues: new Set([2]) }).text))
      .toEqual([{ string: '配置同名', value: 2 }, { string: '配置舊', value: 2, superseded: true }, { string: '配置不明', value: 99 }])
  })

  it('缺配方的補上,已有的不改', () => {
    const r = applyAllocates(row([{ string: '配置細劍', value: 6229 }, { string: '配置乘勝追擊', value: 45013, oils: '4,5,6' }]), 'cmn-Hant', { passiveIds, anoints: { 6229: '7,8,9', 45013: '0,0,0' } })
    expect(read(r.text).map((m: any) => m.oils)).toEqual(['7,8,9', '4,5,6'])
  })
})

describe('applyAffinities(規則 P19:「賦予 <等階> X 親和」選項)', () => {
  const trade = {
    intl: [{ id: 'explicit.stat_1|44', text: 'Grants Moderate Flow Affinity' }, { id: 'explicit.stat_1|2', text: 'Grants Moderate Scorching Affinity' }, { id: 'explicit.stat_2|5', text: 'Grants Greater Impact Affinity' }, { id: 'explicit.stat_9', text: 'Grants Immunity' }],
    tw: [{ id: 'explicit.stat_1|2', text: '賦予中階灼熱親和' }]
  }
  const parse = (t: string) => t.trim().split('\n').map(l => JSON.parse(l))
  it('每個等階一列、每個選項一個帶 value 的寫法;台服有譯文就用它;重跑不重複', () => {
    const first = applyAffinities('{"ref": "x", "matchers": []}\n', 'cmn-Hant', trade)
    expect(first.added).toBe(3)
    expect(parse(first.text).slice(1)).toEqual([
      { ref: 'Grants Moderate # Affinity', better: 0, matchers: [{ string: '賦予中階灼熱親和', value: 2 }, { string: '賦予Moderate Flow Affinity', value: 44 }], trade: { ids: { explicit: ['explicit.stat_1'] }, option: true } },
      { ref: 'Grants Greater # Affinity', better: 0, matchers: [{ string: '賦予Greater Impact Affinity', value: 5 }], trade: { ids: { explicit: ['explicit.stat_2'] }, option: true } }
    ])
    expect(applyAffinities(first.text, 'cmn-Hant', trade)).toEqual({ text: first.text, added: 0 })
  })
  it('交易站還沒列的選項用 GGPK 補;該等階有選項對不上就不補', () => {
    const ggpk = [{ value: 1, en: 'Greater Molten Affinity' }, { value: 5, en: 'Greater Impact Affinity' }, { value: 2, en: 'Moderate Other Affinity' }, { value: 9, en: 'Moderate Charged Affinity' }]
    const rows = parse(applyAffinities('', 'en', { ...trade, ggpk }).text)
    expect(rows.find((r: any) => r.ref === 'Grants Greater # Affinity').matchers).toEqual([{ string: 'Grants Greater Molten Affinity', value: 1 }, { string: 'Grants Greater Impact Affinity', value: 5 }])
    expect(rows.find((r: any) => r.ref === 'Grants Moderate # Affinity').matchers.map((m: any) => m.value)).toEqual([2, 44])
  })
})

describe('applyHomonyms(規則 P20:繁中同名的不同物品)', () => {
  const run = (items: any[], extra: any = {}) => applyHomonyms(items.map(r => JSON.stringify(r)).join('\n') + '\n', {
    bases: Object.fromEntries(items.map((r, i) => [`id${i}`, { en: r.refName }])), info: {}, supportTexts: {}, classZh: { A: '匕首', B: '雙手劍' }, ...extra })
  const discs = (t: string) => t.trim().split('\n').map(l => JSON.parse(l).disc?.sectionText)
  const two = (ns = 'ITEM') => [{ name: '甲', refName: 'X', namespace: ns }, { name: '甲', refName: 'Y', namespace: ns }]
  it('種類不同用種類;重跑不變', () => {
    const p = { info: { id0: { cls: 'A' }, id1: { cls: 'B' } } }
    const a = run(two(), p)
    expect(discs(a.text)).toEqual(['物品種類: 匕首', '物品種類: 雙手劍'])
    expect(applyHomonyms(a.text, { bases: { id0: { en: 'X' }, id1: { en: 'Y' } }, supportTexts: {}, classZh: { A: '匕首', B: '雙手劍' }, ...p } as any).changed).toBe(0)
  })
  it('種類相同用說明文字;巢狀標記拆不乾淨時只取到前一個句號', () => {
    const r = run(two('GEM'), { info: { id0: { cls: 'A' }, id1: { cls: 'A' } }, supportTexts: { id0: '輔助[Hit|擊中]。無法輔助[A|完全[B|護甲]破壞。', id1: '輔助衰敗。' } })
    expect(discs(r.text)).toEqual(['輔助擊中。', '輔助衰敗。'])
  })
  it('GGPK 說明改字 → 換掉自己寫過的條件;別的規則寫的 disc 不動', () => {
    const info = { id0: { cls: 'A' }, id1: { cls: 'A' } }
    const old = two('GEM').map((r, i) => ({ ...r, disc: { sectionText: ['舊甲。', '舊乙。'][i] } }))
    const line = (rs: any[]) => rs.map(r => `{"name": "${r.name}", "refName": "${r.refName}", "namespace": "GEM", "disc": {"sectionText": "${r.disc.sectionText}"}}`).join('\n') + '\n'
    const r = applyHomonyms(line(old), { bases: { id0: { en: 'X' }, id1: { en: 'Y' } }, info, supportTexts: { id0: '新甲。', id1: '舊乙。' }, classZh: { A: '匕首' } } as any)
    expect(r).toMatchObject({ changed: 1, open: [] })
    expect(discs(r.text)).toEqual(['新甲。', '舊乙。'])
    expect(run([{ ...two()[0], disc: { propAR: true } }, two()[1]], { info: { id0: { cls: 'A' }, id1: { cls: 'B' } } })).toMatchObject({ changed: 0, open: ['ITEM|甲'] })
  })
  it('分不出來的不寫、列進 open;同一件物品兩列與傳奇不管', () => {
    expect(run(two(), { info: { id0: { cls: 'A' }, id1: { cls: 'A' } } })).toMatchObject({ changed: 0, open: ['ITEM|甲'] })
    expect(run([two()[0], two()[0]])).toMatchObject({ changed: 0, open: [] })
    expect(run(two('UNIQUE'))).toMatchObject({ changed: 0, open: [] })
  })
})

describe('promoteTranslated:譯文排到暫放的英文前面', () => {
  const run = (matchers: any[]) => JSON.parse(promoteTranslated(JSON.stringify({ ref: 'x', matchers })).text).matchers
  it('英文在前、譯文在後 → 譯文在前、英文標 superseded', () => {
    expect(run([{ string: 'Deal # Damage' }, { string: '造成#傷害' }])).toEqual([{ string: '造成#傷害' }, { string: 'Deal # Damage', superseded: true }])
  })
  it('沒有譯文、譯文都是舊寫法、選項型 → 不動', () => {
    for (const ms of [[{ string: 'A' }], [{ string: 'A' }, { string: '甲', superseded: true }], [{ string: 'A', value: 1 }, { string: '甲', value: 2 }]]) expect(run(ms)).toEqual(ms)
  })
})

describe('planTwTexts(規則 P18:台服交易站的繁中寫法)', () => {
  const stat = (ref: string, strings: string[], id: string) => ({ ref, matchers: strings.map(string => ({ string })), trade: { ids: { explicit: [id] } } })
  it('還沒翻譯的列 → 台服那句當現行;已有繁中的 → 多一種寫法;去掉交易站附註與 +', () => {
    const r = planTwTexts({
      zhStats: [stat('#% chance X', ['#% chance X'], 'explicit.a'), stat('# to Y', ['Y等級#'], 'explicit.b')],
      twStats: [{ id: 'explicit.a', text: '有#%機率X' }, { id: 'explicit.b', text: '+#Y等級（珠寶）' }]
    })
    expect(r.adds).toEqual([
      { lang: 'cmn-Hant', ref: '#% chance X', matcher: { string: '有#%機率X' }, supersedes: '#% chance X' },
      { lang: 'cmn-Hant', ref: '# to Y', matcher: { string: '#Y等級', superseded: true } }
    ])
  })

  it('反例:只差「+」的算已有;沒有 # 的、聖域專用的列不收', () => {
    const sanctum = { ref: '#% Z', matchers: [{ string: '玩家#%' }], trade: { ids: { explicit: ['explicit.z'], sanctum: ['sanctum.z'] } } }
    const twStats = [{ id: 'explicit.s', text: '精魂+#' }, { id: 'explicit.h', text: '使用' }, { id: 'explicit.z', text: '+#%全部' }]
    expect(planTwTexts({ zhStats: [stat('# S', ['精魂+#'], 'explicit.s'), stat('Has ', ['使用 '], 'explicit.h'), sanctum], twStats }).adds).toEqual([])
  })

  it('反例:已有的、別條詞綴的句子、# 個數不同、寫死數字、英文都不收', () => {
    const zhStats = [stat('# A', ['甲#'], 'explicit.a'), stat('# B', ['乙#'], 'explicit.b'), stat('# C', ['丙#'], 'explicit.c'), stat('# D', ['丁#'], 'explicit.d')]
    const twStats = [{ id: 'explicit.a', text: '甲+# (部分)' }, { id: 'explicit.b', text: '甲#' }, { id: 'explicit.c', text: '含1個#' }, { id: 'explicit.c', text: '丙' }, { id: 'explicit.d', text: '# D' }]
    expect(planTwTexts({ zhStats, twStats }).adds).toEqual([])
  })
})

describe('planRadiusForms(規則 P23:「範圍內天賦也會賦予 X」跟著 X 本身的寫法)', () => {
  const row = (ref: string, matchers: any[]) => ({ ref, better: 1, matchers, trade: { ids: { explicit: ['explicit.x'] } } })
  const base = (lang: 'en' | 'zh') => lang === 'en'
    ? row('#% increased Slowing', [{ string: '#% increased Slowing' }, { string: '#% reduced Slowing', negate: true }, { string: 'old #% Slowing', superseded: true }])
    : row('#% increased Slowing', [{ string: '增加#%緩速' }, { string: '減少#%緩速', negate: true }])
  const comp = (lang: 'en' | 'zh') => lang === 'en'
    ? row('Notable Passive Skills in Radius also grant #% increased Slowing', [{ string: 'Notable Passive Skills in Radius also grant #% increased Slowing' }])
    : row('Notable Passive Skills in Radius also grant #% increased Slowing', [{ string: '範圍內核心天賦也會賦予 增加#%緩速' }])
  // 失敗代表:組合句只收了增加,減少(GitHub issue #154 時迭綠寶石「範圍內核心天賦也會賦予 減少2(5-2)%…」)認不得
  it('補 X 的其他寫法(帶 negate / superseded 旗標),兩語都補', () => {
    const adds = planRadiusForms({ enStats: [base('en'), comp('en')], zhStats: [base('zh'), comp('zh')] })
    expect(adds).toEqual([
      { lang: 'en', ref: comp('en').ref, matcher: { string: 'Notable Passive Skills in Radius also grant #% reduced Slowing', negate: true } },
      { lang: 'en', ref: comp('en').ref, matcher: { string: 'Notable Passive Skills in Radius also grant old #% Slowing', superseded: true } },
      { lang: 'cmn-Hant', ref: comp('zh').ref, matcher: { string: '範圍內核心天賦也會賦予 減少#%緩速', negate: true } }
    ])
  })
  // 失敗代表:X 有兩種同方向的現行寫法時,組合句也多一個現行寫法 → 正則「物品詞綴數值」頁當成多種寫法而排除
  it('組合句同方向已有現行寫法 → 補上的標 superseded(只供解析)', () => {
    const b = row('#% increased Pack', [{ string: '增加#%怪物群' }, { string: '增加#%地圖怪物群' }])
    const c = row('Small Passive Skills in Radius also grant #% increased Pack', [{ string: '範圍內小型天賦也會賦予 增加#%怪物群' }])
    expect(planRadiusForms({ enStats: [], zhStats: [b, c] })).toEqual([
      { lang: 'cmn-Hant', ref: c.ref, matcher: { string: '範圍內小型天賦也會賦予 增加#%地圖怪物群', superseded: true } }
    ])
  })
  // 失敗代表:找不到前綴(組合句不是「前綴 + X 的某一句」)、X 有好幾列、或新句已是別列的寫法時還硬加
  it('判不準就不加', () => {
    const odd = row(comp('zh').ref, [{ string: '範圍內核心天賦會賦予緩速' }])
    expect(planRadiusForms({ enStats: [], zhStats: [base('zh'), odd] })).toEqual([])
    expect(planRadiusForms({ enStats: [], zhStats: [base('zh'), base('zh'), comp('zh')] })).toEqual([])
    const taken = row('Other', [{ string: '範圍內核心天賦也會賦予 減少#%緩速' }])
    expect(planRadiusForms({ enStats: [], zhStats: [base('zh'), comp('zh'), taken] })).toEqual([])
  })
})

describe('applyMissingNegate(規則 P24:「減少」寫法漏了負號)', () => {
  const line = (ref: string, matchers: any[]) => JSON.stringify({ ref, better: 1, matchers })
  // 失敗代表:「減少 5% 地圖內的怪物群大小」被讀成 +5%(EE2 帶來的資料漏了 negate),查價條件方向相反
  it('有只差「增加 / increased」的對應句、自己沒負號 → 補 negate(含明寫 false),兩語都處理', () => {
    const zh = line('#% increased Pack Size in Map', [{ string: '增加#%地圖內的怪物群大小' }, { string: '減少#%地圖內的怪物群大小' }])
    const en = line('Monsters have #% increased Effectiveness', [{ string: '#% increased Effectiveness of Monsters in your Maps' }, { string: '#% reduced Effectiveness of Monsters in your Maps', negate: false }])
    const z = applyMissingNegate(zh)
    expect(z.changed).toBe(1)
    expect(JSON.parse(z.text).matchers[1]).toEqual({ string: '減少#%地圖內的怪物群大小', negate: true })
    expect(JSON.parse(applyMissingNegate(en).text).matchers[1].negate).toBe(true)
  })
  // 失敗代表:沒有對應句(「隨飛行距離減少」只是說明)、對應句本身帶負號、帶固定值的句子被誤改
  it('判不準就不動', () => {
    const cases = [
      line('# more', [{ string: '造成#%更多傷害，隨飛行距離減少' }]),
      line('#% reduced X', [{ string: '減少#%甲', negate: true }, { string: '增加#%甲', negate: true }]),
      line('#% increased Y', [{ string: '增加#%乙' }, { string: '減少5%乙', value: 5 }])
    ]
    for (const c of cases) expect(applyMissingNegate(c)).toEqual({ text: c, changed: 0 })
  })
})

describe('applyPassiveOptions(規則 P28:選項名是天賦名,交易站有、資料沒有的選項)', () => {
  const ref = 'Passives in Radius of # can be Allocated\nwithout being connected to your tree'
  const row = (lang: string, matchers: any[]) => JSON.stringify({ ref, better: 1, matchers, trade: { ids: { explicit: ['explicit.stat_7'] }, option: true } }, null, 0).replace(/,"/g, ', "').replace(/":/g, '": ') + '\n'
  const en = (n: string) => `Passives in Radius of ${n} can be Allocated\nwithout being connected to your tree`
  const intl = ['Oasis', 'Conduit', 'Emergency Aid', 'Nobody'].map((n, i) => ({ id: `explicit.stat_7|${i + 1}`, text: en(n) }))
  const passives = { Oasis: '幻景綠洲', Conduit: '導電', 'Emergency Aid': '緊急援助' }
  const zh = (n: string) => `範圍${n}內的天賦可以在沒有連結你的天賦樹下被配置`
  const values = (text: string) => JSON.parse(text).matchers.map((m: any) => [m.string, m.value])
  it('英文照交易站原文、繁中依既有句型代入 GGPK 譯名;沒有譯名的不補;重跑不重複', () => {
    const e = applyPassiveOptions(row('en', [{ string: en('Oasis'), value: 1 }, { string: en('Conduit'), value: 2 }]), 'en', { intl, passives })
    expect(values(e.text).slice(2)).toEqual([[en('Emergency Aid'), 3]])
    const z = applyPassiveOptions(row('cmn-Hant', [{ string: zh('幻景綠洲'), value: 1 }, { string: zh('導電'), value: 2 }]), 'cmn-Hant', { intl, passives })
    expect(values(z.text).slice(2)).toEqual([[zh('緊急援助'), 3]])
    expect(applyPassiveOptions(z.text, 'cmn-Hant', { intl, passives })).toEqual({ text: z.text, added: 0 })
  })
  it('繁中句型推不出來(只有一個既有選項、或兩個推出不同句型)就不補', () => {
    const one = row('cmn-Hant', [{ string: zh('幻景綠洲'), value: 1 }])
    expect(applyPassiveOptions(one, 'cmn-Hant', { intl, passives }).added).toBe(0)
    const mixed = row('cmn-Hant', [{ string: zh('幻景綠洲'), value: 1 }, { string: `導電範圍內`, value: 2 }])
    expect(applyPassiveOptions(mixed, 'cmn-Hant', { intl, passives }).added).toBe(0)
  })
  it('不是選項型、或交易站選項文字不符合 ref 句型的不動', () => {
    const plain = JSON.stringify({ ref, matchers: [], trade: { ids: { explicit: ['explicit.stat_7'] } } }) + '\n'
    expect(applyPassiveOptions(plain, 'en', { intl, passives }).added).toBe(0)
    const odd = [{ id: 'explicit.stat_7|9', text: 'Emergency Aid' }]
    expect(applyPassiveOptions(row('en', []), 'en', { intl: odd, passives }).added).toBe(0)
  })
})

describe('applyMonsterMods(規則 P29:獵首附魔的怪物詞綴名,GitHub issue #179)', () => {
  const row = (ref: string, matchers: any[]) => pyDumps({ ref, better: 1, matchers, trade: { ids: { enchant: ['enchant.stat_1'] } } }) + '\n'
  const ref = 'When stealing #, instead gain a random Runic Modifier for 20 seconds'
  const monsterMods = [
    { value: 1, en: 'Hasted', zh: '急速' }, { value: 52, en: 'Shroud Walker', zh: '迷霧之體' }, { value: 69, en: 'Shroud Walker', zh: '迷霧之體' },
    { value: 55, en: 'Lightning Mirage When Hit', zh: '被擊中時閃電幻影' }, { value: 71, en: 'Lightning Mirages When Hit', zh: '被擊中時閃電幻影' }, { value: 9, en: 'New One', zh: null }
  ]
  const zhRow = row(ref, [{ string: '偷取#時，改為獲得一條隨機符文詞綴，持續20秒' }])
  it('每個名稱一個寫法、value = 編號、better 改 0;同語言同名的兩個編號不帶 value;沒譯名的不補;重跑不變', () => {
    const z = applyMonsterMods(zhRow, 'cmn-Hant', { monsterMods })
    const stat = JSON.parse(z.text)
    expect(stat.better).toBe(0)
    expect(stat.matchers).toEqual([
      { string: '偷取#時，改為獲得一條隨機符文詞綴，持續20秒' },
      { string: '偷取急速時，改為獲得一條隨機符文詞綴，持續20秒', value: 1 },
      { string: '偷取迷霧之體時，改為獲得一條隨機符文詞綴，持續20秒' },
      { string: '偷取被擊中時閃電幻影時，改為獲得一條隨機符文詞綴，持續20秒' }
    ])
    expect(applyMonsterMods(z.text, 'cmn-Hant', { monsterMods })).toEqual({ text: z.text, added: 0 })
    const e = JSON.parse(applyMonsterMods(row(ref, [{ string: ref }]), 'en', { monsterMods }).text)
    expect(e.matchers.map((m: any) => m.value)).toEqual([undefined, 1, undefined, 55, 71, 9])
  })
  it('沒有 GGPK 名稱表、或不是「When stealing #」的列 → 逐字不變', () => {
    expect(applyMonsterMods(zhRow, 'cmn-Hant', {}).text).toBe(zhRow)
    const other = row('Leeches #% of maximum Life', [{ string: '偷取#%最大生命' }])
    expect(applyMonsterMods(other, 'cmn-Hant', { monsterMods }).text).toBe(other)
  })
})

// 失敗代表:規則改過的行少了 \r → 下一條規則逐行切檔時把兩筆黏成一筆
it.each(['en', 'cmn-Hant'])('%s 資料檔行尾一致(全部 CRLF 或全部 LF)', lang => {
  for (const file of ['items.ndjson', 'stats.ndjson']) {
    const text = fs.readFileSync(path.join(DATA_DIR, lang, file), 'utf8')
    const crlf = text.split('\r\n').length; const all = text.split('\n').length
    expect([1, all], file).toContain(crlf)
  }
})

describe('規則 P30–P34(GitHub issue #184 #193 與同類掃描)', () => {
  const lines = (...r: any[]) => r.map(x => pyDumps(x)).join('\n') + '\n'
  const back = (t: string) => t.split('\n').filter(Boolean).map(l => JSON.parse(l))

  it('P30:嵌入後改印的句子掛到同一個 stat、標 superseded;已有的不重複;沒譯文 / 找不到那一列 → 拒收', () => {
    const id = 'dummy_display_stat_rune_fire_convert'
    const enStats = [{ id, ref: 'To Fire', matchers: [{ string: 'To Fire' }] }]
    const zhStats = [{ id, ref: 'To Fire', matchers: [{ string: '轉為火焰' }] }]
    const overrides = { fire: { en: 'Forged by Passion', zh: '由熱情所鍛造' } }
    const r = planRuneOverrides({ enStats, zhStats, overrides })
    expect(r).toEqual({ rejects: [], adds: [
      { lang: 'en', ref: 'To Fire', matcher: { string: 'Forged by Passion', superseded: true } },
      { lang: 'cmn-Hant', ref: 'To Fire', matcher: { string: '由熱情所鍛造', superseded: true } }] })
    enStats[0].matchers.push(r.adds[0].matcher as any); zhStats[0].matchers.push(r.adds[1].matcher as any)
    expect(planRuneOverrides({ enStats, zhStats, overrides }).adds).toEqual([])
    const off = planRuneOverrides({ enStats, zhStats, overrides: { fire: { en: 'Forged by Passion', zh: null }, void: { en: 'X', zh: 'Y' } } })
    expect(off.adds).toEqual([])
    expect(off.rejects).toHaveLength(3)
  })

  it('P31:只留物品資料還沒有的名字;沒譯名只寫英文;開發用的不收;順序固定', () => {
    const t = uniqueNamesText([['Zed', '澤德'], ['Known', '已有'], ['Anew', null], ['[DNT] Test', '測試'], ['Same', 'Same']], new Set(['Known']))
    expect(JSON.parse(t)).toEqual({ schema: 1, names: [{ en: 'Anew' }, { en: 'Same' }, { en: 'Zed', zh: '澤德' }] })
  })

  const stat = (ref: string, id: string, matchers: any[]) => ({ ref, matchers, trade: { ids: { rune: [id] } } })

  describe('P37:符文效果整張由 GGPK 重建', () => {
    const effect = (en: string, zhText: string, enValues: number[], zhValues = enValues) => ({ en, zh: zhText, enValues, zhValues })
    const stats = {
      en: [stat('#% increased Slow', 'r1', [{ string: '#% increased Slow' }, { string: '#% reduced Slow', negate: true }]), stat('+# to Life', 'r2', [{ string: '# to Life' }]),
        stat('Causes Bleeding', 'r3', [{ string: 'Causes Bleeding' }]), stat('#% chance to Sap', 'r4', [{ string: '#% chance to Sap' }, { string: 'Always Sap', value: 100 }]),
        stat('+# per Ward', 'r5', [{ string: '+# per Ward' }]), stat('Twin #', 'r6', [{ string: 'Twin #' }]), stat('Twin # (Local)', 'r7', [{ string: 'Twin #' }]), stat('Adds # to #', 'r8', [{ string: 'Adds # to #' }])],
      'cmn-Hant': [stat('#% increased Slow', 'r1', [{ string: '增加#%緩速' }, { string: '減少#%緩速', negate: true }]), stat('+# to Life', 'r2', [{ string: '舊生命#', superseded: true }, { string: '#生命' }]),
        stat('Causes Bleeding', 'r3', [{ string: '造成流血' }]), stat('#% chance to Sap', 'r4', [{ string: '有#%機率精疲力盡' }, { string: '必定精疲力盡', value: 100 }]),
        stat('+# per Ward', 'r5', [{ string: '每保護+#' }]), stat('Adds # to #', 'r8', [{ string: '附加#至#' }])]
    }
    const soul = (refName: string, extra: any = {}) => item(refName, { craftable: { category: 'SoulCore' }, ...extra })
    const run = (items: any[], augments: any[]) => applyAugments({ en: lines(...items), 'cmn-Hant': lines(...items) }, { augments, stats })
    const aug = (name: string, effects: any[], group: any = 8, classes = ['Boots']) => ({ name, group, classes, effects })

    it('負值存成正向句 + 負數、固定值句換成帶 # 的句子、沒有 # 的句子佔一格;同部位共用一份數值;重跑不變', () => {
      const augments = [aug('A', [effect('#% reduced Slow', '減少#%緩速', [15]), effect('Causes Bleeding', '造成流血', []), effect('Adds # to #', '附加#至#', [4, 8]), effect('Always Sap', '必定精疲力盡', []), effect('# per Ward', '每保護#', [3])])]
      const old = soul('A', { augment: [{ categories: ['Boots'], string: '舊', values: [9], tradeId: null, socketBound: true }] })
      const r = run([old, item('B')], augments)
      expect(r).toMatchObject({ changed: 2, rejects: [] })
      const [en] = back(r.text.en); const [tc, other] = back(r.text['cmn-Hant'])
      expect(en.augment.map((e: any) => [e.string, e.tradeId[0]])).toEqual([['#% increased Slow', 'r1'], ['Causes Bleeding', 'r3'], ['Adds # to #', 'r8'], ['#% chance to Sap', 'r4'], ['+# per Ward', 'r5']])
      expect(tc.augment.map((e: any) => e.string)).toEqual(['增加#%緩速', '造成流血', '附加#至#', '有#%機率精疲力盡', '每保護+#'])
      for (const e of [...en.augment, ...tc.augment]) expect(e).toMatchObject({ values: [-15, 1, 4, 8, 100, 3], socketBound: true, categories: ['Boots'] })
      expect(other).toEqual(item('B'))
      expect(applyAugments(r.text, { augments, stats })).toMatchObject({ text: r.text, changed: 0 })
    })

    it('對不到交易站詞綴、同句屬於兩條詞綴、繁中對不上的效果不收並列出;整顆都沒有就拿掉舊的;不是符文的同名物品不動', () => {
      const r = run([soul('A', { augment: [{ categories: ['Boots'], string: '舊', values: [9], tradeId: ['r9'], socketBound: false }] }), item('C')], [
        aug('A', [effect('No such line', '沒有', []), effect('Twin #', '雙#', [1]), effect('# to Life', '別的生命#', [5])]), aug('C', [effect('# to Life', '#生命', [5])])])
      expect(r.rejects).toEqual(['A:No such line', 'A:Twin #', 'A:# to Life / 別的生命#'])
      expect(back(r.text.en)).toEqual([soul('A'), item('C')])
    })

    it('部位:武術武器 / 護甲 / 全部;盾三種併成 Shield;小圓盾那一格不算進 Shield;保留檔案行尾', () => {
      const cats = (group: any, classes: string[]) => back(run([soul('A')], [aug('A', [effect('# to Life', '#生命', [5])], group, classes)]).text.en)[0].augment[0].categories
      expect(cats(0, ['Wand'])).toHaveLength(15)
      expect(cats(0, [])).toEqual(expect.arrayContaining(['Crossbow', 'Warstaff', 'Talisman']))
      expect(cats(5, [])).toEqual(['Helmet', 'Body Armour', 'Boots', 'Gloves', 'Buckler', 'Focus', 'Shield'])
      expect(cats('All', [])).toEqual(expect.arrayContaining(['Bow', 'Staff', 'Sceptre', 'Trap', 'Shield']))
      expect(cats(8, ['TowerShield', 'Targe', 'CrestShield', 'Buckler'])).toEqual(['Shield', 'Buckler'])
      expect(cats(8, ['Buckler', 'Targe'])).toEqual(['Buckler'])
      expect(cats(8, ['TrapTool'])).toEqual(['Trap'])
      const crlf = lines(soul('A'), soul('B')).replaceAll('\n', '\r\n')
      const r = applyAugments({ en: crlf, 'cmn-Hant': crlf }, { augments: [aug('A', [effect('# to Life', '#生命', [5])])], stats })
      expect(r.text.en).toMatch(/^[^\r\n]+\r\n[^\r\n]+\r\n$/)
    })
  })

  it('P34:繁中整列沒有 + 台服有譯文 → 補列;id 已在別列、譯文撞句、# 個數不同、沒有中文的不補', () => {
    const zhText = lines(stat('Old wording #', 'r2', [{ string: '改過句的#' }]), stat('Other', 'r9', [{ string: '撞句' }]))
    const enStats = [stat('Always changes', 'r1', [{ string: 'Always changes' }]), stat('New wording #', 'r2', [{ string: 'New wording #' }]),
      stat('Clash', 'r3', [{ string: 'Clash' }]), stat('Count #', 'r4', [{ string: 'Count #' }]), stat('English', 'r5', [{ string: 'English' }])]
    const twStats = [['r1', '總會改變'], ['r2', '改過句的#'], ['r3', '撞句'], ['r4', '沒有數字'], ['r5', 'English']].map(([id, text]) => ({ id, text }))
    const ggpkZh = new Set(twStats.map(e => e.text))
    const r = applyMissingZhStats(zhText, { enStats, twStats, ggpkZh })
    expect(r.added).toBe(1)
    expect(applyMissingZhStats(zhText, { enStats, twStats, ggpkZh: new Set(['別句']) }).text).toBe(zhText) // GGPK 沒有同一句 = 沒有佐證
    expect(back(r.text).at(-1)).toEqual(stat('Always changes', 'r1', [{ string: '總會改變' }]))
    expect(applyMissingZhStats(r.text, { enStats, twStats, ggpkZh })).toEqual({ text: r.text, added: 0 })
    expect(applyMissingZhStats(zhText.replaceAll('\n', '\r\n'), { enStats, twStats, ggpkZh }).text).toBe(r.text.replaceAll('\n', '\r\n'))
  })
})

// 失敗代表:嵌了那顆符文的插槽在繁中客戶端被當成空的、符文選單也選不到
it('兩語資料的符文效果對得上:同一顆符文、同一個部位都有同一個交易站 id', () => {
  const load = (lang: string) => new Map(fs.readFileSync(path.join(DATA_DIR, lang, 'items.ndjson'), 'utf8').split('\n').filter(Boolean)
    .map(l => JSON.parse(l)).filter(i => i.augment || lang !== 'en').map(i => [i.refName, i.augment ?? []]))
  const key = (a: any) => `${a.tradeId[0]}|${[...a.categories].sort()}`
  const zhItems = load('cmn-Hant'); const missing: string[] = []; let seen = 0
  for (const [name, list] of load('en')) {
    const have = new Set(zhItems.get(name)!.filter((a: any) => a.tradeId?.length).map(key))
    for (const a of list) if (a.tradeId?.length) { seen++; if (!have.has(key(a))) missing.push(`${name}|${a.string}`) }
  }
  expect(seen).toBeGreaterThan(400)
  expect(missing).toEqual([])
})

describe('規則 P35 / P36(GitHub issue #198 審查:新舊寫法的標記)', () => {
  const lines = (...r: any[]) => r.map(x => pyDumps(x)).join('\n') + '\n'
  const back = (t: string) => t.split('\n').filter(Boolean).map(l => JSON.parse(l))
  const row = (current: string, old: string, extra: any = {}) => ({ ref: 'R', matchers: [{ string: current }, { string: old, superseded: true }], trade: { ids: { explicit: ['explicit.stat_1'] } }, ...extra })
  const run = (r: any, ggpkTexts: string[], text: string, id = 'explicit.stat_1') => applyCurrentMarks(lines(r), { ggpkTexts, trade: [{ id, text }] })

  it('P35:沒標的句子 GGPK 沒有、標了的在 GGPK 且等於交易站文字 → 對調(順序不動);重跑不變', () => {
    const r = run(row('全部法術技能等級#', '#全部法術技能等級'), ['{0:+d}全部[Spell|法術]技能等級'], '#全部法術技能等級')
    expect(back(r.text)[0].matchers).toEqual([{ string: '全部法術技能等級#', superseded: true }, { string: '#全部法術技能等級' }])
    expect(r.changed).toEqual(['R => #全部法術技能等級'])
    expect(run(back(r.text)[0], ['{0:+d}全部[Spell|法術]技能等級'], '#全部法術技能等級').changed).toEqual([])
  })

  it('P35:組合句(命定 / 範圍內天賦)以後半句對 GGPK', () => {
    expect(run(row('命定: 舊#', '命定: #新'), ['{0}新'], '命定: #新').changed).toHaveLength(1)
    expect(run(row('範圍內核心天賦也會賦予 #% Surpassing', '範圍內核心天賦也會賦予 有#%滿溢'), ['有{0}%滿溢'], '範圍內核心天賦也會賦予 有#%滿溢').changed).toHaveLength(1)
  })

  it.each([
    ['現行句在 GGPK 新版', ['現#', '舊#'], '舊#'],
    ['舊句不在 GGPK(交易站自己還是舊字)', ['別的'], '舊#'],
    ['交易站文字就是現行句', ['舊#'], '現#'],
    ['交易站沒有這個 id 的文字', ['舊#'], null]
  ])('P35:%s → 不動', (_n, texts, text) => {
    expect(run(row('現#', '舊#'), texts, text ?? 'x', text === null ? 'explicit.stat_9' : undefined).changed).toEqual([])
  })

  it('P35:正負與數值分開看;選項型用「id|選項」對交易站', () => {
    const neg = row('增加#', '減少#'); (neg.matchers[1] as any).negate = true
    expect(run(neg, ['減少{0}'], '減少#').changed).toEqual([])
    const option = { ref: 'R', matchers: [{ string: 'Name', value: 3 }, { string: '名字', value: 3, superseded: true }], trade: { ids: { explicit: ['explicit.stat_1'] }, option: true } }
    expect(run(option, ['名字'], '名字', 'explicit.stat_1|3').changed).toHaveLength(1)
    expect(run(option, ['名字'], '名字', 'explicit.stat_1|4').changed).toEqual([])
  })

  it('P36:固定數值的現行句照英文補 value;英文有好幾個值、沒有帶 # 的現行句、已標 superseded 的不補', () => {
    const en = [{ ref: 'R', matchers: [{ string: '# additional' }, { string: 'an additional', value: 1 }] }]
    const r = applyFixedValues(lines({ ref: 'R', matchers: [{ string: '額外1次' }, { string: '額外#次' }] }), en)
    expect(back(r.text)[0].matchers).toEqual([{ string: '額外1次', value: 1 }, { string: '額外#次' }])
    expect(applyFixedValues(r.text, en).changed).toEqual([])
    const off = (matchers: any[], enM = en[0].matchers) => applyFixedValues(lines({ ref: 'R', matchers }), [{ ref: 'R', matchers: enM }]).changed
    expect(off([{ string: '額外1次' }])).toEqual([])
    expect(off([{ string: '舊1次', superseded: true }, { string: '額外#次' }])).toEqual([])
    expect(off([{ string: '偷取X' }, { string: '偷取#' }], [{ string: '#' }, { string: 'A', value: 1 }, { string: 'B', value: 2 }] as any)).toEqual([])
  })

  it('P21:天賦表沒譯名但資料已有中文 → 用中文那句,不補英文、不重複', () => {
    const ref = "#(Ancestral Bond-Zealot's Oath)"
    const stat = { ref, matchers: [{ string: 'Tech', advanced: "Tech(Ancestral Bond-Zealot's Oath)", value: 37 }, { string: '叛軍之技', value: 37, superseded: true }], trade: { ids: { explicit: ['explicit.stat_3831171903'] }, option: true } }
    const o = { intl: [{ id: 'explicit.stat_3831171903|37', text: 'Tech' }], passives: {} }
    const r = applyRandomKeystones(lines(stat), 'cmn-Hant', o)
    expect(back(r.text)[0].matchers).toEqual([{ string: 'Tech', advanced: "Tech(Ancestral Bond-Zealot's Oath)", value: 37, superseded: true }, { string: '叛軍之技', value: 37, advanced: '叛軍之技(...)' }])
    expect(applyRandomKeystones(r.text, 'cmn-Hant', o).added).toBe(0)
    // 已有現行中文:舊譯名排在前面也不改回舊的
    const both = { ...stat, matchers: [{ string: '舊譯名', value: 37, superseded: true }, { string: '現譯名', advanced: '現譯名(...)', value: 37 }] }
    expect(applyRandomKeystones(lines(both), 'cmn-Hant', o).added).toBe(0)
  })
})

describe('planSlotForms(規則 P38:同一組 stat 依哪幾個有數值印不同句子,GitHub issue #214)', () => {
  const key = 'a_chance_% b_chance_%'
  const g = (cond: string, en: string, z: string | null, k = key) => ({ key: `${k}|${cond}|stat_descriptions.csd|0`, en, zh: z, handlers: [] })
  const ggpkNew = [g('!0 0', 'Has {0}% chance of A', '有{0}%機率甲'), g('0 !0', 'Has {1}% chance of B', '有{1}%機率乙'), g('!0 !0', 'Has:\\n{0}% chance of [Aa|A],\\n{1}% chance of B', '有：\\n{0}%機率[Aa|甲]、\\n{1}%機率乙')]
  const row = (ref: string, string: string) => ({ ref, better: 1, matchers: [{ string }], trade: { ids: { explicit: ['explicit.x'] } } })
  const base = { enStats: [row('Has #% chance of A', 'Has #% chance of A')], zhStats: [row('Has #% chance of A', '有#%機率甲')], ggpkNew, toMatcherText, keys: [key] }
  it('資料只有其中一句 → 其餘的句子兩語都掛到同一列(標 superseded)', () => {
    const m = (string: string) => ({ string, superseded: true })
    expect(planSlotForms(base)).toEqual({ rejects: [], adds: [
      { lang: 'en', ref: 'Has #% chance of A', matcher: m('Has #% chance of B') },
      { lang: 'cmn-Hant', ref: 'Has #% chance of A', matcher: m('有#%機率乙') },
      { lang: 'en', ref: 'Has #% chance of A', matcher: m('Has:\n#% chance of A,\n#% chance of B') },
      { lang: 'cmn-Hant', ref: 'Has #% chance of A', matcher: m('有：\n#%機率甲、\n#%機率乙') }
    ] })
  })
  // 失敗代表:把別條詞綴的句子搶走、或猜一列來掛
  it('判不準就不加:句子已屬於別列、資料沒有這組、有兩列都像、繁中缺句、不在清單的組', () => {
    const taken = planSlotForms({ ...base, enStats: [...base.enStats, row('Other', 'Has #% chance of B')] })
    expect(taken.adds.map((a: any) => a.matcher.string)).toEqual(['Has:\n#% chance of A,\n#% chance of B', '有：\n#%機率甲、\n#%機率乙'])
    expect(taken.rejects).toHaveLength(1)
    expect(planSlotForms({ ...base, enStats: [row('Z', 'Z')] })).toMatchObject({ adds: [], rejects: [expect.any(String)] })
    expect(planSlotForms({ ...base, enStats: [...base.enStats, row('Has #% chance of B', 'Has #% chance of B'), row('Dup', 'Has #% chance of A')] }).adds).toEqual([])
    expect(planSlotForms({ ...base, ggpkNew: [ggpkNew[0], g('0 !0', 'Has {1}% chance of B', null)] })).toMatchObject({ adds: [], rejects: [expect.any(String)] })
    expect(planSlotForms({ ...base, keys: [] })).toEqual({ adds: [], rejects: [] })
  })
})

describe('planRelicForms(規則 P39:聖物描述檔裡同一條詞綴的其他寫法,GitHub issue #223)', () => {
  const NEG = [['negate', 1]]
  const g = (stat: string, cond: string, en: string, z: string | null, handlers: any[] = [], f = 'sanctum_relic_stat_descriptions.csd') => ({ key: `${stat}|${cond}|${f}|0`, en, zh: z, handlers })
  const row = (ref: string, matchers: any[], id = 'sanctum.stat_1') => ({ ref, better: 1, matchers, trade: { ids: { sanctum: [id] } } })
  const ggpkNew = [g('dmg', '1|#', 'Monsters deal {0}% increased Damage', '增加{0}%傷害'), g('dmg', '#|-1', 'Monsters deal {0}% reduced Damage', '減少{0}%傷害', NEG)]
  const tradeStats = [{ id: 'sanctum.stat_1', text: 'Monsters deal #% increased Damage' }]
  const run = (o: any) => planRelicForms({ enStats: [], zhStats: [], ggpkNew, tradeStats, toMatcherText, ...o })

  it('補「減少」並帶 negate;交易站改了整句時新句也補、不帶 negate;重跑不再加', () => {
    const enStats = [row('R', [{ string: 'Monsters deal #% increased Damage' }])]
    const zhStats = [row('R', [{ string: '增加#%傷害' }])]
    expect(run({ enStats, zhStats })).toEqual({ rejects: [], adds: [
      { lang: 'en', ref: 'R', matcher: { string: 'Monsters deal #% reduced Damage', negate: true, superseded: true } },
      { lang: 'cmn-Hant', ref: 'R', matcher: { string: '減少#%傷害', negate: true, superseded: true } }
    ] })
    const res = [g('res', '#', '{0:+d}% to all [Max|Maximum Resistances]', '{0:+d}%全部[Max|最大抗性]')]
    const old = run({ enStats: [row('Old', [{ string: '#% old' }])], zhStats: [row('Old', [{ string: '舊#%' }])], ggpkNew: res, tradeStats: [{ id: 'sanctum.stat_1', text: '#% to all Maximum Resistances' }] })
    expect(old.adds.map((a: any) => a.matcher)).toEqual([{ string: '#% to all Maximum Resistances' }, { string: '#%全部最大抗性' }])
    enStats[0].matchers.push({ string: 'Monsters deal #% reduced Damage', negate: true }); zhStats[0].matchers.push({ string: '減少#%傷害', negate: true })
    expect(run({ enStats, zhStats }).adds).toEqual([])
  })

  it('交易站那句本身是「減少」且資料帶 negate(交易站存正數)→ 補的「增加」不帶 negate', () => {
    const enStats = [row('R', [{ string: 'Monsters deal #% reduced Damage', negate: true }])]
    expect(run({ enStats, tradeStats: [{ id: 'sanctum.stat_1', text: 'Monsters deal #% reduced Damage' }] }).adds.filter((a: any) => a.lang === 'en'))
      .toEqual([{ lang: 'en', ref: 'R', matcher: { string: 'Monsters deal #% increased Damage', superseded: true } }])
  })

  // 失敗代表:搶走別條詞綴的句子、把別的描述檔或固定值的句子掛上去
  it('反例:句子已屬於別列、不是聖物描述檔、沒有 #、同一句屬於兩組 stat → 不加', () => {
    const en = row('R', [{ string: 'Monsters deal #% increased Damage' }])
    const taken = run({ enStats: [en, row('Other', [{ string: 'Monsters deal #% reduced Damage' }], 'sanctum.stat_9')] })
    expect(taken.adds.filter((a: any) => a.lang === 'en')).toEqual([])
    expect(taken.rejects).toHaveLength(1)
    expect(run({ enStats: [en], ggpkNew: ggpkNew.map(r => ({ ...r, key: r.key.replace('sanctum_relic_', '') })) }).adds).toEqual([])
    expect(run({ enStats: [en], zhStats: [row('R', [{ string: '增加#%傷害' }])], ggpkNew: [ggpkNew[0], g('dmg', '100', 'Monsters deal double Damage', '雙倍傷害')] }).adds).toEqual([])
    expect(run({ enStats: [en], ggpkNew: [...ggpkNew, g('other', '1|#', 'Monsters deal {0}% increased Damage', '別的{0}%')] }).adds).toEqual([])
  })
})
