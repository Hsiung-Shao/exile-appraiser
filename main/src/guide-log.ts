/**
 * 章節助手待辦自動打勾(2026-12-23):Client.txt 的行 → 事件(core `campaign/todo.ts`),以及回讀程式沒開時的部分。
 * 只讀檔。分塊讀、每塊之間讓出事件迴圈,不擋熱鍵。玩家聊天、沒要找的對話、附近玩家的名字在這裡就丟掉,不送 renderer。
 */
import { parseAreaLine, parseKitavaLine, parseLevelLine } from '../../core/src/speedrun/client-log'
import { parseTodoLine, type GuideLogEvent } from '../../core/src/campaign/todo'
import type { LogFile } from './game-log'

const CHUNK = 256 * 1024
/** 從頭掃時最多往回讀這麼多 */
export const GUIDE_LOG_MAX_BACK = 192 * 1024 * 1024

/** 進入登入 / 選角畫面;PoE2 過場動畫也會印,但接著會切回區域名 */
const SELECT_SCREEN = '[SCENE] Set Source [(unknown)]'
const SCENE_BACK_RE = /\[SCENE\] Set Source \[(?!\()/
const REACHED_RE = /^[^[]*\[INFO Client \d+\] : Reached level (\d+) in /
const DEATH_RE = /^[^[]*\[INFO Client \d+\] : (\S+) (?:被殺死了|自殺了|has been slain|has committed suicide)[。.]\s*$/

/** 行首的時間 `2026/12/12 04:50:14` */
export const lineTime = (line: string): string => line.slice(0, 19)

export interface GuideParserOptions {
  /** 新角色起點 */
  start: () => string
  isLine: (text: string) => boolean
  /** 確定是自己的角色名(會加進新認出來的) */
  names: Set<string>
}

/** 有狀態:登入畫面 → 下一個區域標 `login`;升級訊息要確定是自己的才送 */
export class GuideLogParser {
  /** 剛經過登入 / 選角畫面,還沒進區域 */
  atLogin = false
  private area = ''
  private pending: { name: string, cls: string, level: number } | null = null
  /** 看到另一代的劇情區域 = 拿錯遊戲的記錄檔,整份不用 */
  foreign = false
  /** 這次登入已經送過的名字(死亡訊息不重複送) */
  private said: string | null = null

  constructor (private readonly o: GuideParserOptions) {}

  /** 一行(`from` / `end` = 這一行開頭與結尾的位元組位置)→ 事件;和章節助手無關 = null */
  parse (line: string, from: number, end: number): GuideLogEvent | null {
    const at = lineTime(line)
    if (line.includes(SELECT_SCREEN) || line.includes('***** LOG FILE OPENING *****')) {
      // 聊天裡貼的不算
      if (/^[^[]*(?:\[INFO Client \d+\] \[SCENE\] |\*{5} LOG FILE)/.test(line)) this.atLogin = true
      return null
    }
    if (this.atLogin && SCENE_BACK_RE.test(line)) { this.atLogin = false; return null }
    // 先用便宜的字串比對擋掉大多數行
    if (line.includes('Generating level')) {
      const a = parseAreaLine(line)
      if (!a) return null
      const start = this.o.start()
      if (start && (start.startsWith('G') ? /^[12]_\d+_/ : /^G\d+_/).test(a.area)) this.foreign = true
      if (this.foreign) return null
      this.area = a.area
      const login = this.atLogin
      if (login) { this.atLogin = false; this.said = null; this.pending = null }
      return { k: 'area', area: a.area, from, ...(login ? { login: from } : {}), pos: end, at }
    }
    if (this.foreign || !line.includes('[INFO Client ')) return null
    const kitava = parseKitavaLine(line)
    if (kitava) return { k: 'area', area: kitava, virtual: true, pos: end, at }
    const reached = REACHED_RE.exec(line)
    if (reached) {
      const p = this.pending
      this.pending = null
      return p && p.level === Number(reached[1]) ? this.mine(p, end, at) : null
    }
    const lv = parseLevelLine(line)
    if (lv) {
      this.pending = null
      // 起點區升 2 級 = 一定是自己(只有一個人);其他時候等下一行「Reached level N」(附近玩家升級沒有那一行)
      if (this.o.names.has(lv.name) || (lv.level === 2 && this.area === this.o.start())) return this.mine(lv, end, at)
      this.pending = lv
      return null
    }
    const dead = DEATH_RE.exec(line)?.[1]
    if (dead != null) {
      if (dead === this.said || !this.o.names.has(dead)) return null
      this.said = dead
      return { k: 'name', name: dead, pos: end, at }
    }
    const e = parseTodoLine(line, this.o.isLine)
    return e && { ...e, pos: end, at }
  }

  private mine (lv: { name: string, cls: string, level: number }, end: number, at: string): GuideLogEvent {
    this.o.names.add(lv.name)
    this.said = lv.name
    return { k: 'level', ...lv, pos: end, at }
  }
}

/** 值不值得解碼 + 解析(多數行是引擎訊息) */
const RELEVANT = /Generating level|\[SCENE\] Set Source|LOG FILE OPENING|\[INFO Client \d+\] [^[]/

const yieldLoop = () => new Promise<void>(resolve => { setImmediate(resolve) })

async function readFull (file: LogFile, buf: Buffer, position: number): Promise<number> {
  let n = 0
  while (n < buf.length) {
    const r = await file.read(buf.subarray(n), position + n)
    if (r <= 0) break
    n += r
  }
  return n
}

export interface GuideLogRead {
  events: GuideLogEvent[]
  /** 讀到哪裡(之後的行由監看送出) */
  upTo: number
  /** 檔案第一行的時間:認是不是同一個檔 */
  head: string
  /** true = 沒從 `from` 接續(第一次、換了檔案、被清空),是從頭掃的 */
  full: boolean
  /** 讀到檔尾時停在登入 / 選角畫面:下一個區域是新的一次登入 */
  atLogin: boolean
  /** 是另一代遊戲的記錄 */
  foreign: boolean
}

/** `from` 還有效(同一個檔、位置在檔案裡的行首)就從那裡讀,那一行當成登入;否則從頭掃 */
export async function readGuideLog (file: LogFile, opts: GuideParserOptions & { from: { pos: number, head: string } | null, maxBack?: number }): Promise<GuideLogRead> {
  const size = await file.size()
  const headBuf = Buffer.alloc(64)
  const head = headBuf.toString('latin1', 0, await readFull(file, headBuf.subarray(0, Math.min(64, size)), 0)).slice(0, 19)
  const lineStart = async (p: number) => p === 0 || (await readFull(file, headBuf.subarray(0, 1), p - 1) === 1 && headBuf[0] === 0x0a)
  const resume = opts.from != null && opts.from.head === head && opts.from.pos < size && await lineStart(opts.from.pos)
  let pos = resume ? opts.from!.pos : Math.max(0, size - (opts.maxBack ?? GUIDE_LOG_MAX_BACK))
  let skip = !resume && pos > 0
  const parser = new GuideLogParser(opts)
  parser.atLogin = resume
  const events: GuideLogEvent[] = []
  const buf = Buffer.allocUnsafe(CHUNK)
  while (pos < size) {
    const n = await readFull(file, buf.subarray(0, Math.min(CHUNK, size - pos)), pos)
    // 只處理到最後一個換行;不完整的最後一行留給監看
    const last = buf.subarray(0, n).lastIndexOf(0x0a)
    if (last === -1) {
      if (n < CHUNK) break
      // 一行比一塊還長(不會是要找的)→ 跳過
      pos += n
      skip = true
      continue
    }
    // latin1 = 一個字元一個位元組,位置才對得上;要解析的行再解成 UTF-8
    const text = buf.toString('latin1', 0, last + 1)
    let a = 0
    for (let b = text.indexOf('\n', a); b !== -1; a = b + 1, b = text.indexOf('\n', a)) {
      if (skip) { skip = false; continue }
      if (!RELEVANT.test(text.slice(a, Math.min(b, a + 200)))) continue
      const e = parser.parse(buf.toString('utf8', a, b), pos + a, pos + b + 1)
      if (e) events.push(e)
    }
    pos += last + 1
    await yieldLoop()
  }
  return { events, upTo: pos, head, full: !resume, atLogin: parser.atLogin, foreign: parser.foreign }
}
