import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { init, ITEM_BY_REF } from '@/assets/data'
import { parseClipboard } from '@/parser'
import { isArmourOrWeaponOrCaster } from '@/parser/Parser'
import type { ParsedItem } from '@/parser/ParsedItem'
import { createPresets } from '../src/index'
import { setupTests } from './vitest.setup'

/** GitHub issue 的 PoE2 實機剪貼簿(繁中客戶端)。資料由 scripts/poe2-season 補,不手改。 */
const HERE = path.dirname(fileURLToPath(import.meta.url))
const read = (name: string): ParsedItem => {
  const r = parseClipboard(fs.readFileSync(path.join(HERE, 'docs', name), 'utf8'))
  if (r.isErr()) throw new Error(`解析失敗:${r.error}`)
  return r.value
}
const unknownOf = (item: ParsedItem): string[] => item.unknownModifiers.map(u => u.text)
const rollsOf = (item: ParsedItem, ref: string): number[] =>
  item.statsByType.filter(s => s.stat.ref === ref).flatMap(s => s.sources.map(x => x.stat.roll?.value as number))

beforeAll(async () => {
  setupTests({ language: 'cmn-Hant' })
  await init('cmn-Hant')
})

describe('PoE2 GitHub issue 的實機文字', () => {
  it('#24 血石項鍊「+3全部法術技能等級」(數字移到前面的新寫法)解析成原詞綴、數值 3', () => {
    const item = read('issue-24.cmn-Hant.txt')
    expect(unknownOf(item)).toEqual([])
    expect(rollsOf(item, '# to Level of all Spell Skills')).toEqual([3])
  })

  it('#25 單挑法杖:符文與工藝的「+1全部法術技能等級」、「+5全部冰冷法術技能等級」都解析得到', () => {
    const item = read('issue-25.cmn-Hant.txt')
    expect(unknownOf(item)).toEqual([])
    expect(rollsOf(item, '# to Level of all Spell Skills').sort()).toEqual([1, 1])
    expect(rollsOf(item, '# to Level of all Cold Spell Skills')).toEqual([5])
  })

  it('#66 卡瑪薩頭冠「+2全部召喚物技能等級」解析成原詞綴(回報沒附原文,樣本只有詞綴行取自標題;同 #24 的寫法,v0.3.12 起已修)', () => {
    const item = read('issue-66.cmn-Hant.txt')
    expect(unknownOf(item)).toEqual([])
    expect(rollsOf(item, '# to Level of all Minion Skills')).toEqual([2])
  })

  it('#3 史瓦林「賦予技能: 舉盾」(不帶等級的寫法,譯名與帶等級的「賦予技能: 等級 # 舉盾」一致)不再是未解析;這條沒有交易站 id,不進篩選(同舊譯名)', () => {
    const item = read('issue-3.cmn-Hant.txt')
    expect(unknownOf(item)).toEqual([])
    expect(item.statsByType.map(s => s.stat.ref)).toContain('Grants Skill: Level # Cast on Block')
  })
  it('#114 秘傳十字弓「有 #% 機率會使融合技能的投射物數量變為兩倍」(GGPK 還沒有繁中,取台服交易站寫法)、#115 不死之握(1.0 新傳奇)', () => {
    const bow = read('issue-114.cmn-Hant.txt')
    expect(unknownOf(bow)).toEqual([])
    expect(rollsOf(bow, '#% chance to double Projectiles of Merging Skills')).toEqual([19])
    const wand = read('issue-115.cmn-Hant.txt')
    expect(wand.info.refName).toBe('Grasp of Undeath')
    expect(unknownOf(wand)).toEqual([])
  })

  it('#116 #118 同 #114;#117 單挑法杖「賦予技能: 等級 # 法術回音」(台服交易站寫法)', () => {
    for (const n of [116, 117, 118]) expect(unknownOf(read(`issue-${n}.cmn-Hant.txt`)), `#${n}`).toEqual([])
    const r = rollsOf(read('issue-117.cmn-Hant.txt'), 'Grants Skill: Level # Spellslinger')
    expect(r).toEqual([14])
  })

  it('午夜護鏈(1.0 底材換成麻布腰帶):送物品身上的底材,不是舊版的生皮腰帶', () => {
    const item = read('belt-midnight-braid.cmn-Hant.txt')
    expect(unknownOf(item)).toEqual([])
    expect(item.info.refName).toBe('Midnight Braid')
    expect(item.info.unique!.base).toBe('Linen Belt')
  })

  it('歪曲護身符「配置薩恩冠軍」(1.0 新天賦)解析得到、查詢送圖 id;改名的天賦新名對到現在的圖 id,不再查成別的天賦', () => {
    const item = read('report-twisted-amulet-sarn.cmn-Hant.txt')
    expect(unknownOf(item)).toEqual([])
    const values = (i: ParsedItem) => i.statsByType.filter(s => s.stat.ref === 'Allocates #').flatMap(s => s.sources.map(x => x.stat.translation.value))
    expect(values(item)).toEqual([45177, 43370])
    const text = fs.readFileSync(path.join(HERE, 'docs/report-twisted-amulet-sarn.cmn-Hant.txt'), 'utf8')
    // 1.0 前:乘勝追擊 = 6229、完成任務(61601)叫真實之擊;氣勢有一個已失效的舊圖 id 63579
    for (const [name, id] of [['乘勝追擊', 45013], ['細劍', 6229], ['完成任務', 61601], ['氣勢', 44765], ['拷問者的快感', 18357]] as const) {
      const r = parseClipboard(text.replace('薩恩冠軍', name))._unsafeUnwrap()
      expect(unknownOf(r), name).toEqual([])
      expect(values(r), name).toEqual([45177, id])
    }
  })

  it('#101 骸骨法杖 / #102 艾尼尊的衝鋒「#%更多法術傷害」(1.0 新詞綴,三個 stat 同一句)解析得到、交易站 id 三個都掛', () => {
    for (const [name, rolls] of [['issue-101.cmn-Hant.txt', [9, 21]], ['issue-102.cmn-Hant.txt', [38]]] as const) {
      const item = read(name)
      expect(unknownOf(item)).toEqual([])
      expect(rollsOf(item, '#% more Spell Damage').sort((a, b) => a - b)).toEqual(rolls)
      const ids = item.statsByType.find(s => s.stat.ref === '#% more Spell Damage')!.stat.trade.ids as Record<string, string[]>
      expect(ids.explicit).toEqual(expect.arrayContaining(['explicit.stat_586295982', 'explicit.stat_2886964002', 'explicit.stat_3217704906']))
    }
  })

  it('#103 鉗咬陷阱(1.0.0.2 新武器種類陷阱):認得底材與類別、「賦予技能: 破片陷阱」只解析不進篩選', () => {
    const item = read('issue-103.cmn-Hant.txt')
    expect(item.info.refName).toBe('Clamping Trap')
    expect(item.category).toBe('Trap')
    expect(unknownOf(item)).toEqual([])
    expect(item.statsByType.map(s => s.stat.ref)).toContain('Grants Skill: Shrapnel Trap')
  })

  it.each([
    ['104', 'Siphoning Wand', 'Wand', ['#% more Spell Damage']],
    ['105', 'Brazier Trap', 'Trap', ['Grants Skill: Shrapnel Trap']],
    ['106', 'Hiltless', 'Two Hand Sword', []],
    ['107', 'Phantom Kris', 'Dagger', ['# to Maximum Darkness']],
    ['108', 'Condemned Talisman', 'Talisman', ['#% increased Effect of your Mark Skills']],
    ['109', 'Greentusk', 'One Hand Sword', ['Parried lasts for an additional # second']],
    ['110', 'Snare Trap', 'Trap', ['Grants Skill: Shrapnel Trap']]
  ])('#%s %s(1.0 開季回報):認得底材與類別、沒有未解析詞綴', (no, ref, category, refs) => {
    const item = read(`issue-${no}.cmn-Hant.txt`)
    expect(item.info.refName).toBe(ref)
    expect(item.category).toBe(category)
    expect(unknownOf(item)).toEqual([])
    expect(item.statsByType.map(s => s.stat.ref)).toEqual(expect.arrayContaining(refs))
  })

  it('#122 尖叉長矛:「照亮範圍增加15%」= 增加#%照亮範圍', () => {
    const item = read('issue-122.cmn-Hant.txt')
    expect(unknownOf(item)).toEqual([])
    const s = item.statsByType.find(s => s.stat.ref === '#% increased Light Radius')!
    expect(s.sources[0].contributes!.value).toBe(15)
  })

  it('#123 原罪:遊戲沒換掉的關鍵字標記「[Resistance|抗性]」照去掉標記的字解析', () => {
    const item = read('issue-123.cmn-Hant.txt')
    expect(unknownOf(item)).toEqual([])
    const s = item.statsByType.find(s => s.stat.ref === 'Chaos Resistance of Enemies in your Presence is 0')!
    expect(s.stat.trade.ids.explicit).toEqual(['explicit.stat_992803088'])
  })

  it('#123 同類:沒有顯示文字的標記「[關鍵字]」也只留裡面的字(自組文字,沒有實機樣本)', () => {
    const text = fs.readFileSync(path.join(HERE, 'docs/issue-123.cmn-Hant.txt'), 'utf8').replace('[Resistance|抗性]', '[抗性]')
    expect(text).toContain('混沌[抗性]為0')
    expect(unknownOf(parseClipboard(text)._unsafeUnwrap())).toEqual([])
  })

  it('#124 蒼白君主的號令:親和名稱後面的「(...)」不影響解析,兩條送對應選項(親和詞綴的第一份實機樣本)', () => {
    const item = read('issue-124.cmn-Hant.txt')
    expect(unknownOf(item)).toEqual([])
    expect(item.statsByType.map(s => [s.stat.ref, s.sources[0].contributes?.value])).toEqual([['Grants Lesser # Affinity', 19], ['Grants Moderate # Affinity', 12]])
  })

  it('1.0 換界石:屬性段第一行改成「怪物等級」,階級與怪群大小等屬性照樣讀到,查詢送階級 15', () => {
    const item = read('report-waystone-t15-1.0.cmn-Hant.txt')
    expect(unknownOf(item)).toEqual([])
    expect([item.mapTier, item.mapRevives, item.mapPackSize, item.mapItemRarity, item.mapMonsterRarity, item.mapEffectiveness, item.mapDropChance])
      .toEqual([15, 0, 21, 11, 23, 15, 85])
    const { presets } = createPresets(item, { language: 'cmn-Hant', realm: 'intl', league: 'Standard', currency: undefined, collapseListings: 'api', activateStockFilter: false, exact: false, useEn: true } as any)
    expect(presets[0].filters.mapTier).toEqual({ value: 15, disabled: false })
  })

  it('#131 #133 #141 #146 #149 箭袋後綴「有+#%滿溢機率穿透一個目標」(1.0 新寫法)', () => {
    for (const [n, v] of [[131, 21], [133, 12], [141, 18], [146, 100], [149, 100]] as const) {
      const item = read(`issue-${n}.cmn-Hant.txt`)
      expect(unknownOf(item)).toEqual([])
      expect(rollsOf(item, '#% chance to Pierce an Enemy')).toEqual([v])
    }
  })

  it('#132 碑牌詞綴文字夾著零寬空白也認得', () => {
    const item = read('issue-132.cmn-Hant.txt')
    expect(unknownOf(item)).toEqual([])
    expect(rollsOf(item, '#% increased Quantity of Expedition Logbooks dropped by Runic Monsters in Map')).toEqual([24])
  })

  it('#134 血肉坩堝「荒野湧浪咒(...)」= 隨機基石選項 32(Wildsurge Incantation)', () => {
    const item = read('issue-134.cmn-Hant.txt')
    expect(unknownOf(item)).toEqual([])
    const s = item.statsByType.find(s => s.stat.ref === "#(Ancestral Bond-Zealot's Oath)")!
    expect(s.sources[0].stat.roll?.value).toBe(32)
  })

  it('#135 信仰棱鏡「全部潛影撤離技能+2等級」= 選項 278(1.0.0.4.2 GGPK skillgemsforuniquestat,交易站還沒列出)', () => {
    const item = read('issue-135.cmn-Hant.txt')
    expect(unknownOf(item)).toEqual([])
    const s = item.statsByType.find(s => s.stat.ref === '# to Level of all # Skills')!
    expect(s.sources[0].stat.translation.value).toBe(278)
    expect(s.sources[0].contributes!.value).toBe(2)
  })

  it('#136 名稱後面的「‹3.6C›」不影響認物品(深淵之喚)', () => {
    const item = read('issue-136.cmn-Hant.txt')
    expect(item.info.refName).toBe('Abyssus')
    expect(unknownOf(item)).toEqual([])
  })

  it('#235 名稱後面的價格「=3.07E」不影響認物品(塔薩里奧的律動)', () => {
    const item = read('issue-235.cmn-Hant.txt')
    expect(item.info.refName).toBe("Tasalio's Rhythm")
    expect(unknownOf(item)).toEqual([])
  })

  it('#148 阿茲里的蔑視「10%的承受傷害會穿透能量護盾」', () => {
    const item = read('issue-148.cmn-Hant.txt')
    expect(unknownOf(item)).toEqual([])
    expect(rollsOf(item, '#% of Damage taken bypasses Energy Shield')).toEqual([10])
  })

  it('#138 戰士之血「效果期間內#%的承受傷害會補償為生命」', () => {
    const item = read('issue-138.cmn-Hant.txt')
    expect(unknownOf(item)).toEqual([])
    expect(rollsOf(item, '#% of Damage taken during effect Recouped as Life')).toEqual([29])
  })

  it('#139 #140 #143–#145 #147 囚籠猛獸(遊戲新譯名,GGPK 還沒有)認得', () => {
    for (const n of [139, 140, 143, 144, 145, 147]) {
      const item = read(`issue-${n}.cmn-Hant.txt`)
      expect(item.info.refName).toBe('Caged Mammoth')
      expect(unknownOf(item)).toEqual([])
    }
  })

  it('#129 秘傳十字弓固定詞綴「融合技能有#%機率會使投射物數量變為兩倍」(另一種實機寫法)送 implicit id;#130 硬幣(0.6.1 回報,目前認得)', () => {
    const bow = read('issue-129.cmn-Hant.txt')
    expect(unknownOf(bow)).toEqual([])
    const s = bow.statsByType.find(s => s.stat.ref === '#% chance to double Projectiles of Merging Skills')!
    expect(s.stat.trade.ids.implicit).toEqual(['implicit.stat_2523260499'])
    expect(s.sources[0].contributes!.value).toBe(20)
    const coin = read('issue-130.cmn-Hant.txt')
    expect(unknownOf(coin)).toEqual([])
  })

  it('陷阱(1.0.0.2 新武器種類):「插槽: S S」讀成兩個符文插槽,算武器', () => {
    const trap = read('issue-110.cmn-Hant.txt')
    expect(trap.augmentSockets?.current).toBe(2)
    expect(isArmourOrWeaponOrCaster(trap.category)).toBe('weapon')
  })

  it('#127 日落破滅、#128 懼吼:0.6.4 回報認不得的傳奇,目前認得、沒有未解析詞綴(只補樣本)', () => {
    for (const [n, ref] of [[127, 'Duskblight'], [128, 'Dreadroar']] as const) {
      const item = read(`issue-${n}.cmn-Hant.txt`)
      expect(item.info.refName, `#${n}`).toBe(ref)
      expect(unknownOf(item), `#${n}`).toEqual([])
    }
  })

  it('1.0「賦予 X 親和」:名稱還沒翻譯也認得,查詢送對應的選項 id(文字依台服交易站,沒有實機樣本)', () => {
    const item = parseClipboard(['物品種類: 珠寶', '稀有度: 傳奇', '巨光譜', '綠寶石', '--------', '物品等級: 80', '--------',
      '{ 傳奇詞綴 }', '賦予Moderate Flow Affinity', '{ 傳奇詞綴 }', '賦予Greater Impact Affinity', ''].join('\r\n'))._unsafeUnwrap()
    expect(unknownOf(item)).toEqual([])
    const { presets } = createPresets(item, { language: 'cmn-Hant', realm: 'intl', league: 'Standard', currency: undefined, collapseListings: 'api', activateStockFilter: false, exact: false, useEn: true } as any)
    const stats = presets.flatMap(p => p.stats).filter(s => s.tradeId.some(id => /3850797892|2541588780/.test(id)))
    expect(new Set(stats.map(s => JSON.stringify([s.tradeId, s.option?.value])))).toEqual(new Set([
      JSON.stringify([['explicit.stat_3850797892'], 44]), JSON.stringify([['explicit.stat_2541588780'], 5])]))
  })

  it('1.0 普洛斯彼羅之幣:後綴「- 背刺」的魔法名稱認得底材(名稱格式依國際服掛單 typeLine,繁中沒有實機樣本)', () => {
    const r = parseClipboard(['物品種類: 硬幣', '稀有度: 魔法', '普洛斯彼羅之幣 - 背刺', '--------', '物品等級: 22', '--------',
      '{ 後綴 "- 背刺"(階層：1) }', '擊中有47(35-50)%機率無視敵人的物理傷害減免', '--------', '已汙染', ''].join('\r\n'))
    const item = r._unsafeUnwrap()
    expect(item.info.refName).toBe("Prospero's Coin")
    expect(item.category).toBe('AssassinCoin')
    expect(unknownOf(item)).toEqual([])
  })

  it('大宗兌換代碼都在交易站清單裡(不在 → /exchange 回 400,整件查不到;1.0 拿掉整組傳承輔助寶石與傳承符文)', () => {
    const data = (f: string) => fs.readFileSync(path.join(HERE, '../../data/poe2', f), 'utf8')
    const ids = new Set(JSON.parse(data('trade/intl/static.json')).result.flatMap((g: any) => g.entries).map((e: any) => e.id))
    for (const lang of ['en', 'cmn-Hant']) {
      const rows = data(`${lang}/items.ndjson`).split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l))
      expect(rows.filter(r => r.tradeTag && !ids.has(r.tradeTag)).map(r => r.refName)).toEqual([])
    }
  })

  it('交易站通貨清單的每一種物品都認得(1.0 補:熔爐標記材料、瑟薇拉圖印、澤洛克寶庫鑰匙、遠古符文…)', () => {
    const entries = JSON.parse(fs.readFileSync(path.join(HERE, '../../data/poe2/trade/intl/static.json'), 'utf8')).result.flatMap((g: any) => g.entries).filter((e: any) => e.id !== 'sep')
    expect(entries.map((e: any) => e.text).filter((t: string) => !ITEM_BY_REF('ITEM', t) && !ITEM_BY_REF('GEM', t))).toEqual([])
  })

  it.each([
    ['君王鐵錠', 'Sovereign Iron', 'sovereign-iron'],
    ['澤洛克的寶庫鑰匙：祝福之絆', "Zarokh's Reliquary Key: Blessed Bonds", 'blessed-bonds'],
    ['瑟薇拉的第一圖印', "Sevira's First Signet", 'seviras-first-signet']
  ])('%s:認得物品、走大宗兌換', (zh, ref, tag) => {
    const item = parseClipboard(['物品種類: 可堆疊通貨', '稀有度: 通貨', zh, '--------', '堆疊數量: 1/10', '--------', '說明', ''].join('\r\n'))._unsafeUnwrap()
    expect(item.info.refName).toBe(ref)
    expect(item.info.tradeTag).toBe(tag)
  })

  it('熔爐標記與交易站沒有 id 的硬幣詞綴不再列為未解析(繁中文字依 GGPK,沒有實機樣本)', () => {
    const r = parseClipboard(['物品種類: 硬幣', '稀有度: 魔法', '普洛斯彼羅之幣 - 背刺', '--------', '物品等級: 22', '--------',
      '{ 前綴 "測試"(階層：1) }', '所有攻擊擊中獲得連擊', '{ 後綴 "- 背刺"(階層：1) }', '升級熔爐標記', ''].join('\r\n'))
    const unknown = unknownOf(r._unsafeUnwrap())
    expect(unknown).not.toContain('升級熔爐標記')
  })

  it('回報「技能石搜不到」毒蛇噬咬(v0.6.5 起認得):兩區各送自己的名稱,等級 / 品質 / 插槽照物品', () => {
    const item = read('report-viper-bite.cmn-Hant.txt')
    expect(item.info).toMatchObject({ namespace: 'GEM', refName: "Viper's Bite", name: '毒蛇噬咬' })
    expect(unknownOf(item)).toEqual([])
    expect(item).toMatchObject({ gemLevel: 19, quality: 20, gemSockets: { number: 5 } })
  })

  it('國際服交易站清單的每一顆技能石都認得(2026-12-14 補:巨狼之災、維里迪的指引、瑟薇拉的怨恨、賽拉斯的饑渴、梅吉諾德的驕傲)', () => {
    const groups = JSON.parse(fs.readFileSync(path.join(HERE, '../../data/poe2/trade/intl/items.json'), 'utf8')).result
    const gems = groups.find((g: any) => g.id === 'gem').entries.map((e: any) => e.type)
    expect(gems.length).toBeGreaterThan(1000)
    expect(gems.filter((t: string) => !ITEM_BY_REF('GEM', t) && !ITEM_BY_REF('ITEM', t))).toEqual([])
  })

  it('#288 固定詞綴「最後一擊時淨化」解析得到', () => {
    const item = read('issue-288.cmn-Hant.txt')
    expect(unknownOf(item)).toEqual([])
    expect(item.statsByType.map(s => s.stat.ref)).toContain('Purifies on Killing Blow')
  })

  it('#287 未鑑定傳奇的同名基底(緊繃十字弓 = Taut / Tense):取有傳奇的那一種,才選得到壁壘猛禽', () => {
    const item = read('issue-287.cmn-Hant.txt')
    expect(item.info.refName).toBe('Tense Crossbow')
    expect(ITEM_BY_REF('UNIQUE', 'Rampart Raptor')!.some(u => u.unique?.base === item.info.refName)).toBe(true)
    // 一般物品照舊用力量需求分辨
    const rare = (str: number) => parseClipboard(['物品種類: 十字弓', '稀有度: 稀有', '測試', '緊繃十字弓', '--------', `需求: 等級 1, ${str} 力量`, '--------', '物品等級: 80', ''].join('\r\n'))._unsafeUnwrap().info.refName
    expect([rare(45), rare(9)]).toEqual(['Taut Crossbow', 'Tense Crossbow'])
  })
})
