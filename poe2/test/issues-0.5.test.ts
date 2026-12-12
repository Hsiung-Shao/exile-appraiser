import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { init } from '@/assets/data'
import { parseClipboard } from '@/parser'
import type { ParsedItem } from '@/parser/ParsedItem'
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

  it('1.0 普洛斯彼羅之幣:後綴「- 背刺」的魔法名稱認得底材(名稱格式依國際服掛單 typeLine,繁中沒有實機樣本)', () => {
    const r = parseClipboard(['物品種類: 硬幣', '稀有度: 魔法', '普洛斯彼羅之幣 - 背刺', '--------', '物品等級: 22', '--------',
      '{ 後綴 "- 背刺"(階層：1) }', '擊中有47(35-50)%機率無視敵人的物理傷害減免', '--------', '已汙染', ''].join('\r\n'))
    const item = r._unsafeUnwrap()
    expect(item.info.refName).toBe("Prospero's Coin")
    expect(item.category).toBe('AssassinCoin')
    expect(unknownOf(item)).toEqual([])
  })
})
