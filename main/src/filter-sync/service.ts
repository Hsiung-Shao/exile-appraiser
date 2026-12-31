/**
 * 過濾器同步服務(2026-12-15,分支開發中;規格 = FilterBlade `docs/ea-sync.md`)。
 * 配對 → 憑證(safeStorage 加密存檔)→ 依排程檢查 → 驗證 → 備份 → 安全寫入遊戲資料夾 → 通知玩家在遊戲按「重新載入過濾器」。
 * 不模擬按鍵、不產生 / 修改過濾器內容、不做任何付費判斷(402 只顯示伺服器的訊息)。
 *
 * 檔案(都在 `dataDir` = userData/filter-sync):
 * - `state.json`:非機密狀態(連結名稱、代別、ETag、自己寫過的檔案雜湊、自訂資料夾、上次檢查 / 更新);
 * - `token.bin`:safeStorage 加密的裝置憑證(safeStorage 不可用 = 只放記憶體,下次啟動要重新配對);
 * - `pending.filter`:等玩家決定要不要覆蓋的新版;
 * - `backups/<檔名>/<毫秒>.filter`:覆蓋前的舊檔,每份過濾器保留最近 3 版。
 * 憑證不進記錄、錯誤訊息也不帶出。依賴全部注入(測試用暫存資料夾 + 假 fetch / 假時鐘)。
 */
import * as fs from 'fs/promises'
import * as path from 'path'
import { randomBytes } from 'crypto'
import type { FilterSyncActionResult, FilterSyncView } from '@ipc/types'
import {
  backupsToPrune, classifyFilterResponse, defaultFilterFolder, isOnlineFiltersPath, isOwnFile,
  normalizePairCode, parsePairBody, parseRetryAfterMs, serverErrorText, sha256Hex,
  type FilterGame, type FilterReason, type HeaderGetter, type WrittenRecord
} from './core'
import { SyncScheduler, type CheckOutcome, type CheckTrigger } from './scheduler'

export interface SyncFetchResponse { status: number, headers: HeaderGetter, body: Uint8Array }
export type SyncFetch = (url: string, init: { method: 'GET' | 'POST' | 'DELETE', headers: Record<string, string>, body?: string }) => Promise<SyncFetchResponse>

export interface SyncCrypt {
  available: () => boolean
  encrypt: (plain: string) => Buffer
  decrypt: (data: Buffer) => string
}

export type SyncNotice = { kind: 'updated', name: string, reason: FilterReason | null } | { kind: 'conflict', file: string } | { kind: 'unlinked' }

export interface FilterSyncDeps {
  baseUrl: string
  dataDir: string
  /** 要用到預設資料夾時才呼叫:沒配對的人不讀「文件」資料夾(2026-12-26 使用者裁定;啟動時先讀曾讓整個程式停住) */
  documentsDir: () => string
  /** 遊戲自己的「文件」資料夾(Linux 的 Proton);null = 用 `documentsDir` */
  gameDocumentsDir?: (game: FilterGame) => string | null
  fetch: SyncFetch
  crypt: SyncCrypt
  now?: () => number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (h: unknown) => void
  /** 右下角通知(只提示,不送任何按鍵) */
  notify?: (n: SyncNotice) => void
  /** 狀態變了(廣播給 renderer) */
  onChange?: (v: FilterSyncView) => void
  log?: (line: string) => void
}

interface PersistedState {
  v: 1
  game: FilterGame | null
  name: string | null
  file: string | null
  etag: string | null
  written: WrittenRecord | null
  folder: string | null
  lastCheckAt: number | null
  lastCheckTrigger: string | null
  lastCheckOutcome: FilterSyncView['lastCheckOutcome']
  lastUpdateAt: number | null
  lastReason: FilterSyncView['lastReason']
  filterUpdated: string | null
  message: FilterSyncView['message']
  conflict: { file: string, receivedAt: number, sha256: string, etag: string | null, reason: FilterReason | null, updated: string | null } | null
}

const EMPTY: PersistedState = {
  v: 1, game: null, name: null, file: null, etag: null, written: null, folder: null,
  lastCheckAt: null, lastCheckTrigger: null, lastCheckOutcome: null, lastUpdateAt: null, lastReason: null,
  filterUpdated: null, message: null, conflict: null
}

/** 本地端錯誤字串(伺服器的 `{error}` 原樣顯示) */
export const SYNC_TEXT = {
  badCode: '配對碼要是 8 個英數字(例如 K7QM-2XPD)。',
  pairFailed: '配對失敗,請到網站重新取得配對碼。',
  pairBadResponse: '伺服器回應格式不對,配對沒有完成。',
  network: '連不上 ExileFilter 網站,稍後會再試。',
  unlinked: '已解除連結。',
  notLinked: '尚未連結過濾器。',
  noToken: '這台電腦不能安全保存憑證,重新啟動後要重新配對。',
  folderMissing: (p: string) => `找不到遊戲資料夾:${p}。請確認遊戲裝好,或在下面改成正確的資料夾。`,
  folderOnline: '不能選 onlinefilters 資料夾(那是遊戲自己管理的線上過濾器)。',
  writeFailed: (e: string) => `寫入過濾器失敗,原本的檔案沒有變動:${e}`,
  invalid: (detail: string) => `下載的過濾器沒通過驗證,已丟棄(${detail})。`,
  httpError: (status: number) => `伺服器回應 HTTP ${status}。`,
  retry: (sec: number) => `伺服器忙碌,約 ${sec} 秒後再試。`,
  tooSoon: (sec: number) => `剛檢查過,${sec} 秒後才能再檢查。`,
  busy: '正在檢查中。',
  conflict: (file: string) => `遊戲資料夾裡的「${file}」不是 EA 寫的(玩家原檔或手動改過)。要先備份再覆蓋嗎?`,
  noConflict: '沒有等待確認的新版。',
  noBackup: '找不到這份備份。'
} as const

export class FilterSyncService {
  private st: PersistedState = { ...EMPTY }
  private token: string | null = null
  private persisted = false
  readonly scheduler: SyncScheduler
  private readonly now: () => number

  constructor (private readonly d: FilterSyncDeps) {
    this.now = d.now ?? Date.now
    this.scheduler = new SyncScheduler({
      now: this.now,
      setTimer: d.setTimer ?? ((fn, ms) => setTimeout(fn, ms)),
      clearTimer: d.clearTimer ?? ((h) => { clearTimeout(h as NodeJS.Timeout) }),
      enabled: () => this.linked,
      run: (trigger) => this.check(trigger)
    })
  }

  get linked (): boolean { return this.token != null && this.st.game != null }

  private get statePath () { return path.join(this.d.dataDir, 'state.json') }
  private get tokenPath () { return path.join(this.d.dataDir, 'token.bin') }
  private get pendingPath () { return path.join(this.d.dataDir, 'pending.filter') }
  private backupDir (file: string) { return path.join(this.d.dataDir, 'backups', file) }
  private log (line: string) { (this.d.log ?? console.log)(`[filter-sync] ${line}`) }

  // ---- 載入 / 存檔 ----

  async load (): Promise<void> {
    await fs.mkdir(this.d.dataDir, { recursive: true })
    try {
      const j = JSON.parse(await fs.readFile(this.statePath, 'utf8')) as Partial<PersistedState>
      if (j && j.v === 1) this.st = { ...EMPTY, ...j }
    } catch { /* 沒有 / 壞掉 = 沒配對 */ }
    try {
      const enc = await fs.readFile(this.tokenPath)
      if (this.d.crypt.available()) {
        this.token = this.d.crypt.decrypt(enc)
        this.persisted = true
      }
    } catch { /* 沒有憑證 */ }
    if (this.token == null && this.st.game != null) {
      // 有連結資訊但憑證不見(safeStorage 不可用 / 檔案被刪):當成沒連結,保留自訂資料夾與「自己寫過的檔案」記錄
      this.st = { ...this.st, game: null, name: null, etag: null, conflict: null, message: { kind: 'error', text: SYNC_TEXT.noToken } }
      await this.save()
    }
    this.log(`載入:${this.linked ? `已連結 ${this.st.game} 「${this.st.name ?? ''}」` : '沒有連結'}`)
  }

  private async save (): Promise<void> {
    const tmp = `${this.statePath}.tmp`
    await fs.writeFile(tmp, JSON.stringify(this.st, null, 1), 'utf8')
    await fs.rename(tmp, this.statePath)
  }

  private async commit (patch: Partial<PersistedState>): Promise<void> {
    this.st = { ...this.st, ...patch }
    await this.save()
    this.emit()
  }

  private emit (): void {
    if (!this.d.onChange) return
    void this.view().then(v => { this.d.onChange?.(v) }, () => {})
  }

  // ---- 狀態 ----

  folderFor (game: FilterGame | null): string | null {
    if (this.st.folder) return this.st.folder
    return game ? defaultFilterFolder(this.d.gameDocumentsDir?.(game) ?? this.d.documentsDir(), game) : null
  }

  async view (): Promise<FilterSyncView> {
    const folder = this.folderFor(this.st.game)
    return {
      linked: this.linked,
      persisted: this.persisted,
      game: this.linked ? this.st.game : null,
      name: this.linked ? this.st.name : null,
      file: this.linked ? this.st.file : null,
      folder,
      folderCustom: this.st.folder != null,
      folderExists: folder != null && await isDir(folder),
      lastCheckAt: this.st.lastCheckAt,
      lastCheckTrigger: this.st.lastCheckTrigger,
      lastCheckOutcome: this.st.lastCheckOutcome,
      lastUpdateAt: this.st.lastUpdateAt,
      lastReason: this.st.lastReason,
      filterUpdated: this.st.filterUpdated,
      message: this.st.message,
      conflict: this.st.conflict ? { file: this.st.conflict.file, receivedAt: this.st.conflict.receivedAt } : null,
      backups: this.st.file ? await this.listBackups(this.st.file) : [],
      busy: this.scheduler.busy,
      nextCheckAt: this.scheduler.nextAt,
      manualReadyAt: this.scheduler.manualReadyAt
    }
  }

  private async result (error?: string): Promise<FilterSyncActionResult> {
    const view = await this.view()
    return error ? { ok: false, error, view } : { ok: true, view }
  }

  // ---- 配對 / 解除 ----

  async pair (raw: string): Promise<FilterSyncActionResult> {
    const code = normalizePairCode(raw)
    if (!code) return await this.result(SYNC_TEXT.badCode)
    let res: SyncFetchResponse
    try {
      res = await this.d.fetch(`${this.d.baseUrl}/api/sync/pair`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code })
      })
    } catch (e) {
      this.log(`配對連線失敗:${errText(e)}`)
      return await this.result(SYNC_TEXT.network)
    }
    if (res.status !== 200) {
      this.log(`配對失敗 HTTP ${res.status}`)
      let msg = serverErrorText(res.body) ?? SYNC_TEXT.pairFailed
      if (res.status === 429) msg = `${msg}(${Math.round(parseRetryAfterMs(res.headers.get('retry-after'), this.now()) / 1000)} 秒後再試)`
      return await this.result(msg)
    }
    const p = parsePairBody(res.body)
    if (!p) return await this.result(SYNC_TEXT.pairBadResponse)
    this.token = p.token
    this.persisted = false
    if (this.d.crypt.available()) {
      try {
        await fs.writeFile(this.tokenPath, this.d.crypt.encrypt(p.token))
        this.persisted = true
      } catch (e) { this.log(`憑證存檔失敗:${errText(e)}`) }
    } else {
      await fs.rm(this.tokenPath, { force: true })
    }
    // 換了一份過濾器:舊的 ETag / 等待確認的新版作廢;「自己寫過的檔案」記錄留著(同名檔還是 EA 寫的)
    await fs.rm(this.pendingPath, { force: true })
    await this.commit({
      game: p.game, name: p.name, file: p.file, etag: null, conflict: null,
      message: this.persisted ? null : { kind: 'info', text: SYNC_TEXT.noToken }
    })
    this.log(`配對成功:${p.game} 「${p.name}」→ ${p.file}(憑證${this.persisted ? '已加密存檔' : '只在記憶體'})`)
    this.scheduler.onPaired()
    return await this.result()
  }

  async unlink (): Promise<FilterSyncActionResult> {
    const token = this.token
    if (token) {
      try {
        const res = await this.d.fetch(`${this.d.baseUrl}/api/sync/device`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })
        this.log(`解除連結 HTTP ${res.status}`)
      } catch (e) {
        // 伺服器那邊之後會因為憑證沒人用而失效;本機照樣刪掉
        this.log(`解除連結連線失敗(本機照樣刪除憑證):${errText(e)}`)
      }
    }
    await this.forget({ kind: 'info', text: SYNC_TEXT.unlinked })
    return await this.result()
  }

  /** 刪掉憑證與連結資訊;遊戲資料夾裡的過濾器檔不動,備份與自訂資料夾留著 */
  private async forget (message: FilterSyncView['message']): Promise<void> {
    this.token = null
    this.persisted = false
    this.scheduler.stop()
    await fs.rm(this.tokenPath, { force: true })
    await fs.rm(this.pendingPath, { force: true })
    await this.commit({ game: null, name: null, etag: null, conflict: null, message })
  }

  // ---- 檢查 ----

  /** 「立即檢查」:兩次之間至少 60 秒 */
  async checkNow (): Promise<FilterSyncActionResult> {
    if (!this.linked) return await this.result(SYNC_TEXT.notLinked)
    const r = this.scheduler.manual()
    if (!r.ok) {
      if (r.reason === 'too-soon') return await this.result(SYNC_TEXT.tooSoon(Math.ceil((r.waitMs ?? 0) / 1000)))
      if (r.reason === 'busy') return await this.result(SYNC_TEXT.busy)
      return await this.result(SYNC_TEXT.notLinked)
    }
    return await this.result()
  }

  /** 排程呼叫;回傳要不要依 Retry-After 再試 */
  async check (trigger: CheckTrigger): Promise<CheckOutcome> {
    const token = this.token
    const game = this.st.game
    if (!token || !game) return {}
    this.emit() // busy
    const base = { lastCheckAt: this.now(), lastCheckTrigger: trigger }
    let res: SyncFetchResponse
    try {
      const headers: Record<string, string> = { Authorization: `Bearer ${token}` }
      // 玩家把檔案刪掉 / 搬走時不帶 ETag,否則伺服器回 304、畫面說「已是最新」但檔案不在
      if (this.st.etag && await this.writtenStillThere()) headers['If-None-Match'] = this.st.etag
      res = await this.d.fetch(`${this.d.baseUrl}/api/sync/filter`, { method: 'GET', headers })
    } catch (e) {
      this.log(`檢查(${trigger})連線失敗:${errText(e)}`)
      await this.commit({ ...base, lastCheckOutcome: 'error', message: { kind: 'error', text: SYNC_TEXT.network } })
      return {}
    }
    const r = classifyFilterResponse(res.status, res.headers, res.body, game, this.now())
    this.log(`檢查(${trigger})HTTP ${res.status} → ${r.kind}`)
    switch (r.kind) {
      case 'unchanged':
        await this.commit({ ...base, lastCheckOutcome: 'unchanged', message: null })
        return {}
      case 'unlinked':
        await this.commit(base)
        await this.forget({ kind: 'info', text: SYNC_TEXT.unlinked })
        this.d.notify?.({ kind: 'unlinked' })
        return {}
      case 'payment':
        await this.commit({ ...base, lastCheckOutcome: 'error', message: { kind: 'error', text: r.message ?? SYNC_TEXT.httpError(402) } })
        return {}
      case 'retry':
        await this.commit({
          ...base,
          lastCheckOutcome: 'error',
          message: { kind: 'error', text: r.message ? `${r.message}(${SYNC_TEXT.retry(Math.round(r.retryAfterMs / 1000))})` : SYNC_TEXT.retry(Math.round(r.retryAfterMs / 1000)) }
        })
        return { retryAfterMs: r.retryAfterMs }
      case 'invalid':
        this.log(`驗證失敗(${r.problem}):${r.detail}`)
        await this.commit({ ...base, lastCheckOutcome: 'error', message: { kind: 'error', text: SYNC_TEXT.invalid(r.problem === 'sha256' ? '雜湊不符' : r.problem === 'game' ? '遊戲代別不符' : r.problem === 'size' ? '檔案太大' : '內容是空的') } })
        return {}
      case 'error':
        await this.commit({ ...base, lastCheckOutcome: 'error', message: { kind: 'error', text: r.message ?? SYNC_TEXT.httpError(r.status) } })
        return {}
      case 'new': {
        const file = r.file ?? this.st.file
        if (!file) {
          await this.commit({ ...base, lastCheckOutcome: 'error', message: { kind: 'error', text: SYNC_TEXT.invalid('沒有檔名') } })
          return {}
        }
        await this.commit({ ...base, file })
        await this.install(file, Buffer.from(r.bytes), r.sha256, { etag: r.etag, reason: r.reason, updated: r.updated })
        return {}
      }
    }
  }

  private async writtenStillThere (): Promise<boolean> {
    const folder = this.folderFor(this.st.game)
    const w = this.st.written
    // 資料夾本身有問題由 install 回報;沒寫過(例如同名檔等玩家決定)照原本帶 ETag
    // 上次寫的是另一份(換過過濾器 / 遊戲)也一樣:目前這份從沒寫過
    if (!w || w.file !== this.st.file || !folder || !await isDir(folder)) return true
    return await exists(path.join(folder, w.file))
  }

  /** 驗證過的新版 → 遊戲資料夾。同名檔不是自己寫的 → 暫存起來等玩家決定 */
  private async install (
    file: string, bytes: Buffer, sha: string,
    meta: { etag: string | null, reason: FilterReason | null, updated: string | null },
    force = false
  ): Promise<void> {
    const folder = this.folderFor(this.st.game)
    const problem = await this.folderProblem(folder)
    if (problem) {
      // ETag 不更新:資料夾修好後下次檢查會重新下載
      await this.commit({ lastCheckOutcome: 'error', message: { kind: 'error', text: problem } })
      return
    }
    const target = path.join(folder!, file)
    let existing: Buffer | null
    try {
      existing = await readOrNull(target)
    } catch (e) {
      // 讀不到 ≠ 沒有:可能是玩家自己的同名檔,不可以直接蓋掉
      await this.commit({ lastCheckOutcome: 'error', message: { kind: 'error', text: SYNC_TEXT.writeFailed(errText(e)) } })
      return
    }
    if (existing && sha256Hex(existing) === sha) {
      // 內容已經一樣(例如還原後伺服器又發回同一版)
      await this.commit({ etag: meta.etag, written: { file, sha256: sha }, lastCheckOutcome: 'unchanged', message: null, conflict: null })
      return
    }
    if (existing && !force && !isOwnFile(this.st.written, file, sha256Hex(existing))) {
      await fs.writeFile(this.pendingPath, bytes)
      await this.commit({
        lastCheckOutcome: 'conflict',
        message: { kind: 'info', text: SYNC_TEXT.conflict(file) },
        conflict: { file, receivedAt: this.now(), sha256: sha, etag: meta.etag, reason: meta.reason, updated: meta.updated }
      })
      this.log(`「${file}」不是 EA 寫的,新版先放著等玩家確認`)
      this.d.notify?.({ kind: 'conflict', file })
      return
    }
    try {
      if (existing) await this.backup(file, existing)
      await atomicWrite(target, bytes)
    } catch (e) {
      this.log(`寫入失敗:${errText(e)}`)
      await this.commit({ lastCheckOutcome: 'error', message: { kind: 'error', text: SYNC_TEXT.writeFailed(errText(e)) } })
      return
    }
    await fs.rm(this.pendingPath, { force: true })
    await this.commit({
      etag: meta.etag,
      written: { file, sha256: sha },
      lastCheckOutcome: 'updated',
      lastUpdateAt: this.now(),
      lastReason: meta.reason,
      filterUpdated: meta.updated,
      message: null,
      conflict: null
    })
    this.log(`已寫入 ${target}(${bytes.byteLength} bytes${existing ? ',舊檔已備份' : ''})`)
    this.d.notify?.({ kind: 'updated', name: this.st.name ?? file, reason: meta.reason })
  }

  /** 玩家對「同名檔案不是 EA 寫的」的回答 */
  async resolveConflict (overwrite: boolean): Promise<FilterSyncActionResult> {
    const c = this.st.conflict
    if (!c) return await this.result(SYNC_TEXT.noConflict)
    if (!overwrite) {
      // 放棄這一版:ETag 照記,同一版不再問;伺服器有更新的版本時會再問
      await fs.rm(this.pendingPath, { force: true })
      await this.commit({ conflict: null, etag: c.etag, message: null, lastCheckOutcome: 'unchanged' })
      return await this.result()
    }
    const bytes = await readOrNull(this.pendingPath).catch(() => null)
    if (!bytes || sha256Hex(bytes) !== c.sha256) {
      await this.commit({ conflict: null })
      return await this.result(SYNC_TEXT.noConflict)
    }
    await this.install(c.file, bytes, c.sha256, { etag: c.etag, reason: c.reason, updated: c.updated }, true)
    const err = this.st.lastCheckOutcome === 'error' ? this.st.message?.text : undefined
    return await this.result(err)
  }

  // ---- 備份 / 還原 ----

  private async backup (file: string, bytes: Buffer): Promise<void> {
    const dir = this.backupDir(file)
    await fs.mkdir(dir, { recursive: true })
    let t = this.now()
    // 同一毫秒連兩次(測試 / 還原後馬上更新)不互蓋
    while (await exists(path.join(dir, `${t}.filter`))) t++
    await fs.writeFile(path.join(dir, `${t}.filter`), bytes)
    for (const name of backupsToPrune(await fs.readdir(dir))) await fs.rm(path.join(dir, name), { force: true })
  }

  async listBackups (file: string): Promise<FilterSyncView['backups']> {
    const dir = this.backupDir(file)
    let names: string[]
    try { names = await fs.readdir(dir) } catch { return [] }
    const out: FilterSyncView['backups'] = []
    for (const n of names) {
      if (!/^\d{10,16}\.filter$/.test(n)) continue
      try {
        const s = await fs.stat(path.join(dir, n))
        out.push({ id: n.slice(0, -'.filter'.length), at: Number(n.slice(0, -'.filter'.length)), size: s.size })
      } catch { /* 剛被刪 */ }
    }
    return out.sort((a, b) => b.at - a.at)
  }

  /** 一鍵還原:目前的檔案先備份,再寫回選的那一版;之後當成 EA 自己寫的檔案 */
  async restore (id: string): Promise<FilterSyncActionResult> {
    const file = this.st.file
    if (!file || !/^\d{10,16}$/.test(id)) return await this.result(SYNC_TEXT.noBackup)
    const src = path.join(this.backupDir(file), `${id}.filter`)
    const bytes = await readOrNull(src).catch(() => null)
    if (!bytes) return await this.result(SYNC_TEXT.noBackup)
    const folder = this.folderFor(this.st.game)
    const problem = await this.folderProblem(folder)
    if (problem) return await this.result(problem)
    const target = path.join(folder!, file)
    try {
      const current = await readOrNull(target)
      // 先把要還原的讀進記憶體了,備份輪替刪掉它也沒關係
      if (current && sha256Hex(current) !== sha256Hex(bytes)) await this.backup(file, current)
      await atomicWrite(target, bytes)
    } catch (e) {
      return await this.result(SYNC_TEXT.writeFailed(errText(e)))
    }
    await this.commit({ written: { file, sha256: sha256Hex(bytes) }, lastUpdateAt: this.now(), lastReason: 'restore', message: null })
    this.log(`已還原 ${file} 的備份 ${id}`)
    this.d.notify?.({ kind: 'updated', name: this.st.name ?? file, reason: null })
    return await this.result()
  }

  // ---- 資料夾 ----

  private async folderProblem (folder: string | null): Promise<string | null> {
    if (!folder) return SYNC_TEXT.notLinked
    if (isOnlineFiltersPath(folder)) return SYNC_TEXT.folderOnline
    // 資料夾不存在就報錯,不自己建立
    if (!await isDir(folder)) return SYNC_TEXT.folderMissing(folder)
    return null
  }

  /** 設定頁選資料夾:位置真的變了就立刻檢查 */
  async changeFolder (folder: string | null): Promise<FilterSyncActionResult> {
    const before = this.folderFor(this.st.game)
    const r = await this.setFolder(folder)
    if (!r.ok || r.view.folder === before || !r.view.folderExists) return r
    this.scheduler.onFolderChanged()
    return await this.result()
  }

  /** null = 回到預設資料夾 */
  async setFolder (folder: string | null): Promise<FilterSyncActionResult> {
    if (folder != null) {
      if (isOnlineFiltersPath(folder)) return await this.result(SYNC_TEXT.folderOnline)
      if (!await isDir(folder)) return await this.result(SYNC_TEXT.folderMissing(folder))
    }
    // 換資料夾 = 新位置還沒寫過:清 ETag,下次檢查重新下載
    await this.commit({ folder, etag: null, message: null })
    this.log(`資料夾:${folder ?? '(預設)'}`)
    return await this.result()
  }
}

async function isDir (p: string): Promise<boolean> {
  try { return (await fs.stat(p)).isDirectory() } catch { return false }
}

async function exists (p: string): Promise<boolean> {
  try { await fs.access(p); return true } catch { return false }
}

/** 檔案不存在 → null;其他讀取錯誤照丟 */
async function readOrNull (p: string): Promise<Buffer | null> {
  try {
    return await fs.readFile(p)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}

/** 先寫同資料夾的暫存檔,成功後再換掉原檔;失敗時原檔不動、暫存檔刪掉 */
export async function atomicWrite (target: string, bytes: Uint8Array): Promise<void> {
  const tmp = path.join(path.dirname(target), `.${path.basename(target)}.${randomBytes(4).toString('hex')}.ea-tmp`)
  try {
    await fs.writeFile(tmp, bytes, { flag: 'wx' })
    await fs.rename(tmp, target)
  } catch (e) {
    await fs.rm(tmp, { force: true }).catch(() => {})
    throw e
  }
}

function errText (e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}
