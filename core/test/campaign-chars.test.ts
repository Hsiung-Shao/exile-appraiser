// 章節助手分角色(2026-12-23,使用者:任務獎勵依角色計算,不能混在一起):一次登入 = 一個角色、猜錯整段搬回、存檔接續
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it } from 'vitest'
import { flattenGuide, type GuideData } from '../src/campaign/guide'
import { todoItems, type GuideLogEvent } from '../src/campaign/todo'
import { createCharTracker, curChar, emptyTodo, GUIDE_CHARS_MAX, mergeScan, newChar, normTodo, todoDone, type CharTracker, type TodoSave } from '../src/campaign/chars'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const g = JSON.parse(fs.readFileSync(path.join(root, 'data/poe2/campaign/guide.json'), 'utf8')) as GuideData
const steps = flattenGuide(g, { leagueStart: true, bandit: 'kill', library: false })
const items = todoItems(g, steps)
const key = (zh: string) => items.find(x => x.text?.zh?.startsWith(zh))!.key
const RAVEN = key('鴉鈴'); const LUTE = key('魯特琴')

let n = 0
beforeEach(() => { n = 0 })
const at = () => `2026/12/12 ${String(Math.floor(n / 3600)).padStart(2, '0')}:${String(Math.floor(n / 60) % 60).padStart(2, '0')}:${String(n++ % 60).padStart(2, '0')}`
const area = (a: string): GuideLogEvent => ({ k: 'area', area: a, pos: n * 100, at: at() })
const login = (a: string): GuideLogEvent => ({ k: 'area', area: a, login: n * 100, pos: n * 100 + 50, at: at() })
const go = (s: string) => s.split(' ').map(area)
const lv = (name: string, level: number): GuideLogEvent => ({ k: 'level', name, cls: '僧侶', level, pos: n * 100, at: at() })
const seen = (name: string): GuideLogEvent => ({ k: 'name', name, pos: n * 100, at: at() })
const points = (): GuideLogEvent => ({ k: 'points', set: false, pos: n * 100, at: at() })
const make = (s: TodoSave = emptyTodo(), resume = false) => createCharTracker(g, steps, items, s, { resume, head: 'H' })
const feed = (t: CharTracker, ...ev: Array<GuideLogEvent | GuideLogEvent[]>) => { for (const e of ev.flat()) t.apply(e) }
const by = (t: CharTracker, name: string | null) => t.save('r').chars.find(c => c.name === name)

/** 甲:起點走到 G1_11 拿 2 點;乙:新角色 */
const both = (t: CharTracker) => feed(t,
  login('G1_1'), lv('甲', 2), go('G1_town G1_2 G1_4 G1_5 G1_6 G1_7 G1_8 G1_11'), points(), area('G1_town'),
  login('G1_1'), lv('乙', 2), area('G1_town'))

describe('分角色', () => {
  it('新角色從頭開始,原本的角色照留;切回去接著算', () => {
    const t = make()
    both(t)
    expect(t.cur).toMatchObject({ name: '乙', level: 2, auto: [key('農場主人')] })
    expect(by(t, '甲')!.auto).toContain(RAVEN)
    // 兩隻都停在同一個城鎮:先猜最近玩的乙,升級後發現是甲 → 這次登入整段改算給甲
    feed(t, login('G1_town'), go('G1_11 G1_12 G1_13_1 G1_13_2 G1_14 G1_15 G1_town'), points())
    expect(t.cur!.name).toBe('乙')
    feed(t, lv('甲', 14))
    expect(t.cur).toMatchObject({ name: '甲', level: 14 })
    expect(by(t, '甲')!.auto).toEqual(expect.arrayContaining([RAVEN, LUTE]))
    expect(by(t, '乙')).toMatchObject({ level: 2, auto: [key('農場主人')], step: { act: 1 } })
  })
  it('同一次登入裡重進起點(實例重開)不是新角色', () => {
    const t = make()
    feed(t, login('G1_1'), area('G1_1'), lv('甲', 2), go('G1_town G1_1 G1_town'))
    expect(t.save('r').chars).toHaveLength(1)
  })
  it('還沒離開起點就回選角畫面:同一隻接著玩;隔了別的角色 = 新角色', () => {
    const t = make()
    feed(t, login('G1_1'), login('G1_1'))
    expect(t.save('r').chars).toHaveLength(1)
    feed(t, lv('甲', 2), area('G1_town'), login('G1_1'))
    expect(t.save('r').chars).toHaveLength(2)
    expect(t.cur).toMatchObject({ name: null, level: 1, auto: [] })
  })
  it('登入地點認角色:最後的城鎮或藏身處;還沒走到那一章的不可能', () => {
    const t = make()
    feed(t, login('G1_1'), lv('甲', 2), go('G1_town G2_1 G2_town G3_town HideoutFelled'), login('G1_1'), lv('乙', 2), area('G1_town'))
    feed(t, login('HideoutFelled'))
    expect(t.cur!.name).toBe('甲')
    feed(t, login('G1_town'))
    expect(t.cur!.name).toBe('乙')
    feed(t, login('G2_town'))
    expect(t.cur!.name).toBe('甲')
  })
  it('死亡訊息也能認;沒看過的名字 = 另一隻,剛才猜的還原', () => {
    const t = make()
    both(t)
    feed(t, login('G1_town'), seen('甲'))
    expect(t.cur!.name).toBe('甲')
    const before = by(t, '乙')
    feed(t, login('G1_town'), go('G1_2 G1_4'), lv('丙', 5))
    expect(t.cur).toMatchObject({ name: '丙', level: 5, step: { act: 1 } })
    expect(by(t, '乙')).toEqual(before)
  })
  it('刪掉重練同名角色:升 2 級的是新的,舊的不留', () => {
    const t = make()
    both(t)
    feed(t, login('G1_1'), lv('甲', 2))
    expect(t.save('r').chars.filter(c => c.name === '甲')).toHaveLength(1)
    expect(t.cur!.auto).toEqual([])
  })
  it('手動打勾跟著角色;認錯時這次登入點的一起搬', () => {
    const t = make()
    both(t)
    feed(t, login('G1_town'))
    t.toggle([LUTE], true, at())
    expect(todoDone(t.cur, LUTE)).toBe(true)
    feed(t, lv('甲', 14))
    expect(by(t, '甲')!.manual).toEqual({ [LUTE]: true })
    expect(by(t, '乙')!.manual).toEqual({})
    t.toggle([RAVEN], false, at())
    expect(todoDone(t.cur, RAVEN)).toBe(false)
    t.toggle([RAVEN], true, at())
    expect(by(t, '甲')!.manual).toEqual({ [LUTE]: true })
  })
  it('已經看到名字:切去別隻只是看,遊戲有動靜就回來,兩邊都不變', () => {
    const t = make()
    both(t)
    feed(t, login('G1_town'), area('G1_11'), lv('甲', 14))
    const yi = by(t, '乙')!
    t.pick(yi.id, true)
    expect(t.cur!.name).toBe('乙')
    t.toggle([LUTE], true, at())
    expect(by(t, '甲')).toMatchObject({ level: 14, manual: {} })
    feed(t, area('G1_12'))
    expect(t.cur).toMatchObject({ name: '甲', level: 14 })
    expect(by(t, '乙')).toEqual({ ...yi, manual: { [LUTE]: true } })
  })
  it('玩家自己選角色:正在玩 = 這次登入改算給它;遊戲沒開 = 只是看', () => {
    const t = make()
    both(t)
    feed(t, login('G1_town'), go('G1_11 G1_12 G1_13_1 G1_13_2 G1_14 G1_15 G1_town'), points())
    t.pick(by(t, '甲')!.id, true)
    expect(t.cur!.auto).toContain(LUTE)
    expect(by(t, '乙')!.auto).not.toContain(RAVEN)
    const s = t.save('r')
    const v = make(s)
    v.pick(by(v, '乙')!.id, false)
    expect(v.cur!.name).toBe('乙')
    expect(v.save('r').open!.id).toBe(by(v, '甲')!.id)
  })
})

describe('存檔', () => {
  it('重開程式:從這次登入重放,結果相同;之後才認出來一樣搬得回去', () => {
    const t = make()
    both(t)
    const start = n * 100
    const session = [login('G1_town'), ...go('G1_11 G1_12 G1_13_1 G1_13_2 G1_14 G1_15 G1_town'), points()]
    feed(t, session)
    const s = normTodo(JSON.parse(JSON.stringify(t.save('r'))))
    expect(s.open!.pos).toBe(start)
    const u = make(s, true)
    feed(u, session)
    expect(u.save('r')).toEqual(t.save('r'))
    feed(u, lv('甲', 14))
    expect(by(u, '甲')!.auto).toContain(LUTE)
    expect(by(u, '乙')!.auto).toEqual([key('農場主人')])
  })
  it('玩家自己跳進度 / 從第 1 章開始:重開後不被記錄拉回來;其他角色不動', () => {
    const t = make()
    const ev = [login('G1_1'), lv('甲', 2), ...go('G1_town G1_2')]
    feed(t, ev)
    const ptr = steps.findIndex(x => x.step.area === 'G2_1')
    t.move(ptr, at())
    const u = make(t.save('r'), true)
    feed(u, ev)
    expect(u.ptr).toBe(ptr)
    u.reset(at())
    expect(u.cur).toMatchObject({ name: '甲', auto: [], manual: {} })
    const w = make(u.save('r'), true)
    feed(w, ev)
    expect(w.ptr).toBe(0)
    expect(w.cur!.auto).toEqual([])
  })
  it('重讀過之後,跳進度的同一秒內發生的事不會被丟掉', () => {
    const t = make()
    const ev = [login('G1_1'), lv('甲', 2), ...go('G1_town G1_2')]
    feed(t, ev)
    const u = make(t.save('r'), true)
    feed(u, ev)
    u.replayed()
    const now = ev.at(-1)!.at
    u.move(steps.findIndex(x => x.step.area === 'G1_4'), now)
    feed(u, { ...login('G1_1'), at: now }, { ...lv('丙', 2), at: now })
    expect(u.save('r').chars.map(c => c.name)).toEqual(['甲', '丙'])
    // 存檔再重讀也一樣:位置比時間準
    const v = make(u.save('r'), true)
    expect(v.save('r').open!.pos).toBe(u.save('r').open!.pos)
  })
  it('從頭開始之後打的勾,再跳一次進度也不會不見(認錯角色搬過去時)', () => {
    const t = make()
    both(t)
    feed(t, login('G1_town'), go('G1_2 G1_4'))
    t.reset(at())
    feed(t, go('G1_1 G1_town G1_2'))
    const got = [...t.cur!.auto]
    expect(got.length).toBeGreaterThan(0)
    t.move(steps.findIndex(x => x.step.area === 'G1_11'), at())
    feed(t, lv('甲', 14))
    expect(t.cur).toMatchObject({ name: '甲', auto: got, step: { act: 1 } })
  })
  it('跳到很遠的進度後重讀:還沒換區拿到的天賦點不亂勾', () => {
    const t = make()
    const ev = [login('G1_1'), lv('甲', 2)]
    feed(t, ev)
    t.move(steps.findIndex(x => x.act === 3), at())
    const u = make(t.save('r'), true)
    feed(u, ev)
    u.replayed()
    const p = points()
    feed(t, p); feed(u, p)
    expect(u.cur!.auto).toEqual(t.cur!.auto)
    expect(u.cur!.auto).toEqual([])
  })
  it('從頭重掃:手動打勾照留;記錄裡已經沒有的角色照留;資料改版就清掉打勾', () => {
    const t = make()
    both(t)
    t.toggle([RAVEN], true, at())
    const old = t.save('r')
    old.chars.push(newChar('2025/01/01 00:00:00', { name: '丁', auto: [RAVEN], step: { act: 3, i: 1 } }))
    n = 0
    const scan = make()
    both(scan)
    const m = mergeScan(scan.save('r'), old)
    expect(m.chars.find(c => c.name === '乙')!.manual).toEqual({ [RAVEN]: true })
    expect(m.chars.find(c => c.name === '丁')!.auto).toEqual([RAVEN])
    const m2 = mergeScan(scan.save('r2'), old)
    expect(m2.chars.find(c => c.name === '乙')!.manual).toEqual({})
    expect(m2.chars.find(c => c.name === '丁')).toMatchObject({ auto: [], step: { act: 3, i: 1 } })
  })
  it(`最多 ${GUIDE_CHARS_MAX} 個,先丟最久沒玩的;壞值不進來`, () => {
    const t = make()
    for (let i = 0; i < GUIDE_CHARS_MAX + 3; i++) feed(t, login('G1_1'), lv(`c${i}`, 2), area('G1_town'))
    const s = t.save('r')
    expect(s.chars).toHaveLength(GUIDE_CHARS_MAX)
    expect(curChar(s)!.name).toBe(`c${GUIDE_CHARS_MAX + 2}`)
    expect(s.chars.some(c => c.name === 'c0')).toBe(false)
    expect(normTodo({ cur: 'x', chars: [{ id: 5 }, { id: 'a', auto: ['x', '1:2:0'], manual: { '1:2:0': 'y' }, level: 999 }], open: { id: 'zz' } }))
      .toEqual({ rev: '', cur: null, chars: [newChar('a', { auto: ['1:2:0'] })], open: null })
    expect(normTodo(null)).toEqual(emptyTodo())
  })
  it('舊版只有一份進度:第一個認不出的角色沿用', () => {
    const t = createCharTracker(g, steps, items, emptyTodo(), { resume: false, head: '', first: { act: 4, i: 0 } })
    feed(t, login('HideoutFelled'))
    expect(t.cur!.step!.act).toBe(4)
  })
})
