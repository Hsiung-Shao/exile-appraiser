// 章節助手回讀 Client.txt(假記憶體檔):找最近一次起點、跨塊、不完整的最後一行、與監看事件的位置銜接、聊天不外送
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { readGuideLog } from '../src/guide-log'
import { GameLogWatcher, type LogFile } from '../src/game-log'
import type { GuideLogEvent } from '../../core/src/campaign/todo'

const T = '2026/12/12 03:11:11 116'
const gen = (a: string) => `${T} 2caa [DEBUG Client 1] Generating level 1 area "${a}" with seed 1\r\n`
const say = (who: string, text: string) => `${T} 3ef2 [INFO Client 1] ${who}: ${text}\r\n`
const points = `${T} 3ef2 [INFO Client 1] : 你得到了 2 點天賦點數。\r\n`
class MemLog implements LogFile {
  data: Buffer
  constructor (s: string) { this.data = Buffer.from(s, 'utf8') }
  append (s: string) { this.data = Buffer.concat([this.data, Buffer.from(s, 'utf8')]) }
  async size () { return this.data.length }
  async read (buf: Buffer, position: number) { return this.data.copy(buf, 0, position, Math.min(this.data.length, position + buf.length)) }
  async close () {}
}
const isLine = (t: string) => t === '終於……團聚了……'
const kinds = (ev: GuideLogEvent[]) => ev.map(e => e.k === 'area' ? e.area : e.k)

const SELECT = `${T} 3ef2 [INFO Client 1] [SCENE] Set Source [(unknown)]\r\n`
const scene = (n: string) => `${T} 3ef2 [INFO Client 1] [SCENE] Set Source [${n}]\r\n`
const lv = (n: string, l: number, mine = true) => `${T} 3ef2 [INFO Client 1] : ${n} (女巫) 目前等級： ${l}\r\n` + (mine ? `${T} 3ef2 [INFO Client 1] : Reached level ${l} in 0:1:2\r\n` : '')
const dead = (n: string) => `${T} 3ef2 [INFO Client 1] : ${n} 被殺死了。\r\n`
const opts = (names: string[] = []) => ({ start: () => 'G1_1', isLine, names: new Set(names) })
const scan = (f: MemLog, o: Partial<Parameters<typeof readGuideLog>[1]> = {}) => readGuideLog(f, { ...opts(), from: null, ...o })
const logins = (ev: GuideLogEvent[]) => ev.flatMap(e => e.k === 'area' && e.login != null ? [e.area] : [])

describe('認角色的依據', () => {
  it('登入 / 選角畫面之後的第一個區域 = 一次登入;PoE2 過場動畫不算', async () => {
    const r = await scan(new MemLog(SELECT + gen('G1_1') + scene('河岸') + gen('G1_town') + SELECT + scene('皆伐營地') + gen('G1_2') + SELECT + scene('(null)') + gen('G1_town')))
    expect(kinds(r.events)).toEqual(['G1_1', 'G1_town', 'G1_2', 'G1_town'])
    expect(logins(r.events)).toEqual(['G1_1', 'G1_town'])
    expect(r.atLogin).toBe(false)
    expect((await scan(new MemLog(gen('G1_town') + SELECT))).atLogin).toBe(true)
  })
  it('只送自己的升級 / 死亡:附近玩家的名字不離開 main', async () => {
    const f = new MemLog(SELECT + gen('G1_1') + lv('Me', 2, false) + gen('G1_2') + lv('Other', 54, false) + dead('Other') + lv('Me', 3) + dead('Me') + lv('Alt', 9) + dead('Me') + dead('Me'))
    const r = await scan(f)
    expect(r.events.flatMap(e => e.k === 'level' ? [`${e.name}${e.level}`] : e.k === 'name' ? [e.name] : [])).toEqual(['Me2', 'Me3', 'Alt9', 'Me'])
    expect(JSON.stringify(r)).not.toContain('Other')
  })
  it('聊天貼的不算', async () => {
    const r = await scan(new MemLog(SELECT + gen('G1_town') + say('#Someone', 'Generating level 1 area "G1_1" with seed 1') + say('#Someone', '[SCENE] Set Source [(unknown)]') + say('#Someone', ': Me 被殺死了。') + gen('G1_2')))
    expect(kinds(r.events)).toEqual(['G1_town', 'G1_2'])
    expect(logins(r.events)).toEqual(['G1_town'])
  })
})

it('另一代遊戲的記錄:整份不用', async () => {
  const f = new MemLog(SELECT + gen('HideoutX') + gen('1_1_1') + lv('Me', 2) + points)
  expect((await scan(f)).foreign).toBe(true)
  expect((await scan(f, { start: () => '1_1_1' })).foreign).toBe(false)
  // 路線還沒載好(不知道是哪一代)不判斷
  expect((await scan(f, { start: () => '' })).foreign).toBe(false)
})

describe('readGuideLog', () => {
  it('從上次登入接續;換了檔案 / 被清空 / 位置不在行首 → 從頭掃', async () => {
    const a = SELECT + gen('G1_1') + points + SELECT
    const f = new MemLog(a + gen('G1_town') + say('Someone', '哈囉') + say('政務官', '終於……團聚了……') + points)
    const all = await scan(f)
    const last = all.events.findLast(e => e.k === 'area')!
    expect(last.k === 'area' && last.login).toBe(Buffer.byteLength(a))
    const from = { pos: Buffer.byteLength(a), head: all.head }
    const r = await scan(f, { from })
    expect([r.full, kinds(r.events), logins(r.events)]).toEqual([false, ['G1_town', 'line', 'points'], ['G1_town']])
    expect(r.events[0]).toEqual(last)
    expect(r.upTo).toBe(f.data.length)
    expect((await scan(f, { from: { ...from, head: '2020/01/01 00:00:00' } })).full).toBe(true)
    expect((await scan(f, { from: { ...from, pos: from.pos + 3 } })).full).toBe(true)
    expect((await scan(f, { from: { ...from, pos: 1e9 } })).full).toBe(true)
  })
  it('跨塊(256 KB)的行與中文不壞、位置正確;超過上限只讀後面', async () => {
    const f = new MemLog(gen('G1_1') + say('路人', '測試文字').repeat(9000) + points + gen('G1_town'))
    const r = await scan(f)
    expect(kinds(r.events)).toEqual(['G1_1', 'points', 'G1_town'])
    expect(r.events.at(-1)!.pos).toBe(f.data.length)
    expect(kinds((await scan(f, { maxBack: 1000 })).events)).toEqual(['points', 'G1_town'])
  })
  it('寫到一半的最後一行留給監看;監看事件的位置接得上、不重複', async () => {
    const f = new MemLog(gen('G1_1') + points)
    let change = () => {}
    const live: GuideLogEvent[] = []
    const w = new GameLogWatcher({ open: async () => f, watch: (_p, _i, cb) => { change = cb; return () => {} }, onArea: () => {}, onGuide: e => live.push(e), guide: opts() })
    await w.setTarget('x')
    const half = Buffer.byteLength(gen('G1_town')) - 10
    f.append(gen('G1_town').slice(0, half))
    const r = await scan(f)
    expect(kinds(r.events)).toEqual(['G1_1', 'points'])
    f.append(gen('G1_town').slice(half) + say('政務官', '終於……團聚了……') + SELECT)
    const at = f.data.length
    f.append(gen('G1_2'))
    change()
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(kinds(live)).toEqual(['G1_town', 'line', 'G1_2'])
    expect(live.every(e => e.pos > r.upTo)).toBe(true)
    expect(live[2]).toMatchObject({ login: at, pos: f.data.length })
    await w.dispose()
  })
})

it('檔案被清空:通知重讀;章節助手關著不解析', async () => {
  const f = new MemLog(gen('G1_1').repeat(5))
  let change = () => {}
  let truncated = 0
  let on = false
  const live: GuideLogEvent[] = []
  const w = new GameLogWatcher({ open: async () => f, watch: (_p, _i, cb) => { change = cb; return () => {} }, onArea: () => {}, onGuide: e => live.push(e), guideOn: () => on, onTruncate: () => { truncated++ }, guide: opts() })
  await w.setTarget('x')
  f.data = Buffer.from(points)
  change()
  await new Promise(resolve => setTimeout(resolve, 20))
  expect([truncated, live.length]).toEqual([1, 0])
  on = true
  f.append(points)
  change()
  await new Promise(resolve => setTimeout(resolve, 20))
  expect([truncated, live.length]).toEqual([1, 1])
  await w.dispose()
})

it('接線:預覽端不能回讀;章節助手關著不送事件', () => {
  const src = fs.readFileSync(path.join(import.meta.dirname, '../src/main.ts'), 'utf8')
  expect(src).toMatch(/'guide-log-read': \{\s*kind: 'invoke',\s*preview: false/)
  expect(src).toContain('guideOn: () => hostCfg?.campaignGuide === true')
  expect(src).toContain("onTruncate: () => { if (hostCfg?.campaignGuide === true) send('guide-log-ready') }")
  expect(fs.readFileSync(path.join(import.meta.dirname, '../src/preview-server.ts'), 'utf8')).not.toContain('guide-log')
})
