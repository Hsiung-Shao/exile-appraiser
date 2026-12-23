/**
 * 章節助手待辦自動打勾(2026-12-23):回讀 Client.txt,補上程式沒開時的進度。
 * 從檔尾往回找最近一次「進入第 1 章起點」(= 目前這一輪),再從那裡往前讀出事件(core `campaign/todo.ts`)。
 * 只讀檔。分塊讀、每塊之間讓出事件迴圈(一塊解析約 1–3 ms),不擋熱鍵。玩家聊天與沒要找的對話在這裡就丟掉,不送 renderer。
 */
import { parseAreaLine, parseKitavaLine, parseLevelLine } from '../../core/src/speedrun/client-log'
import { parseTodoLine, type GuideLogEvent } from '../../core/src/campaign/todo'
import type { LogFile } from './game-log'

const CHUNK = 256 * 1024
/** 往回最多找這麼遠;超過 = 找不到起點 */
export const GUIDE_LOG_MAX_BACK = 192 * 1024 * 1024

type WithoutPos<T> = T extends unknown ? Omit<T, 'pos' | 'at'> : never

/** 一行 → 事件;和章節助手無關 = null */
export function parseGuideLine (line: string, isLine: (text: string) => boolean): WithoutPos<GuideLogEvent> | null {
  // 先用便宜的字串比對擋掉大多數行
  if (line.includes('Generating level')) {
    const a = parseAreaLine(line)
    return a && { k: 'area', area: a.area }
  }
  if (!line.includes('[INFO Client ')) return null
  const kitava = parseKitavaLine(line)
  if (kitava) return { k: 'area', area: kitava }
  const lv = parseLevelLine(line)
  return lv ? { k: 'level', ...lv } : parseTodoLine(line, isLine)
}

/** 行首的時間 `2026/12/12 04:50:14` */
export const lineTime = (line: string): string => line.slice(0, 19)

const yieldLoop = () => new Promise<void>(resolve => { setImmediate(resolve) })

/** 最近一次進入 `area` 那一行的起點(位元組);找不到 = null */
async function findLastArea (file: LogFile, size: number, area: string, maxBack: number): Promise<number | null> {
  const needle = Buffer.from(` area "${area}"`)
  const buf = Buffer.allocUnsafe(CHUNK)
  let end = size
  while (end > 0 && size - end < maxBack) {
    const from = Math.max(0, end - CHUNK)
    // 往後多讀一點,找得到跨在兩塊中間的
    const n = await readFull(file, buf.subarray(0, Math.min(CHUNK, size - from)), from)
    for (let hit = buf.subarray(0, n).lastIndexOf(needle); hit !== -1; hit = buf.subarray(0, hit + needle.length - 1).lastIndexOf(needle)) {
      const nl = buf.subarray(0, hit).lastIndexOf(0x0a)
      let at = from + nl + 1
      let text = buf.toString('utf8', nl + 1, hit + needle.length)
      if (nl === -1 && from > 0) {
        // 行首在前一塊
        const head = Buffer.allocUnsafe(Math.min(4096, from))
        const m = await readFull(file, head, from - head.length)
        const cut = head.subarray(0, m).lastIndexOf(0x0a) + 1
        at = from - head.length + cut
        text = head.toString('utf8', cut, m) + text
      }
      // 聊天裡貼的不算,往前繼續找
      if (parseAreaLine(text)?.area === area) return at
    }
    if (from === 0) return null
    end = from + needle.length
    await yieldLoop()
  }
  return null
}

async function readFull (file: LogFile, buf: Buffer, position: number): Promise<number> {
  let n = 0
  while (n < buf.length) {
    const r = await file.read(buf.subarray(n), position + n)
    if (r <= 0) break
    n += r
  }
  return n
}

/** `upTo` = 讀到哪裡(之後的行由監看送出);找不到起點 = 沒有事件,`upTo` 照樣是檔尾 */
export async function readGuideLog (file: LogFile, opts: { start: string, isLine: (text: string) => boolean, maxBack?: number }): Promise<{ events: GuideLogEvent[], upTo: number }> {
  const size = await file.size()
  const events: GuideLogEvent[] = []
  let pos = await findLastArea(file, size, opts.start, opts.maxBack ?? GUIDE_LOG_MAX_BACK)
  if (pos == null) return { events, upTo: size }
  const buf = Buffer.allocUnsafe(CHUNK)
  /** 附近玩家升級也會寫進記錄 → 只認這一輪第一個升級的角色,別人的名字不送出 */
  let me: string | null = null
  while (pos < size) {
    const n = await readFull(file, buf.subarray(0, Math.min(CHUNK, size - pos)), pos)
    // 只處理到最後一個換行;不完整的最後一行留給監看
    const nl = buf.subarray(0, n).lastIndexOf(0x0a)
    if (nl === -1) break
    for (const line of buf.toString('utf8', 0, nl).split('\n')) {
      const e = parseGuideLine(line, opts.isLine)
      if (e?.k === 'level' && e.name !== (me ??= e.name)) continue
      if (e) events.push({ ...e, pos: 0, at: lineTime(line) } as GuideLogEvent)
    }
    pos += nl + 1
    await yieldLoop()
  }
  return { events, upTo: pos }
}
