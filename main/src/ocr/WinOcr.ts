/**
 * OCR 子行程的用戶端(不依賴 Electron)。
 *
 * - Windows:`native` = Electron 子行程 `ocr-worker.ts` 的內建模型(`create-ocr.ts` 給);起不來就回報 `model-load`,沒有別的退路
 *   (使用者 2026-12-29 裁定)。macOS:`MacOcr.launch()`。
 * - 協定:stdin 一行 `{"id","path"[,"words":false]}` → stdout 一行 `{"id","ms","w","h","lines":[…]}` 或 `{"id","error"}`;
 *   啟動先回 `{"ready":true,…}` 或 `{"error":…}`。
 * - 影像(JPEG/PNG)**寫進暫存檔再送路徑**(效能修正第 7 步):不經過行程間通訊搬整張圖。暫存檔在 `os.tmpdir()/exile-appraiser-ocr/`
 *   (`<pid>-<實例>-<id>.img`,非同步寫入、回應 / 逾時 / 行程結束後刪;第一次寫入前清掉已結束行程或 1 小時以上的殘留);
 *   暫存檔寫不進去 → 退回舊的 `{"id","image":base64}`(腳本兩種都認)。
 * - `recognize(img, { words: false })`:腳本不輸出每個 word(runtime 掃描只用行;fixture 快照照舊帶 words)。
 * - 請求一次一個(行程本來就循序處理);逾時(預設 8 秒)→ 殺掉行程,下一次呼叫自動重啟;行程崩潰同樣。
 * - 就緒前就失敗→ 連續失敗越多次隔越久才再啟動
 *   (`START_RETRY_MS`),期間直接回上次的錯誤;使用者按「重新檢查」(`fresh`)、換語言、成功就緒後歸零。
 * - `setLang(tag)`(2026-10-02 第 22 步):換 OCR 語言包(客戶端語言改成英文 / 繁中)→ 結束目前的行程(進行中的請求以 `crashed` 失敗,
 *   掃描丟掉那個 tick),下一次呼叫以新語言啟動。
 */
import { spawn } from 'node:child_process'
import { promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Readable, Writable } from 'node:stream'

export interface OcrWord {
  text: string
  x: number
  y: number
  w: number
  h: number
}

export interface OcrLine extends OcrWord {
  /** 請求帶 `words: false` 時沒有 */
  words?: OcrWord[]
}

export interface RecognizeOptions {
  /** false = 腳本不輸出每個 word(只要行);預設 true(同舊協定) */
  words?: boolean
}

export interface OcrResult {
  /** OCR 本身的毫秒數(行程內量測;不含傳輸) */
  ms: number
  /** 送進去那張圖的像素大小(座標系) */
  w: number
  h: number
  lines: OcrLine[]
}

export interface OcrReady {
  ready: true
  lang: string
  langs: string[]
  maxDim: number
  /** 影像最多放大幾倍(內建模型不需要放大);省略 = 不限 */
  maxScale?: number
}

export type OcrErrorKind = 'unsupported-platform' | 'spawn-failed' | 'timeout' | 'crashed' | 'ocr-failed'

/** 起不來的原因(設定頁依它說明) */
export type OcrStartReason = 'model-load' | 'compat-download' | 'compat-failed'

export class OcrError extends Error {
  readonly kind: OcrErrorKind
  reason?: OcrStartReason
  constructor (kind: OcrErrorKind, message: string) {
    super(message)
    this.kind = kind
  }
}

/** 用到的子行程介面(一般子行程與 Electron utilityProcess 都能給) */
export interface OcrProc {
  readonly stdout: Readable
  readonly stderr: Readable
  readonly stdin: Writable
  readonly pid?: number
  kill: () => boolean
  on: ((event: 'exit', fn: (code: number | null) => void) => unknown) & ((event: 'error', fn: (e: Error) => void) => unknown)
}

/** 內建模型辨識中連續當掉幾次就先停下來(隔 5 分鐘或按「重新檢查」才再試) */
export const NATIVE_MAX_CRASHES = 3

export interface WinOcrOptions {
  /** 內建模型的子行程;省略 = 用 `launch()` 的指令(macOS) */
  native?: (env: NodeJS.ProcessEnv) => OcrProc
  /** 單張逾時(ms);預設 8000 */
  timeoutMs?: number
  /** 啟動逾時;預設 15000(防毒第一次掃描可能很慢) */
  startTimeoutMs?: number
  /** OCR 語言;預設 zh-Hant-TW */
  lang?: string
  /** 閒置多久自動結束行程(ms);0 = 不自動結束(預設) */
  idleMs?: number
  /** 影像暫存檔目錄;預設 `os.tmpdir()/exile-appraiser-ocr`(測試注入) */
  tmpDir?: string
  log?: (msg: string) => void
}

/** 預設暫存目錄(只放 OCR 影像暫存檔) */
export function defaultOcrTmpDir (): string {
  return path.join(os.tmpdir(), 'exile-appraiser-ocr')
}

/** 殘留暫存檔超過這個時間一律刪(請求逾時最長 60 秒,不會有正常請求用到這麼舊的檔) */
export const OCR_TMP_MAX_AGE_MS = 60 * 60_000
const TMP_NAME_RE = /^(\d+)-\d+-[^.\\/]+\.img$/

function pidAlive (pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    // EPERM = 行程在、只是沒權限
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * 清掉暫存目錄裡的殘留(上次當掉 / 被強制結束沒刪到的):檔名的 pid 已不在、或檔案超過 `maxAgeMs`。
 * 本行程(`process.pid`)的檔不碰(請求結束自己會刪)。只認 `<pid>-<n>-<id>.img` 這種檔名,別的檔一律不動。回傳刪掉幾個。
 */
export async function cleanStaleOcrFiles (dir: string, opts: { now?: number, maxAgeMs?: number, isAlive?: (pid: number) => boolean } = {}): Promise<number> {
  const now = opts.now ?? Date.now()
  const maxAge = opts.maxAgeMs ?? OCR_TMP_MAX_AGE_MS
  const alive = opts.isAlive ?? pidAlive
  let names: string[]
  try { names = await fsp.readdir(dir) } catch { return 0 }
  let removed = 0
  for (const name of names) {
    const m = TMP_NAME_RE.exec(name)
    if (!m) continue
    const pid = Number(m[1])
    if (pid === process.pid) continue
    const file = path.join(dir, name)
    let stale = !alive(pid)
    if (!stale) {
      try { stale = now - (await fsp.stat(file)).mtimeMs > maxAge } catch { continue }
    }
    if (!stale) continue
    try {
      await fsp.unlink(file)
      removed++
    } catch {} // 殘留檔被其他行程佔用或已被刪,下次清理再試,刻意忽略
  }
  return removed
}

let instanceSeq = 0

interface Pending {
  resolve: (r: OcrResult) => void
  reject: (e: Error) => void
  timer: ReturnType<typeof setTimeout>
}

/** 第 1、2、3 次以後的啟動失敗,各隔多久才再試(第一次可能只是偶發,馬上再試) */
export const START_RETRY_MS: readonly number[] = [0, 30_000, 5 * 60_000]

export class WinOcr {
  protected readonly script: string
  private readonly opts: Required<Omit<WinOcrOptions, 'log' | 'native'>> & { native: WinOcrOptions['native'], log: (msg: string) => void }
  private proc: OcrProc | null = null
  private nativeCrashes = 0
  private readyPromise: Promise<OcrReady> | null = null
  private pending = new Map<string, Pending>()
  private seq = 0
  private chain: Promise<unknown> = Promise.resolve()
  private startFail: { at: number, count: number, error: OcrError } | null = null
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private readonly instance = ++instanceSeq
  /** 暫存目錄建好 + 殘留清過(第一次寫暫存檔前做一次;失敗 = null,下次再試) */
  private tmpReady: Promise<void> | null = null
  private tmpWarned = false

  constructor (script: string, opts: WinOcrOptions = {}) {
    this.script = script
    this.opts = {
      timeoutMs: opts.timeoutMs ?? 8000,
      startTimeoutMs: opts.startTimeoutMs ?? 15000,
      lang: opts.lang ?? 'zh-Hant-TW',
      idleMs: opts.idleMs ?? 0,
      native: opts.native,
      tmpDir: opts.tmpDir ?? defaultOcrTmpDir(),
      log: opts.log ?? ((m) => { console.log(m) })
    }
  }

  get running (): boolean { return this.proc != null }
  /** 第 29 步效能診斷:OCR 行程的 pid(沒在跑 = undefined) */
  get pid (): number | undefined { return this.proc?.pid }

  private readyInfo: OcrReady | null = null
  /** 影像最多放大幾倍才送進來(還沒啟動過 = 不限) */
  get maxScale (): number { return this.readyInfo?.maxScale ?? Infinity }

  /** 目前(下一次啟動會用)的辨識語言 */
  get lang (): string { return this.opts.lang }

  /** 換語言;與目前相同回 false(什麼都不做),不同 → 結束行程,回 true */
  setLang (lang: string): boolean {
    if (!lang || lang === this.opts.lang) return false
    this.opts.log(`[ocr] 語言 ${this.opts.lang} → ${lang}`)
    this.opts.lang = lang
    this.startFail = null
    this.close('lang change')
    return true
  }

  /** 啟動 OCR 服務行程的指令;不支援的平台回 null(子類別會覆寫 例如 `MacOcr`) */
  protected launch (): { command: string, args: string[] } | null {
    return null
  }

  /** 啟動(或沿用)行程;resolve = 可以辨識。 */
  start (): Promise<OcrReady> {
    if (this.readyPromise) return this.readyPromise
    const native = this.opts.native
    const launch = native ? null : this.launch()
    if (!native && !launch) {
      return Promise.reject(new OcrError('unsupported-platform', 'OCR 在平台上不可用'))
    }
    if (this.startFail && Date.now() - this.startFail.at < START_RETRY_MS[Math.min(this.startFail.count, START_RETRY_MS.length) - 1]) {
      return Promise.reject(this.startFail.error)
    }
    const t0 = Date.now()
    const env: NodeJS.ProcessEnv = { ...process.env, EXILE_OCR_LANG: this.opts.lang }
    delete env.ELECTRON_RUN_AS_NODE
    let proc: OcrProc
    try {
      proc = native ? native(env) : spawn(launch!.command, launch!.args, { windowsHide: true, env })
    } catch (e) {
      // Node 對 EPERM 是當場拋出(不走 'error' 事件)→ 一樣要記失敗,否則掃描每秒重試
      const err = new OcrError('spawn-failed', (e as Error).message)
      if (native) err.reason = (e as { reason?: OcrStartReason }).reason ?? 'model-load'
      this.startFail = { at: Date.now(), count: (this.startFail?.count ?? 0) + 1, error: err }
      this.opts.log(`[ocr] 無法啟動:${err.message}`)
      return Promise.reject(err)
    }
    this.proc = proc
    const p = new Promise<OcrReady>((resolve, reject) => {
      let settled = false
      /** 就緒前失敗:記下來拉長下次啟動的間隔;被換掉的舊行程不算 */
      const failStart = (err: OcrError) => {
        if (native) err.reason = 'model-load'
        if (this.proc === proc) this.startFail = { at: Date.now(), count: (this.startFail?.count ?? 0) + 1, error: err }
        reject(err)
      }
      const startTimer = setTimeout(() => {
        if (settled) return
        settled = true
        failStart(new OcrError('timeout', `OCR 行程 ${this.opts.startTimeoutMs} ms 內沒有就緒`))
        this.kill('start timeout')
      }, this.opts.startTimeoutMs)
      let buf = ''
      proc.stdout.setEncoding('utf8')
      proc.stdout.on('data', (chunk: string) => {
        buf += chunk
        let nl: number
        while ((nl = buf.indexOf('\n')) >= 0) {
          const raw = buf.slice(0, nl).replace(/^﻿/, '').trim()
          buf = buf.slice(nl + 1)
          if (!raw) continue
          let msg: any
          try { msg = JSON.parse(raw) } catch {
            this.opts.log(`[ocr] 非 JSON 輸出:${raw.slice(0, 200)}`)
            continue
          }
          if (!settled && msg.ready === true) {
            settled = true
            clearTimeout(startTimer)
            this.startFail = null
            this.readyInfo = msg
            this.opts.log(`[ocr] 行程就緒lang=${msg.lang} langs=${(msg.langs ?? []).join(',')}(${Date.now() - t0} ms)`)
            resolve(msg as OcrReady)
            continue
          }
          if (!settled && msg.error) {
            settled = true
            clearTimeout(startTimer)
            this.opts.log(`[ocr] 無法啟動:${msg.error}`)
            failStart(new OcrError('spawn-failed', String(msg.error)))
            continue
          }
          this.onResponse(msg)
        }
      })
      proc.stderr.setEncoding('utf8')
      proc.stderr.on('data', (chunk: string) => {
        const s = chunk.trim()
        if (s) this.opts.log(`[ocr] stderr: ${s.slice(0, 500)}`)
      })
      proc.on('error', (e) => {
        if (!settled) {
          settled = true
          clearTimeout(startTimer)
          failStart(new OcrError('spawn-failed', e.message))
        }
        // 第 22 步:只處理「目前這個」行程的結束 —— 換語言(`setLang`)後舊行程的 exit 事件晚到,不可清掉剛啟動的新行程
        if (this.proc === proc) this.onExit(`error ${e.message}`)
      })
      proc.on('exit', (code) => {
        if (!settled) {
          settled = true
          clearTimeout(startTimer)
          failStart(new OcrError('crashed', `OCR 行程在就緒前結束(exit ${code})`))
        }
        else if (native && this.proc === proc && ++this.nativeCrashes >= NATIVE_MAX_CRASHES) {
          const err = new OcrError('crashed', `連續當掉 ${this.nativeCrashes} 次(exit ${code})`)
          err.reason = 'model-load'
          this.startFail = { at: Date.now(), count: START_RETRY_MS.length, error: err }
          this.nativeCrashes = 0
        }
        if (this.proc === proc) this.onExit(`exit ${code}`)
      })
    })
    this.readyPromise = p
    p.catch(() => { if (this.proc === proc) this.kill('start failed') })
    return p
  }

  private onResponse (msg: any) {
    const id = String(msg.id ?? '')
    const p = this.pending.get(id)
    if (!p) return
    this.pending.delete(id)
    clearTimeout(p.timer)
    if (msg.error) p.reject(new OcrError('ocr-failed', String(msg.error)))
    else { this.nativeCrashes = 0; p.resolve({ ms: msg.ms, w: msg.w, h: msg.h, lines: msg.lines ?? [] }) }
  }

  private onExit (reason: string) {
    if (this.proc) this.opts.log(`[ocr] 行程結束(${reason})`)
    this.proc = null
    this.readyPromise = null
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer)
      p.reject(new OcrError('crashed', `OCR 行程結束(${reason})`))
      this.pending.delete(id)
    }
  }

  private kill (reason: string) {
    const proc = this.proc
    if (!proc) return
    this.opts.log(`[ocr] 結束行程(${reason})`)
    try { proc.kill() } catch {}
    this.onExit(reason)
  }

  /** 起不來的原因排除了 → 下一次辨識馬上再試,不等重試間隔 */
  retryNow (): void { this.startFail = null }

  /** 語言包是否可用(會視需要啟動行程)。`fresh` = 不沿用 30 秒內的缺包結果(使用者剛裝好、按重新檢查)。 */
  async available (opts: { fresh?: boolean } = {}): Promise<{ ok: true, lang: string, langs: string[] } | { ok: false, error: OcrErrorKind, lang: string, message: string, reason?: OcrStartReason }> {
    const lang = this.opts.lang
    if (opts.fresh) {
      this.startFail = null
      this.nativeCrashes = 0
    }
    try {
      const r = await this.start()
      this.armIdle()
      return { ok: true, lang: r.lang, langs: r.langs }
    } catch (e) {
      const err = e instanceof OcrError ? e : new OcrError('spawn-failed', String(e))
      return { ok: false, error: err.kind, lang, message: err.message, ...(err.reason ? { reason: err.reason } : {}) }
    }
  }

  /** `image` = BitmapDecoder 認得的編碼影像(JPEG / PNG);寫進暫存檔後送路徑 */
  recognize (image: Buffer, opts: RecognizeOptions = {}): Promise<OcrResult> {
    return this.enqueue({ image }, opts)
  }

  recognizeFile (file: string, opts: RecognizeOptions = {}): Promise<OcrResult> {
    return this.enqueue({ path: file }, opts)
  }

  /** 影像寫進暫存檔;寫不進去回 null(呼叫端退回 base64) */
  private async writeTemp (id: string, image: Buffer): Promise<string | null> {
    const dir = this.opts.tmpDir
    try {
      if (!this.tmpReady) {
        this.tmpReady = fsp.mkdir(dir, { recursive: true }).then(async () => {
          const n = await cleanStaleOcrFiles(dir)
          if (n) this.opts.log(`[ocr] 清掉 ${n} 個殘留暫存檔(${dir})`)
        })
        this.tmpReady.catch(() => { this.tmpReady = null })
      }
      await this.tmpReady
      const file = path.join(dir, `${process.pid}-${this.instance}-${id}.img`)
      await fsp.writeFile(file, image)
      return file
    } catch (e) {
      if (!this.tmpWarned) {
        this.tmpWarned = true
        this.opts.log(`[ocr] 暫存檔寫不進去(${dir}:${(e as Error).message}),改用 stdin base64`)
      }
      return null
    }
  }

  private enqueue (src: { image?: Buffer, path?: string }, opts: RecognizeOptions): Promise<OcrResult> {
    const run = async (): Promise<OcrResult> => {
      await this.start()
      const proc = this.proc
      if (!proc) throw new OcrError('crashed', 'OCR 行程不在')
      const id = String(++this.seq)
      const payload: { id: string, path?: string, image?: string, words?: false } = { id }
      let tmp: string | null = null
      if (src.path != null) {
        payload.path = src.path
      } else if (src.image) {
        tmp = await this.writeTemp(id, src.image)
        if (tmp) payload.path = tmp
        else payload.image = src.image.toString('base64')
      }
      if (opts.words === false) payload.words = false
      try {
        // 寫暫存檔期間行程可能已經結束(逾時 / 崩潰 / close)
        if (this.proc !== proc) throw new OcrError('crashed', 'OCR 行程不在')
        return await new Promise<OcrResult>((resolve, reject) => {
          const timer = setTimeout(() => {
            if (!this.pending.has(id)) return
            this.pending.delete(id)
            reject(new OcrError('timeout', `OCR 逾時(${this.opts.timeoutMs} ms)`))
            this.kill('request timeout')
          }, this.opts.timeoutMs)
          this.pending.set(id, { resolve, reject, timer })
          proc.stdin.write(JSON.stringify(payload) + '\n')
        })
      } finally {
        if (tmp) await fsp.unlink(tmp).catch(() => {})
      }
    }
    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null }
    const next = this.chain.then(run, run)
    this.chain = next.catch(() => {})
    void this.chain.then(() => { this.armIdle() })
    return next
  }

  private armIdle () {
    if (!this.opts.idleMs || this.pending.size) return
    if (this.idleTimer) clearTimeout(this.idleTimer)
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null
      if (!this.pending.size && this.proc) this.close('idle')
    }, this.opts.idleMs)
    this.idleTimer.unref?.()
  }

  close (reason = 'close') {
    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null }
    const proc = this.proc
    if (!proc) return
    try { proc.stdin.end() } catch {}
    this.kill(reason)
  }
}
