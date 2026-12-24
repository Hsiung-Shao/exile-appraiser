import * as fs from 'node:fs'
import * as path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { AUGMENT_DATA_BY_AUGMENT, GROUPED_AUGMENTS, init, type BaseType } from '@/assets/data'
import { parseClipboard } from '@/parser'
import { augmentEffectValues, buildEditorItems } from '@/parser/augment-builder'
import { ItemCategory } from '@/parser/meta'
import { setHostOptions } from '@/parser/host-options'
import { __testExports } from '@/parser/Parser'
import { avg } from '@/parser/utils'
import { DATA_DIR, setupTests } from './vitest.setup'

/**
 * 2026-12-24 符文效果整張由 GGPK 重建(規則 P37)後的全量守門:選單上的句子要跟遊戲印的一樣,
 * 把那句放回剪貼簿要認得出是哪一顆。句子對照的是 GGPK 1.0.1.1(不是資料自己)。
 */
const all = (): BaseType[] => {
  const walk = (o: any): BaseType[] => Array.isArray(o) ? o : Object.values(o).flatMap(walk)
  return walk(GROUPED_AUGMENTS)
}
const menu = (category: ItemCategory) => new Map(buildEditorItems(all(), category).map(e => [e.refName, e]))

describe.each([['cmn-Hant', '物品種類: ', '稀有度: 稀有', '插槽: ', '物品等級: 82'], ['en', 'Item Class: ', 'Rarity: Rare', 'Sockets: ', 'Item Level: 82']])('%s', (lang, cls, rarity, sockets, level) => {
  beforeAll(async () => { setupTests({ language: lang }); await init(lang) })

  it('整張選單沒有剩下的 #、除錯字串、負的「增加」', () => {
    const lines = Object.values(ItemCategory).flatMap(c => [...menu(c).values()].map(e => e.displayString))
    expect(lines.length).toBeGreaterThan(2500)
    expect(lines.filter(s => /#|shouldn't|undefined|NaN|增加-|-\d+(\.\d+)?% (increased|more)/.test(s))).toEqual([])
  })

  it('每顆符文、每個部位:選單的句子放回剪貼簿,認回同一顆且沒有未解析', () => {
    // 每個部位一件稀有底材(爪沒有一般底材;效果與其他武術武器相同)
    const bases = new Map<string, string>()
    for (const l of fs.readFileSync(path.join(DATA_DIR, lang, 'items.ndjson'), 'utf8').split('\n').filter(Boolean)) {
      const i = JSON.parse(l)
      if (i.namespace === 'ITEM' && i.craftable && !i.disc && !bases.has(i.craftable.category)) bases.set(i.craftable.category, i.name)
    }
    const wrong: string[] = []; const seen = new Set<string>()
    for (const c of Object.values(ItemCategory)) {
      for (const e of menu(c).values()) {
        const key = e.refName + e.displayString
        if (c === ItemCategory.Claw || seen.has(key)) continue
        seen.add(key)
        const r = parseClipboard([cls + 'x', rarity, 'X', bases.get(c)!, '--------', sockets + 'S ', '--------', level, '--------', ...e.displayString.split('\n').map(l => `${l} (rune)`)].join('\r\n'))
        const item = r.isOk() ? r.value : undefined
        const got = item?.augmentSockets?.augments.filter(Boolean).map(a => a!.displayString)
        if (item?.unknownModifiers.length !== 0 || got?.length !== 1 || got[0] !== e.displayString) wrong.push(`${c} ${key} => ${item ? JSON.stringify(got) : 'ERR'}`)
      }
    }
    expect(seen.size).toBeGreaterThan(350)
    expect(wrong).toEqual([])
  })
})

describe('釘住幾句(GGPK 1.0.1.1 / 實機樣本)', () => {
  const read = (n: number) => fs.readFileSync(path.join(import.meta.dirname, 'docs', `issue-${n}.cmn-Hant.txt`), 'utf8')
  const socketed = (text: string) => {
    const r = parseClipboard(text)
    if (r.isErr()) throw new Error(String(r.error))
    return r.value.augmentSockets!.augments.map(a => a && a.refName)
  }
  /** #139 的手套換成別的符文行與插槽數 */
  const gloves = (count: number, ...lines: string[]) => read(139).replace('插槽: S ', '插槽: ' + 'S '.repeat(count)).replace('+110暈眩和異常狀態門檻 (rune)', lines.map(l => `${l} (rune)`).join('\r\n'))

  beforeAll(async () => { setupTests({ language: 'cmn-Hant' }); await init('cmn-Hant') })

  it.each([
    ['Lesser Desert Rune', ItemCategory.Staff, '獲得等同於傷害12%的額外火焰傷害'], // 1.0 以前是 6%
    ['Greater Stone Rune', ItemCategory.Gloves, '110暈眩和異常狀態門檻'], // 1.0 以前只有「暈眩門檻」
    ['Lesser Rebirth Rune', ItemCategory.Helmet, '每秒回復0.35%生命'] // GGPK 存的是每分鐘 21
  ])('選單 %s(%s)= %s', (name, category, text) => {
    expect(menu(category).get(name)!.displayString).toBe(text)
  })

  it('#139 手套上的「+110暈眩和異常狀態門檻」認出高階岩石符文', () => {
    expect(socketed(read(139))).toEqual(['Greater Stone Rune'])
  })

  it('只看這個部位的數值:單顆魔力符文、小數、同一顆放兩個、減少類放兩個', () => {
    expect(socketed(gloves(1, '+30最大魔力'))).toEqual(['Mind Rune'])
    expect(socketed(gloves(3, '每秒回復1.35%生命'))).toEqual(Array(3).fill('Greater Rebirth Rune'))
    expect(socketed(gloves(2, '+100最大魔力'))).toEqual(['Perfect Mind Rune', 'Perfect Mind Rune'])
  })

  /** 一顆符文在這個部位的效果:rune id → 印出來的數值 */
  const effectsOf = (refName: string, category: ItemCategory) => {
    const lines = AUGMENT_DATA_BY_AUGMENT[refName]!.filter(e => e.categories.includes(category))
    const values = augmentEffectValues(lines.map(e => ({ string: e.baseStat, values: e.values })))
    return lines.map((e, i) => [e.id, avg(values[i])] as const)
  }
  const sum = (refNames: string[], category: ItemCategory) => {
    const total = new Map<string, number>()
    for (const [id, v] of refNames.flatMap(n => effectsOf(n, category))) total.set(id, Number(((total.get(id) ?? 0) + v).toFixed(4)))
    return total
  }
  const identify = (total: Map<string, number>, category: ItemCategory, sockets: number) => __testExports.determineAugments(
    [...total].map(([id, value]) => ({ stat: { trade: { ids: { rune: [id] } } }, sources: [{ contributes: { value } }] })) as any, category, sockets).map(a => a.refName)

  // 失敗代表:兩顆符文有同一條效果(遊戲加總成一行)時認不出來,插槽被當成空的、真正的符文詞綴在查詢裡不見
  it('任兩顆有共同效果的符文放在一起:認出兩顆以內、加總相同的組合', () => {
    const wrong: string[] = []; let pairs = 0
    for (const category of Object.values(ItemCategory)) {
      const names = [...menu(category).keys()]
      for (const [i, a] of names.entries()) for (const b of names.slice(i)) {
        const ids = new Set(effectsOf(a, category).map(([id]) => id))
        if (!effectsOf(b, category).some(([id]) => ids.has(id))) continue
        const total = sum([a, b], category)
        if ([...total.values()].includes(0)) continue // 正負抵銷,遊戲不印那一行
        pairs++
        const got = identify(total, category, 2)
        const same = got.length > 0 && got.length <= 2 && [...sum(got, category)].every(([id, v]) => total.get(id) === v) && sum(got, category).size === total.size
        if (!same) wrong.push(`${category} ${a} + ${b} => ${got}`)
      }
    }
    expect(pairs).toBeGreaterThan(3000)
    expect(wrong).toEqual([])
  })

  it('不超過插槽數:弩兩格「50% 能量、減少 25% 精魂」是兩顆不同的符文,不是五顆', () => {
    const total = sum(['Idol of the Martyr', 'Greater Rune of Tithing'], ItemCategory.Crossbow)
    expect(identify(total, ItemCategory.Crossbow, 2).toSorted()).toEqual(['Greater Rune of Tithing', 'Idol of the Martyr'])
    expect(identify(total, ItemCategory.Crossbow, 1)).toEqual([])
  })

  // 審查(2026-12-24):認不出來 → 插槽被當成全空 → 自動套用已儲存的符文,物品上真正的兩條詞綴從查詢裡不見
  it('兩格權杖放兩顆共用一條詞綴的符文、又有已儲存的符文:兩顆都認得、原本的詞綴留著', () => {
    setupTests({ language: 'cmn-Hant' }); setHostOptions({ savedAugments: { all: ['Robust Rune', 'Robust Rune'] } })
    const text = read(200).replace('插槽: S ', '插槽: S S ').replace(/你存在範圍中盟友-20%全元素抗性 \(rune\)\r\n.*\(rune\)/, '增加100%召喚物的號令技能造成的傷害 (rune)\r\n減少30%號令技能的魔力消耗效用 (rune)')
    const item = parseClipboard(text)._unsafeUnwrap()
    expect(item.augmentSockets!.augments.map(a => a?.refName).toSorted()).toEqual(['Idol of the Pharisee', "Xipocado's Soul Core of Dominion"])
    expect(item.statsByType.filter(s => /rune/.test(s.type)).map(s => [s.type, s.sources[0].contributes?.value])).toEqual([['rune', 100], ['rune', -30]])
    setupTests({ language: 'cmn-Hant' })
  })

  it.each([
    ['湊不出來(詞綴放大了符文效果)', 2, '+52%冰冷抗性'], ['格數不夠', 1, '+28%火焰抗性']
  ])('%s:不自動套用已儲存的符文,物品上的詞綴留著', (_n, count, line) => {
    setupTests({ language: 'cmn-Hant' }); setHostOptions({ savedAugments: { all: ['Greater Iron Rune', 'Greater Iron Rune'] } })
    const types = (text: string) => parseClipboard(text)._unsafeUnwrap().statsByType.filter(s => /rune/.test(s.type)).map(s => s.type)
    expect(types(gloves(count, line).replace('稀有度: 傳奇', '稀有度: 稀有'))).toEqual(['rune'])
    expect(types(gloves(count, '完全沒看過的新符文效果 7').replace('稀有度: 傳奇', '稀有度: 稀有'))).toEqual([]) // 新賽季的新符文:整行未解析,也不是空插槽
    // 對照:真的是空插槽才套用
    expect(types(gloves(count, line).replace('稀有度: 傳奇', '稀有度: 稀有').replace(/.*\(rune\)\r\n--------\r\n/, ''))).toEqual(['added-rune'])
    setupTests({ language: 'cmn-Hant' })
  })

  // 失敗代表:只比平均值,27至45(平均 36)認成 32至40 的兩顆完美符文
  it('「附加#至#」兩端都要對', () => {
    const bow = (...lines: string[]) => ['物品種類: 弓', '稀有度: 稀有', 'X', '粗製弓', '--------', '插槽: S S S ', '--------', '物品等級: 82', '--------', ...lines.map(l => `${l} (rune)`)].join('\r\n')
    expect(socketed(bow('附加27至45冰冷傷害'))).toEqual(Array(3).fill('Greater Glacial Rune'))
    expect(socketed(bow('附加20至27火焰傷害')).filter(Boolean).toSorted()).toEqual(['Desert Rune', 'Greater Desert Rune'])
  })

  it('對不起來的數值不硬湊', () => {
    expect(socketed(gloves(1, '+31最大魔力'))).toEqual([null])
  })
})

it('數值依效果順序取用:沒有 # 的句子佔一格;另一組效果(不同組或數值剛好相同)從頭取', () => {
  const values = (...e: Array<[string, number[]]>) => augmentEffectValues(e.map(([string, values]) => ({ string, values })))
  expect(values(['造成流血', [1, 4, 8, 5]], ['附加#至#', [1, 4, 8, 5]], ['#生命', [1, 4, 8, 5]])).toEqual([[1], [4, 8], [5]])
  expect(values(['#生命', [5]], ['#魔力', [5]], ['#力量', [7]])).toEqual([[5], [5], [7]])
})
