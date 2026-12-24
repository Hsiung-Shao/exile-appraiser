import { describe, expect, it } from 'vitest'
import { toMatcherText, planStatText, planTradeText, planOtherTradeTexts, planDeadIds, planItems, applyStatPlan, applyItemPlan, planUniques, planTradeBases, planSupportGemNames, planGems, planMinionDoubled, planRandomSkillGem, planNewStats, planGrantsSkill, planFillIds, planEffectStats, planTypeIds, planRoomNames, planCitadel, planExtraZh, planZhForms, planCondForms, planMercenaryBuilds, planNamedSlots, planTimelessJewels, planFixedCase, planMercenarySkills, EXTRA_ZH_MATCHERS, planGrownPassives, planPassiveRenames, planForbiddenNotables, planMergeDuplicates, planFlagMerge, planIndexableSkills, planDropNoIdStats, planSharedZh, planPresenceForms, planBaseZhNames, planTradeTags, betterOf, BETTER_OVERRIDES } from '../../scripts/poe1-season/lib.mjs'

/**
 * 賽季更新腳本的純函式測試(合成輸入,不讀 data/)。
 * 規格見 `scripts/poe1-season/lib.mjs` 的介面說明。
 */

function toFile (rows: unknown[], eol = '\r\n'): string {
  return rows.map(r => JSON.stringify(r)).join(eol) + eol
}
function parseRows (text: string): any[] {
  return text.split(/\r?\n/).filter(l => l !== '').map(l => JSON.parse(l))
}
/** 攤平群組列,方便找 stat。 */
function flat (rows: any[]): any[] {
  return rows.flatMap(r => r.stats ?? [r])
}

function stat (ref: string, matchers: any[], ids: Record<string, string[]> = { explicit: ['explicit.stat_1'] }) {
  return { ref, better: 1, matchers, trade: { ids } }
}

describe('toMatcherText', () => {
  it('[A|B] 留 B、[A] 留 A', () => {
    expect(toMatcherText('[Foo|Bar] and [Baz]')).toBe('Bar and Baz')
  })
  it('{0} {0:+d} {} 都換成 #', () => {
    expect(toMatcherText('{0}% increased X')).toBe('#% increased X')
    expect(toMatcherText('{0:+d} to Life')).toBe('# to Life')
    expect(toMatcherText('{} items')).toBe('# items')
  })
  it('# 前的正負號被去掉', () => {
    expect(toMatcherText('+{0}% to X')).toBe('#% to X')
    expect(toMatcherText('{0:+d}% to X')).toBe('#% to X')
    expect(toMatcherText('+# to Life')).toBe('# to Life')
  })
  it('字面 \\n 兩個字元換成換行', () => {
    expect(toMatcherText('line1\\nline2')).toBe('line1\nline2')
  })
})

describe('planStatText / applyStatPlan', () => {
  const REF = '#% increased Rarity of Items found'
  const enRows = () => [
    stat('other', [{ string: 'other text' }], { explicit: ['explicit.stat_9'] }),
    stat(REF, [{ string: '#% increased Rarity of Items found' }, { string: '#% reduced Rarity of Items found', negate: true }]),
    stat('tail', [{ string: 'tail text' }], { explicit: ['explicit.stat_8'] })
  ]
  const zhRows = () => [
    stat('other', [{ string: '其他' }], { explicit: ['explicit.stat_9'] }),
    stat(REF, [{ string: '增加 #% 物品稀有度' }, { string: '減少 #% 物品稀有度', negate: true }]),
    stat('tail', [{ string: '尾' }], { explicit: ['explicit.stat_8'] })
  ]
  const ggpkOld = [{ key: 'k1', en: '{0}% increased Rarity of Items found', zh: '增加 {0}% 物品稀有度' }]
  const ggpkNew = [{ key: 'k1', en: '{0:+d}% to Item Rarity', zh: '{0:+d}%物品稀有度' }]

  it('改字時加上新 matcher 並保留舊的(en 與 cmn-Hant 各自拿到自己語言)', () => {
    const plan = planStatText({ enStats: enRows(), zhStats: zhRows(), ggpkOld, ggpkNew })
    const enFile = toFile(enRows())
    const zhFile = toFile(zhRows())
    const enOut = parseRows(applyStatPlan(enFile, 'en', { adds: plan.adds.filter((a: any) => a.lang === 'en') }))
    const zhOut = parseRows(applyStatPlan(zhFile, 'cmn-Hant', { adds: plan.adds.filter((a: any) => a.lang === 'cmn-Hant') }))

    expect(enOut[1].ref).toBe(REF)
    expect(enOut[1].matchers.map((m: any) => m.string)).toEqual([
      '#% increased Rarity of Items found', '#% reduced Rarity of Items found', '#% to Item Rarity'])
    expect(zhOut[1].matchers.map((m: any) => m.string)).toEqual([
      '增加 #% 物品稀有度', '減少 #% 物品稀有度', '#%物品稀有度'])
    // 其他列不被動到
    expect(enOut[0]).toEqual(enRows()[0])
    expect(zhOut[2]).toEqual(zhRows()[2])
  })

  it('GGPK 舊版沒繁中、新版才有(3.30.0e 遺物後綴):資料原本的繁中標 superseded;新版另有沒繁中的列也不影響', () => {
    const R = 'Remnants have #% chance to have an additional Suffix Modifier'
    const en = () => [stat(R, [{ string: R, superseded: true }, { string: '#% Surpassing Chance for Remnants to have an additional Suffix Modifier' }])]
    const zh = () => [stat(R, [{ string: '遺跡有 #% 機率有 1 個額外後綴' }])]
    const old = [{ key: 'k2', en: '{0:+d}% Surpassing Chance for Remnants to have an additional Suffix Modifier', zh: null }]
    const neu = [{ key: 'k2', en: old[0].en, zh: '遺物有{0:+d}% 滿溢機率擁有 1 條額外後綴' }, { key: 'k3', en: 'untranslated', zh: null }]
    const plan = planStatText({ enStats: en(), zhStats: zh(), ggpkOld: old, ggpkNew: neu })
    const zhOut = parseRows(applyStatPlan(toFile(zh()), 'cmn-Hant', { adds: plan.adds.filter((a: any) => a.lang === 'cmn-Hant') }))
    expect(zhOut[0].matchers).toEqual([{ string: '遺跡有 #% 機率有 1 個額外後綴', superseded: true }, { string: '遺物有#% 滿溢機率擁有 1 條額外後綴' }])
  })

  // 失敗代表:舊繁中在新版已不存在卻留著當現行寫法 → 正則「物品詞綴數值」頁當成兩種寫法並存而排除(PoE2 1.0.1.1)
  it('英文同句的另一個鍵(技能說明)繁中沒改:舊繁中在新版哪裡都沒有 → 仍標 superseded;新版別處還在、或資料沒有那句 → 不標', () => {
    const R = '#% increased Bonus per Charge'
    const en = () => [stat(R, [{ string: R }])]
    const run = (zhRow: string, skillZh: string) => {
      const zh = () => [stat(R, [{ string: zhRow }])]
      const old = [{ key: 'item', en: '{0}% increased Bonus per Charge', zh: '增加{0}%每顆球使加成' }, { key: 'skill', en: '{0}% increased Bonus per Charge', zh: skillZh }]
      const neu = [{ ...old[0], zh: '每顆球都會增加{0}%加成' }, old[1]]
      const plan = planStatText({ enStats: en(), zhStats: zh(), ggpkOld: old, ggpkNew: neu })
      return parseRows(applyStatPlan(toFile(zh()), 'cmn-Hant', { adds: plan.adds.filter((a: any) => a.lang === 'cmn-Hant') }))[0].matchers
    }
    const added = { string: '每顆球都會增加#%加成' }
    expect(run('增加#%每顆球使加成', '每顆球增加{0}%加成')).toEqual([{ string: '增加#%每顆球使加成', superseded: true }, added])
    expect(run('增加#%每顆球使加成', '增加{0}%每顆球使加成')).toEqual([{ string: '增加#%每顆球使加成' }, added])
    expect(run('每顆球增加#%加成', '每顆球增加{0}%加成')).toEqual([{ string: '每顆球增加#%加成' }, added])
  })

  it('舊版沒繁中、但英文另有一種現行寫法(其繁中是資料裡那句)→ 不標,避免把另一種寫法的譯句標掉(審查第 1 輪)', () => {
    const R = 'Two Forms'
    const en = () => [stat(R, [{ string: 'Form A #' }, { string: 'Form B #' }])]
    const zh = () => [stat(R, [{ string: '寫法甲 #' }])]
    const old = [{ key: 'a', en: 'Form A {0}', zh: '寫法甲 {0}' }, { key: 'b', en: 'Form B {0}', zh: null }]
    const neu = [{ key: 'a', en: 'Form A {0}', zh: '寫法甲 {0}' }, { key: 'b', en: 'Form B {0}', zh: '寫法乙 {0}' }]
    const plan = planStatText({ enStats: en(), zhStats: zh(), ggpkOld: old, ggpkNew: neu })
    const zhOut = parseRows(applyStatPlan(toFile(zh()), 'cmn-Hant', { adds: plan.adds.filter((a: any) => a.lang === 'cmn-Hant') }))
    expect(zhOut[0].matchers).toEqual([{ string: '寫法甲 #' }, { string: '寫法乙 #' }])
  })

  it('比對舊文字不分大小寫', () => {
    const enStats = [stat(REF, [{ string: '#% INCREASED rarity of items found' }])]
    const plan = planStatText({ enStats, zhStats: [], ggpkOld, ggpkNew })
    expect(plan.adds.some((a: any) => a.lang === 'en' && a.ref === REF)).toBe(true)
  })

  it('減少型變體照抄 negate', () => {
    const enStats = [stat('Foo', [{ string: '#% increased Foo' }, { string: '#% reduced Foo', negate: true }])]
    const old = [
      { key: 'inc', en: '{0}% increased Foo', zh: null },
      { key: 'red', en: '{0}% reduced Foo', zh: null }
    ]
    const nw = [
      { key: 'inc', en: '{0}% increased Foo Amount', zh: null },
      { key: 'red', en: '{0}% reduced Foo Amount', zh: null }
    ]
    const plan = planStatText({ enStats, zhStats: [], ggpkOld: old, ggpkNew: nw })
    const out = parseRows(applyStatPlan(toFile(enStats), 'en', { adds: plan.adds }))
    const ms = out[0].matchers
    // 舊寫法留著但標成被取代(規格於實作中補上:正則頁不拿舊寫法當模板)
    expect(ms.slice(0, 2)).toEqual(enStats[0].matchers.map((m: any) => ({ ...m, superseded: true })))
    expect(ms[2]).toEqual({ string: '#% increased Foo Amount' })
    expect(ms[3]).toEqual({ string: '#% reduced Foo Amount', negate: true })
  })

  it('只改大小寫也要加上新寫法(解析器逐字比對)', () => {
    const enStats = [stat('Foo', [{ string: 'Deal damage #% faster' }])]
    const old = [{ key: 'a', en: 'Deal damage {0}% faster', zh: null }]
    const nw = [{ key: 'a', en: 'Deal damage {0}% [DamageFaster|Faster]', zh: null }]
    const plan = planStatText({ enStats, zhStats: [], ggpkOld: old, ggpkNew: nw })
    const file = applyStatPlan(toFile(enStats), 'en', { adds: plan.adds })
    expect(parseRows(file)[0].matchers).toEqual([
      { string: 'Deal damage #% faster', superseded: true }, { string: 'Deal damage #% Faster' }])
    // 再跑一次不重複加
    const again = planStatText({ enStats: parseRows(file), zhStats: [], ggpkOld: old, ggpkNew: nw })
    expect(again.adds).toEqual([])
  })

  it('交易站同一個 id 有兩句文字、已對上其中一句時不再加另一句', () => {
    const enStats = [stat('Area contains an additional Abyss', [{ string: 'Area contains an additional Abyss' }])]
    const tradeStats = [
      { id: 'explicit.stat_1', text: 'Area contains an additional Abyss', type: 'explicit' },
      { id: 'explicit.stat_1', text: 'Your Maps contain an additional Abyss', type: 'explicit' }
    ]
    const ggpkNew = [
      { key: 'a', en: 'Area contains an additional Abyss', zh: '區域含有 1 個額外深淵' },
      { key: 'b', en: 'Your Maps contain an additional Abyss', zh: '你的地圖含有 1 個額外深淵' }
    ]
    expect(planTradeText({ enStats, zhStats: [], tradeStats, ggpkNew }).adds).toEqual([])
  })

  it('id 的現行文字完全對不上時補上,並把舊的可當模板寫法標成被取代', () => {
    const enStats = [stat('#% increased Rarity of Items found', [
      { string: '#% increased Rarity of Items found' }, { string: '#% reduced Rarity of Items found', negate: true }])]
    const tradeStats = [{ id: 'explicit.stat_1', text: '+#% to Item Rarity', type: 'explicit' }]
    const ggpkNew = [{ key: 'n', en: '{0:+d}% to [PlayerItemRarity|Item Rarity]', zh: null }]
    const plan = planTradeText({ enStats, zhStats: [], tradeStats, ggpkNew })
    expect(parseRows(applyStatPlan(toFile(enStats), 'en', { adds: plan.adds }))[0].matchers).toEqual([
      { string: '#% increased Rarity of Items found', superseded: true },
      { string: '#% reduced Rarity of Items found', negate: true },
      { string: '#% to Item Rarity' }])
  })

  it('組合句只差大小寫:子句在 GGPK 改了大小寫才補交易站那句', () => {
    const REF = 'While a Boss is in your Presence, Bleeding you inflict deals Damage #% faster'
    const enStats = [stat(REF, [{ string: REF }], { implicit: ['implicit.stat_1'] })]
    const tradeStats = [{ id: 'implicit.stat_1', text: REF.replace('faster', 'Faster'), type: 'implicit' }]
    const ggpkOld = [{ key: 'c', en: 'Bleeding you inflict deals Damage {0}% faster', zh: null }]
    const ggpkNew = [{ key: 'c', en: 'Bleeding you inflict deals Damage {0}% [DamageFaster|Faster]', zh: null }]
    const plan = planTradeText({ enStats, zhStats: [], tradeStats, ggpkNew, ggpkOld })
    expect(parseRows(applyStatPlan(toFile(enStats), 'en', { adds: plan.adds }))[0].matchers).toEqual([
      { string: REF, superseded: true }, { string: REF.replace('faster', 'Faster') }])
    // 沒有 GGPK 子句改字的證據(交易站自己的大小寫習慣)→ 不動
    expect(planTradeText({ enStats, zhStats: [], tradeStats, ggpkNew: ggpkOld, ggpkOld }).adds).toEqual([])
  })

  it('舊句搬到新鍵仍存在時不標成被取代', () => {
    const enStats = [stat('Foo', [{ string: '#% increased Foo in Area' }])]
    const old = [{ key: 'a', en: '{0}% increased Foo in Area', zh: null }]
    const nw = [{ key: 'a', en: '{0}% increased Foo', zh: null }, { key: 'b', en: '{0}% increased Foo in Area', zh: null }]
    const plan = planStatText({ enStats, zhStats: [], ggpkOld: old, ggpkNew: nw })
    expect(parseRows(applyStatPlan(toFile(enStats), 'en', { adds: plan.adds }))[0].matchers).toEqual([
      { string: '#% increased Foo in Area' }, { string: '#% increased Foo' }])
  })

  it('舊句在別的鍵仍沿用時不標成被取代', () => {
    const enStats = [stat('Foo', [{ string: '#% increased Foo' }])]
    const old = [{ key: 'a', en: '{0}% increased Foo', zh: null }, { key: 'b', en: '{0}% increased Foo', zh: null }]
    const nw = [{ key: 'a', en: '{0}% increased Foo Amount', zh: null }, { key: 'b', en: '{0}% increased Foo', zh: null }]
    const plan = planStatText({ enStats, zhStats: [], ggpkOld: old, ggpkNew: nw })
    const ms = parseRows(applyStatPlan(toFile(enStats), 'en', { adds: plan.adds }))[0].matchers
    expect(ms).toEqual([{ string: '#% increased Foo' }, { string: '#% increased Foo Amount' }])
  })

  it('新文字已存在時不重複加(第二次 plan 無新增、檔案字串不變)', () => {
    const plan1 = planStatText({ enStats: enRows(), zhStats: zhRows(), ggpkOld, ggpkNew })
    const enOut = applyStatPlan(toFile(enRows()), 'en', { adds: plan1.adds.filter((a: any) => a.lang === 'en') })
    const zhOut = applyStatPlan(toFile(zhRows()), 'cmn-Hant', { adds: plan1.adds.filter((a: any) => a.lang === 'cmn-Hant') })
    const plan2 = planStatText({ enStats: parseRows(enOut), zhStats: parseRows(zhOut), ggpkOld, ggpkNew })
    expect(plan2.adds).toEqual([])
    expect(applyStatPlan(enOut, 'en', { adds: plan2.adds })).toBe(enOut)
  })

  it('增加對到減少時拒收', () => {
    const enStats = [stat('Bar', [{ string: '#% increased Bar' }])]
    const zhStats = [stat('Bar', [{ string: '增加 #% 巴' }])]
    const old = [{ key: 'k', en: '{0}% increased Bar', zh: '增加 {0}% 巴' }]
    const nw = [{ key: 'k', en: '{0}% reduced Bar', zh: '減少 {0}% 巴' }]
    const plan = planStatText({ enStats, zhStats, ggpkOld: old, ggpkNew: nw })
    expect(plan.adds).toEqual([])
    expect(plan.rejects.some((r: any) => r.ref === 'Bar' && r.reason === 'direction')).toBe(true)
  })
})

describe('planDeadIds / applyStatPlan', () => {
  const deadRows = () => [
    { resolve: { strat: 'trivial-merge' }, stats: [
      stat('+# to Alpha', [{ string: '# to Alpha' }], { explicit: ['explicit.stat_dead'], implicit: ['implicit.stat_live'] })
    ] },
    stat('Beta', [{ string: 'Beta' }], { explicit: ['explicit.stat_dead'] })
  ]

  it('失效 id 有唯一同文字替代時替換', () => {
    const tradeStats = [
      { id: 'explicit.stat_new', text: '+# to Alpha', type: 'explicit' },
      { id: 'implicit.stat_live', text: 'something else', type: 'implicit' }
    ]
    const plan = planDeadIds({ enStats: flat(deadRows()), tradeStats })
    expect(plan.replace['explicit.stat_dead']).toBe('explicit.stat_new')
    expect(plan.remove).not.toContain('explicit.stat_dead')
    const out = applyStatPlan(toFile(deadRows()), 'en', { replace: plan.replace, remove: plan.remove })
    expect(out).not.toContain('explicit.stat_dead')
    expect(parseRows(out)[0].stats[0].trade.ids.explicit).toEqual(['explicit.stat_new'])
    // 未失效的 id 不動
    expect(parseRows(out)[0].stats[0].trade.ids.implicit).toEqual(['implicit.stat_live'])
  })

  it('失效 id 沒有替代時移除,modType 空了就刪鍵', () => {
    const rows = [stat('Gamma', [{ string: 'Gamma' }], { explicit: ['explicit.stat_dead'], implicit: ['implicit.stat_live'] })]
    const tradeStats = [
      { id: 'implicit.stat_live', text: 'x', type: 'implicit' },
      // 同文字但 type 不同,不能拿來當替代
      { id: 'implicit.stat_other', text: 'Gamma', type: 'implicit' }
    ]
    const plan = planDeadIds({ enStats: rows, tradeStats })
    expect(plan.remove).toContain('explicit.stat_dead')
    expect(plan.replace).toEqual({})
    const out = parseRows(applyStatPlan(toFile(rows), 'en', { replace: plan.replace, remove: plan.remove }))
    expect(out[0].trade.ids).toEqual({ implicit: ['implicit.stat_live'] })
    expect('explicit' in out[0].trade.ids).toBe(false)
  })

  // 失敗代表:交易站拿掉詞綴唯一的 id 時整個 trade.ids 變空 → 解析器認不得(3.30.0.9 瑪文邀請 / 祭壇鑰匙的固定詞綴)
  it('移除後整列沒有任何 id 時,清空的類型留下空清單(只解析、不送查詢)', () => {
    const rows = [
      stat('Modifiers to Item Quantity affect the amount of rewards dropped by the boss by #% of their value', [{ string: 'q' }], { implicit: ['implicit.stat_dead'] }),
      stat('Two', [{ string: 'two' }], { explicit: ['explicit.stat_dead2'], fractured: ['fractured.stat_dead2'] })
    ]
    const plan = planDeadIds({ enStats: rows, tradeStats: [] })
    const out = parseRows(applyStatPlan(toFile(rows), 'en', { replace: plan.replace, remove: plan.remove }))
    expect(out[0].trade.ids).toEqual({ implicit: [] })
    expect(out[1].trade.ids).toEqual({ explicit: [], fractured: [] })
  })

  it('同文字有兩個替代時不替換、移除並記 ambiguous', () => {
    const rows = [stat('Delta', [{ string: 'Delta' }], { explicit: ['explicit.stat_dead'] })]
    const tradeStats = [
      { id: 'explicit.stat_a', text: 'Delta', type: 'explicit' },
      { id: 'explicit.stat_b', text: 'Delta', type: 'explicit' }
    ]
    const plan = planDeadIds({ enStats: rows, tradeStats })
    expect(plan.replace['explicit.stat_dead']).toBeUndefined()
    expect(plan.remove).toContain('explicit.stat_dead')
    expect(plan.rejects.some((r: any) => r.id === 'explicit.stat_dead' && r.reason === 'ambiguous')).toBe(true)
  })
})

describe('planItems / applyItemPlan', () => {
  const row = (name: string, refName: string, tradeTag: string, icon = 'https://web.poecdn.com/old.png') =>
    ({ name, refName, namespace: 'ITEM', tradeTag, exchangeable: true, icon })
  const enRows = () => [row('Coin of Power', 'Coin of Power', 'coin-of-power'), row('Existing Item', 'Existing Item', 'existing')]
  const zhRows = () => [row('力量硬幣', 'Coin of Power', 'coin-of-power'), row('既有物品', 'Existing Item', 'existing')]
  const baseOld = [{ path: 'p1', en: 'Coin of Power', zh: '力量硬幣' }, { path: 'p4', en: 'Existing Item', zh: '既有物品' }]
  const baseNew = [
    { path: 'p1', en: 'Soul Core of Might', zh: '力量靈魂核心' },
    { path: 'p2', en: 'Not On Trade', zh: '交易站沒有' },
    { path: 'p3', en: 'Abyss Thread', zh: '深淵絲線' },
    { path: 'p4', en: 'Existing Item', zh: '既有物品' }
  ]
  const tradeStatic = [
    { id: 'soul-core-of-might', text: 'Soul Core of Might', image: '/gen/image/might.png' },
    { id: 'abyss-thread', text: 'Abyss Thread', image: '/gen/image/thread.png' }
  ]
  const plan = () => planItems({ enItems: enRows(), baseOld, baseNew, tradeStatic })

  it('改名物品更新 refName 與 tradeTag,cmn-Hant 的 name 取新版繁中', () => {
    const p = plan()
    expect(p.renames).toEqual([{ from: 'Coin of Power', to: 'Soul Core of Might', zh: '力量靈魂核心', tradeTag: 'soul-core-of-might' }])
    const enOut = parseRows(applyItemPlan(toFile(enRows()), 'en', { renames: p.renames }))
    const zhOut = parseRows(applyItemPlan(toFile(zhRows()), 'cmn-Hant', { renames: p.renames }))
    expect(enOut.map((r: any) => r.refName)).not.toContain('Coin of Power')
    expect(enOut[0]).toMatchObject({ name: 'Soul Core of Might', refName: 'Soul Core of Might', tradeTag: 'soul-core-of-might' })
    expect(zhOut[0]).toMatchObject({ name: '力量靈魂核心', refName: 'Soul Core of Might', tradeTag: 'soul-core-of-might' })
    // 沒改名的列不動
    expect(enOut[1]).toEqual(enRows()[1])
    expect(zhOut[1]).toEqual(zhRows()[1])
  })

  it('交易站沒有的新物品不加,有的接在檔尾', () => {
    const p = plan()
    expect(p.adds.map((a: any) => a.refName)).toEqual(['Abyss Thread'])
    expect(p.adds[0]).toMatchObject({ zh: '深淵絲線', tradeTag: 'abyss-thread', icon: 'https://web.poecdn.com/gen/image/thread.png' })
    const enOut = parseRows(applyItemPlan(toFile(enRows()), 'en', { adds: p.adds }))
    const zhOut = parseRows(applyItemPlan(toFile(zhRows()), 'cmn-Hant', { adds: p.adds }))
    expect(enOut.at(-1)).toEqual(row('Abyss Thread', 'Abyss Thread', 'abyss-thread', 'https://web.poecdn.com/gen/image/thread.png'))
    expect(zhOut.at(-1)).toEqual(row('深淵絲線', 'Abyss Thread', 'abyss-thread', 'https://web.poecdn.com/gen/image/thread.png'))
    expect(enOut.map((r: any) => r.refName)).not.toContain('Not On Trade')
  })
})

describe('planTradeTags(規則 38:兌換代碼跟著交易站兌換清單)', () => {
  const item = (refName: string, tradeTag?: string, namespace = 'ITEM') => ({ name: refName, refName, namespace, ...(tradeTag ? { tradeTag } : {}), exchangeable: true })
  const tradeStatic = [
    { id: 'chaos', text: 'Chaos Orb' },
    { id: 'mortal-grief', text: 'Mortal Grief' },
    { id: 'sep', text: '' }
  ]
  // 失敗代表:交易站已經不收的代碼還留著 → 大宗兌換回 400「No valid exchange `want` tags were found.」,整件查不到
  it('交易站不收的代碼:同名有新代碼就換、沒有就拿掉(改走一般搜尋)', () => {
    const rows = [item('Chaos Orb', 'chaos'), item('Mortal Grief', 'grie'), item("Brinehook's Ducat", 'brinehooks-ducat')]
    expect(planTradeTags({ enItems: rows, tradeStatic })).toEqual({ grie: 'mortal-grief', 'brinehooks-ducat': null })
  })
  // 失敗代表:動到沒過期的代碼、沒代碼的列、傳奇(傳奇不走大宗兌換)
  it('有效代碼、沒有代碼、傳奇都不動', () => {
    const rows = [item('Chaos Orb', 'chaos'), item('Engineer\'s Orb'), item('Mortal Grief', 'gone', 'UNIQUE')]
    expect(planTradeTags({ enItems: rows, tradeStatic })).toEqual({})
  })
  // 失敗代表:兩語檔沒有一起改、或改到別列 / 刪掉 exchangeable
  it('applyItemPlan 兩語都改,拿掉代碼時保留 exchangeable', () => {
    const rows = [item('Chaos Orb', 'chaos'), item('Mortal Grief', 'grie'), item("Brinehook's Ducat", 'brinehooks-ducat')]
    const tags = planTradeTags({ enItems: rows, tradeStatic })
    for (const lang of ['en', 'cmn-Hant'] as const) {
      const out = parseRows(applyItemPlan(toFile(rows), lang, { tags }))
      expect(out[0]).toEqual(rows[0])
      expect(out[1].tradeTag).toBe('mortal-grief')
      expect('tradeTag' in out[2]).toBe(false)
      expect(out[2].exchangeable).toBe(true)
    }
  })
  // 失敗代表:同名另一列的有效代碼被一起拿掉(大宗兌換變一般搜尋;審查 2026-12-18)
  it('同 refName 兩列:只動代碼過期的那列', () => {
    const rows = [item('Mortal Grief', 'chaos', 'GEM'), item('Mortal Grief', 'grie-old')]
    const tags = planTradeTags({ enItems: rows, tradeStatic: [{ id: 'chaos', text: 'Chaos Orb' }] })
    expect(tags).toEqual({ 'grie-old': null })
    const out = parseRows(applyItemPlan(toFile(rows), 'en', { tags }))
    expect(out[0].tradeTag).toBe('chaos')
    expect('tradeTag' in out[1]).toBe(false)
  })
  // 失敗代表:兌換清單同名多筆時取到跟規則 2 不同的代碼
  it('兌換清單同名多筆 → 取第一筆', () => {
    const s = [{ id: 'a', text: 'X' }, { id: 'b', text: 'X' }]
    expect(planTradeTags({ enItems: [item('X', 'old')], tradeStatic: s })).toEqual({ old: 'a' })
  })
})

describe('寫檔行尾', () => {
  for (const [label, eol] of [['CRLF', '\r\n'], ['LF', '\n']] as const) {
    it(`${label} 檔只重寫有變動的列,行尾與檔尾換行保留`, () => {
      const rows = [
        stat('a', [{ string: 'a text' }], { explicit: ['explicit.stat_1'] }),
        stat('b', [{ string: 'b text' }], { explicit: ['explicit.stat_2'] }),
        stat('c', [{ string: 'c text' }], { explicit: ['explicit.stat_3'] })
      ]
      const text = toFile(rows, eol)
      const out = applyStatPlan(text, 'en', { adds: [{ lang: 'en', ref: 'b', matcher: { string: 'b new' } }] })
      const lines = out.split(eol)
      expect(lines.length).toBe(4)
      expect(lines[3]).toBe('')
      expect(lines[0]).toBe(JSON.stringify(rows[0]))
      expect(lines[2]).toBe(JSON.stringify(rows[2]))
      expect(JSON.parse(lines[1]).matchers).toEqual([{ string: 'b text' }, { string: 'b new' }])
      // 沒有混入另一種行尾
      const other = eol === '\r\n' ? /(?<!\r)\n/ : /\r/
      expect(other.test(out)).toBe(false)
    })
  }

  it('沒有變動時整份檔案逐字相同', () => {
    const text = toFile([stat('a', [{ string: 'a' }])])
    expect(applyStatPlan(text, 'en', {})).toBe(text)
  })
})

describe('planUniques / applyItemPlan', () => {
  const enRows = () => [
    { name: 'Basalt Flask', refName: 'Basalt Flask', namespace: 'ITEM' },
    { name: 'Old Unique', refName: 'Old Unique', namespace: 'UNIQUE', unique: { base: 'Basalt Flask' } }
  ]
  const zhRows = () => [
    { name: '石化藥劑', refName: 'Basalt Flask', namespace: 'ITEM' },
    { name: '舊傳奇', refName: 'Old Unique', namespace: 'UNIQUE', unique: { base: 'Basalt Flask' } }
  ]
  const tradeItems = [
    { name: 'New Unique', type: 'Basalt Flask', flags: { unique: true } },
    { name: 'Two Base Unique', type: 'Missing Base', flags: { unique: true } },
    { name: 'Two Base Unique', type: 'Basalt Flask', flags: { unique: true } },
    { name: 'Old Unique', type: 'Other Base', flags: { unique: true }, disc: 'legacy' },
    { name: 'No Base Unique', type: 'Missing Base', flags: { unique: true } },
    { name: 'No Zh Unique', type: 'Basalt Flask', flags: { unique: true } },
    { type: 'Basalt Flask' }
  ]
  const words = [{ en: 'New Unique', zh: '新傳奇' }, { en: 'Two Base Unique', zh: '雙底材' }, { en: 'No Base Unique', zh: '沒底材' }]

  it('交易站新傳奇加到檔尾;已有的名稱、缺底材、缺繁中名不加並列入拒收', () => {
    const p = planUniques({ enItems: enRows(), tradeItems, words })
    expect(p.adds).toEqual([{ refName: 'New Unique', zh: '新傳奇', base: 'Basalt Flask' }, { refName: 'Two Base Unique', zh: '雙底材', base: 'Basalt Flask' }])
    expect(p.rejects.map((r: any) => r.id)).toEqual(['Two Base Unique', 'No Base Unique', 'No Zh Unique'])
    const enOut = parseRows(applyItemPlan(toFile(enRows()), 'en', { uniques: p.adds }))
    const zhOut = parseRows(applyItemPlan(toFile(zhRows()), 'cmn-Hant', { uniques: p.adds }))
    expect(enOut.at(-2)).toEqual({ name: 'New Unique', refName: 'New Unique', namespace: 'UNIQUE', unique: { base: 'Basalt Flask' } })
    expect(zhOut.at(-2)).toEqual({ name: '新傳奇', refName: 'New Unique', namespace: 'UNIQUE', unique: { base: 'Basalt Flask' } })
    // 重跑不重複加
    expect(planUniques({ enItems: enOut, tradeItems, words }).adds).toEqual([])
  })
})

describe('planBaseZhNames(規則 37,issue #81 #84 #85 #87 #88)', () => {
  const zhRows = () => [
    { name: "Originator's Exalted Orb", refName: "Originator's Exalted Orb", namespace: 'ITEM' },
    { name: '船長之腿', refName: "Captain's Leg", namespace: 'ITEM' },
    { name: '石化藥劑', refName: 'Basalt Flask', namespace: 'ITEM' },
    { name: '兩譯名', refName: 'Two Zh', namespace: 'ITEM' },
    { name: '沒譯名', refName: 'No Zh', namespace: 'ITEM' },
    { name: '凋落的 地圖', refName: 'Blighted Map', namespace: 'ITEM' },
    { name: '舊傳奇', refName: 'Same Name', namespace: 'UNIQUE', unique: { base: 'Basalt Flask' } }
  ]
  // 舊版:崇高石沒譯名、腿是舊名;凋落地圖兩版都沒空格(遊戲剪貼簿印的有空格,資料照實機 → 不能跟)
  const baseOld = [
    { path: 'a', en: "Originator's Exalted Orb", zh: null },
    { path: 'b', en: "Captain's Leg", zh: '船長之腿' },
    { path: 'c', en: 'Basalt Flask', zh: '石化藥劑' },
    { path: 'g', en: 'Blighted Map', zh: '凋落的地圖' }
  ]
  const baseNew = [
    { path: 'g', en: 'Blighted Map', zh: '凋落的地圖' },
    { path: 'a', en: "Originator's Exalted Orb", zh: '開創者的崇高石' },
    { path: 'b', en: "Captain's Leg", zh: '隊長之腿' },
    { path: 'c', en: 'Basalt Flask', zh: '石化藥劑' },
    { path: 'd1', en: 'Two Zh', zh: '甲' },
    { path: 'd2', en: 'Two Zh', zh: '乙' },
    { path: 'e', en: 'No Zh', zh: null },
    { path: 'f', en: 'Same Name', zh: '底材名' }
  ]

  it('GGPK 這版才改的底材繁中名 → 改成新名;兩版相同(凋落地圖)、相同、譯名不唯一、沒譯名、傳奇列都不動', () => {
    const p = planBaseZhNames({ zhItems: zhRows(), baseOld, baseNew })
    expect(p).toEqual([
      { namespace: 'ITEM', refName: "Originator's Exalted Orb", from: "Originator's Exalted Orb", zh: '開創者的崇高石' },
      { namespace: 'ITEM', refName: "Captain's Leg", from: '船長之腿', zh: '隊長之腿' }
    ])
    const out = parseRows(applyItemPlan(toFile(zhRows()), 'cmn-Hant', { zhNames: p }))
    expect(out.map((r: any) => r.name)).toEqual(['開創者的崇高石', '隊長之腿', '石化藥劑', '兩譯名', '沒譯名', '凋落的 地圖', '舊傳奇'])
    // 英文檔不動
    expect(applyItemPlan(toFile(zhRows()), 'en', { zhNames: p })).toBe(toFile(zhRows()))
    // 重跑不再改
    expect(planBaseZhNames({ zhItems: out, baseOld, baseNew })).toEqual([])
  })

  it('同一物品刻意用兩列存兩種譯名(黑牙魔符 / 黯牙魔符)→ 不改,否則舊名查不到(審查第 1 輪)', () => {
    const rows = [{ name: '黑牙魔符', refName: 'Black Maw Talisman', namespace: 'ITEM' }, { name: '黯牙魔符', refName: 'Black Maw Talisman', namespace: 'ITEM' }]
    const p = planBaseZhNames({ zhItems: rows, baseOld: [{ path: 'x', en: 'Black Maw Talisman', zh: '黑牙魔符' }], baseNew: [{ path: 'x', en: 'Black Maw Talisman', zh: '新譯魔符' }] })
    expect(p).toEqual([])
  })
})

describe('planTradeBases / applyItemPlan', () => {
  const enRows = () => [{ name: 'Cobalt Jewel', refName: 'Cobalt Jewel', namespace: 'ITEM', craftable: { category: 'Jewel' } }]
  const baseOld = [{ path: 'j1', en: 'Cobalt Jewel', zh: '鈷藍珠寶' }, { path: 'old', en: 'Old Missing', zh: '舊缺口' }]
  const baseNew = [...baseOld, { path: 'j2', en: 'Mycelium Core', zh: '菌潮核心' }, { path: 'v1', en: "Gladiator's Heart", zh: '角鬥士之心' },
    { path: 'a1', en: 'New Plate', zh: '新鎧甲' }, { path: 'x1', en: 'Not On Trade', zh: '交易站沒有' }]
  const tradeItems = [
    { type: 'Cobalt Jewel', group: 'jewel' }, { type: 'Mycelium Core', group: 'jewel' },
    { type: 'Mycelium Core', name: 'Putrid Seed', flags: { unique: true }, group: 'jewel' },
    { type: "Gladiator's Heart", group: 'viscera' }, { type: 'New Plate', group: 'armour' }, { type: 'Old Missing', group: 'jewel' }
  ]

  it('GGPK 新增且交易站列出的底材才加;珠寶帶類別、臟器不帶;沒規則的群組拒收', () => {
    const p = planTradeBases({ enItems: enRows(), baseOld, baseNew, tradeItems })
    expect(p.adds).toEqual([{ refName: 'Mycelium Core', zh: '菌潮核心', category: 'Jewel' }, { refName: "Gladiator's Heart", zh: '角鬥士之心', category: null }])
    expect(p.rejects.map((r: any) => r.id)).toEqual(['New Plate'])
    const zhOut = parseRows(applyItemPlan(toFile(enRows()), 'cmn-Hant', { bases: p.adds }))
    expect(zhOut.slice(-2)).toEqual([
      { name: '菌潮核心', refName: 'Mycelium Core', namespace: 'ITEM', craftable: { category: 'Jewel' } },
      { name: '角鬥士之心', refName: "Gladiator's Heart", namespace: 'ITEM' }
    ])
    const enOut = parseRows(applyItemPlan(toFile(enRows()), 'en', { bases: p.adds }))
    expect(planTradeBases({ enItems: enOut, baseOld, baseNew, tradeItems }).adds).toEqual([])
  })
})

describe('方向校正(BETTER_OVERRIDES)', () => {
  it('指定的詞綴:新增時用指定方向,既有資料列也會被改;沒指定的不動;重跑不再變', () => {
    expect(betterOf('#% reduced Mana Cost of Attacks')).toBe(1)
    expect(betterOf('+# Physical Damage taken from Hits per Level')).toBe(-1)
    const rows = [stat('+# Physical Damage taken from Hits per Level', [{ string: 'x' }]), stat('#% reduced Something', [{ string: 'y' }])]
    const once = applyStatPlan(toFile(rows), 'en', { better: BETTER_OVERRIDES })
    expect(parseRows(once).map((r: any) => r.better)).toEqual([-1, 1])
    expect(applyStatPlan(once, 'en', { better: BETTER_OVERRIDES })).toBe(once)
  })
})

describe('planGrantsSkill / applyStatPlan', () => {
  const REF = 'Grants Level # Thirst for Blood Skill'
  const en = () => [stat(REF, [{ string: REF }], {}), stat('Grants Level # Determination Skill', [{ string: 'Grants Level # Determination Skill' }]),
    stat('Grants Level # No Such Skill', [{ string: 'x' }]), stat('Grants Level # A Skill\nSecond line', [{ string: 'y' }])]
  const zh = () => [stat(REF, [{ string: '獲得等級 # 的嗜血技能' }], {}), stat('Grants Level # Determination Skill', [{ string: '獲得等級 # 的堅定技能' }]),
    stat('Grants Level # No Such Skill', [{ string: 'x' }])]
  const skills = [{ en: 'Thirst for Blood', zh: '嗜血' }, { en: 'Determination', zh: '堅定' }, { en: 'Determination', zh: '瓦爾．堅定' }, { en: 'A', zh: '甲' }]
  const template = { en: 'Grants Level {1} {0}', zh: '賦予等級 {1} 的 {0}' }

  it('句型 + 技能名的新句加進去、舊句標 superseded;瓦爾同名取原版;找不到名字拒收;多行不處理;重跑為空', () => {
    const p = planGrantsSkill({ enStats: en(), zhStats: zh(), skills, template })
    expect(p.rejects.map((r: any) => r.ref)).toEqual(['Grants Level # No Such Skill'])
    const zhOut = parseRows(applyStatPlan(toFile(zh()), 'cmn-Hant', { adds: p.adds }))
    expect(zhOut[0].matchers).toEqual([{ string: '獲得等級 # 的嗜血技能', superseded: true }, { string: '賦予等級 # 的 嗜血' }])
    expect(zhOut[1].matchers[1]).toEqual({ string: '賦予等級 # 的 堅定' })
    const enOut = parseRows(applyStatPlan(toFile(en()), 'en', { adds: p.adds }))
    expect(enOut[0].matchers).toEqual([{ string: REF, superseded: true }, { string: 'Grants Level # Thirst for Blood' }])
    expect(enOut[3].matchers).toEqual([{ string: 'y' }])
    expect(planGrantsSkill({ enStats: enOut, zhStats: zhOut, skills, template }).adds).toEqual([])
    expect(planGrantsSkill({ enStats: en(), zhStats: zh(), skills, template: undefined }).adds).toEqual([])
  })
})

describe('planFillIds / applyStatPlan', () => {
  it('沒有 id 的詞綴補同文字的 id;已有 id 的只加 effect_ 新 id(舊 id 留著);用掉的 id、被取代的舊句不算;重跑為空', () => {
    const rows = [
      stat('Grants Level # Foo Skill', [{ string: 'Grants Level # Foo Skill', superseded: true }, { string: 'Grants Level # Foo' }], {}),
      stat('Has Ids', [{ string: 'Grants Level # Bar' }]),
      stat('Taken', [{ string: 'Used Text' }], {}),
      stat('Owner', [{ string: 'z' }], { explicit: ['explicit.stat_9'] })
    ]
    const tradeStats = [
      { id: 'explicit.effect_1', text: 'Grants Level # Foo' }, { id: 'implicit.effect_1', text: 'Grants Level # Foo' },
      { id: 'explicit.stat_7', text: 'Grants Level # Foo Skill' }, { id: 'explicit.effect_2', text: 'Grants Level # Bar' },
      { id: 'explicit.stat_9', text: 'Used Text' }, { id: 'pseudo.x', text: 'Grants Level # Foo' }
    ]
    const fill = planFillIds({ enStats: rows, tradeStats })
    // 2026-11-15 苦夢:3.30 物品的輔助寶石詞綴只索引在 effect_ 新 id,舊 id 搜尋 0 筆 → 兩個都送
    expect(fill).toEqual({
      'Grants Level # Foo Skill': { explicit: ['explicit.stat_7', 'explicit.effect_1'], implicit: ['implicit.effect_1'] },
      'Has Ids': { explicit: ['explicit.effect_2'] }
    })
    const out = parseRows(applyStatPlan(toFile(rows), 'en', { fill }))
    expect(out[0].trade.ids).toEqual(fill['Grants Level # Foo Skill'])
    expect(out[1].trade.ids).toEqual({ explicit: ['explicit.stat_1', 'explicit.effect_2'] })
    expect(planFillIds({ enStats: out, tradeStats })).toEqual({})
  })
})

describe('planEffectStats(規則 15)', () => {
  const strings = {
    ModGrantsEffect: { en: 'Grants {0}', zh: '賦予 {0}' },
    ModGrantsEffectWithLevel: { en: 'Grants Level {1} {0}', zh: '賦予等級 {1} 的 {0}' },
    ModGrantsSupportEffectWithLevel: { en: 'Socketed Gems are Supported by Level {1} {0}', zh: '插槽中的寶石被等級 {1} 的 {0} 輔助' }
  }
  const skills = [{ en: 'Foo', zh: '甲' }, { en: 'Summon Bar', zh: '召喚乙' }, { en: 'Twin', zh: '丙' }, { en: 'Twin', zh: '丁' }]
  const supports = [{ en: 'Awakened Baz Support', zh: '覺醒．戊輔助' }, { en: 'Old Qux Support', zh: '己輔助' }]
  const tradeStats = [
    { id: 'explicit.effect_1', text: 'Grants Level # Foo' }, { id: 'implicit.effect_1', text: 'Grants Level # Foo' },
    { id: 'explicit.effect_2', text: 'Grants Summon Bar' },
    { id: 'explicit.effect_3', text: 'Socketed Gems are Supported by Level # Awakened Baz Support' },
    { id: 'explicit.effect_4', text: 'Grants Level # Twin' },
    { id: 'explicit.effect_5', text: 'Grants Level # Used' },
    { id: 'explicit.effect_6', text: 'Socketed Gems are Supported by Level # Old Qux Support' },
    { id: 'explicit.stat_9', text: 'Grants Level # Other' }
  ]

  it('資料沒有的 effect_ 詞綴由句型 + 技能 / 寶石名新增;已有舊句的詞綴只加新寫法;名稱不唯一拒收', () => {
    const enStats = [
      stat('Grants Summon Bar Skill', [{ string: 'Grants Summon Bar Skill' }]),
      stat('Used', [{ string: 'Grants Level # Used' }], { explicit: ['explicit.effect_5'] }),
      stat('Socketed Gems are Supported by Level # Old Qux', [{ string: 'Socketed Gems are Supported by Level # Old Qux' }], {})
    ]
    const zhStats = [stat('Grants Summon Bar Skill', [{ string: '獲得召喚乙技能' }]), stat('Used', [{ string: 'x' }]), stat('Socketed Gems are Supported by Level # Old Qux', [{ string: '插槽中寶石被等級 # 的己輔助' }], {})]
    const plan = planEffectStats({ enStats, zhStats, tradeStats, skills, supports, strings })
    expect(plan.newStats.map((s: any) => [s.ref, s.ids, s.en[0].string, s.zh[0].string])).toEqual([
      ['Grants Level # Foo', { explicit: ['explicit.effect_1'], implicit: ['implicit.effect_1'] }, 'Grants Level # Foo', '賦予等級 # 的 甲'],
      ['Socketed Gems are Supported by Level # Awakened Baz Support', { explicit: ['explicit.effect_3'] }, 'Socketed Gems are Supported by Level # Awakened Baz Support', '插槽中的寶石被等級 # 的 覺醒．戊輔助 輔助']
    ])
    expect(plan.adds).toEqual([
      { lang: 'en', ref: 'Grants Summon Bar Skill', matcher: { string: 'Grants Summon Bar' }, supersedes: 'Grants Summon Bar Skill' },
      { lang: 'cmn-Hant', ref: 'Grants Summon Bar Skill', matcher: { string: '賦予 召喚乙' }, supersedes: '獲得召喚乙技能' },
      // 舊列的 ref 沒有「 Support」(審查 2026-11-15:不認得會多出重複列)
      { lang: 'en', ref: 'Socketed Gems are Supported by Level # Old Qux', matcher: { string: 'Socketed Gems are Supported by Level # Old Qux Support' }, supersedes: 'Socketed Gems are Supported by Level # Old Qux' },
      { lang: 'cmn-Hant', ref: 'Socketed Gems are Supported by Level # Old Qux', matcher: { string: '插槽中的寶石被等級 # 的 己輔助 輔助' }, supersedes: '插槽中寶石被等級 # 的己輔助' }
    ])
    expect(plan.rejects.map((r: any) => r.id)).toEqual(['explicit.effect_4'])
    // 同一輪規則 14 會掛走的 id 不再另外新增一列
    expect(planEffectStats({ enStats, zhStats, tradeStats, skills, supports, strings, taken: ['explicit.effect_1', 'implicit.effect_1'] }).newStats.map((s: any) => s.ref)).toEqual(['Socketed Gems are Supported by Level # Awakened Baz Support'])
  })
})

describe('planTypeIds(規則 16)', () => {
  const tradeStats = [
    { id: 'explicit.stat_1', text: '#% increased Foo' }, { id: 'implicit.stat_1', text: '#% increased Foo' },
    { id: 'fractured.stat_2', text: 'Bar #' },
    { id: 'crafted.stat_3', text: 'Twin #' },
    { id: 'explicit.stat_4|7', text: 'Option Seven' },
    { id: 'enchant.stat_1', text: '#% increased Foo' },
    { id: 'implicit.stat_5', text: 'In Group #' },
    { id: 'implicit.stat_6', text: 'Nowhere #' }, { id: 'explicit.stat_8', text: '#% increased Foo' }, { id: 'fractured.stat_8', text: '#% increased Foo' }
  ]
  const rows = [
    stat('#% increased Foo', [{ string: '#% increased Foo' }]),
    stat('Bar Old', [{ string: 'Bar Old #', superseded: true }, { string: 'Bar #' }], { explicit: ['explicit.stat_2'] }),
    stat('Twin A', [{ string: 'Twin #' }], { explicit: ['explicit.stat_30'] }),
    stat('Twin B', [{ string: 'Twin #' }], { explicit: ['explicit.stat_31'] }),
    stat('Option Seven', [{ string: 'Option Seven' }], { implicit: ['implicit.stat_4|7'] }),
    { resolve: { strat: 'trivial-merge' }, stats: [stat('In Group #', [{ string: 'In Group #' }], { explicit: ['explicit.stat_5'] })] }
  ]

  it('交易站有、資料沒掛上的 id 加到文字相同且唯一的那條詞綴;多條同文字、選項 id、合併群組、雜湊與既有 id 不同(任何類型)、其他類型不動', () => {
    const plan = planTypeIds({ enStats: rows, tradeStats })
    expect(plan.extra).toEqual({ '#% increased Foo': { implicit: ['implicit.stat_1'] }, 'Bar Old': { fractured: ['fractured.stat_2'] } })
    expect(plan.rejects.map((r: any) => [r.id, r.reason])).toEqual([
      ['crafted.stat_3', '同文字的詞綴不只一條'],
      ['explicit.stat_4|7', '選項型 id'],
      ['implicit.stat_5', '在合併群組裡'],
      ['explicit.stat_8', '與既有 id 不是同一個 stat'],
      ['fractured.stat_8', '與既有 id 不是同一個 stat']
    ])
    const out = parseRows(applyStatPlan(toFile(rows), 'en', { extra: plan.extra }))
    expect(out[0].trade.ids).toEqual({ explicit: ['explicit.stat_1'], implicit: ['implicit.stat_1'] })
    expect(out[1].trade.ids).toEqual({ explicit: ['explicit.stat_2'], fractured: ['fractured.stat_2'] })
    expect(planTypeIds({ enStats: out, tradeStats }).extra).toEqual({})
  })

  it('GGPK 有臟器專用 stat(鍵含 viscera)的同一句:雜湊不同的固定詞綴 id 也掛上,同句兩個都掛;其他類型照舊拒收(issue #38)', () => {
    // 鍵只是含這幾個字母(evisceration)的不算臟器專用 stat
    const other = [{ key: 'local_display_grants_skill_evisceration|#|stat_descriptions.txt|0', en: '{0}% increased Foo', zh: '' }]
    expect(planTypeIds({ enStats: [stat('#% increased Foo', [{ string: '#% increased Foo' }], { explicit: ['explicit.stat_8'] })], tradeStats, ggpkNew: other }).extra['#% increased Foo']?.implicit).toBeUndefined()
    const ggpkNew = [{ key: 'from_queen_viscera_foo_+%_final|1|#|stat_descriptions.txt|0', en: '{0}% increased Foo', zh: '' }]
    const plan = planTypeIds({ enStats: [stat('#% increased Foo', [{ string: '#% increased Foo' }])], tradeStats: [...tradeStats, { id: 'implicit.stat_9', text: '#% increased Foo' }], ggpkNew })
    expect(plan.extra).toEqual({ '#% increased Foo': { implicit: ['implicit.stat_1', 'implicit.stat_9'] } })
    expect(plan.rejects.map((r: any) => r.id)).toEqual(['explicit.stat_8', 'fractured.stat_8'])
  })

  it('trivial-merge 群組裡兩條完全相同(同句兩個 stat)→ 各自同雜湊的固定詞綴 id 掛上,兩條都帶;有一條正負相反的群組照舊拒收(issue #67)', () => {
    const blind = (ids: Record<string, string[]>, extra: any = {}) => ({ ...stat('Blind #', [{ string: 'Blind #' }], ids), ...extra })
    const ts = [{ id: 'implicit.stat_41', text: 'Blind #' }, { id: 'implicit.stat_42', text: 'Blind #' }]
    const twin = [{ resolve: { strat: 'trivial-merge' }, stats: [blind({ explicit: ['explicit.stat_41'] }), blind({ explicit: ['explicit.stat_42'] })] }]
    const plan = planTypeIds({ enStats: twin, tradeStats: ts })
    expect(plan.extra).toEqual({ 'Blind #': { implicit: ['implicit.stat_41', 'implicit.stat_42'] } })
    const out = parseRows(applyStatPlan(toFile(twin), 'en', { extra: plan.extra }))
    expect(out[0].stats.map((s: any) => s.trade.ids.implicit)).toEqual([['implicit.stat_41', 'implicit.stat_42'], ['implicit.stat_41', 'implicit.stat_42']])
    const inverted = [{ resolve: { strat: 'trivial-merge' }, stats: [blind({ explicit: ['explicit.stat_41'] }, { trade: { ids: { explicit: ['explicit.stat_41'] }, inverted: true } }), blind({ explicit: ['explicit.stat_42'] })] }]
    expect(planTypeIds({ enStats: inverted, tradeStats: ts }).rejects.map((r: any) => r.reason)).toEqual(['在合併群組裡', '在合併群組裡'])
    // 同 ref、matchers 不同的群組照舊拒收
    const diff = [{ resolve: { strat: 'trivial-merge' }, stats: [blind({ explicit: ['explicit.stat_41'] }), { ...stat('Blind #', [{ string: 'Blind other #' }], { explicit: ['explicit.stat_42'] }) }] }]
    expect(planTypeIds({ enStats: diff, tradeStats: ts }).extra).toEqual({})
    // 英文相同、繁中兩條寫法不同(繁中解析只選一條)→ 拒收
    const zh = (s: string, ids: Record<string, string[]>) => stat('Blind #', [{ string: s }], ids)
    const zhDiff = [{ resolve: { strat: 'trivial-merge' }, stats: [zh('致盲 #', { explicit: ['explicit.stat_41'] }), zh('致盲效果 #', { explicit: ['explicit.stat_42'] })] }]
    const zhSame = [{ resolve: { strat: 'trivial-merge' }, stats: [zh('致盲 #', { explicit: ['explicit.stat_41'] }), zh('致盲 #', { explicit: ['explicit.stat_42'] })] }]
    expect(planTypeIds({ enStats: twin, zhStats: zhDiff, tradeStats: ts }).extra).toEqual({})
    expect(planTypeIds({ enStats: twin, zhStats: zhSame, tradeStats: ts }).extra).toEqual(plan.extra)
  })

  // twins = 與既有 id 文字相同、雜湊不同,但實測交易站有物品的 id
  const reason = (plan: any, id: string) => plan.rejects.find((r: any) => r.id === id)?.reason
  const twinsPlan = () => planTypeIds({ enStats: rows, tradeStats, twins: new Set(['explicit.stat_8']) })

  it('B1 列在 twins 的同文 id 掛在既有 id 後面', () => {
    const plan = twinsPlan()
    expect(plan.extra['#% increased Foo'].explicit).toEqual(['explicit.stat_8'])
    const out = parseRows(applyStatPlan(toFile(rows), 'en', { extra: plan.extra }))
    expect(out[0].trade.ids.explicit).toEqual(['explicit.stat_1', 'explicit.stat_8'])
    expect(plan.rejects.map((r: any) => r.id)).not.toContain('explicit.stat_8')
  })

  it('B2 沒列在 twins 的同文 id 照舊拒收', () => {
    expect(reason(twinsPlan(), 'fractured.stat_8')).toBe('與既有 id 不是同一個 stat')
  })

  it('B3 列在 twins 的 enchant id 也掛上', () => {
    const plan = planTypeIds({ enStats: rows, tradeStats, twins: new Set(['enchant.stat_1']) })
    expect(plan.extra['#% increased Foo'].enchant).toEqual(['enchant.stat_1'])
  })

  it('B4 選項型、合併群組、同文多條即使列在 twins 也拒收', () => {
    const ids = ['crafted.stat_3', 'explicit.stat_4|7', 'implicit.stat_5']
    const plan = planTypeIds({ enStats: rows, tradeStats, twins: new Set(ids) })
    expect(ids.map(id => reason(plan, id))).toEqual(['同文字的詞綴不只一條', '選項型 id', '在合併群組裡'])
    expect(JSON.stringify(plan.extra)).not.toMatch(/crafted\.stat_3|explicit\.stat_4|implicit\.stat_5/)
  })

  it('B5 套用後再跑一次沒有新增', () => {
    const twins = new Set(['explicit.stat_8'])
    const out = parseRows(applyStatPlan(toFile(rows), 'en', { extra: twinsPlan().extra }))
    // 審查修正(2026-11-20):twins 的雜湊不能把同雜湊的其他類型 id 帶進來 → 整個 extra 要是空的
    const again = planTypeIds({ enStats: out, tradeStats, twins })
    expect(again.extra).toEqual({})
    expect(again.rejects.map((r: any) => r.id)).toContain('fractured.stat_8')
  })

  it('B6 twins 只對得到被取代的舊寫法也掛上;完全對不到要列入拒收', () => {
    const old = [stat('Old Form (Tag)', [{ string: 'Old Form #', superseded: true }, { string: 'New Form #' }])]
    const trade = [{ id: 'explicit.stat_50', text: 'Old Form #' }, { id: 'explicit.stat_51', text: 'Nowhere #' }]
    const plan = planTypeIds({ enStats: old, tradeStats: trade, twins: new Set(['explicit.stat_50', 'explicit.stat_51']) })
    expect(plan.extra).toEqual({ 'Old Form (Tag)': { explicit: ['explicit.stat_50'] } })
    expect(plan.rejects.map((r: any) => [r.id, r.reason])).toEqual([['explicit.stat_51', 'twins 找不到同文字的詞綴']])
    expect(planTypeIds({ enStats: old, tradeStats: trade, twins: new Set() }).extra).toEqual({})
  })
})

describe('planCitadel(規則 19)', () => {
  it('兩行壁壘句補單行 + 進階寫法、舊句標 superseded,重跑為空', () => {
    const ref = "Map contains Baran's Citadel\nItem Quantity increases amount of Rewards Baran drops by 20% of its value"
    const enStats = [{ ref, better: 1, matchers: [{ string: ref }], trade: { ids: { implicit: ['implicit.x|1'] } } }]
    const zhStats = [{ ref, better: 1, matchers: [{ string: '地圖含有巴倫的壁壘\n物品數量以 20% 它的值增加巴倫掉落獎勵的總量' }], trade: { ids: { implicit: ['implicit.x|1'] } } }]
    const ggpkNew = [{ key: 'map_contains_citadel|#|stat_descriptions.txt|0', en: 'Map contains {0}', zh: '地圖含有{0}' }]
    const plan = planCitadel({ enStats, zhStats, ggpkNew })
    const en = parseRows(applyStatPlan(toFile(enStats), 'en', plan))
    const zh = parseRows(applyStatPlan(toFile(zhStats), 'cmn-Hant', plan))
    expect(en[0].matchers).toEqual([{ string: ref, superseded: true }, { string: "Map contains Baran's Citadel", advanced: "Map contains Baran's Citadel(...)" }])
    expect(zh[0].matchers.at(-1)).toEqual({ string: '地圖含有巴倫的壁壘', advanced: '地圖含有巴倫的壁壘(...)' })
    expect(zh[0].matchers[0].superseded).toBe(true)
    expect(planCitadel({ enStats: en, zhStats: zh, ggpkNew }).adds).toEqual([])
  })

  // 2026-11-18 使用者回報英文實機:「Map contains Al-Hezmin's Citadel(...)」名稱後沒有空白;失敗代表舊的推定寫法沒補正
  it('英文進階寫法多空白(舊推定)→ 補無空白寫法、舊的標 superseded,重跑為空', () => {
    const ref = "Map contains Baran's Citadel\nItem Quantity increases amount of Rewards Baran drops by 20% of its value"
    const enStats = [{ ref, better: 0, matchers: [{ string: ref, superseded: true }, { string: "Map contains Baran's Citadel", advanced: "Map contains Baran's Citadel (...)" }], trade: { ids: { implicit: ['implicit.x|1'] } } }]
    const ggpkNew = [{ key: 'map_contains_citadel|#|stat_descriptions.txt|0', en: 'Map contains {0}', zh: '地圖含有{0}' }]
    const plan = planCitadel({ enStats, zhStats: [], ggpkNew })
    const en = parseRows(applyStatPlan(toFile(enStats), 'en', plan))
    expect(en[0].matchers.at(-1)).toEqual({ string: "Map contains Baran's Citadel", advanced: "Map contains Baran's Citadel(...)" })
    expect(en[0].matchers[1].superseded).toBe(true)
    expect(planCitadel({ enStats: en, zhStats: [], ggpkNew }).adds).toEqual([])
  })
})

describe('planExtraZh(規則 11)', () => {
  const x = EXTRA_ZH_MATCHERS.find(e => e.negate)!
  const ggpkNew = [{ key: 'k', en: x.ref.replace('increased', 'reduced'), zh: x.zh }]
  it('negate 的現行寫法:帶 negate、只標指名的舊句,重跑為空', () => {
    const zhStats = [{ ref: x.ref, better: 1, matchers: [{ string: '別句' }, { string: x.old, negate: true }, { string: '另一句減少', negate: true }], trade: { ids: { explicit: ['explicit.x'] } } }]
    const plan = planExtraZh({ zhStats, ggpkNew })
    expect(plan.adds).toEqual([{ lang: 'cmn-Hant', ref: x.ref, matcher: { string: x.zh, negate: true }, supersedes: x.old, revive: true }])
    const out = parseRows(applyStatPlan(toFile(zhStats), 'cmn-Hant', plan))
    expect(out[0].matchers).toEqual([{ string: '別句' }, { string: x.old, negate: true, superseded: true }, { string: '另一句減少', negate: true }, { string: x.zh, negate: true }])
    expect(planExtraZh({ zhStats: out, ggpkNew }).adds).toEqual([])
  })
  it('之前標反的(新句被標 superseded)換回來:新句現行、舊句標記,重跑為空', () => {
    const b = EXTRA_ZH_MATCHERS.find(e => e.ref === '#% chance to Blind Enemies on hit')!
    const zhStats = [{ ref: b.ref, better: 1, matchers: [{ string: b.old }, { string: b.zh, superseded: true }], trade: { ids: {} } }]
    const g = [{ key: 'k', en: b.ref, zh: b.zh }]
    const out = parseRows(applyStatPlan(toFile(zhStats), 'cmn-Hant', planExtraZh({ zhStats, ggpkNew: g })))
    expect(out[0].matchers).toEqual([{ string: b.old, superseded: true }, { string: b.zh }])
    expect(planExtraZh({ zhStats: out, ggpkNew: g }).adds).toEqual([])
  })
  it('GGPK 新版沒有這句就不加', () => {
    const zhStats = [{ ref: x.ref, better: 1, matchers: [{ string: x.old, negate: true }], trade: { ids: {} } }]
    expect(planExtraZh({ zhStats, ggpkNew: [] }).adds).toEqual([])
  })
})

describe('planRoomNames(規則 17)', () => {
  it('改名的房間繁中還沒翻譯(zh 為 null)時不動繁中、英文照補', () => {
    const room = (ref: string, name: string) => ({ ref, better: 0, matchers: [{ string: name }], trade: { ids: { pseudo: ['pseudo.x'] }, option: true } })
    const plan = planRoomNames({ zhStats: [room('Has Room: Vault (Tier 1)', '金庫 (階級 1)')], enStats: [room('Has Room: Vault (Tier 1)', 'Vault (Tier 1)')], rooms: [], renames: [{ from: 'Vault', en: 'Treasury', zh: null }] })
    expect(plan.adds.map(a => [a.lang, a.matcher.string])).toEqual([['en', 'Treasury (Tier 1)']])
  })

  it('壞掉的裂痕房間列(交易站叫法、matcher 帶前綴、沒有 option)補上遊戲內寫法並標成選項型,重跑為空', () => {
    const ref = 'Has Room: Splinter Research Lab (Tier 1)'
    const row = (s: string) => [{ ref, better: 1, matchers: [{ string: s }], trade: { ids: { pseudo: ['pseudo.x'] } } }]
    const enStats = row('Has Room: Splinter Research Lab (Tier 1) ')
    const zhStats = row('有房間：裂界研究室（階級 1） ')
    const rooms = [{ en: 'Anomaly Research Lab', zh: '異常研究所' }]
    const plan = planRoomNames({ zhStats, enStats, rooms })
    expect(plan.adds.map(a => [a.lang, a.matcher.string])).toEqual([['cmn-Hant', '異常研究所 (階級 1)'], ['en', 'Anomaly Research Lab (Tier 1)']])
    expect(plan.option).toEqual([ref])
    const en = parseRows(applyStatPlan(toFile(enStats), 'en', plan))
    const zh = parseRows(applyStatPlan(toFile(zhStats), 'cmn-Hant', plan))
    expect(en[0].matchers).toEqual([{ string: 'Has Room: Splinter Research Lab (Tier 1) ', superseded: true }, { string: 'Anomaly Research Lab (Tier 1)' }])
    expect(zh[0].matchers.at(-1)).toEqual({ string: '異常研究所 (階級 1)' })
    expect(zh[0].trade.option).toBe(true)
    expect(planRoomNames({ zhStats: zh, enStats: en, rooms })).toEqual({ adds: [], option: [] })
  })

  it('改過名的房間以英文現行名對照:再改名、只改繁中名都補得到', () => {
    const row = (ms: any[]) => [{ ref: 'Has Room: Throne of Atziri (Tier 3)', better: 0, matchers: ms, trade: { ids: { pseudo: ['pseudo.x'] }, option: true } }]
    const enStats = row([{ string: 'Throne of Atziri (Tier 3)', superseded: true }, { string: 'Cradle of Creation (Tier 3)' }])
    const zhStats = row([{ string: '阿茲里宴殿 (階級 3)', superseded: true }, { string: '創造之搖籃 (階級 3)' }])
    expect(planRoomNames({ zhStats, enStats, rooms: [], renames: [{ from: 'Cradle of Creation', en: 'Nest', zh: '巢' }] }).adds.map(a => a.matcher.string)).toEqual(['巢 (階級 3)', 'Nest (Tier 3)'])
    expect(planRoomNames({ zhStats, enStats, rooms: [{ en: 'Cradle of Creation', zh: '創世搖籃' }] }).adds).toEqual([{ lang: 'cmn-Hant', ref: 'Has Room: Throne of Atziri (Tier 3)', matcher: { string: '創世搖籃 (階級 3)' }, supersedes: '創造之搖籃 (階級 3)' }])
  })

  it('史記房間的繁中名與 GGPK 不同就加上 GGPK 的寫法、舊名標 superseded(GitHub issue #14 保險箱之殿);名稱不唯一或相同不動', () => {
    const room = (ref: string, zh: string) => ({ ref, better: 0, matchers: [{ string: zh }], trade: { ids: { pseudo: ['pseudo.x'] }, option: true } })
    const zhStats = [room('Has Room: Strongbox Chamber (Tier 1)', '寶箱之殿 (階級 1)'), room('Has Room: Vault (Tier 1)', '金庫 (階級 1)'), room('Has Room: Twin (Tier 2)', '舊 (階級 2)')]
    const rooms = [{ en: 'Strongbox Chamber', zh: '保險箱之殿' }, { en: 'Vault', zh: '金庫' }, { en: 'Twin', zh: '甲' }, { en: 'Twin', zh: '乙' }]
    const plan = planRoomNames({ zhStats, rooms })
    expect(plan.adds).toEqual([{ lang: 'cmn-Hant', ref: 'Has Room: Strongbox Chamber (Tier 1)', matcher: { string: '保險箱之殿 (階級 1)' }, supersedes: '寶箱之殿 (階級 1)' }])
    const out = parseRows(applyStatPlan(toFile(zhStats), 'cmn-Hant', { adds: plan.adds }))
    expect(out[0].matchers).toEqual([{ string: '寶箱之殿 (階級 1)', superseded: true }, { string: '保險箱之殿 (階級 1)' }])
    expect(planRoomNames({ zhStats: out, rooms }).adds).toEqual([])
  })

  it('3.30 房間改名:依改名表同時補繁中與英文新名、舊名標 superseded、改名目標不唯一或沒改名不動、重跑為空', () => {
    const room = (ref: string, name: string) => ({ ref, better: 0, matchers: [{ string: name }], trade: { ids: { pseudo: ['pseudo.x'] }, option: true } })
    const zhStats = [room('Has Room: Throne of Atziri (Tier 3)', '阿茲里宴殿 (階級 3)'), room('Has Room: Vault (Tier 1)', '金庫 (階級 1)'), room('Has Room: Twin (Tier 2)', '舊 (階級 2)')]
    const enStats = [room('Has Room: Throne of Atziri (Tier 3)', 'Throne of Atziri (Tier 3)'), room('Has Room: Vault (Tier 1)', 'Vault (Tier 1)'), room('Has Room: Twin (Tier 2)', 'Twin (Tier 2)')]
    const renames = [{ from: 'Throne of Atziri', en: 'Cradle of Creation', zh: '創造之搖籃' }, { from: 'Twin', en: 'A', zh: '甲' }, { from: 'Twin', en: 'B', zh: '乙' }]
    const plan = planRoomNames({ zhStats, enStats, rooms: [], renames })
    expect(plan.adds).toEqual([
      { lang: 'cmn-Hant', ref: 'Has Room: Throne of Atziri (Tier 3)', matcher: { string: '創造之搖籃 (階級 3)' }, supersedes: '阿茲里宴殿 (階級 3)' },
      { lang: 'en', ref: 'Has Room: Throne of Atziri (Tier 3)', matcher: { string: 'Cradle of Creation (Tier 3)' }, supersedes: 'Throne of Atziri (Tier 3)' }
    ])
    const zhOut = parseRows(applyStatPlan(toFile(zhStats), 'cmn-Hant', { adds: plan.adds }))
    const enOut = parseRows(applyStatPlan(toFile(enStats), 'en', { adds: plan.adds }))
    expect(zhOut[0].matchers).toEqual([{ string: '阿茲里宴殿 (階級 3)', superseded: true }, { string: '創造之搖籃 (階級 3)' }])
    expect(enOut[0].matchers).toEqual([{ string: 'Throne of Atziri (Tier 3)', superseded: true }, { string: 'Cradle of Creation (Tier 3)' }])
    expect(planRoomNames({ zhStats: zhOut, enStats: enOut, rooms: [], renames }).adds).toEqual([])
  })
})

describe('planNewStats', () => {
  const row = (key: string, en: string, zh: string) => ({ key, en, zh })
  const ggpkOld = [row('old_imp', 'Gain {0} Foo', '獲得 {0} 甲'), row('old_exp', '{0}% more Bar', '{0}% 更多乙'), row('old_mix', 'Baz {0}', '丙 {0}')]
  const ggpkNew = [...ggpkOld, row('new_exp', 'Brand new {0}', '全新 {0}')]
  const tradeStats = [
    { id: 'implicit.stat_1', text: 'Gain # Foo' },
    { id: 'explicit.stat_2', text: '#% more Bar' },
    { id: 'implicit.stat_3', text: 'Baz #' }, { id: 'explicit.stat_3', text: 'Baz #' },
    { id: 'explicit.stat_4', text: 'Brand new #' }
  ]

  it('這季新增的 stat 照收;舊 stat 只收交易站只列為固定詞綴的', () => {
    const out = planNewStats({ enStats: [], ggpkOld, ggpkNew, tradeStats })
    expect(out.map((s: any) => [s.ref, s.ids])).toEqual([
      ['Gain # Foo', { implicit: ['implicit.stat_1'] }],
      ['Brand new #', { explicit: ['explicit.stat_4'] }]
    ])
    expect(out[0].zh).toEqual([{ string: '獲得 # 甲' }])
  })

  it('別條詞綴只有寫死數字的同形句(沒有 #)不擋新增:解析器先比原數字;同形句帶 # 照擋(使用者 2026-11-24 裁定放寬)', () => {
    const k = 'minion_um_ms|#|stat_descriptions.txt|0'
    const rows = [row(k, 'Minions gain Unholy Might for {0} seconds on Kill', '殺敵時召喚物獲得不潔之力持續 {0} 秒')]
    const trade = [{ id: 'explicit.stat_9', text: 'Minions gain Unholy Might for # seconds on Kill' }]
    const literal = [stat('Minions have #% chance to gain Unholy Might for 4 seconds on Kill', [{ string: 'Minions gain Unholy Might for 4 seconds on Kill' }])]
    expect(planNewStats({ enStats: literal, ggpkOld: rows, ggpkNew: rows, tradeStats: trade }).map((s: any) => s.ref)).toEqual(['Minions gain Unholy Might for # seconds on Kill'])
    const hashed = [stat('Other', [{ string: 'Minions gain Unholy Might for # seconds on Kill' }], { explicit: ['explicit.stat_8'] })]
    expect(planNewStats({ enStats: hashed, ggpkOld: rows, ggpkNew: rows, tradeStats: trade })).toEqual([])
    // 繁中:寫死數字的同形句不擋;新句繁中與既有句逐字相同則擋(同一個繁中字串只能指向一列)
    const zhLiteral = [stat('L', [{ string: '殺敵時召喚物獲得不潔之力持續 4 秒' }])]
    expect(planNewStats({ enStats: [], zhStats: zhLiteral, ggpkOld: rows, ggpkNew: rows, tradeStats: trade })).toHaveLength(1)
    const lit = [row(k, 'Minions gain Unholy Might for 4 seconds on Kill', '殺敵時召喚物獲得不潔之力持續 4 秒')]
    const tradeLit = [{ id: 'explicit.stat_9', text: 'Minions gain Unholy Might for 4 seconds on Kill' }]
    expect(planNewStats({ enStats: [], zhStats: zhLiteral, ggpkOld: lit, ggpkNew: lit, tradeStats: tradeLit })).toEqual([])
  })

  it('舊版就有的地圖 / 輿圖詞綴(stat id 全部 map_ 開頭,或出自地圖 / 輿圖描述檔)交易站有 id 也收(使用者 2026-11-15 要求)', () => {
    const old = [
      row('map_monsters_foo_+%|#|stat_descriptions.txt|0', 'Monsters have {0}% more Foo', '怪物有 {0}% 更多甲'),
      row('breach_bar|#|atlas_stat_descriptions.txt|0', 'Breaches in your Maps have {0} Bar', '你地圖中的裂痕有 {0} 乙'),
      row('local_baz_+%|#|skill_stat_descriptions.txt|0', '{0}% increased Baz', '增加 {0}% 丙'),
      row('map_one map_two|#|map_stat_descriptions.txt|0', 'Area has {0} One', '區域有 {0} 丁'),
      row('map_fixed|#|stat_descriptions.txt|0', 'Area has 2 Qux', '區域有 2 戊'),
      // 同一句話一般描述檔也有 → 不當地圖詞綴收(下面由物品詞綴的例外收)
      row('atlas_minion|#|atlas_stat_descriptions.txt|0', 'Minions have {0}% Dup', '召喚物有 {0}% 己'), row('minion_dup|#|stat_descriptions.txt|0', 'Minions have {0}% Dup', '召喚物有 {0}% 己')
    ]
    const trade = [
      { id: 'explicit.stat_1', text: 'Monsters have #% more Foo' }, { id: 'explicit.stat_2', text: 'Breaches in your Maps have # Bar' },
      { id: 'explicit.stat_3', text: '#% increased Baz' }, { id: 'explicit.stat_4', text: 'Area has # One' }, { id: 'explicit.stat_5', text: 'Area has 2 Qux' }, { id: 'explicit.stat_6', text: 'Minions have #% Dup' }
    ]
    const enStats = [{ ref: 'Area has # Qux', matchers: [{ string: 'Area has # Qux' }], trade: { ids: {} } }]
    const out = planNewStats({ enStats, ggpkOld: old, ggpkNew: old, tradeStats: trade })
    // 技能描述檔等非物品詞綴的舊句不收;英文把數字換成 # 後與既有 matcher 同形的不收
    // 「Minions have #% Dup」不算地圖詞綴(一般描述檔也有這句),但它是主描述檔的物品詞綴、交易站列為隨機詞綴 → 由例外 2 收進來
    expect(out.map((s: any) => s.ref)).toEqual(['Monsters have #% more Foo', 'Breaches in your Maps have # Bar', 'Area has # One', 'Minions have #% Dup'])
  })

  it('舊版就有、主描述檔的物品詞綴(交易站列為隨機 / 固定 / 破裂 / 工藝)也收;只列為附魔等其他類型的不收(GitHub issue #16 殘酷的效果)', () => {
    const old = [
      row('cruelty_effect_+%|1|#|stat_descriptions.txt|0', '{0}% increased Effect of Cruelty', '增加 {0}% 殘酷的效果'),
      row('only_enchant|#|stat_descriptions.txt|0', '{0}% increased Lab Thing', '增加 {0}% 迷宮')
    ]
    const trade = [
      { id: 'explicit.stat_1', text: '#% increased Effect of Cruelty' }, { id: 'fractured.stat_1', text: '#% increased Effect of Cruelty' },
      { id: 'enchant.stat_2', text: '#% increased Lab Thing' }
    ]
    const out = planNewStats({ enStats: [], ggpkOld: old, ggpkNew: old, tradeStats: trade })
    expect(out.map((s: any) => [s.ref, s.ids, s.zh])).toEqual([
      ['#% increased Effect of Cruelty', { explicit: ['explicit.stat_1'], fractured: ['fractured.stat_1'] }, [{ string: '增加 #% 殘酷的效果' }]]
    ])
  })

  it('兩個交易站文字的繁中是同一句(督軍印記:Warlords 與 Warlord 拼法不同、id 不同)→ 併成一列,兩個英文寫法與兩個 id 都留', () => {
    const rows2 = [row('a|#|stat_descriptions.txt|0', "Trigger {0} Warlords's Mark", '觸發 {0} 督軍印記'), row('b|#|stat_descriptions.txt|0', "Trigger {0} Warlord's Mark", '觸發 {0} 督軍印記')]
    const trade = [{ id: 'explicit.stat_1', text: "Trigger # Warlords's Mark" }, { id: 'explicit.stat_2', text: "Trigger # Warlord's Mark" }]
    const out = planNewStats({ enStats: [], ggpkOld: rows2, ggpkNew: rows2, tradeStats: trade })
    expect(out).toHaveLength(1)
    expect(out[0].en.map((m: any) => m.string)).toEqual(["Trigger # Warlords's Mark", "Trigger # Warlord's Mark"])
    expect(out[0].zh).toEqual([{ string: '觸發 # 督軍印記' }])
    expect(out[0].ids).toEqual({ explicit: ['explicit.stat_1', 'explicit.stat_2'] })
  })

  it('繁中新句把數字換成 # 後與既有 matcher 同形的不加(會搶走既有詞綴的比對)', () => {
    const fixed = [row('new_fixed', 'Gain 1 Foo on Hit', '擊中時獲得 1 甲')]
    const zhStats = [{ ref: 'Gain # Foo when Hit', matchers: [{ string: '擊中時獲得 # 甲' }] }]
    const trade = [{ id: 'implicit.stat_9', text: 'Gain 1 Foo on Hit' }]
    expect(planNewStats({ enStats: [], zhStats, ggpkOld: [], ggpkNew: fixed, tradeStats: trade })).toEqual([])
    expect(planNewStats({ enStats: [], ggpkOld: [], ggpkNew: fixed, tradeStats: trade })).toHaveLength(1)
  })
})

describe('planGems / applyItemPlan', () => {
  const enRows = () => [{ name: 'Fireball', refName: 'Fireball', namespace: 'GEM', icon: 'i', gem: { maxLevel: 20 } },
    { name: 'Vaal Arc', refName: 'Vaal Arc', namespace: 'GEM', gem: { vaal: true, maxLevel: 20 } },
    { name: 'Fireball', refName: 'Fireball', namespace: 'ITEM' }]
  const gems = [{ en: 'Fireball of Radiation', zh: '火球．輻射' }, { en: 'Two Names', zh: '甲' }, { en: 'Two Names', zh: '乙' }]
  const tradeItems = [
    { type: 'Fireball', group: 'gem' },
    { type: 'Fireball', text: 'Fireball of Radiation', disc: 'alt_x', group: 'gem' },
    { type: 'Fireball', text: 'Fireball of Radiation', disc: 'alt_x', group: 'gem' },
    { type: 'Vaal Arc', text: 'Vaal Arc (Arc of Oscillating)', disc: 'alt_y', group: 'gem' },
    { type: 'Fireball', text: 'Two Names', disc: 'alt_y', group: 'gem' },
    { type: 'No Base', text: 'No Base of X', disc: 'alt_x', group: 'gem' },
    { type: 'Fireball', text: 'Not A Gem', disc: 'alt_x', group: 'map' }
  ]

  it('交易站新變異寶石加一列(分支、原版、等級上限、圖示照原版);判不準的拒收;重跑為空', () => {
    const p = planGems({ enItems: enRows(), tradeItems, gems })
    expect(p.adds).toEqual([{ refName: 'Fireball of Radiation', zh: '火球．輻射', disc: 'alt_x', normal: 'Fireball', maxLevel: 20, icon: 'i' }])
    expect(p.rejects.map((r: any) => r.id)).toEqual(['Two Names', 'No Base of X'])
    const zhRows = enRows().map(r => (r.icon ? { ...r, icon: 'zh-i' } : r))
    const zhOut = parseRows(applyItemPlan(toFile(zhRows), 'cmn-Hant', { gems: p.adds }))
    expect(zhOut.at(-1)).toEqual({ name: '火球．輻射', refName: 'Fireball of Radiation', namespace: 'GEM', tradeDisc: 'alt_x', icon: 'zh-i', gem: { transfigured: true, normalVariant: 'Fireball', maxLevel: 20 } })
    const enOut = parseRows(applyItemPlan(toFile(enRows()), 'en', { gems: p.adds }))
    expect(planGems({ enItems: enOut, tradeItems, gems }).adds).toEqual([])
  })
})

describe('新的一般寶石、隨機技能寶石進階寫法、verified 補寫法(issue #18–#23)', () => {
  it('新的一般寶石只收列出等級上限的,其餘拒收;寫出的列沒有變異欄位', () => {
    const enItems = [{ name: 'Fireball', refName: 'Fireball', namespace: 'GEM', gem: { maxLevel: 20 } }]
    const tradeItems = [{ type: 'Fireball', group: 'gem' }, { type: 'Arcane Link', group: 'gem' }, { type: 'Arcane Link', group: 'gem' }, { type: 'Unknown Gem', group: 'gem' }, { type: 'Vaal New', group: 'gem' },
      { type: 'Unknown Gem', text: 'Unknown Gem of X', disc: 'alt_x', group: 'gem' }]
    const p = planGems({ enItems, tradeItems, gems: [], skills: [{ en: 'Arcane Link', zh: '連結：秘能' }] })
    expect(p.adds).toEqual([{ refName: 'Arcane Link', zh: '連結：秘能', maxLevel: 20 }])
    // 新寶石的變異版:原版還不在資料裡 → 拒收,不能拿交易站項目當原版
    expect(p.rejects.map((r: any) => r.id)).toEqual(['Unknown Gem', 'Unknown Gem of X'])
    const out = parseRows(applyItemPlan(toFile(enItems), 'cmn-Hant', { gems: p.adds }))
    expect(out.at(-1)).toEqual({ name: '連結：秘能', refName: 'Arcane Link', namespace: 'GEM', gem: { maxLevel: 20 } })
  })

  it('「全部 X 寶石等級 #」多一個「(...)」進階寫法、舊的標 superseded;別的詞綴不動;重跑為空', () => {
    const REF = '+# to Level of all Summon Reaper Gems (Random Skill Gem)'
    const zh = () => [{ ref: REF, matchers: [{ string: '全部 召喚奪魂鐮 寶石等級 #', advanced: '全部 召喚奪魂鐮(火球-魔能長杖) 寶石等級 #' }] },
      { ref: 'other', matchers: [{ string: '別的', advanced: '別的(1-2) 寶石等級 #' }] }]
    const en = () => [{ ref: REF, matchers: [{ string: '# to Level of all Summon Reaper Gems', advanced: '# to Level of all Summon Reaper(Fireball-Mana-Infused Staff) Gems' }] }]
    const p = planRandomSkillGem({ enStats: en(), zhStats: zh() })
    const out = parseRows(applyStatPlan(toFile(zh()), 'cmn-Hant', { adds: p.adds }))
    expect(out[0].matchers).toEqual([{ ...zh()[0].matchers[0], superseded: true }, { string: '全部 召喚奪魂鐮 寶石等級 #', advanced: '全部 召喚奪魂鐮(...) 寶石等級 #' }])
    expect(out[1]).toEqual(zh()[1])
    const enOut = parseRows(applyStatPlan(toFile(en()), 'en', { adds: p.adds }))
    expect(enOut[0].matchers[1].advanced).toBe('# to Level of all Summon Reaper(...) Gems')
    expect(planRandomSkillGem({ enStats: enOut, zhStats: out }).adds).toEqual([])
  })

  it('verified 的補寫法不查 GGPK、帶進階寫法並標舊句;沒標 verified 的仍要 GGPK 佐證', () => {
    const zh = [{ ref: 'Increased Area of Effect', matchers: [{ string: '增加效果範圍', advanced: '增加效果範圍(階層：2)' }] },
      { ref: '+# to Accuracy Rating', matchers: [{ string: '# 命中' }] }]
    const p = planExtraZh({ zhStats: zh, ggpkNew: [] })
    expect(p.adds.map((a: any) => a.ref)).toEqual(['Increased Area of Effect'])
    const out = parseRows(applyStatPlan(toFile(zh), 'cmn-Hant', { adds: p.adds }))
    expect(out[0].matchers).toEqual([{ string: '增加效果範圍', advanced: '增加效果範圍(階層：2)', superseded: true }, { string: '增加範圍效果', advanced: '增加範圍效果(階層：2)' }])
  })
})

describe('planMinionDoubled / applyStatPlan', () => {
  const REF = 'Maximum number of Raised Spectres is Doubled\nCannot have Minions other than Raised Spectres'
  const zh = () => [{ ref: REF, matchers: [{ string: '喚醒幽魂的最大數量加倍\n無法擁有喚醒幽魂以外的召喚物', advanced: '喚醒幽魂（幻化武器-神聖軍備）的最大數量加倍\n無法擁有喚醒幽魂（幻化武器-神聖軍備）以外的召喚物' }] },
    { ref: 'other', matchers: [{ string: '別的詞綴', advanced: '別的詞綴(1-2)' }] }]
  const en = () => [{ ref: REF, matchers: [{ string: REF, advanced: 'old' }] }]
  const ggpkNew = [{ key: 'maximum_number_of_X_minion_type_doubled|#|stat_descriptions.txt|0', en: 'Maximum number of {0} is Doubled\\nCannot have Minions other than {0}', zh: '{0}的最大數量加倍\\n無法擁有{0}以外的召喚物' }]

  it('多一個「(...)」進階寫法、舊的標 superseded、其他詞綴不動;重跑計畫為空', () => {
    const p = planMinionDoubled({ enStats: en(), zhStats: zh(), ggpkNew })
    const out = parseRows(applyStatPlan(toFile(zh()), 'cmn-Hant', { adds: p.adds }))
    expect(out[0].matchers).toEqual([
      { ...zh()[0].matchers[0], superseded: true },
      { string: '喚醒幽魂的最大數量加倍\n無法擁有喚醒幽魂以外的召喚物', advanced: '喚醒幽魂(...)的最大數量加倍\n無法擁有喚醒幽魂(...)以外的召喚物' }
    ])
    expect(out[1]).toEqual(zh()[1])
    const enOut = parseRows(applyStatPlan(toFile(en()), 'en', { adds: p.adds }))
    expect(enOut[0].matchers[1].advanced).toBe('Maximum number of Raised Spectres (...) is Doubled\nCannot have Minions other than Raised Spectres (...)')
    expect(planMinionDoubled({ enStats: enOut, zhStats: out, ggpkNew }).adds).toEqual([])
  })
})

describe('planSupportGemNames / applyStatPlan', () => {
  const REF = 'Socketed Gems are Supported by Level # Spell Echo (Random Support Gem)'
  const en = () => [{ ref: REF, matchers: [{ string: 'Socketed Gems are Supported by Level # Spell Echo' }] },
    { ref: 'Socketed Gems are Supported by Level # No Such (Random Support Gem)', matchers: [{ string: 'x' }] }]
  const zh = () => [{ ref: REF, matchers: [{ string: '插槽中的寶石被等級 # 的 施放迴響 輔助' }] }]
  const ggpkNew = [{ key: 'local_random_support_gem_level local_random_support_gem_index|# #|stat_descriptions.txt|0', en: 'Socketed Gems are Supported by Level {0} {1}', zh: '插槽中的寶石被等級 {0} 的 {1} 輔助' }]
  const baseNew = [{ path: 'Metadata/Items/Gems/SupportGemMulticast', en: 'Spell Echo Support', zh: '施放迴響輔助' }]

  it('寶石全名的新句加進去,舊句標 superseded;重跑計畫為空', () => {
    const p = planSupportGemNames({ enStats: en(), zhStats: zh(), ggpkNew, baseNew })
    expect(p.rejects.map((r: any) => r.ref)).toEqual(['Socketed Gems are Supported by Level # No Such (Random Support Gem)'])
    const enOut = parseRows(applyStatPlan(toFile(en()), 'en', { adds: p.adds }))
    const zhOut = parseRows(applyStatPlan(toFile(zh()), 'cmn-Hant', { adds: p.adds }))
    expect(enOut[0].matchers).toEqual([{ string: 'Socketed Gems are Supported by Level # Spell Echo', superseded: true }, { string: 'Socketed Gems are Supported by Level # Spell Echo Support' }])
    expect(zhOut[0].matchers).toEqual([{ string: '插槽中的寶石被等級 # 的 施放迴響 輔助', superseded: true }, { string: '插槽中的寶石被等級 # 的 施放迴響輔助 輔助' }])
    expect(planSupportGemNames({ enStats: enOut, zhStats: zhOut, ggpkNew, baseNew }).adds).toEqual([])
  })

  it('3.30.0e 繁中句型拿掉「輔助」:新句加進去,舊句型 + 全名那句標 superseded(現行寫法只剩一個);句型沒變不多標', () => {
    const zh330 = () => [{ ref: REF, matchers: [{ string: '插槽中的寶石被等級 # 的 施放迴響 輔助', superseded: true }, { string: '插槽中的寶石被等級 # 的 施放迴響輔助 輔助' }, { string: '別的寫法' }] }]
    const ggpkE = [{ ...ggpkNew[0], zh: '插槽中的寶石被等級 {0} 的 {1}' }]
    const p = planSupportGemNames({ enStats: en(), zhStats: zh330(), ggpkNew: ggpkE, ggpkOld: ggpkNew, baseNew })
    const zhOut = parseRows(applyStatPlan(toFile(zh330()), 'cmn-Hant', { adds: p.adds }))
    expect(zhOut[0].matchers.filter((m: any) => !m.superseded).map((m: any) => m.string)).toEqual(['別的寫法', '插槽中的寶石被等級 # 的 施放迴響輔助'])
    // 還沒跑過全名那輪的資料(只有舊句型 + 短名是現行)直接跑句型改變的那輪:舊短名句也要標掉(審查第 1 輪)
    const zhShortOnly = () => [{ ref: REF, matchers: [{ string: '插槽中的寶石被等級 # 的 施放迴響 輔助' }] }]
    const p2 = planSupportGemNames({ enStats: en(), zhStats: zhShortOnly(), ggpkNew: ggpkE, ggpkOld: ggpkNew, baseNew })
    const out2 = parseRows(applyStatPlan(toFile(zhShortOnly()), 'cmn-Hant', { adds: p2.adds }))
    expect(out2[0].matchers.filter((m: any) => !m.superseded).map((m: any) => m.string)).toEqual(['插槽中的寶石被等級 # 的 施放迴響輔助'])
    // 句型沒變(舊 = 新):照原本只標短名那句
    const same = planSupportGemNames({ enStats: en(), zhStats: zh(), ggpkNew, ggpkOld: ggpkNew, baseNew })
    expect(same.adds).toEqual(planSupportGemNames({ enStats: en(), zhStats: zh(), ggpkNew, baseNew }).adds)
  })

  it('3.30.0e 句型改變:新句型 + 短名多一個帶「(...)」的進階寫法(標 superseded,GitHub issue #92 禁忌軍帽);重跑不再加;撞到別條詞綴不加;句型沒變不加', () => {
    const zh330 = () => [{ ref: REF, matchers: [{ string: '插槽中的寶石被等級 # 的 施放迴響 輔助', superseded: true }, { string: '插槽中的寶石被等級 # 的 施放迴響輔助' }] }]
    const ggpkE = [{ ...ggpkNew[0], zh: '插槽中的寶石被等級 {0} 的 {1}' }]
    const p = planSupportGemNames({ enStats: en(), zhStats: zh330(), ggpkNew: ggpkE, ggpkOld: ggpkNew, baseNew })
    const zhOut = parseRows(applyStatPlan(toFile(zh330()), 'cmn-Hant', { adds: p.adds }))
    expect(zhOut[0].matchers).toContainEqual({ string: '插槽中的寶石被等級 # 的 施放迴響', advanced: '插槽中的寶石被等級 # 的 施放迴響(...)', superseded: true })
    expect(zhOut[0].matchers.filter((m: any) => !m.superseded).map((m: any) => m.string)).toEqual(['插槽中的寶石被等級 # 的 施放迴響輔助'])
    expect(planSupportGemNames({ enStats: en(), zhStats: zhOut, ggpkNew: ggpkE, ggpkOld: ggpkNew, baseNew }).adds.filter((a: any) => a.lang === 'cmn-Hant')).toEqual([])
    // 反例:這句已是別條詞綴的寫法 → 不加
    const clash = () => [...zh330(), { ref: 'Other', matchers: [{ string: '插槽中的寶石被等級 # 的 施放迴響' }] }]
    const p2 = planSupportGemNames({ enStats: en(), zhStats: clash(), ggpkNew: ggpkE, ggpkOld: ggpkNew, baseNew })
    expect(p2.adds.filter((a: any) => a.matcher.advanced)).toEqual([])
    // 反例:句型沒變 → 不加
    const same = planSupportGemNames({ enStats: en(), zhStats: zh330(), ggpkNew, ggpkOld: ggpkNew, baseNew })
    expect(same.adds.filter((a: any) => a.matcher.advanced)).toEqual([])
  })
})

describe('betterOf', () => {
  it('帶數值 → 1(含「減少 / 更少」:標 0 會讓這條在物品上預設勾選、只找數值一模一樣的掛單;審查 2026-11-15);逐條指定的照指定;沒有數值、技能索引 → 0', () => {
    expect(betterOf("#% increased Attack Speed if you've used an Attack Movement Skill Recently")).toBe(1)
    expect(betterOf('# to # Added Cold Damage with Unarmed Attacks')).toBe(1)
    expect(betterOf('Enemies have #% reduced Life Regeneration Rate')).toBe(1)
    expect(betterOf('Anger has #% reduced Reservation')).toBe(1)
    expect(betterOf('#% reduced Spark Duration')).toBe(-1)
    expect(betterOf('#% chance to lose an Endurance Charge on Kill')).toBe(-1)
    expect(betterOf('Can Attack as though using a Claw while main hand is empty')).toBe(0)
    expect(betterOf('Grants Level 20 #, which will be used by Shaper Memory')).toBe(0)
  })
})

describe('planGrownPassives(規則 18)', () => {
  it('交易站「1 added passive skill is X」(腐敗之種洗出的塗油天賦)= 既有「Allocates X」同編號 → 新增一列,繁中取「配置 X」的名字;已有同句的詞綴只掛 id', () => {
    const allocates = (name: string, zh: string, n: number) => ({ ref: `Allocates ${name}`, better: 0, matchers: [{ string: zh }], trade: { ids: { enchant: [`enchant.stat_2954116742|${n}`] } } })
    const enStats = [
      { ...allocates('Foo', 'Allocates Foo', 11) }, { ...allocates('Bar', 'Allocates Bar', 22) }, { ...allocates('Other', 'Allocates Other', 33) },
      stat('1 Added Passive Skill is Bar', [{ string: '1 Added Passive Skill is Bar' }])
    ]
    const zhStats = [allocates('Foo', '配置 甲', 11), allocates('Bar', '配置 乙', 22), allocates('Other', '配置 丙', 33), stat('1 Added Passive Skill is Bar', [{ string: '1 個附加的天賦為乙' }])]
    const tradeStats = [
      { id: 'enchant.stat_3599615742|11', text: '1 added passive skill is Foo' },
      { id: 'enchant.stat_3599615742|22', text: '1 added passive skill is Bar' },
      { id: 'enchant.stat_3599615742|33', text: '1 added passive skill is Renamed' }, // 同編號不同名 → 不猜
      { id: 'enchant.stat_3599615742|44', text: '1 added passive skill is Nobody' }
    ]
    const plan = planGrownPassives({ enStats, zhStats, tradeStats })
    expect(plan.newStats).toEqual([{
      ref: '1 Added Passive Skill is Foo', better: 1, en: [{ string: '1 Added Passive Skill is Foo' }], zh: [{ string: '1 個附加的天賦為甲' }],
      ids: { enchant: ['enchant.stat_3599615742|11'] }
    }])
    expect(plan.extra).toEqual({ '1 Added Passive Skill is Bar': { enchant: ['enchant.stat_3599615742|22'] } })
    expect(plan.rejects.map((r: any) => r.id)).toEqual(['enchant.stat_3599615742|33', 'enchant.stat_3599615742|44'])
    const out = parseRows(applyStatPlan(toFile(enStats), 'en', { newStats: plan.newStats, extra: plan.extra }))
    const again = planGrownPassives({ enStats: out, zhStats, tradeStats })
    expect([again.newStats, again.extra]).toEqual([[], {}])
  })
})

describe('planGrownPassives:繁中同名', () => {
  it('兩個不同天賦的繁中名相同(復仇 = Vengeance / Retaliation)→ 兩條都不給繁中寫法(繁中客戶端顯示未解析,不會配到別的天賦)並列入拒收', () => {
    const allocates = (name: string, zh: string, n: number) => ({ ref: `Allocates ${name}`, better: 0, matchers: [{ string: zh }], trade: { ids: { enchant: [`enchant.stat_2954116742|${n}`] } } })
    const enStats = [allocates('Vengeance', 'Allocates Vengeance', 1), allocates('Retaliation', 'Allocates Retaliation', 2), allocates('Solo', 'Allocates Solo', 3)]
    const zhStats = [allocates('Vengeance', '配置 復仇', 1), allocates('Retaliation', '配置 復仇', 2), allocates('Solo', '配置 獨', 3)]
    const tradeStats = [1, 2, 3].map(n => ({ id: `enchant.stat_3599615742|${n}`, text: `1 added passive skill is ${['Vengeance', 'Retaliation', 'Solo'][n - 1]}` }))
    const plan = planGrownPassives({ enStats, zhStats, tradeStats })
    expect(plan.newStats.map((s: any) => [s.ref, s.zh])).toEqual([
      ['1 Added Passive Skill is Vengeance', []],
      ['1 Added Passive Skill is Retaliation', []],
      ['1 Added Passive Skill is Solo', [{ string: '1 個附加的天賦為獨' }]]
    ])
    expect(plan.rejects.map((r: any) => [r.id, r.reason])).toEqual([
      ['enchant.stat_3599615742|1', '繁中名與另一個天賦相同'], ['enchant.stat_3599615742|2', '繁中名與另一個天賦相同']
    ])
  })
})

describe('planZhForms(規則 20:GGPK 物品描述檔的繁中句子資料沒有)', () => {
  const stat = (ref: string, matchers: any[], ids: any = { explicit: ['explicit.stat_1'] }) => ({ ref, better: 1, matchers, trade: { ids } })
  const enStats = [
    stat('Cannot be Poisoned', [{ string: 'Cannot be Poisoned' }]),
    stat('#% increased Speed', [{ string: '#% increased Speed' }, { string: '#% reduced Speed', negate: true }]),
    stat('Gain a Charge', [{ string: 'Gain a Charge', value: 100 }]),
    stat('Tree only', [{ string: 'Tree only' }], { pseudo: ['pseudo.x'] }),
    stat('Other', [{ string: 'Other' }])
  ]
  const zhStats = [
    stat('Cannot be Poisoned', [{ string: '不會中毒' }]),
    stat('#% increased Speed', [{ string: '增加 #% 速度' }, { string: '減少 #% 速度', negate: true }]),
    stat('Gain a Charge', [{ string: '獲得 1 顆球', value: 100 }]),
    stat('Tree only', [{ string: '樹' }], { pseudo: ['pseudo.x'] }),
    stat('Other', [{ string: '別條的句子' }])
  ]
  const row = (key: string, en: string, zh: string) => ({ key, en, zh })
  const ggpkNew = [
    row('a|#|stat_descriptions.txt|0', 'Cannot be Poisoned', '不能被中毒'),
    row('b|#|-1|stat_descriptions.txt|0', '{0}% reduced Speed', '減少 {0}% 快慢'),
    row('c|100|#|stat_descriptions.txt|0', 'Gain a Charge', '獲得球'),
    row('d|#|stat_descriptions.txt|0', 'Tree only', '樹上'),
    row('e|#|skill_stat_descriptions.txt|0', 'Cannot be Poisoned', '技能說明的句子'),
    row('f|#|stat_descriptions.txt|0', 'Cannot be Poisoned', '別條的句子'),
    row('g|#|stat_descriptions.txt|0', 'Cannot be Poisoned', 'Cannot be Poisoned')
  ]

  it('現行英文寫法在 GGPK 的繁中句子資料沒有 → 加上(旗標照英文 matcher,標 superseded 不當模板)', () => {
    const plan = planZhForms({ enStats, zhStats, ggpkNew })
    expect(plan.adds).toEqual([
      { lang: 'cmn-Hant', ref: 'Cannot be Poisoned', matcher: { string: '不能被中毒', superseded: true } },
      { lang: 'cmn-Hant', ref: '#% increased Speed', matcher: { string: '減少 #% 快慢', negate: true, superseded: true } },
      { lang: 'cmn-Hant', ref: 'Gain a Charge', matcher: { string: '獲得球', value: 100, superseded: true } }
    ])
  })

  it('別條詞綴已經有那一句(解析得到,只是配到那一條)、沒有物品 id、不是物品描述檔、沒翻譯的都不管', () => {
    const plan = planZhForms({ enStats, zhStats, ggpkNew })
    expect(plan.adds.map((x: any) => x.matcher.string)).not.toContain('別條的句子')
    expect(plan.rejects).toEqual([])
  })

  it('套用後舊句仍是現行寫法、新句解析得到;重跑為空', () => {
    const out = parseRows(applyStatPlan(toFile(zhStats), 'cmn-Hant', planZhForms({ enStats, zhStats, ggpkNew })))
    expect(out[0].matchers).toEqual([{ string: '不會中毒' }, { string: '不能被中毒', superseded: true }])
    expect(planZhForms({ enStats, zhStats: out, ggpkNew }).adds).toEqual([])
  })

  it('新句把數字換成 # 後與既有寫法同形 → 不加(會搶走既有詞綴的比對)', () => {
    const g = [row('h|1|stat_descriptions.txt|0', 'Gain a Charge', '增加 5% 速度')]
    const plan = planZhForms({ enStats, zhStats, ggpkNew: g })
    expect(plan.adds).toEqual([])
    expect(plan.rejects.map((r: any) => r.reason)).toEqual(['與既有寫法同形'])
  })

  it('同一輪新加的兩句同形 → 只收第一句', () => {
    const g = [row('i|#|stat_descriptions.txt|0', 'Cannot be Poisoned', '得到 {0} 顆球'), row('j|1|stat_descriptions.txt|0', 'Gain a Charge', '得到 1 顆球')]
    const plan = planZhForms({ enStats, zhStats, ggpkNew: g })
    expect(plan.adds.map((a: any) => a.matcher.string)).toEqual(['得到 # 顆球'])
    expect(plan.rejects.map((r: any) => r.reason)).toEqual(['與既有寫法同形'])
  })

  it('英文寫法被兩條詞綴共用 → 不知道繁中該掛哪一條,不加並列入拒收', () => {
    const en2 = [...enStats, stat('Cannot be Poisoned (Local)', [{ string: 'Cannot be Poisoned' }])]
    const zh2 = [...zhStats, stat('Cannot be Poisoned (Local)', [{ string: '本體不會中毒' }])]
    const plan = planZhForms({ enStats: en2, zhStats: zh2, ggpkNew: [ggpkNew[0]] })
    expect(plan.adds).toEqual([])
    expect(plan.rejects.map((r: any) => [r.reason, r.to])).toEqual([['英文寫法被多條詞綴共用', '不能被中毒']])
  })
})

describe('planCondForms(規則 21:同一條詞綴依數值的其他寫法)', () => {
  const stat = (ref: string, matchers: any[], ids: any = { explicit: ['explicit.stat_1'] }) => ({ ref, better: 1, matchers, trade: { ids } })
  // handlers 照 GGPK:「減少」那類負值句帶 [['negate', 1]](遊戲取負號後顯示)
  const NEG = [['negate', 1]]
  const row = (key: string, en: string, zh: string, handlers: any[] = []) => ({ key, en, zh, handlers })
  const g = (ids: string, cond: string) => `${ids}|${cond}|stat_descriptions.txt|0`

  it('只有「增加」→ 補「減少」並帶 negate;100% 的寫法帶 value;兩語各自比對', () => {
    const enStats = [stat('#% increased Speed', [{ string: '#% increased Speed' }]), stat('#% chance to Impale', [{ string: '#% chance to Impale' }])]
    const zhStats = [stat('#% increased Speed', [{ string: '增加 #% 速度' }]), stat('#% chance to Impale', [{ string: '#% 機率穿刺' }])]
    const ggpkNew = [
      row(g('speed_+%', '1|#'), '{0}% increased Speed', '增加 {0}% 速度'),
      row(g('speed_+%', '#|-1'), '{0}% reduced Speed', '減少 {0}% 速度', NEG),
      row(g('impale_%', '1|99'), '{0}% chance to Impale', '{0}% 機率穿刺'),
      row(g('impale_%', '100|#'), 'Always [Impale::{0}|Impale]', '必定穿刺')
    ]
    const plan = planCondForms({ enStats, zhStats, ggpkNew })
    expect(plan.adds).toEqual([
      { lang: 'en', ref: '#% increased Speed', matcher: { string: '#% reduced Speed', negate: true, superseded: true } },
      { lang: 'en', ref: '#% chance to Impale', matcher: { string: 'Always Impale', value: 100, superseded: true } },
      { lang: 'cmn-Hant', ref: '#% increased Speed', matcher: { string: '減少 #% 速度', negate: true, superseded: true } },
      { lang: 'cmn-Hant', ref: '#% chance to Impale', matcher: { string: '必定穿刺', value: 100, superseded: true } }
    ])
  })

  it('只有符文 id 的詞綴也補(PoE2 符文「加速 / 減慢」);沒有物品詞綴 id 的(聖所)不補', () => {
    const enStats = [stat('Poisons deal Damage #% faster', [{ string: 'Poisons deal Damage #% faster' }], { rune: ['rune.stat_1'] }), stat('#% increased Relic', [{ string: '#% increased Relic' }], { sanctum: ['sanctum.stat_2'] })]
    const ggpkNew = [
      row(g('faster_poison_%', '1|#'), 'Poisons deal Damage {0}% faster', '甲'), row(g('faster_poison_%', '#|-1'), 'Poisons deal Damage {0}% slower', '乙', NEG),
      row(g('relic_%', '1|#'), '{0}% increased Relic', '丙'), row(g('relic_%', '#|-1'), '{0}% reduced Relic', '丁', NEG)
    ]
    expect(planCondForms({ enStats, zhStats: [], ggpkNew }).adds).toEqual([{ lang: 'en', ref: 'Poisons deal Damage #% faster', matcher: { string: 'Poisons deal Damage #% slower', negate: true, superseded: true } }])
  })

  it('基準句也寫死數字、兩句只差數字 → 補帶 value 的寫法;用數值選不同對象(字不同)的不收', () => {
    const ids = { implicit: ['implicit.stat_1'] }
    const enStats = [stat('Trigger Level 20 Spiders on Kill', [{ string: 'Trigger Level 20 Spiders on Kill' }], ids), stat('Area contains Alva', [{ string: 'Area contains Alva' }], ids)]
    const ggpkNew = [
      row(g('spiders_%', '200'), 'Trigger Level 20 Spiders on Kill', '擊殺時觸發等級20的異蛛'),
      row(g('spiders_%', '100'), 'Trigger Level 1 [Spiders::1|Spiders] on Kill', '擊殺時觸發等級1的[Spiders::1|異蛛]'),
      row(g('master_index', '3'), 'Area contains Alva', '區域含有阿爾瓦'),
      row(g('master_index', '1'), 'Area contains Einhar', '區域含有埃哈')
    ]
    expect(planCondForms({ enStats, zhStats: [], ggpkNew }).adds).toEqual([
      { lang: 'en', ref: 'Trigger Level 20 Spiders on Kill', matcher: { string: 'Trigger Level 1 Spiders on Kill', value: 100, superseded: true } }
    ])
  })

  it('資料的「減少」那句沒有 negate(stat 本身是減少)→ 補的「增加」帶 negate;已有就不補', () => {
    const enStats = [stat('#% reduced Cost', [{ string: '#% reduced Cost' }])]
    const ggpkNew = [row(g('cost_-%', '1|#'), '{0}% reduced Cost', '減少 {0}% 消耗'), row(g('cost_-%', '#|-1'), '{0}% increased Cost', '增加 {0}% 消耗', NEG)]
    expect(planCondForms({ enStats, zhStats: [], ggpkNew }).adds).toEqual([{ lang: 'en', ref: '#% reduced Cost', matcher: { string: '#% increased Cost', negate: true, superseded: true } }])
    const negStats = [stat('#% reduced Cost', [{ string: '#% reduced Cost' }, { string: '#% increased Cost', negate: true }])]
    expect(planCondForms({ enStats: negStats, zhStats: [], ggpkNew }).adds).toEqual([])
  })

  it('負值那句沒有 negate handler({0:+d},遊戲直接印負號)→ 不帶 negate(審查 1-b)', () => {
    const enStats = [stat('Monsters prevent +#% of Suppressed', [{ string: 'Monsters prevent #% of Suppressed' }])]
    const ggpkNew = [row(g('supp', '1|#'), 'Monsters prevent {0:+d}% of Suppressed', ''), row(g('supp', '#|-1'), 'Monsters have {0:+d}% to Suppressed Prevented', '')]
    expect(planCondForms({ enStats, zhStats: [], ggpkNew }).adds).toEqual([{ lang: 'en', ref: 'Monsters prevent +#% of Suppressed', matcher: { string: 'Monsters have #% to Suppressed Prevented', superseded: true } }])
  })

  it('沒有數字的寫法:value 帶正負號(換算到 ref 的方向)、不加 negate(審查 1-a)', () => {
    const enStats = [stat('Throw up to # fewer Mines', [{ string: 'Throw up to # fewer Mines' }])]
    const ggpkNew = [
      row(g('mines', '#|-2'), 'Throw up to {0} fewer Mines', '', NEG),
      row(g('mines', '-1'), 'Throw 1 fewer Mine', '', NEG),
      row(g('mines', '1'), 'Throw an additional Mine', ''),
      row(g('mines', '2|#'), 'Throw {0} additional Mines', '')
    ]
    expect(planCondForms({ enStats, zhStats: [], ggpkNew }).adds.map((a: any) => a.matcher)).toEqual([
      { string: 'Throw 1 fewer Mine', value: 1, superseded: true },
      { string: 'Throw an additional Mine', value: -1, superseded: true },
      { string: 'Throw # additional Mines', negate: true, superseded: true }
    ])
  })

  it('數值條件只有負值、沒有 negate handler、也不是 {0:+d} → GGPK 的 handlers 不可信,整組拒收(地雷 fewer)', () => {
    const enStats = [stat('Throw up to # fewer Mines', [{ string: 'Throw up to # fewer Mines' }])]
    const ggpkNew = [row(g('mines', '#|-2'), 'Throw up to {0} fewer Mines', ''), row(g('mines', '2|#'), 'Throw {0} additional Mines', '')]
    const plan = planCondForms({ enStats, zhStats: [], ggpkNew })
    expect(plan.adds).toEqual([])
    expect(plan.rejects.map((r: any) => r.reason)).toEqual(['handlers 與數值條件矛盾'])
  })

  it('基準是帶 value 的寫法(No Y = -100)→ 補的「減少」帶 negate(審查 1-c)', () => {
    const ggpkNew = [row(g('y_+%', '-100'), 'No Y', ''), row(g('y_+%', '#|-1'), '{0}% reduced Y, sometimes', '', NEG)]
    expect(planCondForms({ enStats: [stat('#% increased Y', [{ string: 'No Y', value: -100 }])], zhStats: [], ggpkNew }).adds.map((a: any) => a.matcher)).toEqual([
      { string: '#% reduced Y, sometimes', negate: true, superseded: true }
    ])
  })

  it('沒有 # 的基準句帶 negate handler(沒有數字可取負號,無意義)→ 不拿來翻轉(審查 4 輪 3-b)', () => {
    const ggpkNew = [row(g('sap', '100|#'), 'Always Sap', '', NEG), row(g('sap', '1|99'), '{0}% chance to Sap', '')]
    expect(planCondForms({ enStats: [stat('#% chance to Sap', [{ string: 'Always Sap', value: 100 }])], zhStats: [], ggpkNew }).adds.map((a: any) => a.matcher)).toEqual([
      { string: '#% chance to Sap', superseded: true }
    ])
  })

  it('沒有 # 的寫法條件是開放的負區間(#|-1:任意負值都顯示同一句)→ 沒有固定值,不補(劫盜寶箱)', () => {
    const ggpkNew = [row(g('heist', '1|#'), 'Chests have a {0}% chance for Uniques', ''), row(g('heist', '#|-1'), 'Chests contain Uniques', '', NEG)]
    const plan = planCondForms({ enStats: [stat('Chests have a #% chance for Uniques', [{ string: 'Chests have a #% chance for Uniques' }])], zhStats: [], ggpkNew })
    expect(plan.adds).toEqual([])
    expect(plan.rejects.map((r: any) => r.reason)).toEqual(['沒有數字的寫法對不到固定值'])
  })

  it('有換算類 handler(除以十等)的組不補沒有 # 的寫法(value 不會跟著換算;審查 4 輪 3-a)', () => {
    const ggpkNew = [row(g('y_permyriad', '1|999'), '{0}% chance to Y', '', [['divide_by_ten_1dp_if_required', 1]]), row(g('y_permyriad', '1000|#'), 'Always Y', '')]
    const plan = planCondForms({ enStats: [stat('#% chance to Y', [{ string: '#% chance to Y' }])], zhStats: [], ggpkNew })
    expect(plan.adds).toEqual([])
    expect(plan.rejects.map((r: any) => r.reason)).toEqual(['數值有換算,固定值對不準'])
  })

  it('兩個 stat 的詞綴(惡鬼轉世):第二個 stat 只是條件(沒有出現在句中)→ 補還沒吞噬時的寫法;沒有數字的「已吞噬 1 顆」不補', () => {
    const ids = 'gems_to_consume has_consumed_gem'
    const zh0 = '當插槽內未汙染的輔助寶石達到最大等級時吞噬該寶石\n可以再吞噬 # 顆額外未汙染的輔助寶石'
    const zhStats = [stat('Consumes #', [{ string: zh0 }])]
    const ggpkNew = [
      row(g(ids, '2|# #'), 'Consumes\\nCan Consume {0} additional Gems', '當插槽內未汙染的輔助寶石達到最大等級時吞噬該寶石\\n可以再吞噬 {0} 顆額外未汙染的輔助寶石'),
      row(g(ids, '2|# 0'), 'Consumes\\nCan Consume {0} Gems\\nHas not Consumed any Gems', '當插槽內未汙染的輔助寶石達到最大等級時吞噬該寶石\\n可以吞噬 {0} 顆未汙染的輔助寶石\\n尚未吞噬任何寶石'),
      row(g(ids, '-1 1'), 'Has Consumed 1 Gem', '已吞噬 1 顆寶石')
    ]
    expect(planCondForms({ enStats: [stat('Consumes #', [{ string: 'Consumes\nCan Consume # additional Gems' }])], zhStats, ggpkNew }).adds.filter((a: any) => a.lang === 'cmn-Hant')).toEqual([
      { lang: 'cmn-Hant', ref: 'Consumes #', matcher: { string: '當插槽內未汙染的輔助寶石達到最大等級時吞噬該寶石\n可以吞噬 # 顆未汙染的輔助寶石\n尚未吞噬任何寶石', superseded: true } }
    ])
  })

  it('判不準的不加並列入拒收:GGPK 沒有 handlers、句子已屬於別條、與既有寫法同形、沒有物品 id', () => {
    const enStats = [
      stat('# to A', [{ string: '# to A' }]),
      stat('B #', [{ string: 'B #' }]), stat('Other', [{ string: 'Other' }]),
      stat('C #', [{ string: 'C #' }]), stat('D #', [{ string: 'D 5' }]),
      stat('Tree #', [{ string: 'Tree #' }], { pseudo: ['pseudo.x'] })
    ]
    const ggpkNew = [
      row(g('a', '1|#'), '{0} to A', ''), { key: g('a', '#|-1'), en: '{0} from A', zh: '' },
      row(g('b', '1|#'), 'B {0}', ''), row(g('b', '#|-1'), 'Other', '', NEG),
      row(g('c', '1|#'), 'C {0}', ''), row(g('c', '#|-1'), 'D {0}', '', NEG),
      row(g('t', '1|#'), 'Tree {0}', ''), row(g('t', '#|-1'), 'Bush {0}', '', NEG)
    ]
    const plan = planCondForms({ enStats, zhStats: [], ggpkNew })
    expect(plan.adds).toEqual([])
    expect(plan.rejects.map((r: any) => [r.reason, r.to])).toEqual([['GGPK 沒有 handlers', '# from A'], ['與既有寫法同形', 'D #']])
  })

  it('句子的增加 / 減少與推出的 negate 矛盾 → 拒收;交易站詞綴沒有數值也補帶 # 的寫法(2026-11-20 實測交易站收數值)', () => {
    const enStats = [stat('#% increased effect', [{ string: '#% increased effect' }]), stat('Area has Encounter', [{ string: 'Area has Encounter' }])]
    const ggpkNew = [
      row(g('eff', '1|#'), '{0}% increased effect', ''), row(g('eff', '#|-1'), '{0}% increased effect, decaying', '', NEG),
      row(g('enc', '100|#'), 'Area has Encounter', ''), row(g('enc', '1|99'), 'Area has {0}% chance for Encounter', '')
    ]
    const plan = planCondForms({ enStats, zhStats: [], ggpkNew })
    expect(plan.adds.map((a: any) => [a.ref, a.matcher.string])).toEqual([['Area has Encounter', 'Area has #% chance for Encounter']])
    expect(plan.rejects.map((r: any) => r.reason)).toEqual(['增加 / 減少與數值條件矛盾'])
  })

  // 2026-11-20:繁中既有寫法把數字寫死(「區域含有 1 個保險箱」)→ 同一條詞綴自己的寫死句不算同形,要補帶 # 的寫法(否則英文解析得到、繁中解析不到)
  it('同一條詞綴自己把數字寫死的句子不擋帶 # 的寫法;別條詞綴有同形句(上一個測試的 D 5)仍拒收', () => {
    const enStats = [stat('Area has a Box', [{ string: 'Area has 1 Box' }])]
    const ggpkNew = [row(g('box', '1'), 'Area has 1 Box', ''), row(g('box', '2|#'), 'Area has {0} Box', '')]
    const plan = planCondForms({ enStats, zhStats: [], ggpkNew })
    expect(plan.adds.map((a: any) => [a.ref, a.matcher.string, a.matcher.superseded])).toEqual([['Area has a Box', 'Area has # Box', true]])
  })

  it('資料的寫法在 GGPK 屬於好幾組(通用抗性也是希望之絃專屬 stat 的一句)→ 不補那些組的其他句子', () => {
    const enStats = [stat('+#% to all Elemental Resistances', [{ string: '#% to all Elemental Resistances' }])]
    const ggpkNew = [
      row(g('resist_all', '1|#'), '{0:+d}% to all Elemental Resistances', ''),
      row(g('thread_resist', '1|#'), '{0:+d}% to all Elemental Resistances', ''),
      row(g('thread_resist', '1|#'), 'Passive Skills in Radius can be Allocated\\n{0:+d}% to all Elemental Resistances', '')
    ]
    expect(planCondForms({ enStats, zhStats: [], ggpkNew }).adds).toEqual([])
  })

  it('套用後重跑為空', () => {
    const enStats = [stat('#% increased Speed', [{ string: '#% increased Speed' }])]
    const ggpkNew = [row(g('speed_+%', '1|#'), '{0}% increased Speed', ''), row(g('speed_+%', '#|-1'), '{0}% reduced Speed', '', NEG)]
    const out = parseRows(applyStatPlan(toFile(enStats), 'en', planCondForms({ enStats, zhStats: [], ggpkNew })))
    expect(out[0].matchers).toEqual([{ string: '#% increased Speed' }, { string: '#% reduced Speed', negate: true, superseded: true }])
    expect(planCondForms({ enStats: out, zhStats: [], ggpkNew }).adds).toEqual([])
  })

  // 輿圖聖物(類型掃描 2026-11-24):資料只收了輿圖天賦的「in your Maps」,物品上印的是 stat_descriptions 的「in Area」
  it('資料的寫法只在輿圖描述檔 → 補物品描述檔同一個 stat 的寫法;輿圖句屬於兩個 stat 的不收', () => {
    const a = (ids: string, cond: string) => `${ids}|${cond}|atlas_stat_descriptions.txt|0`
    const enStats = [
      stat('Altars allow # rerolls in your Maps', [{ string: 'Altars in your Maps allow # rerolls' }, { string: 'Altars in your Maps allow a reroll', value: 1 }]),
      stat('Boxes in your Maps are Rare', [{ string: 'Boxes in your Maps are Rare' }])
    ]
    const zhStats = [stat('Altars allow # rerolls in your Maps', [{ string: '地圖神壇重骰 # 次' }, { string: '地圖神壇重骰 1 次', value: 1 }])]
    const ggpkNew = [
      row(a('rerolls', '2|#'), 'Altars in your Maps allow {0} rerolls', '地圖神壇重骰 {0} 次'),
      row(a('rerolls', '1'), 'Altars in your Maps allow a reroll', '地圖神壇重骰 1 次'),
      row(g('rerolls', '2|#'), 'Altars in Area allow {0} rerolls', '區域神壇重骰 {0} 次'),
      row(g('rerolls', '1'), 'Altars in Area allow a reroll', '區域神壇重骰 1 次'),
      row(a('boxes_rare', '#'), 'Boxes in your Maps are Rare', ''),
      row(a('boxes_min', '2'), 'Boxes in your Maps are Rare', ''),
      row(g('boxes_rare', '#'), 'Boxes in Area are Rare', '')
    ]
    expect(planCondForms({ enStats, zhStats, ggpkNew }).adds).toEqual([
      { lang: 'en', ref: 'Altars allow # rerolls in your Maps', matcher: { string: 'Altars in Area allow # rerolls', superseded: true } },
      { lang: 'en', ref: 'Altars allow # rerolls in your Maps', matcher: { string: 'Altars in Area allow a reroll', value: 1, superseded: true } },
      // 繁中「1 次」與「# 次」同形,由 # 接住(算已涵蓋,英文的 a reroll 照收)
      { lang: 'cmn-Hant', ref: 'Altars allow # rerolls in your Maps', matcher: { string: '區域神壇重骰 # 次', superseded: true } }
    ])
  })

  // 審查 2026-11-24:最後通牒(繁中被同形擋下、英文補了)/ 神諭(反過來)→ 只補一邊 = 中英送不同 id
  it('輿圖基準:只有一個語言補得到的寫法兩邊都不補', () => {
    const a = (ids: string, cond: string) => `${ids}|${cond}|atlas_stat_descriptions.txt|0`
    const enStats = [stat('Maps have #% Ritual', [{ string: 'Maps have #% Ritual' }])]
    const zhStats = [stat('Maps have #% Ritual', [{ string: '地圖 #% 祭祀' }]), stat('Area contains Ritual', [{ string: '區域含有祭祀' }], { explicit: ['explicit.stat_2'] })]
    const ggpkNew = [row(a('ritual', '1|99'), 'Maps have {0}% Ritual', '地圖 {0}% 祭祀'), row(g('ritual', '100|#'), 'Area contains Ritual', '區域含有祭祀')]
    const plan = planCondForms({ enStats, zhStats, ggpkNew })
    expect(plan.adds).toEqual([])
    expect(plan.rejects).toContainEqual({ reason: '另一語言沒補到同一句', ref: 'Maps have #% Ritual', lang: 'en', to: 'Area contains Ritual' })
  })

  // 審查第 2 輪:繁中單複數同字,第二個 GGPK 鍵由本輪剛補的那句接住 → 英文複數句也要收
  it('輿圖基準:另一語言由本輪新補的同一句接住也算涵蓋', () => {
    const a = (ids: string, cond: string) => `${ids}|${cond}|atlas_stat_descriptions.txt|0`
    const enStats = [stat('Maps contain # Sergeant', [{ string: 'Maps contain # Sergeant' }, { string: 'Maps contain # Sergeants' }])]
    const zhStats = [stat('Maps contain # Sergeant', [{ string: '地圖 # 中士' }])]
    const ggpkNew = [
      row(a('sgt', '1'), 'Maps contain {0} Sergeant', '地圖 {0} 中士'), row(a('sgt', '2|#'), 'Maps contain {0} Sergeants', '地圖 {0} 中士'),
      row(g('sgt', '1'), 'Legion contain {0} Sergeant', '戰亂 {0} 中士'), row(g('sgt', '2|#'), 'Legion contain {0} Sergeants', '戰亂 {0} 中士')
    ]
    expect(planCondForms({ enStats, zhStats, ggpkNew }).adds.map((x: any) => `${x.lang}:${x.matcher.string}`).sort()).toEqual(
      ['cmn-Hant:戰亂 # 中士', 'en:Legion contain # Sergeant', 'en:Legion contain # Sergeants'])
  })

  // 審查第 2 輪:繁中「1 次」靠本輪補的「# 次」接住,但「# 次」因英文那句被擋而丟掉 → 英文「a reroll」也要丟
  it('輿圖基準:涵蓋它的新寫法被丟掉時,靠它涵蓋的另一語言寫法也丟', () => {
    const a = (ids: string, cond: string) => `${ids}|${cond}|atlas_stat_descriptions.txt|0`
    const enStats = [stat('Maps allow # rerolls', [{ string: 'Maps allow # rerolls' }, { string: 'Maps allow a reroll', value: 1 }]), stat('Other', [{ string: 'Area allow # rerolls' }], { explicit: ['explicit.stat_2'] })]
    const zhStats = [stat('Maps allow # rerolls', [{ string: '地圖重骰 # 次' }])]
    const ggpkNew = [
      row(a('rr', '2|#'), 'Maps allow {0} rerolls', '地圖重骰 {0} 次'), row(a('rr', '1'), 'Maps allow a reroll', '地圖重骰 1 次'),
      row(g('rr', '2|#'), 'Area allow {0} rerolls', '區域重骰 {0} 次'), row(g('rr', '1'), 'Area allow a reroll', '區域重骰 1 次')
    ]
    // Other 自己走非輿圖路徑補「a reroll」,與這裡無關
    expect(planCondForms({ enStats, zhStats, ggpkNew }).adds.filter((x: any) => x.ref === 'Maps allow # rerolls')).toEqual([])
  })

  // 審查第 3 輪:繁中「區域含有 2 個箱」與剛補的「1 個箱」同形被擋,但寫死的 1 接不住 2 → 英文「2 Boxes」也要丟
  it('輿圖基準:只差寫死數字的句子不算涵蓋', () => {
    const a = (ids: string, cond: string) => `${ids}|${cond}|atlas_stat_descriptions.txt|0`
    const enStats = [stat('Maps contain # Box', [{ string: 'Maps contain # Box' }])]
    const zhStats = [stat('Maps contain # Box', [{ string: '地圖含有 # 個箱' }])]
    const ggpkNew = [
      row(a('box', '#'), 'Maps contain {0} Box', '地圖含有 {0} 個箱'),
      row(g('box', '1'), 'Area contains 1 additional Box', '區域含有 1 個箱'),
      row(g('box', '2'), 'Area contains 2 additional Boxes', '區域含有 2 個箱')
    ]
    const plan = planCondForms({ enStats, zhStats, ggpkNew })
    expect(plan.adds.map((x: any) => `${x.lang}:${x.matcher.string}`).sort()).toEqual(['cmn-Hant:區域含有 1 個箱', 'en:Area contains 1 additional Box'])
    expect(plan.rejects).toContainEqual({ reason: '另一語言沒補到同一句', ref: 'Maps contain # Box', lang: 'en', to: 'Area contains 2 additional Boxes' })
  })

  // 審查第 3 輪:另一語言的同一句逐字屬於別一列 → 解析會落到那列,不算涵蓋
  it('輿圖基準:另一語言的句子屬於別一列時不算涵蓋', () => {
    const a = (ids: string, cond: string) => `${ids}|${cond}|atlas_stat_descriptions.txt|0`
    const enStats = [stat('Maps have # Altars', [{ string: 'Maps have # Altars' }])]
    const zhStats = [stat('Maps have # Altars', [{ string: '地圖 # 祭壇' }, { string: '區域 # 祭壇' }]), stat('Area Altars', [{ string: '區域 # 祭壇' }], { explicit: ['explicit.stat_2'] })]
    const ggpkNew = [row(a('altar', '#'), 'Maps have {0} Altars', '地圖 {0} 祭壇'), row(g('altar', '#'), 'Area has {0} Altars', '區域 {0} 祭壇')]
    const plan = planCondForms({ enStats, zhStats, ggpkNew })
    expect(plan.adds).toEqual([])
    expect(plan.rejects).toContainEqual({ reason: '另一語言沒補到同一句', ref: 'Maps have # Altars', lang: 'en', to: 'Area has # Altars' })
  })

  // 這次大多數的新寫法走這條:輿圖句是增加、沒有 negate,物品句是減少、帶 negate
  it('輿圖基準:物品的「減少」句帶 negate', () => {
    const a = (ids: string, cond: string) => `${ids}|${cond}|atlas_stat_descriptions.txt|0`
    const enStats = [stat('#% increased Pack Size in your Maps', [{ string: '#% increased Pack Size in your Maps' }])]
    const zhStats = [stat('#% increased Pack Size in your Maps', [{ string: '地圖增加 #% 群大小' }])]
    const ggpkNew = [row(a('pack_+%', '1|#'), '{0}% increased Pack Size in your Maps', '地圖增加 {0}% 群大小'), row(g('pack_+%', '#|-1'), '{0}% reduced Pack Size', '減少 {0}% 群大小', NEG)]
    expect(planCondForms({ enStats, zhStats, ggpkNew }).adds.map((x: any) => x.matcher)).toEqual([
      { string: '#% reduced Pack Size', negate: true, superseded: true },
      { string: '減少 #% 群大小', negate: true, superseded: true }
    ])
  })

  // 漆黑神殿:「區域含有…」另有自己的一列(同一個 id),輿圖那列不該再收它的寫法
  it('物品描述檔的寫法已屬於別一列 → 輿圖那列不補', () => {
    const a = (ids: string, cond: string) => `${ids}|${cond}|atlas_stat_descriptions.txt|0`
    const enStats = [stat('Your Maps contain a Shrine', [{ string: 'Your Maps contain a Shrine' }]), stat('Area contains a Shrine', [{ string: 'Area contains a Shrine' }])]
    const ggpkNew = [row(a('shrines', '1'), 'Your Maps contain a Shrine', ''), row(g('shrines', '1'), 'Area contains a Shrine', ''), row(g('shrines', '2|#'), 'Area contains {0} Shrines', '')]
    expect(planCondForms({ enStats, zhStats: [], ggpkNew }).adds.filter((x: any) => x.ref === 'Your Maps contain a Shrine')).toEqual([])
  })

  it('物品描述檔已有基準句時照舊只用它(不改用輿圖句)', () => {
    const a = (ids: string, cond: string) => `${ids}|${cond}|atlas_stat_descriptions.txt|0`
    const enStats = [stat('# Foo', [{ string: '# Foo' }])]
    const ggpkNew = [row(g('foo', '#'), '{0} Foo', ''), row(a('foo', '#'), '{0} Foo', ''), row(a('foo', '1'), 'One Foo in your Maps', '')]
    expect(planCondForms({ enStats, zhStats: [], ggpkNew }).adds).toEqual([])
  })

  // 熔爐 3.30:值 1 = 未被汙染的傳奇、值 2 = 任何傳奇,交易站同一個 id;逐 stat 人工確認過才放行
  it('VALUE_SELECT_STATS 的 stat:用數值選寫法的句子也補(帶 value)', () => {
    const ids = 'map_crucible_contains_forge_that_can_apply_weapon_tree_to_unique'
    const enStats = [stat('Furnace for an Uncorrupted Unique', [{ string: 'Furnace for an Uncorrupted Unique' }])]
    const ggpkNew = [row(g(ids, '1'), 'Furnace for an Uncorrupted Unique', ''), row(g(ids, '2'), 'Furnace for a Unique', '')]
    expect(planCondForms({ enStats, zhStats: [], ggpkNew }).adds.map((x: any) => x.matcher)).toEqual([{ string: 'Furnace for a Unique', value: 2, superseded: true }])
  })
})

describe('planMercenaryBuilds(規則 23:新的傭兵流派)', () => {
  const warrant = (lang: string, section: string, type: string) => ({ name: lang === 'en' ? 'Mercenary Warrant' : '傭兵契約書', refName: 'Mercenary Warrant', namespace: 'ITEM', tradeDisc: 'mercenary_warrant', icon: 'x.png', disc: { sectionText: section }, tradeType: type })
  const build = (name: string, ref: string) => ({ name, refName: ref, namespace: 'MERCENARY_BUILD', icon: '', mercenaryBuild: { skills: [{ type: 'primary', name: 'Ice Shot' }] } })
  // 最後一列是沒有條件的通用契約書(disc 空、沒有 tradeType):挑變體時對什麼都成立,新流派要排在它前面
  const generic = (lang: string) => ({ name: lang === 'en' ? 'Mercenary Warrant' : '傭兵契約書', refName: 'Mercenary Warrant', namespace: 'ITEM', icon: 'x.png', disc: {} })
  const enItems = [warrant('en', 'Manyshot', 'EleBowRangerClones'), generic('en'), build('Manyshot', 'Manyshot')]
  const zhItems = [warrant('cmn-Hant', '暴射者', 'EleBowRangerClones'), generic('cmn-Hant'), build('暴射者', 'Manyshot')]
  const builds = [{ ident: 'EleBowRangerClones', en: 'Manyshot', zh: '暴射者' }, { ident: 'AbyssalTemplar', en: 'Chaplain of the Well', zh: '淵井之軍' }, { ident: 'NotTraded', en: 'Nobody', zh: '無人' }, { ident: 'AbyssalTemplarNoble', en: 'Infamous Chaplain of the Well', zh: '萬惡淵井之軍' }, { ident: 'GhostNoble', en: 'Infamous Ghost', zh: '萬惡幽魂' }]
  const tradeItems = [
    { type: 'EleBowRangerClones', text: 'Mercenary Warrant (Manyshot)', disc: 'mercenary_warrant', group: 'map' },
    { type: 'AbyssalTemplar', text: 'Mercenary Warrant (Chaplain of the Well)', disc: 'mercenary_warrant', group: 'map' },
    { type: 'AbyssalTemplarNoble', text: 'Mercenary Warrant (Infamous Chaplain of the Well)', disc: 'mercenary_warrant', group: 'map' },
    { type: 'GhostNoble', text: 'Mercenary Warrant (Infamous Ghost)', disc: 'mercenary_warrant', group: 'map' }
  ]
  const noble = { refName: 'Infamous Chaplain of the Well', zh: '萬惡淵井之軍', tradeType: 'AbyssalTemplarNoble', base: 'Chaplain of the Well' }

  it('交易站有、資料沒有的契約書類型 → 補流派列與契約書列(技能清單沒有資料來源,留空);萬惡版指向原版(審查第 5 輪 2-a),原版沒有的拒收', () => {
    const plan = planMercenaryBuilds({ enItems, builds, tradeItems })
    expect(plan.adds).toEqual([{ refName: 'Chaplain of the Well', zh: '淵井之軍', tradeType: 'AbyssalTemplar' }, noble])
    expect(plan.rejects.map((r: any) => r.id)).toEqual(['GhostNoble'])
  })

  it('套用:兩語各加一列流派、一列契約書(照既有契約書列抄欄位,disc 是該語系的流派名);契約書列緊接在既有契約書列後面;重跑為空', () => {
    const plan = planMercenaryBuilds({ enItems, builds, tradeItems })
    const en = parseRows(applyItemPlan(toFile(enItems), 'en', { builds: plan.adds }))
    const zh = parseRows(applyItemPlan(toFile(zhItems), 'cmn-Hant', { builds: plan.adds }))
    // 名稱索引對同名同 refName 的列只收第一列,其餘變體靠相鄰讀到 → 新契約書必須插在既有契約書列後面,不能放檔尾
    expect(en).toEqual([
      enItems[0], warrant('en', 'Chaplain of the Well', 'AbyssalTemplar'), warrant('en', 'Infamous Chaplain of the Well', 'AbyssalTemplarNoble'), enItems[1], enItems[2],
      { name: 'Chaplain of the Well', refName: 'Chaplain of the Well', namespace: 'MERCENARY_BUILD', icon: '', mercenaryBuild: { skills: [] } },
      { name: 'Infamous Chaplain of the Well', refName: 'Infamous Chaplain of the Well', namespace: 'MERCENARY_BUILD', icon: '', mercenaryBuild: 'Chaplain of the Well' }
    ])
    expect(zh).toEqual([
      zhItems[0], warrant('cmn-Hant', '淵井之軍', 'AbyssalTemplar'), warrant('cmn-Hant', '萬惡淵井之軍', 'AbyssalTemplarNoble'), zhItems[1], zhItems[2],
      { name: '淵井之軍', refName: 'Chaplain of the Well', namespace: 'MERCENARY_BUILD', icon: '', mercenaryBuild: { skills: [] } },
      { name: '萬惡淵井之軍', refName: 'Infamous Chaplain of the Well', namespace: 'MERCENARY_BUILD', icon: '', mercenaryBuild: 'Chaplain of the Well' }
    ])
    expect(planMercenaryBuilds({ enItems: en, builds, tradeItems }).adds).toEqual([])
  })
})

describe('planNamedSlots(規則 22:名稱從寫死變成帶入的句型)', () => {
  const stat = (ref: string, matchers: any[]) => ({ ref, better: 0, matchers, trade: { ids: { explicit: ['explicit.stat_1'] } } })
  const row = (key: string, en: string, zh: string) => ({ key, en, zh, handlers: [] })
  const T = 'timeless_version timeless_seed timeless_keystone'
  const SH = 'shaper_apparition_ability'
  const k = (ids: string, cond: string, file = 'stat_descriptions.txt') => `${ids}|${cond}|${file}|0`
  const ggpkOld = [
    row(k(T, '5 # 3'), 'Commissioned {1} coins to commemorate Caspiro\\nConquered by the Eternal Empire', '授銜 {1} 個硬幣以紀念卡斯皮羅\\n臣服於不朽帝國'),
    row(k(T, '5 # 3', 'advanced_mod_stat_descriptions.txt'), 'Commissioned {1} coins to commemorate Caspiro(Cadiro-Victario)\\nConquered by the Eternal Empire', '授銜 {1} 個硬幣以紀念卡斯皮羅(卡迪羅-維多里奧)\\n臣服於不朽帝國'),
    row(k(SH, '1'), 'Grants Summon Memory\\nGrants Devastation, used by Memory', '賦予召喚記憶\\n賦予毀滅，供記憶使用'),
    row(k(SH, '1', 'advanced_mod_stat_descriptions.txt'), 'Grants Summon Memory\\nGrants Devastation(Devastation-Ire), used by Memory', '賦予召喚記憶\\n賦予毀滅(毀滅-憤怒)， 供記憶使用'),
    row(k(SH, '2'), 'Grants Summon Memory\\nGrants Ire, used by Memory', '賦予召喚記憶\\n賦予憤怒，供記憶使用'),
    row(k(SH, '2', 'advanced_mod_stat_descriptions.txt'), 'Grants Summon Memory\\nGrants Ire(Devastation-Ire), used by Memory', '賦予召喚記憶\\n賦予憤怒(毀滅-憤怒)， 供記憶使用')
  ]
  const ggpkNew = [
    row(k(T, '5 # #'), 'Commissioned {1} coins to commemorate {2}\\nConquered by the {0}', '授銜{1}個硬幣以紀念{2}\\n臣服於{0}'),
    row(k(T, '5 # #', 'advanced_mod_stat_descriptions.txt'), 'Commissioned {1} coins to commemorate {2}\\nConquered by the {0}', '授銜{1}個硬幣以紀念{2}\\n臣服於{0}'),
    row(k(SH, '#'), 'Grants [Summon::20|Summon Memory]\\nGrants {0}, used by Memory', '賦予[Summon::20|召喚記憶]\\n賦予{0}，供記憶使用'),
    row(k(SH, '#', 'advanced_mod_stat_descriptions.txt'), 'Grants [Summon::20|Summon Memory]\\nGrants {0}, used by Memory', '賦予[Summon::20|召喚記憶]\\n賦予{0}， 供記憶使用')
  ]
  const enStats = [
    stat('Commissioned # coins to commemorate Caspiro', [{ string: 'Commissioned # coins to commemorate Caspiro\nConquered by the Eternal Empire', advanced: 'Commissioned # coins to commemorate Caspiro(Cadiro-Victario)\nConquered by the Eternal Empire' }]),
    stat('Grants Summon Memory\nGrants #, used by Memory', [{ string: 'Grants Summon Memory\nGrants #, used by Memory' }])
  ]
  const zhStats = [
    stat('Commissioned # coins to commemorate Caspiro', [{ string: '授銜 # 個硬幣以紀念卡斯皮羅\n臣服於不朽帝國', advanced: '授銜 # 個硬幣以紀念卡斯皮羅(卡迪羅-維多里奧)\n臣服於不朽帝國' }]),
    stat('Grants Summon Memory\nGrants #, used by Memory', [{ string: '賦予召喚記憶\n賦予#，供記憶使用' }])
  ]

  it('永恆珠寶(#29):舊寫法補成新句型(名稱照舊、數字是 #),進階寫法名稱後是「(...)」;舊句標 superseded', () => {
    const adds = planNamedSlots({ enStats, zhStats, ggpkOld, ggpkNew }).adds.filter((a: any) => a.ref.startsWith('Commissioned'))
    expect(adds).toEqual([
      { lang: 'en', ref: 'Commissioned # coins to commemorate Caspiro', matcher: { string: 'Commissioned # coins to commemorate Caspiro\nConquered by the Eternal Empire', advanced: 'Commissioned # coins to commemorate Caspiro(...)\nConquered by the Eternal Empire' }, supersedes: ['Commissioned # coins to commemorate Caspiro\nConquered by the Eternal Empire'] },
      { lang: 'cmn-Hant', ref: 'Commissioned # coins to commemorate Caspiro', matcher: { string: '授銜#個硬幣以紀念卡斯皮羅\n臣服於不朽帝國', advanced: '授銜#個硬幣以紀念卡斯皮羅(...)\n臣服於不朽帝國' }, supersedes: ['授銜 # 個硬幣以紀念卡斯皮羅\n臣服於不朽帝國'] }
    ])
  })

  it('塑界者的記憶(#28):資料只有帶 # 的句型 → 每個技能名補一個帶 value 的寫法(進階寫法名稱後是「(...)」),標 superseded', () => {
    const adds = planNamedSlots({ enStats, zhStats, ggpkOld, ggpkNew }).adds.filter((a: any) => a.ref.startsWith('Grants'))
    expect(adds.filter((a: any) => a.lang === 'cmn-Hant')).toEqual([
      { lang: 'cmn-Hant', ref: 'Grants Summon Memory\nGrants #, used by Memory', matcher: { string: '賦予召喚記憶\n賦予毀滅，供記憶使用', advanced: '賦予召喚記憶\n賦予毀滅(...)， 供記憶使用', value: 1, superseded: true } },
      { lang: 'cmn-Hant', ref: 'Grants Summon Memory\nGrants #, used by Memory', matcher: { string: '賦予召喚記憶\n賦予憤怒，供記憶使用', advanced: '賦予召喚記憶\n賦予憤怒(...)， 供記憶使用', value: 2, superseded: true } }
    ])
    expect(adds.filter((a: any) => a.lang === 'en').map((a: any) => [a.matcher.string, a.matcher.value])).toEqual([
      ['Grants Summon Memory\nGrants Devastation, used by Memory', 1], ['Grants Summon Memory\nGrants Ire, used by Memory', 2]
    ])
  })

  it('天賦範圍名也加「(...)」(使用者 2026-11-18 截圖:「只會影響大(...)範圍內的天賦」;無括號的舊寫法留著,issue #20 的「巨大」照樣認得);舊句裡名稱自帶的「(甲-乙)」要去掉', () => {
    const R = 'radius'
    const old = [
      row(k(R, '3'), 'Only affects Passives in Large Ring', '只會影響大範圍內的天賦'),
      row(k(R, '3', 'advanced_mod_stat_descriptions.txt'), 'Only affects Passives in Large Ring(Small-Huge)', '只會影響大範圍內的天賦(小範圍-非常大範圍)'),
      row(k('kal', '6 # 1'), 'Remembrancing {1} deeds by the line of Medved(Vorana-Medved)', '緬懷由 {1} 位梅德偉(沃拉娜-梅德偉)血脈')
    ]
    const neu = [
      { ...row(k(R, '#'), 'Only affects Passives in {0} Ring', '只會影響{0}範圍內的天賦'), handlers: [['passive_jewel_radius', 1]] },
      row(k('kal', '6 # #'), 'Remembrancing {1} deeds by the line of {2}', '緬懷由{1}位{2}血脈')
    ]
    const zh = [
      stat('Only affects Passives in Large Ring', [{ string: '只會影響大範圍內的天賦', advanced: '只會影響大範圍內的天賦(小範圍-非常大範圍)' }]),
      stat('Remembrancing # deeds by the line of Medved', [{ string: '緬懷由 # 位梅德偉(沃拉娜-梅德偉)血脈' }])
    ]
    // 舊寫法有進階句時新寫法也要帶(和一般句相同):PoE1 索引對有進階句的寫法只收進階那句,
    // 不帶的話「同一句已經有了」套不進去、重跑永遠還要加
    const plan = planNamedSlots({ enStats: [], zhStats: zh, ggpkOld: old, ggpkNew: neu })
    expect(plan.adds.map((a: any) => a.matcher)).toEqual([
      { string: '只會影響大範圍內的天賦', advanced: '只會影響大(...)範圍內的天賦' },
      { string: '緬懷由#位梅德偉血脈', advanced: '緬懷由#位梅德偉(...)血脈' }
    ])
    const out = parseRows(applyStatPlan(toFile(zh), 'cmn-Hant', plan))
    expect(planNamedSlots({ enStats: [], zhStats: out, ggpkOld: old, ggpkNew: neu }).adds).toEqual([])
  })

  it('名稱位置相鄰時切法不唯一、抓到的名稱是純數字或含 { } → 不當名稱(審查第 5 輪 1-a / 1-b)', () => {
    const old = [row(k('pearl', '1'), 'Supported by level {2} {1}', ''), row(k('pure', '1'), 'Grants Level 20 Purity', ''), row(k('wield', '1'), 'Wields Shaper Blade', '')]
    const neu = [row(k('pearl', '#'), 'Supported by {0} level {2} {1}', ''), row(k('pure', '#'), 'Grants Level {0} Purity', ''), row(k('wield', '#'), 'Wields {0} {1}', '')]
    const en = [stat('Supported by level # #', [{ string: 'Supported by level # #' }]), stat('Grants Level 20 Purity', [{ string: 'Grants Level 20 Purity' }]), stat('Wields Shaper Blade', [{ string: 'Wields Shaper Blade' }])]
    expect(planNamedSlots({ enStats: en, zhStats: [], ggpkOld: old, ggpkNew: neu }).adds).toEqual([])
  })

  it('套用後重跑為空', () => {
    const plan = planNamedSlots({ enStats, zhStats, ggpkOld, ggpkNew })
    const en = parseRows(applyStatPlan(toFile(enStats), 'en', plan))
    const zh = parseRows(applyStatPlan(toFile(zhStats), 'cmn-Hant', plan))
    expect(zh[0].matchers.map((m: any) => [m.string, Boolean(m.superseded)])).toEqual([['授銜 # 個硬幣以紀念卡斯皮羅\n臣服於不朽帝國', true], ['授銜#個硬幣以紀念卡斯皮羅\n臣服於不朽帝國', false]])
    expect(planNamedSlots({ enStats: en, zhStats: zh, ggpkOld, ggpkNew }).adds).toEqual([])
  })
})

describe('planMercenarySkills(規則 24:交易站有、資料沒有的傭兵技能)', () => {
  const merc = (ref: string, id: string) => ({ ref, better: 0, mercenary: { icon: 'x.png' }, matchers: [{ string: ref }], trade: { ids: { pseudo: [id] } } })
  const enStats = [merc('Herald of Ash', 'mercenary.skill_1')]
  const tradeStats = [
    { id: 'mercenary.skill_1', text: 'Herald of Ash' },
    { id: 'mercenary.skill_2', text: 'Herald of Ash' },
    { id: 'mercenary.skill_3', text: 'Abyssal Spray' },
    { id: 'mercenary.skill_4', text: 'Nobody Knows' },
    { id: 'mercenary.support_9', text: 'Some Support' }
  ]
  const skills = [{ en: 'Herald of Ash', zh: '灰燼之捷' }, { en: 'Abyssal Spray', zh: '深淵噴濺' }]

  it('同名技能已在資料 → 掛上新 id;全新的照 GGPK 傭兵技能表的繁中名新增(帶 mercenary 欄);GGPK 沒有名稱的拒收;輔助不處理', () => {
    const plan = planMercenarySkills({ enStats, tradeStats, skills })
    expect(plan.extra).toEqual({ 'Herald of Ash': { pseudo: ['mercenary.skill_2'] } })
    expect(plan.newStats).toEqual([{ ref: 'Abyssal Spray', better: 0, en: [{ string: 'Abyssal Spray' }], zh: [{ string: '深淵噴濺' }], ids: { pseudo: ['mercenary.skill_3'] }, mercenary: {} }])
    expect(plan.rejects.map((r: any) => r.id)).toEqual(['mercenary.skill_4'])
  })

  it('套用:新列帶 mercenary 欄、欄位順序同既有傭兵列;重跑為空', () => {
    const plan = planMercenarySkills({ enStats, tradeStats, skills })
    const zh = parseRows(applyStatPlan(toFile([merc('Herald of Ash', 'mercenary.skill_1')].map(s => ({ ...s, matchers: [{ string: '灰燼之捷' }] }))), 'cmn-Hant', { newStats: plan.newStats, extra: plan.extra }))
    expect(zh[1]).toEqual({ ref: 'Abyssal Spray', better: 0, mercenary: {}, matchers: [{ string: '深淵噴濺' }], trade: { ids: { pseudo: ['mercenary.skill_3'] } } })
    expect(Object.keys(zh[1])).toEqual(['ref', 'better', 'mercenary', 'matchers', 'trade'])
    expect(zh[0].trade.ids.pseudo).toEqual(['mercenary.skill_1', 'mercenary.skill_2'])
    const en = parseRows(applyStatPlan(toFile(enStats), 'en', { newStats: plan.newStats, extra: plan.extra }))
    const again = planMercenarySkills({ enStats: en, tradeStats, skills })
    expect([again.newStats, again.extra]).toEqual([[], {}])
  })
})

describe('planPassiveRenames(規則 25:天賦繁中改名)', () => {
  // GitHub issue #34:3.30 Avatar of the Wilds 繁中「獸性化身」→「荒野化身」
  it('名字在「配置 X」結尾的寫法補新名、舊的標 superseded;再跑一次不重複', () => {
    const zhStats = [
      stat('Allocates Avatar of the Wilds if you have the matching modifier on Forbidden Flame', [{ string: '若禁忌烈焰上有符合的詞綴，配置 獸性化身' }]),
      stat('Allocates Avatar of the Wilds', [{ string: '配置 獸性化身' }]),
      stat('Other', [{ string: '獸性化身之力' }])
    ]
    const renames = [{ en: 'Avatar of the Wilds', from: '獸性化身', zh: '荒野化身' }]
    const plan = planPassiveRenames({ zhStats, renames })
    expect(plan.adds).toEqual([
      { lang: 'cmn-Hant', ref: zhStats[0].ref, matcher: { string: '若禁忌烈焰上有符合的詞綴，配置 荒野化身' }, supersedes: ['若禁忌烈焰上有符合的詞綴，配置 獸性化身'] },
      { lang: 'cmn-Hant', ref: 'Allocates Avatar of the Wilds', matcher: { string: '配置 荒野化身' }, supersedes: ['配置 獸性化身'] }
    ])
    const out = parseRows(applyStatPlan(toFile(zhStats), 'cmn-Hant', { adds: plan.adds }))
    expect(planPassiveRenames({ zhStats: out, renames }).adds).toEqual([])
  })

  // 開季差異掃描 3.29.3 → 3.30.0d:不可能的逃脫的基石名也是動態帶入(天賦 hash),3.30 精準科技 → 精準技巧、惡毒牢房 → 邪惡結界
  it('不可能的逃脫「範圍 X 內未連結的天賦」補新基石名、舊的標 superseded;再跑一次不重複', () => {
    const ref = 'Passive Skills in Radius of Precise Technique can be Allocated\nwithout being connected to your tree\nPassage'
    const zhStats = [stat(ref, [{ string: '天賦樹中在範圍精準科技內未連結的天賦仍然可以配置\n通途' }])]
    const renames = [{ en: 'Precise Technique', from: '精準科技', zh: '精準技巧' }]
    const plan = planPassiveRenames({ zhStats, renames })
    expect(plan.adds).toEqual([
      { lang: 'cmn-Hant', ref, matcher: { string: '天賦樹中在範圍精準技巧內未連結的天賦仍然可以配置\n通途' }, supersedes: ['天賦樹中在範圍精準科技內未連結的天賦仍然可以配置\n通途'] }
    ])
    const out = parseRows(applyStatPlan(toFile(zhStats), 'cmn-Hant', { adds: plan.adds }))
    expect(planPassiveRenames({ zhStats: out, renames }).adds).toEqual([])
  })

  it('不可能的逃脫:繁中句裡找不到舊名(已是別的寫法)就不動', () => {
    const ref = 'Passive Skills in Radius of Precise Technique can be Allocated\nwithout being connected to your tree\nPassage'
    const zhStats = [stat(ref, [{ string: '天賦樹中在範圍別的名字內未連結的天賦仍然可以配置\n通途' }])]
    expect(planPassiveRenames({ zhStats, renames: [{ en: 'Precise Technique', from: '精準科技', zh: '精準技巧' }] }).adds).toEqual([])
  })

  // 審查第 2 輪:星團「1 個附加天賦為 X」(帶 explicit id)是寫死名稱(GGPK 3.30 仍是舊名),不能跟著改
  it('星團珠寶「1 Added Passive Skill is X」不改名', () => {
    const zhStats = [stat('1 Added Passive Skill is Advance Guard', [{ string: '1 個附加天賦為進階守衛' }])]
    expect(planPassiveRenames({ zhStats, renames: [{ en: 'Advance Guard', from: '進階守衛', zh: '先鋒部隊' }] }).adds).toEqual([])
  })

  // GitHub issue #39:腐敗之種洗出的天賦(規則 18 的列,只有 enchant id)帶入的是新名;這個物品 3.30 才有,舊名從沒出現過 → 直接換掉
  const grown = (en: string, zh: string, n: number) => stat('1 Added Passive Skill is ' + en, [{ string: '1 個附加的天賦為' + zh }], { enchant: ['enchant.stat_3599615742|' + n] })
  const namesAfter = (zhStats: any[], renames: any[]) => {
    const plan = planPassiveRenames({ zhStats, renames })
    const out = parseRows(applyStatPlan(toFile(zhStats), 'cmn-Hant', { adds: plan.adds }))
    expect(planPassiveRenames({ zhStats: out, renames }).adds).toEqual([])
    return { names: out.map((s: any) => s.matchers.map((m: any) => m.string)), rejects: plan.rejects.map((r: any) => r.en) }
  }

  it('腐敗之種的「1 Added Passive Skill is X」(只有 enchant id)換成新名、舊名不留;再跑一次不重複', () => {
    expect(namesAfter([grown('Bastion Breaker', '堡壘破壞者', 65107)], [{ en: 'Bastion Breaker', from: '堡壘破壞者', zh: '破壘者' }]))
      .toEqual({ names: [['1 個附加的天賦為破壘者']], rejects: [] })
  })

  // 審查第 2 輪:3.30 有互換(靈魂虛空 ↔ 精華抽取)與連鎖改名(怠工者 → 破壞者 → 摧毀者),留舊名會把新名配到另一個天賦
  it('互換與連鎖改名:每列只剩自己的新名,一個字串不會指向兩列', () => {
    const zhStats = [grown('Saboteur', '怠工者', 1), grown('Destroyer', '破壞者', 2), grown('Essence Sap', '靈魂虛空', 3), grown('Spirit Void', '精華抽取', 4)]
    const renames = [{ en: 'Saboteur', from: '怠工者', zh: '破壞者' }, { en: 'Destroyer', from: '破壞者', zh: '摧毀者' }, { en: 'Essence Sap', from: '靈魂虛空', zh: '精華抽取' }, { en: 'Spirit Void', from: '精華抽取', zh: '靈魂虛空' }]
    expect(namesAfter(zhStats, renames)).toEqual({ names: [['1 個附加的天賦為破壞者'], ['1 個附加的天賦為摧毀者'], ['1 個附加的天賦為精華抽取'], ['1 個附加的天賦為靈魂虛空']], rejects: [] })
  })

  it('新名是沒改名那一列的句子、或兩列改成同名 → 拒收,原句不動', () => {
    const zhStats = [grown('A', '甲', 1), grown('B', '乙', 2), grown('C', '丙', 3), grown('D', '丁', 4)]
    expect(namesAfter(zhStats, [{ en: 'A', from: '甲', zh: '乙' }, { en: 'C', from: '丙', zh: '戊' }, { en: 'D', from: '丁', zh: '戊' }]))
      .toEqual({ names: [['1 個附加的天賦為甲'], ['1 個附加的天賦為乙'], ['1 個附加的天賦為丙'], ['1 個附加的天賦為丁']], rejects: ['A', 'C', 'D'] })
  })

  // 審查第 2 輪:塗油 / 禁忌珠寶那條路不做撞名檢查(從舊資料重跑的結果要與現有資料相同)
  it('「配置 X」互換改名照舊各自補新名', () => {
    const zhStats = [stat('Allocates Essence Sap', [{ string: '配置 靈魂虛空' }]), stat('Allocates Spirit Void', [{ string: '配置 精華抽取' }])]
    const plan = planPassiveRenames({ zhStats, renames: [{ en: 'Essence Sap', from: '靈魂虛空', zh: '精華抽取' }, { en: 'Spirit Void', from: '精華抽取', zh: '靈魂虛空' }] })
    expect([plan.adds.map((a: any) => a.matcher.string), plan.rejects]).toEqual([['配置 精華抽取', '配置 靈魂虛空'], []])
  })

  it('只換英文名相符的天賦:另一個天賦共用舊繁中名但沒改名 → 不動;同一個天賦兩種改名 → 拒收', () => {
    const zhStats = [stat('Allocates A', [{ string: '配置 甲' }]), stat('Allocates B', [{ string: '配置 甲' }]), stat('Allocates C', [{ string: '配置 丁' }])]
    const plan = planPassiveRenames({ zhStats, renames: [{ en: 'A', from: '甲', zh: '乙' }, { en: 'C', from: '丁', zh: '戊' }, { en: 'C', from: '丁', zh: '己' }] })
    expect(plan.adds.map((a: any) => [a.ref, a.matcher.string])).toEqual([['Allocates A', '配置 乙']])
    expect(plan.rejects.map((r: any) => r.en)).toEqual(['C'])
  })
})

describe('planForbiddenNotables(規則 26:禁忌珠寶新天賦)', () => {
  // GitHub issue #32:交易站 3.30 新給 Instruments of Justice 的禁忌烈焰 / 血肉 id
  const forbidden = (name: string, zh: string, which: 'Flame' | 'Flesh', id: string) =>
    ({ ref: `Allocates ${name} if you have the matching modifier on Forbidden ${which}`, better: 0, matchers: [{ string: zh }], trade: { ids: { explicit: [id] } } })
  const enStats = [forbidden('Foo', 'Allocates Foo if you have the matching modifier on Forbidden Flame', 'Flame', 'explicit.stat_2460506030|1'),
    forbidden('Foo', 'Allocates Foo if you have the matching modifier on Forbidden Flesh', 'Flesh', 'explicit.stat_1190333629|1')]
  const zhStats = [forbidden('Foo', '若禁忌烈焰上有符合的詞綴，配置 甲', 'Flame', 'explicit.stat_2460506030|1'),
    forbidden('Foo', '若禁忌血肉上有符合的詞綴，配置 甲', 'Flesh', 'explicit.stat_1190333629|1')]

  it('交易站有、資料沒有的天賦 → 新增一列,繁中句型取同一種禁忌珠寶的既有寫法、名字取 GGPK 天賦名;再跑一次為空', () => {
    const tradeStats = [
      { id: 'explicit.stat_2460506030|1', text: 'Allocates Foo if you have the matching modifier on Forbidden Flame' },
      { id: 'explicit.stat_1190333629|3154', text: 'Allocates Instruments of Justice if you have the matching modifier on Forbidden Flesh' },
      { id: 'explicit.stat_2460506030|9', text: 'Allocates Nobody if you have the matching modifier on Forbidden Flame' }
    ]
    const passives = [{ en: 'Instruments of Justice', zh: '正義之儀' }]
    const plan = planForbiddenNotables({ enStats, zhStats, tradeStats, passives })
    const ref = 'Allocates Instruments of Justice if you have the matching modifier on Forbidden Flesh'
    expect(plan.newStats).toEqual([{ ref, better: 0, en: [{ string: ref }], zh: [{ string: '若禁忌血肉上有符合的詞綴，配置 正義之儀' }], ids: { explicit: ['explicit.stat_1190333629|3154'] } }])
    expect(plan.rejects.map((r: any) => r.id)).toEqual(['explicit.stat_2460506030|9'])
    const out = parseRows(applyStatPlan(toFile(enStats), 'en', { newStats: plan.newStats }))
    expect(planForbiddenNotables({ enStats: out, zhStats, tradeStats, passives }).newStats).toEqual([])
  })

  it('天賦英文名對到兩個繁中名 → 拒收', () => {
    const tradeStats = [{ id: 'explicit.stat_2460506030|5', text: 'Allocates Twin if you have the matching modifier on Forbidden Flame' }]
    const plan = planForbiddenNotables({ enStats, zhStats, tradeStats, passives: [{ en: 'Twin', zh: '雙' }, { en: 'Twin', zh: '對' }] })
    expect(plan.newStats).toEqual([])
    expect(plan.rejects.map((r: any) => r.id)).toEqual(['explicit.stat_2460506030|5'])
  })
})

describe('planOtherTradeTexts(規則 27:交易站同一個 id 的另一句資料沒有)', () => {
  const stat = (ref: string, matchers: any[], ids: any = { explicit: ['explicit.stat_1'] }) => ({ ref, better: 1, matchers, trade: { ids } })
  const enStats = [
    stat('Slaying in your Maps #%', [{ string: 'Slaying in your Maps #% increased' }, { string: 'Slaying in your Maps #% reduced', negate: true }]),
    stat('Area contains a Box', [{ string: 'Area contains a Box' }], { explicit: ['explicit.stat_2'] }),
    stat('Fast #%', [{ string: 'Fast #%' }], { explicit: ['explicit.stat_3'] }),
    stat('Fast in Maps #%', [{ string: 'Fast in Maps #%' }], { explicit: ['explicit.stat_3'] })
  ]
  const zhStats = [
    stat('Slaying in your Maps #%', [{ string: '你地圖中擊殺增加 #%' }, { string: '你地圖中擊殺減少 #%', negate: true }]),
    stat('Area contains a Box', [{ string: '區域含有箱子' }], { explicit: ['explicit.stat_2'] }),
    stat('Fast #%', [{ string: '快 #%' }], { explicit: ['explicit.stat_3'] }),
    stat('Fast in Maps #%', [{ string: '地圖中快 #%' }], { explicit: ['explicit.stat_3'] })
  ]
  const tradeStats = [
    { id: 'explicit.stat_1', text: 'Slaying in your Maps #% increased' },
    { id: 'explicit.stat_1', text: 'Slaying #% increased' },
    { id: 'explicit.stat_2', text: 'Area contains a Box' },
    { id: 'explicit.stat_2', text: 'Your Maps contain # Boxes' },
    { id: 'explicit.stat_3', text: 'Fast #%' },
    { id: 'explicit.stat_3', text: 'Fast in Maps #%' }
  ]
  const ggpkNew = [
    { key: 'a|1|#|stat_descriptions.txt|0', en: 'Slaying {0}% increased', zh: '擊殺增加 {0}%' },
    { key: 'b|#|stat_descriptions.txt|0', en: 'Your Maps contain {0} Boxes', zh: '你的地圖含有 {0} 個箱子' }
  ]

  it('另一句在 GGPK 找得到、資料沒有 → 中英都加上,旗標照對得上的那句,標 superseded', () => {
    const plan = planOtherTradeTexts({ enStats, zhStats, tradeStats, ggpkNew })
    expect(plan.adds).toEqual([
      { lang: 'en', ref: 'Slaying in your Maps #%', matcher: { string: 'Slaying #% increased', superseded: true } },
      { lang: 'cmn-Hant', ref: 'Slaying in your Maps #%', matcher: { string: '擊殺增加 #%', superseded: true } }
    ])
  })

  it('數字個數不同的拒收;另一句已是別條詞綴寫法的不加', () => {
    const plan = planOtherTradeTexts({ enStats, zhStats, tradeStats, ggpkNew: [...ggpkNew, { key: 'c|#|stat_descriptions.txt|0', en: 'Fast in Maps {0}%', zh: '地圖中快 {0}%' }] })
    expect(plan.rejects.map((r: any) => [r.ref, r.reason])).toEqual([['Area contains a Box', '數字個數不同'], ['Fast #%', '已是別條詞綴的寫法']])
    expect(plan.adds.map((a: any) => a.ref)).toEqual(['Slaying in your Maps #%', 'Slaying in your Maps #%'])
  })

  it('套用後重跑為空', () => {
    const plan = planOtherTradeTexts({ enStats, zhStats, tradeStats, ggpkNew })
    const en = parseRows(applyStatPlan(toFile(enStats), 'en', plan))
    const zh = parseRows(applyStatPlan(toFile(zhStats), 'cmn-Hant', plan))
    expect(planOtherTradeTexts({ enStats: en, zhStats: zh, tradeStats, ggpkNew }).adds).toEqual([])
  })
})

describe('planTimelessJewels(規則 28:永恆珠寶征服者名取 GGPK 表)', () => {
  const ggpkNew = [{
    key: 'local_unique_jewel_alternate_tree_version local_unique_jewel_alternate_tree_seed local_unique_jewel_alternate_tree_keystone local_unique_jewel_alternate_tree_internal_revision|2 # # #|stat_descriptions.txt|0',
    en: 'Commanded leadership over {1} warriors under {2}\nPassives in radius are Conquered by the {0}',
    zh: '{2}指揮領導超過{1}名戰士\n範圍內的天賦臣服於{0}'
  }]
  const old = { string: '艾古亞指揮領導超過 # 戰士\n範圍內的天賦臣服於卡魯', advanced: '艾古亞指揮領導超過 # 戰士(艾古亞-萊基亞塔)\n範圍內的天賦臣服於卡魯' }
  const zh = () => [stat('Commanded leadership over # warriors under Akoya', [old])]

  it('句型多一個「名」、名稱取征服者表,進階句在名稱後加「(...)」,舊句被取代', () => {
    const p = planTimelessJewels({ zhStats: zh(), ggpkNew, conquerors: [{ en: 'Akoya', zh: '艾古亞' }] })
    expect(p.adds).toEqual([{ lang: 'cmn-Hant', ref: 'Commanded leadership over # warriors under Akoya', matcher: { string: '艾古亞指揮領導超過#名戰士\n範圍內的天賦臣服於卡魯', advanced: '艾古亞(...)指揮領導超過#名戰士\n範圍內的天賦臣服於卡魯' }, supersedes: [old.string] }])
  })

  it('征服者表沒有這個名字 → 拒收、不改', () => {
    const p = planTimelessJewels({ zhStats: zh(), ggpkNew, conquerors: [] })
    expect(p.adds).toEqual([])
    expect(p.rejects).toHaveLength(1)
  })

  const factions = { 2: { en: 'Karui', zh: '卡魯' } }
  const kiloava = { id: 'explicit.pseudo_timeless_jewel_kiloava', text: 'Commanded leadership over # warriors under Kiloava' }
  it('陣營名有給 GGPK 表就用它,不沿用資料現行句的舊譯', () => {
    const old2 = { string: '艾古亞指揮領導超過#名戰士\n範圍內的天賦臣服於卡魯族', advanced: '艾古亞(...)指揮領導超過#名戰士\n範圍內的天賦臣服於卡魯族' }
    const p = planTimelessJewels({ zhStats: [stat('Commanded leadership over # warriors under Akoya', [old2])], ggpkNew, conquerors: [{ en: 'Akoya', zh: '艾古亞' }], factions })
    expect(p.adds.map(a => a.matcher.string)).toEqual(['艾古亞指揮領導超過#名戰士\n範圍內的天賦臣服於卡魯'])
    expect(p.adds[0].supersedes).toEqual([old2.string])
  })

  it('交易站有、資料沒有的征服者 → 新增一列,兩語照 GGPK 句型', () => {
    const p = planTimelessJewels({ zhStats: [], enStats: [], ggpkNew, conquerors: [{ en: 'Kiloava', zh: '基洛阿瓦' }], factions, tradeStats: [kiloava] })
    expect(p.newStats).toEqual([{
      ref: kiloava.text, better: 0, ids: { explicit: [kiloava.id] },
      en: [{ string: 'Commanded leadership over # warriors under Kiloava\nPassives in radius are Conquered by the Karui', advanced: 'Commanded leadership over # warriors under Kiloava(...)\nPassives in radius are Conquered by the Karui' }],
      zh: [{ string: '基洛阿瓦指揮領導超過#名戰士\n範圍內的天賦臣服於卡魯', advanced: '基洛阿瓦(...)指揮領導超過#名戰士\n範圍內的天賦臣服於卡魯' }]
    }])
  })

  it('交易站沿用舊名(renames)→ 兩語補遊戲顯示的新名、ref 與 id 不動', () => {
    const oldEn = { string: 'Commanded leadership over # warriors under Kiloava\nPassives in radius are Conquered by the Karui' }
    const p = planTimelessJewels({ zhStats: [stat(kiloava.text, [{ string: '舊' }])], enStats: [stat(kiloava.text, [oldEn])], ggpkNew, conquerors: [{ en: 'Akoya', zh: '艾古亞' }], factions, tradeStats: [kiloava], renames: { Kiloava: 'Akoya' } })
    expect(p.adds.map(a => [a.lang, a.ref, a.matcher.string])).toEqual([
      ['cmn-Hant', kiloava.text, '艾古亞指揮領導超過#名戰士\n範圍內的天賦臣服於卡魯'],
      ['en', kiloava.text, 'Commanded leadership over # warriors under Akoya\nPassives in radius are Conquered by the Karui']
    ])
    expect(p.newStats).toEqual([])
  })

  it('陣營表缺這個版本、或與英文現行句的陣營不同 → 拒收並寫原因,不默默跳過', () => {
    const p1 = planTimelessJewels({ zhStats: [], ggpkNew, conquerors: [{ en: 'Kiloava', zh: '基洛阿瓦' }], factions: {}, tradeStats: [kiloava] })
    expect(p1.newStats).toEqual([])
    expect(p1.rejects.map(r => r.reason)).toEqual(['GGPK 缺陣營名(version 2)'])
    const en = [stat(kiloava.text, [{ string: 'Commanded leadership over # warriors under Kiloava\nPassives in radius are Conquered by the Karui' }])]
    const p2 = planTimelessJewels({ zhStats: [stat(kiloava.text, [{ string: '舊' }])], enStats: en, ggpkNew, conquerors: [{ en: 'Kiloava', zh: '基洛阿瓦' }], factions: { 2: { en: 'Vaal', zh: '瓦爾' } }, tradeStats: [kiloava] })
    expect(p2.adds).toEqual([])
    expect(p2.rejects.map(r => r.reason)).toEqual(['GGPK 陣營名 Vaal 與英文現行句不同'])
  })
})

describe('planMergeDuplicates + applyStatPlan merge(規則 30:同一句的兩列併成 id 多的那列)', () => {
  const fixed = (m: any[]) => stat('Socketed Gems are Supported by Level # X', m, { explicit: ['explicit.indexable_support_1'] })
  const random = (m: any[]) => stat('Socketed Gems are Supported by Level # X (Random Support Gem)', m, { explicit: ['explicit.indexable_support_1', 'explicit.effect_9'] })
  const en = () => [fixed([{ string: 'Socketed Gems are Supported by Level # X' }]), random([{ string: 'Socketed Gems are Supported by Level # X', advanced: 'Socketed Gems are Supported by Level # X(...)', superseded: true }, { string: 'Socketed Gems are Supported by Level # X Support' }])]
  const zh = () => [fixed([{ string: '插槽中寶石被等級 # 的X輔助' }]), random([{ string: '插槽中的寶石被等級 # 的 X 輔助' }])]

  it('英文現行句相同、id 是子集 → 併進 id 多的那列;兩語都刪掉 from 列,寫法以 superseded 搬過去', () => {
    const { merge } = planMergeDuplicates({ enStats: en(), zhStats: zh() })
    expect(merge).toEqual([{ from: 'Socketed Gems are Supported by Level # X', into: 'Socketed Gems are Supported by Level # X (Random Support Gem)' }])
    const outZh = parseRows(applyStatPlan(toFile(zh()), 'cmn-Hant', { merge }))
    expect(outZh.map(r => r.ref)).toEqual(['Socketed Gems are Supported by Level # X (Random Support Gem)'])
    expect(outZh[0].matchers).toEqual([{ string: '插槽中的寶石被等級 # 的 X 輔助' }, { string: '插槽中寶石被等級 # 的X輔助', superseded: true }])
    const outEn = parseRows(applyStatPlan(toFile(en()), 'en', { merge }))
    expect(outEn).toHaveLength(1)
    expect(outEn[0].matchers.at(-1)).toEqual({ string: 'Socketed Gems are Supported by Level # X', superseded: true })
  })

  it('id 不是子集、ref 也不是「+ (Random Support Gem)」配對,或繁中只有一列 → 不併', () => {
    const other = stat('Y', [{ string: 'Socketed Gems are Supported by Level # X' }, { string: 'y' }], { explicit: ['explicit.indexable_support_2', 'explicit.effect_9'] })
    expect(planMergeDuplicates({ enStats: [en()[0], other], zhStats: [zh()[0], stat('Y', [{ string: 'y' }])] }).merge).toEqual([])
    expect(planMergeDuplicates({ enStats: en(), zhStats: [zh()[1]] }).merge).toEqual([])
  })

  it('ref 是「+ (Random Support Gem)」配對時 id 不是子集也併,id 取聯集;同一 ref 重複的群組整組併掉', () => {
    const fixedOld = stat('Socketed Gems are Supported by Level # X', [{ string: 'Socketed Gems are Supported by Level # X' }], { explicit: ['explicit.stat_old'] })
    const enIn = [fixedOld, en()[1]]
    const { merge } = planMergeDuplicates({ enStats: enIn, zhStats: zh() })
    expect(merge).toEqual([{ from: fixedOld.ref, into: en()[1].ref }])
    expect(parseRows(applyStatPlan(toFile(enIn), 'en', { merge }))[0].trade.ids.explicit).toEqual(['explicit.indexable_support_1', 'explicit.effect_9', 'explicit.stat_old'])
    const group = (s: any) => ({ resolve: { strat: 'trivial-merge' }, stats: [s, s] })
    const g = planMergeDuplicates({ enStats: [group(en()[0]), en()[1]], zhStats: [group(zh()[0]), zh()[1]] })
    expect(g.merge).toEqual(merge)
    const out = parseRows(applyStatPlan(toFile([group(zh()[0]), zh()[1]]), 'cmn-Hant', { merge: g.merge }))
    expect(out.map(r => r.ref)).toEqual([en()[1].ref])
    expect(out[0].matchers.filter((m: any) => m.string === '插槽中寶石被等級 # 的X輔助')).toHaveLength(1)
  })

  it('better 不同、連鎖(into 也要併走)→ 不併', () => {
    const [a, b] = en()
    expect(planMergeDuplicates({ enStats: [{ ...a, better: -1 }, b], zhStats: zh() }).merge).toEqual([])
    // a → b(a 的現行句在 b)、b → c(b 的現行句「… X Support」在 c,a 的不在)= 連鎖:a 不併,只留 b → c
    const c = stat('C', [{ string: 'Socketed Gems are Supported by Level # X Support' }], { explicit: ['explicit.indexable_support_1', 'explicit.effect_9', 'explicit.effect_10'] })
    const zhC = [...zh(), stat('C', [{ string: 'c' }])]
    expect(planMergeDuplicates({ enStats: [a, b, c], zhStats: zhC }).merge).toEqual([{ from: b.ref, into: 'C' }])
  })

  it('同一輪掛到 from 列的 id 一起搬進 into,不跟著被刪', () => {
    const merge = [{ from: 'Socketed Gems are Supported by Level # X', into: 'Socketed Gems are Supported by Level # X (Random Support Gem)' }]
    const out = parseRows(applyStatPlan(toFile(en()), 'en', { merge, extra: { 'Socketed Gems are Supported by Level # X': { implicit: ['implicit.effect_9'] } } }))
    expect(out[0].trade.ids).toEqual({ explicit: ['explicit.indexable_support_1', 'explicit.effect_9'], implicit: ['implicit.effect_9'] })
  })
})

describe('planFlagMerge(規則 31:flag-merge 的旗標句補進數值列)', () => {
  const group = (val: any[], flag: any[]) => ({ resolve: { strat: 'flag-merge', kind: ['value', 'flag'] }, stats: [stat('V #', val), stat('V 20', flag)] })
  it('旗標句與數值列的寫法不同形 → 帶 value 補進數值列;同形(含只差 +)不補', () => {
    const zh = [group([{ string: '你凍結的敵人增加 #% 承受傷害' }], [{ string: '被你冰凍的敵人額外承受 20% 傷害', value: 20 }])]
    expect(planFlagMerge({ enStats: [], zhStats: zh }).adds).toEqual([{ lang: 'cmn-Hant', ref: 'V #', matcher: { string: '被你冰凍的敵人額外承受 20% 傷害', value: 20, superseded: true } }])
    const en = [group([{ string: '#% to Maximum Effect of Shock' }], [{ string: '+40% to Maximum Effect of Shock', value: 40 }])]
    expect(planFlagMerge({ enStats: en, zhStats: [] }).adds).toEqual([])
  })
})

describe('planIndexableSkills(規則 32:交易站新上架的隨機技能寶石等級)', () => {
  const ggpkNew = [{ key: 'random_skill_gem_level_+_level random_skill_gem_level_+_index|1|# #|stat_descriptions.txt|0', en: '+{0} to Level of all {1} Gems', zh: '全部 {1} 寶石等級 +{0}' }]
  const trade = [{ id: 'explicit.indexable_skill_288', text: '+# to Level of all Arcane Link Gems' }]
  it('資料沒有這個 id → 新增一列,兩語照 GGPK 句型、進階句名稱後加「(...)」', () => {
    expect(planIndexableSkills({ enStats: [], tradeStats: trade, ggpkNew, skills: [{ en: 'Arcane Link', zh: '連結：秘能' }] }).newStats).toEqual([{
      ref: '+# to Level of all Arcane Link Gems (Random Skill Gem)', better: 1, ids: { explicit: ['explicit.indexable_skill_288'] },
      en: [{ string: '# to Level of all Arcane Link Gems', advanced: '# to Level of all Arcane Link(...) Gems' }],
      zh: [{ string: '全部 連結：秘能 寶石等級 #', advanced: '全部 連結：秘能(...) 寶石等級 #' }]
    }])
  })
  it('已有這個 id 不新增;英文名對到兩個繁中名 → 拒收', () => {
    const have = [stat('x', [{ string: 'x' }], { explicit: ['explicit.indexable_skill_288'] })]
    expect(planIndexableSkills({ enStats: have, tradeStats: trade, ggpkNew, skills: [{ en: 'Arcane Link', zh: '甲' }] }).newStats).toEqual([])
    expect(planIndexableSkills({ enStats: [], tradeStats: trade, ggpkNew, skills: [{ en: 'Arcane Link', zh: '甲' }, { en: 'Arcane Link', zh: '乙' }] }).rejects).toHaveLength(1)
    const plain = [stat('+# to Level of all Arcane Link Gems', [{ string: '# to Level of all Arcane Link Gems' }], { explicit: ['explicit.stat_9'] })]
    expect(planIndexableSkills({ enStats: plain, tradeStats: trade, ggpkNew, skills: [{ en: 'Arcane Link', zh: '甲' }] }).rejects.map(r => r.reason)).toEqual(['英文句已是別條詞綴的寫法'])
  })
})

describe('planFixedCase(規則 29:寫死數值的句子只差大小寫)', () => {
  const ggpkNew = [{ key: 'local_chance_to_bleed_on_crit_50%|#|stat_descriptions.txt|0', en: '50% chance to cause Bleeding on Critical Strike', zh: '暴擊時有 50% 機率造成流血' }]
  it('只差大小寫 → 補帶 value 的寫法、標 superseded', () => {
    const en = [stat('#% chance to Cause Bleeding on Critical Strike', [{ string: '#% chance to Cause Bleeding on Critical Strike' }])]
    expect(planFixedCase({ enStats: en, ggpkNew }).adds).toEqual([{ lang: 'en', ref: '#% chance to Cause Bleeding on Critical Strike', matcher: { string: '50% chance to cause Bleeding on Critical Strike', value: 50, superseded: true } }])
  })
  it('逐字相同(解析器本來就接得住)→ 不補', () => {
    const en = [stat('#% chance to cause Bleeding on Critical Strike', [{ string: '#% chance to cause Bleeding on Critical Strike' }])]
    expect(planFixedCase({ enStats: en, ggpkNew }).adds).toEqual([])
  })
})

describe('planDropNoIdStats(規則 33:刪掉沒有交易站 id 的聖甲蟲與區域詞綴)', () => {
  const rows = [
    { ...stat('Scarabs dropped in your Maps have #% increased chance to be Titanic Scarabs', [{ string: 'x' }], {}) },
    { ...stat("Area contains an additional Smuggler's Cache", [{ string: 'y' }], {}), fromAreaMods: 'yes' },
    stat('Grants Level # Vengeance Skill', [{ string: 'z' }], {}),
    stat('Scarabs dropped in Area are Titanic', [{ string: 'w' }])
  ]
  // 失敗代表:使用者裁定刪除的列沒被刪,或刪到別的列(沒 id 的其他列、有 id 的聖甲蟲列)
  it('只挑沒有 id 的聖甲蟲列與區域列', () => {
    expect(planDropNoIdStats({ enStats: rows }).drop.sort()).toEqual(["Area contains an additional Smuggler's Cache", 'Scarabs dropped in your Maps have #% increased chance to be Titanic Scarabs'])
  })
  // 失敗代表:applyStatPlan 沒有整列刪掉(兩語都要刪,索引才不會指到不存在的列)
  it('applyStatPlan 整列刪掉、其他列不動', () => {
    const out = parseRows(applyStatPlan(toFile(rows), 'en', { drop: planDropNoIdStats({ enStats: rows }).drop }))
    expect(out.map(r => r.ref)).toEqual(['Grants Level # Vengeance Skill', 'Scarabs dropped in Area are Titanic'])
  })
  // 失敗代表:同 ref 另一列 / 群組成員有 id 也被整個刪掉(審查第 1 輪)
  it('同一個 ref 只要有一筆有 id 就不刪(頂層兩列、trivial-merge 群組)', () => {
    const ref = 'Scarabs dropped in your Maps have #% increased chance to be Titanic Scarabs'
    const twin = [stat(ref, [{ string: 'a' }], {}), stat(ref, [{ string: 'b' }])]
    expect(planDropNoIdStats({ enStats: twin }).drop).toEqual([])
    const group = [{ resolve: { strat: 'trivial-merge' }, stats: [stat(ref, [{ string: 'a' }], {}), stat(ref, [{ string: 'b' }])] }]
    expect(planDropNoIdStats({ enStats: group }).drop).toEqual([])
  })
  // 失敗代表:交易站拿掉 id 後刻意留下空清單的列(只解析)被當成「沒有 id」刪掉(3.30.0.9 瑪文邀請的區域固定詞綴)
  it('類型鍵還在(空清單)的列不刪;沒有任何類型鍵的照刪', () => {
    const kept = [
      { ...stat('Modifiers to Item Quantity will affect the number of encounter rewards dropped by #% of their value', [{ string: 'e' }], { implicit: [] }), fromAreaMods: 'yes' },
      { ...stat("Area contains an additional Smuggler's Cache", [{ string: 'y' }], {}), fromAreaMods: 'yes' }
    ]
    expect(planDropNoIdStats({ enStats: kept }).drop).toEqual(["Area contains an additional Smuggler's Cache"])
  })
  // 失敗代表:同一輪 fill / extra 正要補上 id 的列被刪(這是它唯一能恢復的路)
  it('同一輪要補 id 的 ref 不刪', () => {
    expect(planDropNoIdStats({ enStats: rows, keep: ["Area contains an additional Smuggler's Cache"] }).drop)
      .toEqual(['Scarabs dropped in your Maps have #% increased chance to be Titanic Scarabs'])
  })
  // 失敗代表:繁中檔沒跟著刪(兩語列數不一致)
  it('繁中檔同樣整列刪掉', () => {
    const out = parseRows(applyStatPlan(toFile(rows), 'cmn-Hant', { drop: planDropNoIdStats({ enStats: rows }).drop }))
    expect(out.map(r => r.ref)).toEqual(['Grants Level # Vengeance Skill', 'Scarabs dropped in Area are Titanic'])
  })
})

describe('planSharedZh(規則 35:不同詞綴共用同一句繁中)', () => {
  const A = { explicit: ['explicit.stat_A'] }
  const B = { explicit: ['explicit.stat_B'] }
  const S = '若禁忌血肉上有符合的詞綴，配置 守護者'
  // 失敗代表:舊名那條(superseded)沒被丟,現行那條被誤丟
  it('T1 一條現行、一條 superseded 共用同句 → 丟 superseded 那條的這句', () => {
    const zhStats = [
      stat('Allocates Guardian if you have the matching modifier on Forbidden Flesh', [{ string: S }], A),
      stat('Allocates Warden if you have the matching modifier on Forbidden Flesh', [{ string: S, superseded: true }, { string: '其他寫法' }], B)
    ]
    const plan = planSharedZh({ enStats: [], zhStats, ggpkNew: [] })
    expect(plan.drops).toEqual([{ ref: zhStats[1].ref, string: S }])
  })

  const LR = '#% increased Life Recovery rate'
  const LG = '#% increased Life Regeneration rate'
  const SHARED = '增加 #% 生命恢復率'
  const zhLife = () => [stat(LR, [{ string: SHARED }], A), stat(LG, [{ string: SHARED }, { string: '增加 #% 生命回復率' }], B)]
  const enLife = () => [stat(LR, [{ string: LR }], A), stat(LG, [{ string: LG }], B)]
  const row = (id: string, en: string, zh = '增加 {0}% 生命恢復率') => ({ key: `${id}|1|#|stat_descriptions.txt|0`, en, zh, handlers: [] })
  // 失敗代表:沒依 GGPK 描述(只有 life_recovery 發出這句)判斷歸屬,或丟錯那條
  it('T2 兩條都現行、GGPK 只有其中一條的英文描述發出這句 → 丟另一條', () => {
    const ggpkNew = [row('life_recovery_rate_+%', '{0}% increased Life Recovery rate'), row('life_regeneration_rate_+%', '{0}% increased Life Regeneration rate', '增加 {0}% 生命回復率')]
    const plan = planSharedZh({ enStats: enLife(), zhStats: zhLife(), ggpkNew })
    expect(plan.drops).toEqual([{ ref: LG, string: SHARED }])
  })
  // 失敗代表:沒有英文證據的那條也被刪(可能只在別的描述檔同字)
  it('T2 對不上的那條英文在 GGPK 物品描述檔找不到 → 不刪、列入 ambiguous', () => {
    const plan = planSharedZh({ enStats: enLife(), zhStats: zhLife(), ggpkNew: [row('life_recovery_rate_+%', '{0}% increased Life Recovery rate')] })
    expect(plan.drops).toEqual([])
    expect(plan.ambiguous).toHaveLength(1)
  })
  // 失敗代表:撞名只比 string,刪到另一條唯一的進階寫法
  it('T7 有進階寫法時以進階寫法比對:string 相同但進階寫法不同不算撞名', () => {
    const zhStats = [stat('X', [{ string: S, advanced: S + '(...)' }], A), stat('Y', [{ string: S, superseded: true }, { string: '別句' }], B)]
    expect(planSharedZh({ enStats: [], zhStats, ggpkNew: [] }).drops).toEqual([])
  })
  // 失敗代表:刪光現行寫法、只剩舊句(正則頁沒有模板,摘要永遠不歸零)
  it('T8 刪完沒有現行寫法 → 不刪、列入 ambiguous', () => {
    const ggpkNew = [row('life_recovery_rate_+%', '{0}% increased Life Recovery rate'), row('life_regeneration_rate_+%', '{0}% increased Life Regeneration rate', '增加 {0}% 生命回復率')]
    const zhStats = [stat(LR, [{ string: SHARED }], A), stat(LG, [{ string: SHARED }, { string: '舊', superseded: true }], B)]
    const plan = planSharedZh({ enStats: enLife(), zhStats, ggpkNew })
    expect(plan.drops).toEqual([])
    expect(plan.ambiguous).toHaveLength(1)
  })
  // 失敗代表:全部都是舊句的撞名沒有出現在報告
  it('T9 共用的全部是舊句 → 不刪、列入 ambiguous', () => {
    const zhStats = [stat('X', [{ string: S, superseded: true }, { string: 'a' }], A), stat('Y', [{ string: S, superseded: true }, { string: 'b' }], B)]
    const plan = planSharedZh({ enStats: [], zhStats, ggpkNew: [] })
    expect(plan.drops).toEqual([])
    expect(plan.ambiguous).toHaveLength(1)
  })
  // 失敗代表:兩條都對得上時硬丟一條(會弄壞其中一條詞綴)
  it('T3 GGPK 兩條都對得上 → 不丟、列入 ambiguous', () => {
    const ggpkNew = [row('life_recovery_rate_+%', '{0}% increased Life Recovery rate'), row('life_regeneration_rate_+%', '{0}% increased Life Regeneration rate')]
    const plan = planSharedZh({ enStats: enLife(), zhStats: zhLife(), ggpkNew })
    expect(plan.drops).toEqual([])
    expect(plan.ambiguous).toHaveLength(1)
  })
  it('T3 GGPK 沒有資料 → 不丟、列入 ambiguous', () => {
    const plan = planSharedZh({ enStats: enLife(), zhStats: zhLife(), ggpkNew: [] })
    expect(plan.drops).toEqual([])
    expect(plan.ambiguous).toHaveLength(1)
  })
  // 失敗代表:旗標群組(本來就是同一句的兩種寫法)被當成衝突
  it('T4 兩條在同一個 flag-merge 群組列裡 → 不丟、也不算 ambiguous', () => {
    const zhStats = [{ resolve: { strat: 'flag-merge' }, stats: zhLife() }]
    const plan = planSharedZh({ enStats: enLife(), zhStats, ggpkNew: [row('life_recovery_rate_+%', '{0}% increased Life Recovery rate')] })
    expect(plan.drops).toEqual([])
    expect(plan.ambiguous).toEqual([])
  })
  // 失敗代表:同一句的重複列(同 ref)被當成兩條不同詞綴互丟
  it('T5 兩條 ref 相同 → 不理會', () => {
    const zhStats = [stat(LR, [{ string: SHARED }], A), stat(LR, [{ string: SHARED, superseded: true }, { string: '別句' }], B)]
    const plan = planSharedZh({ enStats: [], zhStats, ggpkNew: [] })
    expect(plan.drops).toEqual([])
    expect(plan.ambiguous).toEqual([])
  })
  // 失敗代表:丟掉後該詞綴一個寫法都不剩,解析器認不得它
  it('T6 丟掉會讓該詞綴一個 matcher 都不剩 → 不丟', () => {
    const zhStats = [stat('Allocates Guardian', [{ string: S }], A), stat('Allocates Warden', [{ string: S, superseded: true }], B)]
    expect(planSharedZh({ enStats: [], zhStats, ggpkNew: [] }).drops).toEqual([])
  })
})

describe('planPresenceForms(規則 36:頭目面前詞綴跟著基底詞綴的現行寫法)', () => {
  const BASE = '#% increased Life Regeneration rate'
  const U = 'While a Unique Enemy is in your Presence, ' + BASE
  const P = 'While a Pinnacle Atlas Boss is in your Presence, ' + BASE
  const drops = [{ ref: BASE, string: '增加 #% 生命恢復率' }]
  const base = () => stat(BASE, [{ string: '增加 #% 生命恢復率' }, { string: '增加 #% 生命回復率' }])
  // 失敗代表:基底改了現行寫法,頭目面前那條還停在舊句(或把 drops 要丟的舊句當成現行)
  it('P1 基底現行寫法有、頭目面前那條沒有 → 補上,supersedes 列出舊句(傳奇 / 巔峰兩種前綴)', () => {
    const zhStats = [
      base(),
      stat(U, [{ string: '在傳奇頭目面前時，增加 #% 生命恢復率' }]),
      stat(P, [{ string: '在巔峰頭目面前時，增加 #% 生命恢復率' }])
    ]
    expect(planPresenceForms({ zhStats, drops }).adds).toEqual([
      { lang: 'cmn-Hant', ref: U, matcher: { string: '在傳奇頭目面前時，增加 #% 生命回復率' }, supersedes: ['在傳奇頭目面前時，增加 #% 生命恢復率'] },
      { lang: 'cmn-Hant', ref: P, matcher: { string: '在巔峰頭目面前時，增加 #% 生命回復率' }, supersedes: ['在巔峰頭目面前時，增加 #% 生命恢復率'] }
    ])
  })
  // 失敗代表:旗標(negate)沒照基底那句
  it('P1 旗標 negate 照基底那句', () => {
    const zhStats = [
      stat(BASE, [{ string: '減少 #% 生命回復率', negate: true }]),
      stat(U, [{ string: '在傳奇頭目面前時，減少 #% 生命恢復率', negate: true }])
    ]
    const adds = planPresenceForms({ zhStats, drops: [] }).adds
    expect(adds).toHaveLength(1)
    expect(adds[0].matcher).toEqual({ string: '在傳奇頭目面前時，減少 #% 生命回復率', negate: true })
    expect(adds[0].supersedes).toEqual(['在傳奇頭目面前時，減少 #% 生命恢復率'])
  })
  // 失敗代表:已經一致還重複補
  it('P2 已經一致 → 沒有 adds', () => {
    const zhStats = [base(), stat(U, [{ string: '在傳奇頭目面前時，增加 #% 生命回復率' }])]
    expect(planPresenceForms({ zhStats, drops }).adds).toEqual([])
  })
  // 失敗代表:找不到基底還硬補
  it('P3 資料裡沒有基底 ref → 沒有 adds', () => {
    const zhStats = [stat(U, [{ string: '在傳奇頭目面前時，增加 #% 生命恢復率' }])]
    expect(planPresenceForms({ zhStats, drops }).adds).toEqual([])
  })
})

describe('applyStatPlan dropMatchers(規則 35:刪掉被別條詞綴共用的舊句)', () => {
  const rows = () => [
    stat('A', [{ string: 'x' }, { string: 'y' }]),
    { resolve: { strat: 'trivial-merge' }, stats: [stat('B', [{ string: 'x' }, { string: 'z' }]), stat('B2', [{ string: 'q' }])] },
    stat('C', [{ string: 'x' }, { string: 'y' }])
  ]
  // 失敗代表:沒刪到(含群組列裡的 stat),或動到別的 matcher / 別列
  // 失敗代表:同一句、進階寫法不同的兩個寫法被一起刪
  it('D4 指定 advanced 時只刪 string 與 advanced 都相同的那個寫法', () => {
    const input = toFile([stat('A', [{ string: 'x', advanced: 'x1' }, { string: 'x', advanced: 'x2' }])])
    const out = parseRows(applyStatPlan(input, 'cmn-Hant', { dropMatchers: [{ ref: 'A', string: 'x', advanced: 'x1' }] }))
    expect(out[0].matchers).toEqual([{ string: 'x', advanced: 'x2' }])
  })
  it('D1 刪掉指定 ref 的那個 matcher(含群組列),其他逐字不變', () => {
    const input = toFile(rows())
    const out = applyStatPlan(input, 'cmn-Hant', { dropMatchers: [{ ref: 'A', string: 'x' }, { ref: 'B', string: 'x' }] })
    const exp: any[] = rows()
    exp[0].matchers = [{ string: 'y' }]
    exp[1].stats[0].matchers = [{ string: 'z' }]
    expect(parseRows(out)).toEqual(exp)
    // C 列(沒被點名)的原文逐字相同
    expect(out.split(/\r?\n/)[2]).toBe(input.split(/\r?\n/)[2])
  })
  // 失敗代表:刪到一個 matcher 都不剩,詞綴解析不到
  it('D2 不會刪到一個 matcher 都不剩', () => {
    const input = toFile([stat('A', [{ string: 'x' }]), stat('C', [{ string: 'y' }])])
    expect(parseRows(applyStatPlan(input, 'cmn-Hant', { dropMatchers: [{ ref: 'A', string: 'x' }] }))).toEqual(parseRows(input))
  })
  // 失敗代表:沒有計畫卻改寫了檔案
  it('D3 dropMatchers 是空的 → 檔案逐字相同', () => {
    const input = toFile(rows())
    expect(applyStatPlan(input, 'cmn-Hant', { dropMatchers: [] })).toBe(input)
  })
})
