import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { init } from '@/assets/data'
import { parseClipboard } from '@/parser'
import type { ParsedItem } from '@/parser/ParsedItem'
import { createPresets, createTradeRequest } from '../src/index'
import { mergeMultiIdGroups } from '@/web/price-check/trade/pathofexile-trade'
import { __testExports, getRollOrMinmaxAvg } from '@/parser/stat-translations'
import { ModifierType } from '@/parser/modifiers'
import { setupTests } from './vitest.setup'
import { percentRoll, percentRollDelta } from '@/web/price-check/filters/util'

/** GitHub issue #150–#160 的 PoE2 實機剪貼簿(繁中客戶端,1.0.0.5)。 */
const HERE = path.dirname(fileURLToPath(import.meta.url))
const read = (n: number): ParsedItem => {
  const r = parseClipboard(fs.readFileSync(path.join(HERE, 'docs', `issue-${n}.cmn-Hant.txt`), 'utf8'))
  if (r.isErr()) throw new Error(`#${n} 解析失敗:${r.error}`)
  return r.value
}
const file = (n: number) => fs.readFileSync(path.join(HERE, 'docs', `issue-${n}.cmn-Hant.txt`), 'utf8')
const parse = (text: string): ParsedItem => {
  const r = parseClipboard(text)
  if (r.isErr()) throw new Error(String(r.error))
  return r.value
}
const unknownOf = (item: ParsedItem): string[] => item.unknownModifiers.map(u => u.text)
const valuesOf = (item: ParsedItem, ref: string): number[] =>
  item.statsByType.filter(s => s.stat.ref === ref).flatMap(s => s.sources.map(x => x.contributes?.value ?? (x.stat.roll?.value as number)))
const opts = { league: 'Standard', realm: 'intl' as const, clientLanguage: 'cmn-Hant' as const, searchStatRange: 10, currency: null, collapseListings: 'api' as const, activateStockFilter: false, merchantOnly: false }
const requestOf = (item: ParsedItem, presetId?: string) => {
  const { presets, active } = createPresets(item, opts)
  const preset = presets.find(p => p.id === (presetId ?? active))!
  return createTradeRequest(preset as any, item) as any
}
/** 勾起全部詞綴 → 送出的 id → 值 */
const valuesSent = (item: ParsedItem): Record<string, unknown> => {
  const { presets, active } = createPresets(item, opts)
  const preset = presets.find(p => p.id === active)! as any
  for (const s of preset.stats) s.disabled = false
  const q = createTradeRequest(preset, item) as any
  return Object.fromEntries(q.query.stats.flatMap((g: any) => g.filters).map((f: any) => [f.id, f.value]))
}

beforeAll(async () => {
  setupTests({ language: 'cmn-Hant' })
  await init('cmn-Hant')
})

describe('PoE2 GitHub issue #150–#160', () => {
  // 失敗代表:技能等級被加過時遊戲印的「 (最大等級 N)」(GGPK ItemDisplayGrantsSkillModified)讓賦予技能整行認不得
  it('#150 #152 破浪者、#160 重革腰帶:「賦予技能: 等級 N X (最大等級 M)」認得、等級照讀', () => {
    expect(unknownOf(read(150))).toEqual([])
    expect(valuesOf(read(150), 'Grants Skill: Level # Anchor Drop')).toEqual([16])
    expect(valuesOf(read(152), 'Grants Skill: Level # Anchor Drop')).toEqual([17])
    const belt = read(160)
    expect(unknownOf(belt)).toEqual([])
    expect(valuesOf(belt, 'Grants Skill: Level # Purity of Ice')).toEqual([16])
  })

  // 失敗代表:1.0.0.5 遊戲印的碑牌寫法(GGPK 描述檔沒有,實機剪貼簿)認不得
  it('#151 探險碑牌、#158 輻照碑牌:碑牌詞綴的實機寫法', () => {
    const exp = read(151)
    expect(unknownOf(exp)).toEqual([])
    expect(valuesOf(exp, '#% increased Pack Size in Map')).toEqual([7])
    expect(valuesOf(exp, 'Map contains #% increased number of Runic Monster Markers')).toEqual([15])
    const irr = read(158)
    expect(unknownOf(irr)).toEqual([])
    expect(valuesOf(irr, 'Map has # additional random Modifier')).toEqual([1])
  })

  // 失敗代表:「減少」寫法漏了負號(規則 P24),數值讀成正的、查價條件方向相反
  it('碑牌「減少#%地圖內的怪物群大小」讀成負值', () => {
    const text = fs.readFileSync(path.join(HERE, 'docs', 'issue-151.cmn-Hant.txt'), 'utf8').replace('增加 7(5-7)% 地圖內的怪物群大小', '減少7%地圖內的怪物群大小')
    const r = parseClipboard(text)
    if (r.isErr()) throw new Error(String(r.error))
    expect(unknownOf(r.value)).toEqual([])
    expect(valuesOf(r.value, '#% increased Pack Size in Map')).toEqual([-7])
  })

  // 失敗代表:三組以上的多 id 詞綴(局部 / 全域兩個 id)各自一組 → 匿名查詢回 400 Query is too complex(2026-12-18 實測:兩組可以、三組被拒)
  it('#153 指揮官護手:啟用的多 id 群組三組以上併成一組(min = 組數),兩組以下照舊', () => {
    const item = read(153)
    expect(unknownOf(item)).toEqual([])
    const base = requestOf(item, 'filters.preset_base_item').query.stats
    const live = base.filter((g: any) => g.type === 'count' && !g.disabled)
    expect(live).toHaveLength(1)
    expect(live[0].value).toEqual({ min: 3 })
    expect(live[0].filters.map((f: any) => f.id).sort()).toEqual(['explicit.stat_210067635', 'explicit.stat_2144192055', 'explicit.stat_3484657501', 'explicit.stat_53045048', 'explicit.stat_681332047', 'explicit.stat_809229260'])
    // 偽屬性查法:三組都沒勾(disabled),交易站不算,照舊各自一組
    const pseudo = requestOf(item, 'filters.preset_pseudo').query.stats
    expect(pseudo.filter((g: any) => g.type === 'count')).toHaveLength(3)
  })

  // 失敗代表:門檻只算多 id 群組 —— 交易站算的是全部啟用中的 count 群組(2026-12-18 實測:兩組多 id + 一組空詞綴 count → 400,
  // 兩組多 id + 一組 not → 200,併成一組 + 空詞綴 → 200)
  it('#153 門檻看全部啟用中的 count 群組;not 與沒勾的不算;只有一組多 id 可併時不動', () => {
    const multi = (a: string) => ({ type: 'count' as const, value: { min: 1 }, disabled: false, filters: [{ id: a + 'L' }, { id: a }] })
    const empty = { type: 'count' as const, value: { min: 1, max: 1 }, disabled: false, filters: [{ id: 'pseudo.pseudo_number_of_empty_prefix_mods' }] }
    const not = { type: 'not' as const, disabled: false, filters: [{ id: 'x' }] }
    const and = { type: 'and' as const, filters: [] }
    const run = (stats: any[], multis: any[]) => { mergeMultiIdGroups(stats, multis); return stats }

    const a = multi('a'), b = multi('b')
    expect(run([and, empty, a, b], [a, b]).map(g => g.type + (g.value?.min ?? ''))).toEqual(['and', 'count1', 'count2'])

    const c = multi('c'), d = multi('d')
    expect(run([and, c, d, not], [c, d])).toEqual([and, c, d, not])

    const e = multi('e'), off = { ...multi('f'), disabled: true }
    expect(run([and, empty, { ...empty }, e, off], [e, off])).toHaveLength(5)
  })

  // 失敗代表:「範圍內核心天賦也會賦予」組合句只收了增加,減少(數值範圍 5-2)認不得
  it('#154 時迭綠寶石:「範圍內核心天賦也會賦予 減少#%…」', () => {
    const item = read(154)
    expect(unknownOf(item)).toEqual([])
    expect(valuesOf(item, 'Notable Passive Skills in Radius also grant #% increased Slowing Potency of Debuffs on You')).toEqual([-2])
  })

  // 失敗代表:繁中客戶端裡還沒翻譯的句子,行尾是英文「— Unscalable Value」,沒去掉就比對不到
  it('#156 烈焰之擊(台服):英文句 + 英文「— Unscalable Value」也認得', () => {
    const item = read(156)
    expect(unknownOf(item)).toEqual([])
    expect(item.statsByType.some(s => s.stat.ref === 'Every 4 seconds, Recover 4 Life for every # Life Recovery per second from Regeneration')).toBe(true)
  })

  // 0.8.0 回報時認不得、目前資料已認得(只補樣本);#159 是交易站 HTTP 502(伺服器端),物品本身解析正常
  it('#157 普洛斯彼羅之幣、#159 灌注箭袋:沒有未解析詞綴', () => {
    expect(unknownOf(read(157))).toEqual([])
    expect(unknownOf(read(159))).toEqual([])
  })
})

/** GitHub issue #161–#170(0.8.1)。#166–#170 是交易站限流 / HTTP 502,物品本身解析正常,錯誤說明見 renderer/test/trade-error.test.ts。 */
describe('PoE2 GitHub issue #161–#170', () => {
  // 失敗代表:資料列早就有這個技能,但繁中名停在暫放的英文 → 惡兆護身符的技能等級查不了
  it('#161 #163 #164 惡兆護身符:「賦予技能: 等級 18 影蔽防護」認得、送 skill.cloak_of_darkness', () => {
    for (const n of [161, 163, 164]) {
      const item = read(n)
      expect(unknownOf(item)).toEqual([])
      expect(valuesOf(item, 'Grants Skill: Level # Cloak of Darkness')).toEqual([18])
      expect(JSON.stringify(requestOf(item))).toContain('skill.cloak_of_darkness')
    }
  })

  it('#162 囚籠猛獸、#165 縱火陷阱(舊版回報)與 #166–#170:認得物品、沒有未解析詞綴', () => {
    for (const n of [162, 165, 166, 167, 168, 169, 170]) expect([n, unknownOf(read(n))]).toEqual([n, []])
  })
})

describe('PoE2 GitHub issue #171:交易站以正數記錄的「減少」詞綴(規則 P27)', () => {
  // 失敗代表:規則 P24 補負號後沒標 inverted,冰緩 / 感電送 max: -44 之類的負數,交易站一定 0 筆(v0.8.1–v0.8.3)
  it('銅鬚:減少冰緩 / 點燃 / 感電都送正的下限', () => {
    const item = read(171)
    expect(unknownOf(item)).toEqual([])
    const v = valuesSent(item) as Record<string, { min?: number, max?: number }>
    for (const id of ['explicit.stat_1478653032', 'explicit.stat_1269971728', 'explicit.stat_3801067695']) {
      expect(v[id]?.min, id).toBeGreaterThan(30)
      expect(v[id]?.max, id).toBeUndefined()
    }
  })
  // 失敗代表:好詞綴找 ≤(只找到更差的),或壞詞綴找 ≥
  it('方向:減少詛咒效果 / 加快詛咒啟動找 ≥,更少生命找 ≤', () => {
    const text = (line: string) => ['物品種類: 戒指', '稀有度: 稀有', '測試 戒環', '紫晶戒指', '--------', '物品等級: 80', '--------', line].join('\r\n')
    const send = (line: string, id: string) => {
      const r = parseClipboard(text(line))
      if (r.isErr()) throw new Error(String(r.error))
      expect(unknownOf(r.value)).toEqual([])
      return valuesSent(r.value)[id] as { min?: number, max?: number }
    }
    const curse = send('{ 前綴: "測試" }\r\n減少20%你身上的詛咒效果', 'explicit.stat_3407849389')
    expect(curse.min).toBeGreaterThan(0); expect(curse.max).toBeUndefined()
    const fast = send('{ 前綴: "測試" }\r\n詛咒啟動速度加快20%', 'explicit.stat_1104825894')
    expect(fast.min).toBeGreaterThan(0); expect(fast.max).toBeUndefined()
    const life = send('{ 前綴: "測試" }\r\n20%更少最大生命', 'explicit.stat_1633735772')
    expect(life.max).toBeGreaterThan(0); expect(life.min).toBeUndefined()
  })
})

describe('PoE2 GitHub issue #172', () => {
  // 失敗代表:交易站新列的基石(緊急援助等 6 個,規則 P28)沒進資料,或空括號「()」沒被當成名稱標記去掉
  it('#172 從無到有:「範圍緊急援助()內的天賦…」認得、送選項 33255', () => {
    const item = read(172)
    expect(unknownOf(item)).toEqual([])
    const req = JSON.stringify(requestOf(item))
    expect(req).toContain('explicit.stat_2422708892')
    expect(req).toContain('33255')
  })
})

describe('PoE2 GitHub issue #176–#182', () => {
  type Range = { min?: number, max?: number }
  // 失敗代表:#172 的修正(規則 P28 + 空括號)退化;這件是國際服、沒有說明文字尾段的版本
  it('#176 從無到有(國際服):送選項 33255', () => {
    const item = read(176)
    expect(unknownOf(item)).toEqual([])
    const req = JSON.stringify(requestOf(item))
    expect(req).toContain('explicit.stat_2422708892')
    expect(req).toContain('33255')
  })

  // 使用者 2026-12-23 裁定:物品等級條件直接用查價物品的等級(上游長杖 / 法杖封頂 81、聖物 80、其他 82)
  it.each([
    ['長杖 82(原本變 81)', (s: string) => s, 82],
    ['長杖 84', (s: string) => s.replace('物品等級: 82', '物品等級: 84'), 84],
    ['長杖 40(低等照舊)', (s: string) => s.replace('物品等級: 82', '物品等級: 40'), 40]
  ])('#177 神化長杖:物品等級條件 = 物品的等級 — %s', (_name, change, level) => {
    const item = parse(change(file(177)))
    expect(item.itemLevel).toBe(level)
    const { presets } = createPresets(item, opts)
    const withLevel = presets.filter(p => p.filters.itemLevel)
    expect(withLevel.length).toBeGreaterThan(0)
    for (const p of withLevel) {
      expect(p.filters.itemLevel!.value).toBe(level)
      p.filters.itemLevel!.disabled = false
      expect(JSON.stringify(createTradeRequest(p as any, item))).toContain(`"ilvl":{"min":${level}}`)
    }
  })

  // 失敗代表:碑牌另一種實機寫法(GGPK 與台服交易站都沒有)認不得
  it('#178 探險碑牌:「增加 32(30-40)% 地圖中找到的換界石數量」', () => {
    const item = read(178)
    expect(unknownOf(item)).toEqual([])
    expect(valuesOf(item, '#% increased Quantity of Waystones found in Map')).toEqual([32])
    expect((valuesSent(item)['explicit.stat_2777224821'] as Range).min).toBeGreaterThan(20)
  })

  // 失敗代表:獵首附魔印的是怪物詞綴名,資料只有帶 # 的句子;或怪物詞綴編號送成「≥ 編號」查到別的詞綴
  it('#179 獵首:「偷取<怪物詞綴>時…」五種附魔都認得,編號唯一的送 min = max', () => {
    const item = read(179)
    expect(unknownOf(item)).toEqual([])
    // 迷霧之體在遊戲裡有兩個編號(52、69)→ 只送 id,不帶編號
    expect('enchant.stat_507999380' in valuesSent(item)).toBe(true)
    expect(valuesSent(item)['enchant.stat_507999380']).toEqual({ min: undefined, max: undefined })
    // 篩選列照物品上的寫法顯示,不是「偷取#時」
    expect(createPresets(item, opts).presets[0].stats.map(s => s.text)).toContain('偷取迷霧之體時，改為獲得一條隨機符文詞綴，持續20秒')
    const line = '偷取迷霧之體時，改為獲得一條隨機符文詞綴，持續20秒'
    for (const [text, id, n] of [
      ['偷取噬魂者時，改為獲得一條隨機符文詞綴，持續20秒', 'enchant.stat_507999380', 65],
      ['偷取額外火焰傷害時，改為獲得一條隨機的稀有怪物詞綴，持續20秒', 'enchant.stat_1030618737', 1],
      ['偷取防止恢復超過50%時，改為獲得一條隨機的深淵詞綴，持續20秒', 'enchant.stat_3139889462', 45],
      ['偷取火痕時，改為獲得一個隨機神殿增益，持續20秒', 'enchant.stat_1263439668', 29],
      ['在偷取強化易爆燃彈時，會改為被一個隨機的阿茲莫里魂靈附身，持續20秒', 'enchant.stat_4029996157', 73]
    ] as const) {
      const other = parse(file(179).replace(line, text))
      expect(unknownOf(other), text).toEqual([])
      expect(valuesSent(other)[id], text).toEqual({ min: n, max: n })
    }
  })

  // 失敗代表:點燃「效果 → 幅度」的另一種實機寫法認不得,或減少送成負值(規則 P27)
  it('#180 銅鬚:「減少39%你身上的點燃幅度」送正的下限;「增加」與舊寫法同值', () => {
    const item = read(180)
    expect(unknownOf(item)).toEqual([])
    const v = valuesSent(item)['explicit.stat_1269971728'] as Range
    expect(v.min).toBeGreaterThan(30); expect(v.max).toBeUndefined()
    // 反方向與舊寫法送出的值相同(都是負的)
    const worse = (word: string) => {
      const other = parse(file(180).replace('減少39(50-35)%你身上的點燃幅度', `增加39(35-50)%你身上的點燃${word}`))
      expect(unknownOf(other)).toEqual([])
      return valuesSent(other)['explicit.stat_1269971728'] as Range
    }
    expect(worse('幅度')).toEqual(worse('效果'))
    expect(worse('幅度').min).toBeLessThan(0)
  })

  // 失敗代表:「稀有和傳奇敵人」寫法認不得;減少讀成正值;範圍內天賦組合句沒跟上(規則 P23)
  it('#182 普洛斯彼羅之幣:「擊中對稀有和傳奇敵人增加20%傷害」', () => {
    const ref = '#% increased Damage with Hits against Rare and Unique Enemies'
    const line = '擊中對稀有和傳奇敵人增加20(15-25)%傷害'
    const item = read(182)
    expect(unknownOf(item)).toEqual([])
    expect(valuesOf(item, ref)).toEqual([20])
    expect((valuesSent(item)['explicit.stat_1852872083'] as Range).min).toBeGreaterThan(10)
    const less = parse(file(182).replace(line, '擊中對稀有和傳奇敵人減少20%傷害'))
    expect(unknownOf(less)).toEqual([])
    expect(valuesOf(less, ref)).toEqual([-20])
    const jewel = parse(['物品種類: 珠寶', '稀有度: 稀有', '測試 之心', '時迭藍寶石', '--------', '物品等級: 80', '--------',
      '{ 前綴 "測試" }', '範圍內小型天賦也會賦予 擊中對稀有和傳奇敵人增加5%傷害'].join('\r\n'))
    expect(unknownOf(jewel)).toEqual([])
    expect(valuesSent(jewel)).toHaveProperty('explicit.stat_147764878')
  })
})

describe('PoE2 GitHub issue #184–#201(1.0.1.1)', () => {
  // 失敗代表:轉換元素的符文嵌入後,遊戲印的是另一句「由阿德爾的熱情所鍛造」(GGPK clientstrings2 EnhancementTextOverride)
  it('#184 蒼涼十字弓:「由阿德爾的 X 所鍛造」四種都認成那顆符文的詞綴', () => {
    const line = '由阿德爾的熱情所鍛造'
    for (const [text, id, rune] of [
      [line, 'rune.stat_602344904', 'Passion of Aldur'], ['由阿德爾的吐息所鍛造', 'rune.stat_2390027291', 'Breath of Aldur'],
      ['由阿德爾的聖怒所鍛造', 'rune.stat_1433896639', 'Ire of Aldur'], ['由阿德爾的背叛所鍛造', 'rune.stat_1624833382', 'Betrayal of Aldur']
    ] as const) {
      const item = parse(file(184).replace(line, text))
      expect(unknownOf(item), text).toEqual([])
      expect(valuesSent(item), text).toHaveProperty([id])
      expect(item.augmentSockets?.augments.map(a => a?.refName), text).toContain(rune)
    }
  })

  // 失敗代表:1.0.1.1 換句 / 換譯名後的實機寫法認不得
  it.each([
    [186, 'explicit.stat_'], [187, 'implicit.stat_'], [188, 'explicit.stat_'], [189, 'explicit.stat_'],
    [190, 'explicit.stat_'], [191, 'explicit.stat_159726667'], [192, 'explicit.stat_'], [196, 'explicit.stat_159726667'], [199, 'explicit.stat_159726667'],
    [200, 'explicit.stat_678416802'] // 回報的剪貼簿被截短:物品文字到固定技能為止是實機,那條詞綴取自回報標題
  ])('#%i:沒有未解析詞綴、勾起來送得出去', (n, id) => {
    const item = read(n)
    expect(unknownOf(item)).toEqual([])
    expect(Object.keys(valuesSent(item)).filter(k => k.startsWith(id))).not.toEqual([])
  })

  // 失敗代表:一顆符文兩條效果、其中一條是負值時,插槽被當成空的
  it('#200 徵兆權杖:「盟友-20%全元素抗性 + 20%額外隨機元素傷害」認出是同一顆符文', () => {
    expect(read(200).augmentSockets?.augments.map(a => a?.refName)).toEqual(['Idol of the Sycophant'])
  })

  it('#198 穩健印記:汙染附魔「全部技能等級」認得、送得出去,條件列照物品上的現行寫法顯示', () => {
    const item = read(198)
    expect(unknownOf(item)).toEqual([])
    expect(valuesSent(item)).toMatchObject({ 'enchant.stat_4283407333': { min: 1 } })
    const { presets, active } = createPresets(item, opts)
    const row = (presets.find(p => p.id === active)! as any).stats.find((s: any) => s.tradeId?.includes('enchant.stat_4283407333'))
    expect(row.text).toBe('全部技能等級#')
  })

  it('#186 蒼白君主的號令:三條親和各送自己的等階與名稱', () => {
    const sent = (n: number) => Object.keys(valuesSent(read(n))).filter(k => k.includes('|')).length
    expect([sent(186), sent(190), sent(192)]).toEqual([3, 3, 2])
    // #205 #206 #208(回報版本 0.9.0,v0.9.1 起正常):另外幾種親和名稱
    expect([205, 206, 208].map(n => [unknownOf(read(n)), sent(n)])).toEqual([[[], 3], [[], 2], [[], 2]])
  })

  it('#209 勝者之冠:「全部技能等級+1」認得、送得出去(v0.9.1 起正常)', () => {
    expect(unknownOf(read(209))).toEqual([])
    expect(valuesSent(read(209))).toHaveProperty(['explicit.stat_4283407333'])
  })

  it('#211 未鑑定魔法神聖長劍:認得出底材與固定詞綴(回報版本 0.6.2)', () => {
    const item = read(211)
    expect(unknownOf(item)).toEqual([])
    expect(requestOf(item).query).toMatchObject({ type: 'Holy Longsword' })
    expect(valuesSent(item)).toHaveProperty(['implicit.stat_824444452'])
  })

  it.each([193, 194, 195, 197, 201, 203, 204])('#%i 破門者:認得出傳奇與底材', n => {
    const item = read(n)
    expect(unknownOf(item)).toEqual([])
    expect(requestOf(item).query).toMatchObject({ name: 'Gatecrasher', type: 'Sturdy Crossbow' })
  })

  // 失敗代表:交易站要有人掛才會列出新傳奇,在那之前整件「無法解析」(規則 P31)
  it('交易站還沒列出的傳奇:名稱在 GGPK 名稱表、底材認得 → 照樣查得出去;名稱或底材不明的照舊認不得', () => {
    const as = (name: string, base = '堅固十字弓') => parseClipboard(file(193).replace('破門者', name).replace('堅固十字弓', base))
    const item = as('疾襲之鋒')._unsafeUnwrap()
    expect(item.info).toMatchObject({ name: '疾襲之鋒', refName: 'Broadstroke', namespace: 'UNIQUE', unique: { base: 'Sturdy Crossbow' } })
    expect(item.category).toBe('Crossbow')
    expect(requestOf(item).query).toMatchObject({ name: 'Broadstroke', type: 'Sturdy Crossbow' })
    expect(as('不存在的傳奇')._unsafeUnwrapErr()).toBe('item.unknown')
    expect(as('疾襲之鋒', '不存在的底材')._unsafeUnwrapErr()).toBe('item.unknown')
  })

  // 失敗代表:交易站還沒列出這個傳奇的符鍛 / 符煉版本時,靜默查成普通底材的價格
  it.each([
    ['羽毛便帽', 'Plumed Cap'], ['符煉羽毛便帽', 'Runemastered Plumed Cap'], ['符鍛羽毛便帽', 'Runeforged Plumed Cap']
  ])('已知傳奇配 %s:查詢送物品身上的底材 %s', (zh, base) => {
    const item = parse(`物品種類: 頭部\n稀有度: 傳奇\n極地之嗥\n${zh}\n--------\n物品等級: 80\n`)
    expect(item.category).toBe('Helmet')
    expect(requestOf(item).query).toMatchObject({ name: "Alpha's Howl", type: base })
  })
  // 失敗代表:繁中同名的另一件傳奇(手套 Death Articulated)被拿來配法器底材
  it('繁中同名的兩件傳奇「死亡之聲」:依物品底材的種類挑', () => {
    const item = parse('物品種類: 法器\n稀有度: 傳奇\n死亡之聲\n符鍛枝條法器\n--------\n物品等級: 80\n')
    expect(requestOf(item).query).toMatchObject({ name: 'Deathrattle', type: 'Runeforged Twig Focus' })
  })
})

it('#210 稀有度選單:硬幣只有魔法,不列普通 / 稀有(選了一定 0 筆)', () => {
  const { presets, active } = createPresets(read(130), opts)
  expect(presets.find(p => p.id === active)!.filters.rarity).toEqual({ value: 'magic', choices: ['nonunique', 'magic'] })
})

describe('PoE2 GitHub issue #212–#214(1.0.1.2)', () => {
  it('#212 魔法紅寶石:「增加#%劍的傷害」認得(回報版本 0.6.2,之後的版本已修)', () => {
    expect(unknownOf(read(212))).toEqual([])
    expect(valuesOf(read(212), '#% increased Damage with Swords')).toEqual([12])
  })

  // 失敗代表:只有實機會印的寫法(1.0.1.2 的 GGPK 與台服交易站都是「增加#%召喚物的號令技能造成的傷害」)認不得
  it('#213 精良腰帶:「召喚物的號令技能增加42%造成的傷害」與原寫法是同一條;減少送負值', () => {
    const ref = 'Minions deal #% increased Damage with Command Skills'
    expect(unknownOf(read(213))).toEqual([])
    expect(valuesOf(read(213), ref)).toEqual([42])
    expect(valuesSent(read(213))['explicit.stat_3742865955']).toBeDefined()
    const as = (line: string) => parse(file(213).replace('召喚物的號令技能增加42(37-44)%造成的傷害', line))
    expect(valuesOf(as('增加42(37-44)%召喚物的號令技能造成的傷害'), ref)).toEqual([42])
    expect(valuesOf(as('召喚物的號令技能減少42(37-44)%造成的傷害'), ref)).toEqual([-42])
  })

  // 失敗代表:GGPK 同一組 stat 依哪幾種地面有數值印不同句子,資料只有單一地面那句 → 四行都未解析。
  // 交易站比的是三個數值的平均(2026-12-26 匿名實測:min 47 max 48 的 10 件,平均都在 47–47.7,第一個數值是 44–52)
  it('#214 元素之章:三種地面各自的機率認成一條,送三個數值的平均', () => {
    const ref = 'Wind Skills which can be boosted by Elemental Ground Surfaces have #% chance\nto count as being boosted by Ignited Ground'
    const item = read(214)
    expect(unknownOf(item)).toEqual([])
    expect(valuesOf(item, ref)).toEqual([(49 + 41 + 36) / 3])
    const sent = valuesSent(item)['explicit.stat_1555892157'] as { min: number }
    expect(sent.min).toBeGreaterThan(36)
    expect(sent.min).toBeLessThanOrEqual(42)
  })

  // 失敗代表:三個數值只取第一個 → 奧爾羅斯決心送 50 上下,交易站以平均 86.7 比對(實測 max 60 = 0 筆、85–88 = 1167 筆)
  it('三個數值的詞綴一律取平均(奧爾羅斯決心 50 / 200 / 10)', () => {
    const roll = __testExports.tryParseTranslation({ string: '當效果結束時，失去等同於當前符文保護的50%，\n以獲得等同於該數值200%的守護，持續10秒', unscalable: false }, ModifierType.Explicit, undefined)?.roll
    expect(roll?.value).toBeCloseTo(260 / 3)
    expect(getRollOrMinmaxAvg([7])).toBe(7)
    expect(getRollOrMinmaxAvg([10, 20])).toBe(15)
  })
})

describe('PoE2 GitHub issue #215 #216(碑牌的另一種繁中寫法)', () => {
  it('#215 神廟碑牌:「增加 9% 地圖內找到的物品稀有度」認得,送物品稀有度', () => {
    expect(unknownOf(read(215))).toEqual([])
    expect(valuesOf(read(215), '#% increased Rarity of Items found')).toEqual([9])
  })
  it('#216 譫妄碑牌:「增加22%地圖中掉落的幻像斷片數量」認得', () => {
    expect(unknownOf(read(216))).toEqual([])
    expect(valuesOf(read(216), '#% increased Stack size of Simulacrum Splinters found in Map')).toEqual([22])
  })

  // 失敗代表:下一條碑牌詞綴印成「數字旁有空白」或「地圖中 / 地圖內」互換時又變成未解析,只能再等回報
  it('同類:碑牌詞綴不論數字旁有沒有空白、印「地圖中」或「地圖內」都認得同一條', () => {
    const parseLine = (string: string) => __testExports.tryParseTranslation({ string, unscalable: false }, ModifierType.Explicit, undefined)
    for (const [ref, line] of [
      ['#% increased Quantity of Items found in Map', '增加9(8-12)%地圖內找到的物品數量'],
      ['#% increased Gold found in Map', '增加9(8-12)%地圖內所獲取的金幣數量'],
      ['#% increased Quantity of Hiveblood found in Map', '增加9(8-12)%地圖內找到的巢裔之血數量'],
      ['#% increased Stack size of Simulacrum Splinters found in Map', '增加9(8-12)%地圖內掉落的幻像斷片數量']
    ]) {
      const spaced = line.replace('9(8-12)%', ' 9(8-12)% ')
      for (const s of [line, spaced, line.replace('地圖內', '地圖中'), spaced.replace('地圖內', '地圖中')]) {
        const r = parseLine(s)
        expect([s, r?.stat.ref, r?.roll?.value, r?.roll?.min, r?.roll?.max]).toEqual([s, ref, 9, 8, 12])
      }
    }
    // 反例:字不同就是不認得,不會湊到別條
    expect(parseLine('增加 9(8-12)% 地圖中不存在的東西數量')).toBeUndefined()
  })

  it('三個數值的條件列各 # 顯示自己的數值,送出的仍是平均', () => {
    const item = read(214)
    const all = createPresets(item, opts).presets.flatMap(p => p.stats).filter(s => s.tradeId.includes('explicit.stat_1555892157'))
    expect(all.length).toBeGreaterThan(0)
    for (const s of all) {
      expect(s.roll?.parts).toEqual([49, 41, 36])
      expect(s.roll?.value).toBe(42)
    }
    // 詞綴標頭有「增加 20%」→ 比對的是放大後的平均;放大前的三個數值不可當成現在的數值顯示
    const boosted = parse(file(214).replace(/ \}(?=\r?\n可以被元素地面強化)/, ' — 增加 20% }'))
    const row = createPresets(boosted, opts).presets.flatMap(p => p.stats).find(s => s.tradeId.includes('explicit.stat_1555892157'))
    expect(row?.roll?.value).toBeGreaterThan(42)
    expect(row?.roll?.parts).toBeUndefined()
    // 兩個以下數值照舊
    expect(createPresets(read(216), opts).presets.flatMap(p => p.stats).every(s => s.roll?.parts === undefined)).toBe(true)
  })
})

describe('PoE2 GitHub issue #217 #218 #221', () => {
  it('#217 元素之章、#218 藍寶石:舊版回報,目前版本認得', () => {
    expect(unknownOf(read(217))).toEqual([])
    expect(unknownOf(read(218))).toEqual([])
  })
  // 失敗代表:容差設 0%,「1%傷害」的上限卻填成 2(無條件進位前多加了 Number.EPSILON)
  it('#221 容差 0% = 數值不變(整數 -5~5、小數)', () => {
    for (let v = -5; v <= 5; v++) {
      for (const method of [Math.floor, Math.ceil]) {
        expect(percentRollDelta(v, 20, 0, method) + 0).toBe(v)
        expect(percentRoll(v, 0, method) + 0).toBe(v)
      }
    }
    for (const v of [0.07, 0.29, 1.1, 1.15, 1.5, 2.2, 4.35]) {
      const r = v < 2.3 ? v : undefined
      if (r) expect([percentRoll(v, 0, Math.floor, true), percentRoll(v, 0, Math.ceil, true)]).toEqual([v, v])
    }
    // 反例:真的有容差時照舊往外進位
    expect(percentRollDelta(1, 20, 2, Math.ceil)).toBe(2)
    expect(percentRollDelta(5, 20, -2, Math.floor)).toBe(4)
  })
})

describe('PoE2 GitHub issue #223(香爐聖物:減少#%怪物造成的傷害)', () => {
  const REF = '#% increased Monster Damage'
  const withLine = (line: string) => parse(file(223).replace('減少6%怪物造成的傷害', line))
  /** 查詢裡這個交易站 id 的條件(先勾選該列) */
  const valueOf = (item: ParsedItem, ref: string) => {
    const { presets, active } = createPresets(item, { ...opts, searchStatRange: 0 })
    const preset = presets.find(p => p.id === active)!
    const row = preset.stats.find(s => s.statRef === ref)!
    row.disabled = false
    const body = createTradeRequest(preset as any, item) as any
    return body.query.stats.flatMap((g: any) => g.filters).find((f: any) => f.id === row.tradeId[0])
  }

  it('認得、送負數:交易站把「減少」存成負值(實測 max -1 有 2443 件、min 1 是 0 件)', () => {
    const item = read(223)
    expect(unknownOf(item)).toEqual([])
    expect(valuesOf(item, REF)).toEqual([-6])
    expect(valueOf(item, REF)).toMatchObject({ value: { max: -6 } })
    expect(valueOf(item, REF).value.min).toBeUndefined()
  })

  // 失敗代表:聖物上敵人的傷害 / 速度是越低越好,送成 min -6 會列出減得比較少的聖物
  it.each([
    ['減少6%頭目傷害', 'Bosses deal #% increased Damage'],
    ['稀有怪物減少6%傷害', 'Rare Monsters deal #% increased Damage'],
    ['減少6%陷阱造成的傷害', 'Traps deal #% increased Damage'],
    ['怪物減少6%攻擊、施放、移動速度', 'Monsters have #% increased Attack, Cast and Movement Speed']
  ])('同類「%s」預設找減得一樣多或更多的', (line, ref) => {
    const item = withLine(line)
    expect(unknownOf(item)).toEqual([])
    expect(valueOf(item, ref)).toMatchObject({ value: { max: -6 } })
  })

  // 同類掃描:GGPK 改寫成「+1%全部最大抗性」,資料只有舊寫法「玩家#%最大抗性」
  it('聖物的最大抗性新寫法認得,送聖物自己的 id', () => {
    const item = withLine('+1%全部最大抗性')
    expect(unknownOf(item)).toEqual([])
    expect(valueOf(item, '#% maximum Player Resistances')).toMatchObject({ value: { min: 1 } })
  })

  it('反例:怪物「受到」的傷害越高越好,照舊送 min', () => {
    const item = withLine('怪物增加6%傷害')
    expect(unknownOf(item)).toEqual([])
    expect(valueOf(item, 'Monsters take #% increased Damage')).toMatchObject({ value: { min: 6 } })
  })
})

describe('PoE2 GitHub issue #224–#228', () => {
  // 失敗代表:遊戲組不出詞綴標頭時印「[STRING FORMAT ERROR: …]」,整件變成無法解析、什麼都不能查
  it('#224 標頭是錯誤字串的物品照樣認得每條詞綴,前後綴與標籤留著', () => {
    const item = read(224)
    expect(unknownOf(item)).toEqual([])
    expect(item.newMods.map(m => [m.info.generation, m.info.name, m.info.tier])).toEqual([
      ['prefix', undefined, undefined], ['suffix', undefined, undefined], ['suffix', undefined, undefined]
    ])
    expect(String(item.newMods[2].info.tags)).toContain('召喚物')
    expect(Object.keys(valuesSent(item)).filter(id => id.startsWith('explicit.')).length).toBeGreaterThanOrEqual(3)
  })

  it('#225 「…貢禮數量減少25%」= 「減少25%…貢禮數量」;「增加」不可以變成負的', () => {
    const ref = 'Rerolling Favours at Ritual Altars in Map costs #% increased Tribute'
    expect(unknownOf(read(225))).toEqual([])
    expect(valuesOf(read(225), ref)).toEqual([-25])
    const up = parse(file(225).replace('貢禮數量減少25(30-20)%', '貢禮數量增加25%'))
    expect(unknownOf(up)).toEqual([])
    expect(valuesOf(up, ref)).toEqual([25])
  })

  it.each([227, 228])('#%i 灰製「每級使所有能力值+-1」認得', (n) => {
    const item = read(n)
    expect(unknownOf(item)).toEqual([])
    // 固定值的傳奇詞綴:勾了只送 id、不帶數值
    expect(Object.keys(valuesSent(item))).toContain('explicit.stat_2333085568')
  })
})

describe('兩洞裝備的插槽條件(2026-12-28 使用者回報)', () => {
  const text = (rune: string) => ['物品種類: 長杖', '稀有度: 稀有', '腐敗 尖柱', '灰燼長杖', '--------', '插槽: S S ', '--------', '物品等級: 80', '--------',
    ...(rune ? [`${rune} (rune)`, '--------'] : []), '{ 前綴 "壯碩的"(階層：1) — 生命 }', '+30(30-39)最大生命', '--------', '已汙染'].join('\r\n')
  const sockets = (rune: string) => requestOf(parse(text(rune))).query.filters.equipment_filters?.filters

  // 失敗代表:插了拔不起來的核心,交易站的「可增幅插槽」不算那一格,同款都查不到(實測兩洞 254 筆 vs 1005 筆)
  it('有插槽綁定的核心 → 查總增幅插槽', () => {
    const item = parse(text('可骰出毀滅詞綴'))
    expect(unknownOf(item)).toEqual([])
    expect(sockets('可骰出毀滅詞綴')).toEqual({ total_augment_sockets: { min: 2 } })
  })
  it('反例:空插槽、或插的是一般符文 → 照舊查可增幅插槽', () => {
    expect(sockets('')).toEqual({ rune_sockets: { min: 2 } })
    expect(sockets('+9點敏捷')).toEqual({ rune_sockets: { min: 2 } })
  })
})

describe('PoE2 GitHub issue #229 #231(實機寫法與資料差一個詞)', () => {
  it('#229 發光蟲群「…的守護」= 資料的「…的保護」', () => {
    expect(unknownOf(read(229))).toEqual([])
    expect(Object.keys(valuesSent(read(229)))).toContain('explicit.stat_2777675751')
  })
  it('#231 深淵碑牌「增加15%機率」= 資料的「增加有15%機率」,減少仍是負的', () => {
    const ref = 'Abysses in Map have #% increased chance to lead to an Abyssal Depths'
    expect(unknownOf(read(231))).toEqual([])
    expect(valuesOf(read(231), ref)).toEqual([15])
    const down = parse(file(231).replace('深淵增加15(10-20)%', '深淵減少15%'))
    expect(unknownOf(down)).toEqual([])
    expect(valuesOf(down, ref)).toEqual([-15])
  })
  it('同類:衝刺的守護也認得', () => {
    const item = parse(file(229).replace(/使用魔力藥劑時.*/, '當你停止衝刺時每已衝刺一秒，即獲得等同於5%最大生命的守護，最高20%，持續4秒 (rune)'))
    expect(unknownOf(item)).toEqual([])
  })
})

describe('PoE2 GitHub issue #267(碑牌「#%機率…」句首沒有「有」)', () => {
  const id = 'explicit.stat_1940774881'
  it('神廟碑牌「5%機率從地圖中的瓦爾烽塔獲得額外一個額外水晶」認得,查得到數值', () => {
    expect(unknownOf(read(267))).toEqual([])
    expect(valuesOf(read(267), '#% chance to gain an additional Crystal from Vaal Beacons in Map')).toEqual([5])
    expect(Object.keys(valuesSent(read(267)))).toContain(id)
  })
  it('同類:另一條「有#%機率…」少了「有」也認得,而且是同一條', () => {
    const item = parse(file(267).replace('有30(30-60)%機率擁有', '30(30-60)%機率擁有'))
    expect(unknownOf(item)).toEqual([])
    expect(valuesSent(item)).toEqual(valuesSent(read(267)))
  })
  it('反例:少了「有」但資料裡沒有這條 → 照舊列為未解析', () => {
    const item = parse(file(267).replace('獲得額外一個額外水晶', '獲得額外一個不存在的東西'))
    expect(unknownOf(item)).toHaveLength(1)
  })
})
