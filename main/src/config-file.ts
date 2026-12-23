/**
 * userData 裡狀態檔的安全讀寫(2026-12-23 防呆:更新、關機、當機打斷寫檔時不能讓使用者的設定不見)。不 import electron。
 *
 * - `writeFileAtomic`:寫暫存檔 → fsync → 改名蓋過去。沒有 fsync 時,斷電後改名成功但內容可能全是 0。
 *   防毒 / 同步軟體短暫鎖住檔案會讓改名回 EPERM / EBUSY / EACCES → 稍等再試。
 * - `ConfigFile`:`config.json` 專用。啟動時先檢查(`openSync`):
 *   完好 → 另存一份 `config.json.bak`;壞掉 → 壞檔改名 `config.broken.json` 留著,從 `.bak` 還原。
 *   讀不到(被鎖住)≠ 沒有設定:沿用最後一次好的內容,否則會用預設值開起來、下次存檔就把真的設定蓋掉。
 */
import fsSync from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'

const RETRY_DELAYS_MS = [20, 60, 150, 400]

function errorCode (e: unknown): string {
  return e instanceof Error && 'code' in e ? String(e.code) : ''
}
const isLocked = (e: unknown) => ['EPERM', 'EBUSY', 'EACCES'].includes(errorCode(e))

async function renameWithRetry (from: string, to: string): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      await fs.rename(from, to)
      return
    } catch (e) {
      if (!isLocked(e) || i >= RETRY_DELAYS_MS.length) throw e
      await new Promise(resolve => setTimeout(resolve, RETRY_DELAYS_MS[i]))
    }
  }
}

/** 同一個檔案同時只能有一個寫入(呼叫端排隊):暫存檔名是固定的 */
export async function writeFileAtomic (file: string, contents: string): Promise<void> {
  const tmp = `${file}.tmp`
  await fs.mkdir(path.dirname(file), { recursive: true })
  try {
    const h = await fs.open(tmp, 'w')
    try {
      await h.writeFile(contents, 'utf8')
      await h.sync()
    } finally {
      await h.close()
    }
    await renameWithRetry(tmp, file)
  } catch (e) {
    await fs.rm(tmp, { force: true })
    throw e
  }
}

function waitSync (ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

function writeFileAtomicSync (file: string, contents: string): void {
  // 與非同步版不同名:自我重新啟動時 renderer 的存檔可能還在寫
  const tmp = `${file}.sync.tmp`
  fsSync.mkdirSync(path.dirname(file), { recursive: true })
  try {
    const fd = fsSync.openSync(tmp, 'w')
    try {
      fsSync.writeFileSync(fd, contents, 'utf8')
      fsSync.fsyncSync(fd)
    } finally {
      fsSync.closeSync(fd)
    }
    for (let i = 0; ; i++) {
      try {
        fsSync.renameSync(tmp, file)
        break
      } catch (e) {
        if (!isLocked(e) || i >= RETRY_DELAYS_MS.length) throw e
        waitSync(RETRY_DELAYS_MS[i])
      }
    }
  } catch (e) {
    fsSync.rmSync(tmp, { force: true })
    throw e
  }
}

function parseObject (text: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(text)
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? { ...v } : null
  } catch {
    return null
  }
}

type ReadResult = { kind: 'ok', text: string } | { kind: 'missing' } | { kind: 'broken' } | { kind: 'unreadable', error: unknown }

/** 啟動時檔案可能剛好被防毒 / 同步軟體鎖住:稍等再讀(只有讀不到時才會等,最多約 0.6 秒) */
function readConfigPatiently (file: string): ReadResult {
  let r = readConfig(file)
  for (const ms of RETRY_DELAYS_MS) {
    if (r.kind !== 'unreadable') return r
    waitSync(ms)
    r = readConfig(file)
  }
  return r
}

function readConfig (file: string): ReadResult {
  let text: string
  try {
    text = fsSync.readFileSync(file, 'utf8')
  } catch (error) {
    return errorCode(error) === 'ENOENT' ? { kind: 'missing' } : { kind: 'unreadable', error }
  }
  return parseObject(text) ? { kind: 'ok', text } : { kind: 'broken' }
}

export type ConfigOpenResult = 'ok' | 'missing' | 'restored' | 'broken' | 'unreadable'

export class ConfigFile {
  /** 最後一次讀到 / 寫入成功的內容 */
  private lastGood: string | null = null
  private saveChain: Promise<void> = Promise.resolve()
  /**
   * 啟動時設定檔讀不到(被鎖住)。`none` = 也沒有備份、`backup` = 先用上次啟動時的備份。
   * renderer 載入設定時(`load`)讀到真的內容就解除;否則畫面上的不是磁碟上那份 → 存檔時不可以直接蓋掉。
   */
  private blind: 'none' | 'backup' | null = null
  /** 被鎖住期間交給 renderer 的內容(undefined = 還沒交) */
  private servedBlind: string | null | undefined

  constructor (readonly file: string, private readonly log: (msg: string, e?: unknown) => void = () => {}) {}

  private get backup (): string { return `${this.file}.bak` }
  private get previous (): string { return path.join(path.dirname(this.file), 'config.previous.json') }
  private get broken (): string { return path.join(path.dirname(this.file), 'config.broken.json') }

  /** 啟動時呼叫一次(任何人讀設定之前) */
  openSync (): ConfigOpenResult {
    const r = readConfigPatiently(this.file)
    if (r.kind === 'missing') return 'missing' // 第一次啟動,或使用者自己刪掉要重設 → 不從備份救回來
    if (r.kind === 'ok') {
      this.lastGood = r.text
      try { writeFileAtomicSync(this.backup, r.text) } catch (e) { this.log('[config] 備份失敗', e) }
      return 'ok'
    }
    const bak = readConfig(this.backup)
    if (r.kind === 'unreadable') {
      this.log('[config] 設定檔讀不到', r.error)
      if (bak.kind === 'ok') this.lastGood = bak.text
      this.blind = bak.kind === 'ok' ? 'backup' : 'none'
      return 'unreadable'
    }
    try { fsSync.copyFileSync(this.file, this.broken) } catch (e) { this.log('[config] 保留損毀的設定檔失敗', e) }
    if (bak.kind !== 'ok') {
      this.log('[config] 設定檔損毀而且沒有可用的備份,使用預設值')
      return 'broken'
    }
    this.lastGood = bak.text
    try { writeFileAtomicSync(this.file, bak.text) } catch (e) { this.log('[config] 還原設定檔失敗', e) }
    this.log(`[config] 設定檔損毀,已從上次啟動的備份還原(壞檔留在 ${path.basename(this.broken)})`)
    return 'restored'
  }

  /** 目前的設定內容;沒有設定檔 = null。讀不到 / 讀到壞的 → 最後一次好的內容 */
  readSync (): string | null {
    const r = readConfig(this.file)
    if (r.kind === 'missing') return null
    if (r.kind !== 'ok') return this.lastGood
    this.lastGood = r.text
    return r.text
  }

  /** renderer 載入設定用:它之後會把整份寫回來,所以要記住它拿到的是不是磁碟上那份 */
  load (): string | null {
    if (this.blind && this.servedBlind === undefined) {
      const r = readConfig(this.file)
      if (r.kind === 'ok' || r.kind === 'missing') this.blind = null
      else this.servedBlind = this.lastGood
    }
    return this.readSync()
  }

  save (contents: string): Promise<void> {
    const run = async () => {
      if (!parseObject(contents)) throw new Error('設定內容不是 JSON 物件,不寫入')
      if (this.blind === 'none') throw new Error('啟動時讀不到原本的設定檔,為了不蓋掉它,這次的變更不存檔(重新開啟程式即可)')
      if (this.blind === 'backup') await this.keepPrevious()
      await writeFileAtomic(this.file, contents)
      this.lastGood = contents
    }
    const next = this.saveChain.then(run, run)
    this.saveChain = next.catch(() => {})
    return next
  }

  /** 畫面用的是備份、磁碟上的比較新 → 蓋掉前另存一份 `config.previous.json` */
  private async keepPrevious (): Promise<void> {
    const r = readConfig(this.file)
    if (r.kind === 'unreadable') throw new Error('設定檔仍被其他程式鎖住,這次的變更先不存檔')
    if (r.kind === 'ok' && r.text !== this.servedBlind) {
      await writeFileAtomic(this.previous, r.text)
      this.log(`[config] 啟動時設定檔被鎖住、改用備份;原本的設定另存成 ${path.basename(this.previous)}`)
    }
    this.blind = null
  }

  /** 只改一個欄位(換遊戲的自我重新啟動前同步寫);其餘原封不動,鍵順序與縮排同 renderer `serialize()` */
  setFieldSync (key: string, value: unknown): boolean {
    const current = this.readSync()
    if (current === null && readConfig(this.file).kind === 'unreadable') throw new Error('讀不到設定檔,不寫入(會蓋掉其他設定)')
    const obj = parseObject(current ?? '{}') ?? {}
    if (obj[key] === value) return false
    obj[key] = value
    const text = JSON.stringify(obj, null, 2)
    writeFileAtomicSync(this.file, text)
    this.lastGood = text
    return true
  }
}
