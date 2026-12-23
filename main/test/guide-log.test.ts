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

describe('readGuideLog', () => {
  it('只讀最近一次起點之後;聊天與其他對話不留', async () => {
    const f = new MemLog(gen('G1_1') + points + gen('G1_1') + gen('G1_town') + say('Someone', '哈囉') + say('政務官', '終於……團聚了……') + points)
    const r = await readGuideLog(f, { start: 'G1_1', isLine })
    expect(kinds(r.events)).toEqual(['G1_1', 'G1_town', 'line', 'points'])
    expect(r.events[0].at).toBe('2026/12/12 03:11:11')
    expect(r.upTo).toBe(f.data.length)
  })
  it('起點那一行落在任何一塊的邊界都找得到(256 KB 一塊)', async () => {
    const CHUNK = 256 * 1024
    const head = gen('G9_9')
    const line = gen('G1_1')
    for (const cut of [0, 1, 40, Buffer.byteLength(line) - 30, Buffer.byteLength(line) - 1, Buffer.byteLength(line)]) {
      // 起點行之後補到「檔尾往回一塊」剛好切在這一行的第 cut 個位元組
      const tailLen = CHUNK - (Buffer.byteLength(line) - cut)
      const f = new MemLog(head.repeat(50) + line + 'x'.repeat(tailLen - 2) + '\r\n')
      expect(kinds((await readGuideLog(f, { start: 'G1_1', isLine })).events), String(cut)).toEqual(['G1_1'])
    }
  })
  it('聊天裡貼的「進入起點」不算;別人升級的名字不送出', async () => {
    const lv = (n: string, l: number) => `${T} 3ef2 [INFO Client 1] : ${n} (女巫) 目前等級： ${l}\r\n`
    const f = new MemLog(gen('G1_1') + lv('Me', 2) + lv('Other', 54) + lv('Me', 3) + say('#Someone', 'Generating level 1 area "G1_1" with seed 1') + points)
    const r = await readGuideLog(f, { start: 'G1_1', isLine })
    expect(kinds(r.events)).toEqual(['G1_1', 'level', 'level', 'points'])
    expect(JSON.stringify(r)).not.toContain('Other')
  })
  it('中文跨塊不壞;超過上限 / 沒有起點 = 沒有事件,位置照給', async () => {
    const f = new MemLog(gen('G1_1') + say('路人', '測試文字').repeat(9000) + points)
    expect(kinds((await readGuideLog(f, { start: 'G1_1', isLine })).events)).toEqual(['G1_1', 'points'])
    expect(await readGuideLog(f, { start: 'G1_1', isLine, maxBack: 256 * 1024 })).toEqual({ events: [], upTo: f.data.length })
    expect((await readGuideLog(new MemLog(points), { start: 'G1_1', isLine })).events).toEqual([])
  })
  it('寫到一半的最後一行留給監看;監看事件的位置接得上、不重複', async () => {
    const f = new MemLog(gen('G1_1') + points)
    let change = () => {}
    const live: GuideLogEvent[] = []
    const w = new GameLogWatcher({ open: async () => f, watch: (_p, _i, cb) => { change = cb; return () => {} }, onArea: () => {}, onGuide: e => live.push(e), isGuideLine: isLine })
    await w.setTarget('x')
    const half = Buffer.byteLength(gen('G1_town')) - 10
    f.append(gen('G1_town').slice(0, half))
    const r = await readGuideLog(f, { start: 'G1_1', isLine })
    expect(kinds(r.events)).toEqual(['G1_1', 'points'])
    f.append(gen('G1_town').slice(half) + say('政務官', '終於……團聚了……') + say('Someone', '哈囉'))
    change()
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(kinds(live)).toEqual(['G1_town', 'line'])
    expect(live.every(e => e.pos > r.upTo)).toBe(true)
    await w.dispose()
  })
})

it('檔案被清空:通知重讀;章節助手關著不解析', async () => {
  const f = new MemLog(gen('G1_1').repeat(5))
  let change = () => {}
  let truncated = 0
  let on = false
  const live: GuideLogEvent[] = []
  const w = new GameLogWatcher({ open: async () => f, watch: (_p, _i, cb) => { change = cb; return () => {} }, onArea: () => {}, onGuide: e => live.push(e), guideOn: () => on, onTruncate: () => { truncated++ } })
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
