import * as fs from 'node:fs'
import * as path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { GROUPED_AUGMENTS, init, type BaseType } from '@/assets/data'
import { parseClipboard } from '@/parser'
import { augmentEffectValues, buildEditorItems } from '@/parser/augment-builder'
import { ItemCategory } from '@/parser/meta'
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

  it('對不起來的數值不硬湊', () => {
    expect(socketed(gloves(1, '+31最大魔力'))).toEqual([null])
  })
})

it('數值依效果順序取用:沒有 # 的句子佔一格;另一組效果(不同組或數值剛好相同)從頭取', () => {
  const values = (...e: Array<[string, number[]]>) => augmentEffectValues(e.map(([string, values]) => ({ string, values })))
  expect(values(['造成流血', [1, 4, 8, 5]], ['附加#至#', [1, 4, 8, 5]], ['#生命', [1, 4, 8, 5]])).toEqual([[1], [4, 8], [5]])
  expect(values(['#生命', [5]], ['#魔力', [5]], ['#力量', [7]])).toEqual([[5], [5], [7]])
})
