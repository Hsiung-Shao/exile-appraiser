/**
 * 章節助手分角色的端到端情境(2026-12-23 審查找到的):真的 Config 存檔 / 套用 + 真的 readGuideLog / GameLogWatcher,
 * 假的只有 IPC 與記憶體裡的 Client.txt。「主程式 + 瀏覽器預覽」= 兩個獨立模組實例互傳設定。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readGuideLog } from '../../main/src/guide-log'
import { GameLogWatcher } from '../../main/src/game-log'
import { todoRev, type GuideLogEvent } from '../../core/src/campaign/todo'
import type { GuideData } from '../../core/src/campaign/guide'
import type { GuideLogRequest } from '../../ipc/types'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const load = (g: string) => JSON.parse(fs.readFileSync(path.join(root, `data/${g}/campaign/guide.json`), 'utf8')) as GuideData
const g1 = load('poe1'); const g2 = load('poe2')
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
const SAVED = 420 // 存檔去抖 300 ms
vi.setConfig({ testTimeout: 20_000 }) // 要等好幾輪存檔去抖,電腦忙時 5 秒不夠

class MemLog {
  data = Buffer.alloc(0)
  constructor (s: string) { this.append(s) }
  append (s: string) { this.data = Buffer.concat([this.data, Buffer.from(s)]) }
  async size () { return this.data.length }
  async read (b: Buffer, p: number) { return this.data.copy(b, 0, p, Math.min(this.data.length, p + b.length)) }
  async close () {}
}
let sec = 0
beforeEach(() => { sec = 0 })
const T = () => { sec++; return `2026/12/12 04:${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')} 1` }
const gen = (...a: string[]) => a.map(x => `${T()} 2caa [DEBUG Client 1] Generating level 1 area "${x}" with seed 1\r\n`).join('')
const SELECT = () => `${T()} 3ef2 [INFO Client 1] [SCENE] Set Source [(unknown)]\r\n`
const OPEN = () => `${T()} ***** LOG FILE OPENING *****\r\n`
const lv = (n: string, l: number) => `${T()} 3ef2 [INFO Client 1] : ${n} (僧侶) 目前等級： ${l}\r\n${T()} 3ef2 [INFO Client 1] : Reached level ${l} in 0:1:2\r\n`
/** 甲:走到 G1_11 拿 2 點 */
const JIA = () => OPEN() + SELECT() + gen('G1_1') + lv('甲', 2) + gen('G1_town', 'G1_2', 'G1_4', 'G1_5', 'G1_6', 'G1_7', 'G1_8', 'G1_11') + `${T()} 3ef2 [INFO Client 1] : 你得到了 2 點天賦點數。\r\n` + gen('G1_town')
/** 乙:新角色,只進過城 */
const YI = () => SELECT() + gen('G1_1') + lv('乙', 2) + gen('G1_town')

interface Bus { ends: Array<{ recv: (c: string) => void }>, saves: string[], file: string | null }
const newBus = (): Bus => ({ ends: [], saves: [], file: null })
type Reader = (q: GuideLogRequest) => Promise<unknown>

async function app (name: string, o: { bus?: Bus, reader?: Reader | null, initial?: string | null, game?: 'poe1' | 'poe2' } = {}) {
  const bus = o.bus ?? newBus()
  vi.resetModules()
  let onCfg: (e: unknown) => void = () => {}
  const h: Record<string, unknown> = {
    loadConfig: async () => o.initial ?? null,
    saveConfig: async (c: string) => { bus.saves.push(name); bus.file = c; for (const x of bus.ends) if (x !== me) x.recv(c) },
    onConfigChanged: (cb: (e: unknown) => void) => { onCfg = cb; return () => {} },
    readGuideLog: async (q: GuideLogRequest) => o.reader ? await o.reader(q) : null
  }
  vi.doMock('../src/web/background/IPC', () => ({ Host: new Proxy(h, { get: (t, k) => k in t ? t[k as string] : () => undefined }) }))
  const cfg = await import('../src/web/Config')
  await cfg.initConfig()
  const st = await import('../src/web/overlay/guide-state')
  const td = await import('../src/web/overlay/guide-todo')
  const me = {
    cfg, st, td, h, bus,
    recv: (c: string) => { onCfg({ contents: c, source: 'x' }) },
    todo: () => cfg.AppConfig().campaignGuide.todo,
    char: (n: string | null) => td.guideChars.value.find(c => c.name === n),
    cur: () => td.guideChar.value?.name
  }
  bus.ends.push(me)
  const c = cfg.AppConfig()
  if (o.initial == null) { c.game = o.game ?? 'poe2'; c.overlayMode = true; c.campaignGuide.enabled = true }
  st.guideData.value = c.game === 'poe1' ? g1 : g2
  await sleep(20)
  return me
}
const reader = (f: MemLog, names = new Set<string>(), delay = 0): Reader => async (q) => {
  for (const n of q.names) names.add(n)
  const r = await readGuideLog(f, { start: () => q.start, isLine: () => false, names, from: q.from })
  if (delay) await sleep(delay)
  return structuredClone(r)
}
async function watching (f: MemLog, to: { td: { guideLogEvent: (e: GuideLogEvent) => void } }, names: Set<string>) {
  let change = () => {}
  const w = new GameLogWatcher({ open: async () => f, watch: (_p, _i, cb) => { change = cb; return () => {} }, onArea: () => {}, onGuide: e => { to.td.guideLogEvent(structuredClone(e)) }, guide: { start: () => 'G1_1', isLine: () => false, names } })
  await w.setTarget('x')
  return async (s: string) => { f.append(s); change(); await sleep(10) }
}

describe('瀏覽器預覽開著', () => {
  it('遊戲裡換新角色、選角色:預覽端不會用舊資料蓋回去;預覽端選角色 / 打勾主程式照做', async () => {
    const f = new MemLog(JIA()); const names = new Set<string>()
    const m = await app('main', { reader: reader(f, names) })
    await sleep(SAVED)
    const p = await app('preview', { bus: m.bus, initial: m.bus.file })
    const push = await watching(f, m, names)
    const jia = structuredClone(JSON.parse(JSON.stringify(m.char('甲'))))
    await push(YI())
    await sleep(SAVED * 2)
    expect([m.cur(), p.cur()]).toEqual(['乙', '乙'])
    expect(m.char('甲')).toEqual(jia)
    expect(m.bus.saves.filter(x => x === 'preview')).toEqual([])
    p.td.pickGuideChar(jia.id)
    await sleep(SAVED * 2)
    expect([m.cur(), p.cur(), m.cfg.AppConfig().campaignGuide.charName]).toEqual(['甲', '甲', '甲'])
    p.td.setGuideTodo(['1:2:0'], true)
    await sleep(SAVED * 2)
    expect([m.char('甲')!.manual, m.char('乙')!.manual]).toEqual([{ '1:2:0': true }, {}])
    // 打完勾仍停在看的那隻,第二個勾不會跑到乙
    expect([m.cur(), p.cur()]).toEqual(['甲', '甲'])
    p.td.setGuideTodo(['1:7:0'], true)
    p.st.guideJumpAct(4)
    await sleep(SAVED * 2)
    expect([m.cur(), p.cur(), m.char('甲')!.step!.act, m.st.guideProgress()!.act]).toEqual(['甲', '甲', 4, 4])
    expect(m.char('乙')!.manual).toEqual({})
    // 遊戲有動靜 → 回到正在玩的
    await push(gen('G1_2'))
    expect([m.cur(), m.char('乙')!.step!.act]).toEqual(['乙', 1])
  })
  it('遊戲關掉後選另一隻 = 只是看,兩隻的進度都不變', async () => {
    const f = new MemLog(JIA() + YI() + SELECT() + gen('G1_town', 'G1_2', 'G1_4', 'G1_5'))
    const m = await app('main', { reader: reader(f) })
    await sleep(SAVED)
    m.h.readGuideLog = async () => null
    await m.td.syncGuideLog() // main 停止監看時送 guide-log-ready
    const before = JSON.stringify(m.td.guideChars.value)
    const p = await app('preview', { bus: m.bus, initial: m.bus.file })
    p.td.pickGuideChar(p.char('甲')!.id)
    await sleep(SAVED * 2)
    expect(m.cur()).toBe('甲')
    expect(JSON.stringify(m.td.guideChars.value)).toBe(before)
  })
})

it('換遊戲:一代的角色不會寫進另一代', async () => {
  const m = await app('main', { reader: reader(new MemLog(JIA())) })
  const one = { id: 'a', name: '一代角', cls: null, level: 50, fresh: false, step: { act: 7, i: 2 }, town: null, hideout: null, at: 'b', auto: ['1:3:0'], manual: { '2:3:0': true } }
  m.todo().poe1 = { rev: todoRev(g1), cur: 'a', open: null, chars: [one] }
  await sleep(5)
  m.h.readGuideLog = async () => null
  m.cfg.AppConfig().game = 'poe1'
  await sleep(20)
  m.td.pickGuideChar(m.todo().poe2.cur!) // 資料還沒換好
  m.st.guideData.value = g1
  await sleep(20)
  expect(m.todo().poe1.chars).toEqual([one])
  expect(m.todo().poe2.chars.map(c => c.name)).toEqual(['甲'])
})

describe('重讀結果和沒重讀一樣', () => {
  it('在選角畫面才開始監看:登入位置記對', async () => {
    const f = new MemLog(JIA() + OPEN() + SELECT()); const names = new Set<string>()
    const m = await app('main', { reader: reader(f, names) })
    const push = await watching(f, m, names)
    const start = f.data.length
    await push(gen('G1_1')); await push(gen('G1_town', 'G1_2'))
    expect(m.todo().poe2.open!.pos).toBe(start)
    const before = JSON.stringify(m.todo().poe2)
    await m.td.syncGuideLog()
    expect(JSON.stringify(m.todo().poe2)).toBe(before)
  })
  it.each([false, true])('猜成乙時打勾 / 調進度,認出是甲後都算甲的(中間重讀 = %s)', async (resync) => {
    const f = new MemLog(JIA() + YI() + SELECT() + gen('G1_town', 'G1_11')); const names = new Set<string>()
    const m = await app('main', { reader: reader(f, names) })
    const push = await watching(f, m, names)
    expect(m.cur()).toBe('乙')
    m.td.setGuideTodo(['1:2:0'], true)
    m.st.guideJumpAct(3)
    if (resync) await m.td.syncGuideLog()
    await push(lv('甲', 14).replaceAll('2026/12/12', '2099/12/12'))
    expect(m.char('甲')).toMatchObject({ level: 14, step: { act: 3 }, manual: { '1:2:0': true } })
    expect(m.char('乙')).toMatchObject({ level: 2, step: { act: 1, i: 0 }, manual: {} })
    expect(m.st.guideProgress()?.act).toBe(3)
  })
  it('回讀途中打勾、跳章、從頭開始都不會不見', async () => {
    const m = await app('main', { reader: reader(new MemLog(JIA()), undefined, 40) })
    await sleep(60)
    let p = m.td.syncGuideLog()
    m.td.setGuideTodo(['1:2:0'], true)
    m.st.guideJumpAct(4)
    await p
    expect(m.td.guideChar.value).toMatchObject({ manual: { '1:2:0': true }, step: { act: 4, i: 0 } })
    expect(m.st.guideProgress()).toEqual({ act: 4, i: 0 })
    p = m.td.syncGuideLog()
    m.td.resetGuide()
    await p
    expect(m.td.guideChar.value).toMatchObject({ manual: {}, auto: [], step: { act: 1, i: 0 } })
  })
  it('沒有記錄時手動打的勾,第一次回讀不會刪掉', async () => {
    const m = await app('main')
    m.td.setGuideTodo(['1:2:0'], true)
    m.h.readGuideLog = reader(new MemLog(OPEN() + SELECT()))
    await m.td.syncGuideLog()
    expect(m.td.guideChar.value!.manual).toEqual({ '1:2:0': true })
  })
  it('換了新記錄檔:先停在選角畫面再登入,仍認得原本的角色', async () => {
    const m = await app('main', { reader: reader(new MemLog(JIA())) })
    const f = new MemLog(OPEN() + SELECT())
    m.h.readGuideLog = reader(f)
    await m.td.syncGuideLog()
    f.append(gen('G1_town', 'G1_11'))
    await m.td.syncGuideLog()
    expect(m.td.guideChars.value.map(c => c.name)).toEqual(['甲'])
  })
})

it.each([['G5_town', 'G5_4', 5], ['HideoutFelled', 'G6_2', 6]])('記錄沒有歷史、中途才開始用(%s → %s):小卡跟著角色', async (a, b, act) => {
  const f = new MemLog(OPEN() + SELECT()); const names = new Set<string>()
  const m = await app('main', { reader: reader(f, names) })
  const push = await watching(f, m, names)
  await push(gen(a)); await push(gen(b))
  expect(m.st.guideProgress()).toEqual(m.td.guideChar.value!.step)
  expect([m.st.guideProgress()!.act, m.st.guideOffRoute.value]).toEqual([act, null])
})

it('PoE1 基塔弗訊息只打勾,小卡等真的進城才換章', async () => {
  const one = `2026/12/12 04:00:01 1 2caa [DEBUG Client 1] Generating level 1 area "1_1_1" with seed 1\r\n`
  const m = await app('main', { game: 'poe1', reader: reader(new MemLog(one)) })
  m.st.guideJumpStep(m.st.guideSteps.value.findIndex(s => s.act === 5 && s.step.area === '1_5_8'))
  const e = { k: 'area' as const, area: '2_6_town', at: '2099/01/01 00:00:00' }
  m.td.guideLogEvent({ ...e, pos: 1e6, virtual: true })
  expect(m.st.guideProgress()!.act).toBe(5)
  m.td.guideLogEvent({ ...e, pos: 2e6 })
  expect(m.st.guideProgress()!.act).toBe(6)
})
