/**
 * 取代上游 `web/background/IPC.ts`(WebSocket + `/proxy/` HTTP 代理)。
 *
 * - 在 Electron 內:`window.host`(preload 的 contextBridge)。所有交易站請求都經 main process 的
 *   session fetch 送出,才帶得到 Cloudflare 的 cookie。
 * - 在純瀏覽器(`npm run dev` 直接開 5173 看 UI):沒有 host,`proxy` 直接用 `fetch`(會被 CORS/CF 擋,
 *   只夠看畫面),設定存 localStorage。
 * - 瀏覽器預覽(main 的 preview-server,docs/browser-preview.md):boot script 造的 `window.host` shim(`isPreview: true`),
 *   方法經 RPC 到 main,與 Electron 內行為相同(設定寫同一份 config.json);視窗控制類是 no-op。
 */
import type { HostApi, ItemTextEvent, HostConfigForMain, FocusChangeEvent, TrackAreaOpts, WindowMode, GameId, ClientLogStatus, GameAreaEvent, GuideAction, GuideLogReplay, GuideLogRequest, TimerAction } from '@ipc/types'
import type { GuideLogEvent } from '../../../../core/src/campaign/todo'
import type { ConfigChangedEvent, HotkeyRegistration, OcrAvailability, OcrInstallResult, OcrRegionPickTarget, RevealScanEvent, SettingsTabId, LegacySettingsTabId, UpdaterInfo } from '@ipc/types'
import type { GamepadRecordEvent, LogEntry, LogSnapshot, PerfRendererReport, PerfState, PerfStateEvent, RuneshapeScanEvent, RuneshapeStats, RuneshapeUiState, ScanMaskReport, OverlayContentState, StashCursorEvent, RitualScanEvent, StashDumpResult, StashScanEvent, StashStats } from '@ipc/types'
import type { FilterSyncActionResult, FilterSyncView } from '@ipc/types'
import type { RegexBookmarkRunEvent, RegexPasteRequest, RegexPasteResult, RegexShareRequest } from '@ipc/types'
import { shallowRef } from 'vue'
import type { HttpFetch } from '@exile-appraiser/core/http'
import { withRetryAfter } from '@exile-appraiser/core/http'
import { fetchViaHost, toResponse, type ProxyInit } from './host-fetch'
import { perfHooks } from '../perf/renderer-perf'

const LS_KEY = 'exile-appraiser.config'
const LS_REGEX_KEY = 'exile-appraiser.regex_state'
const LS_DUST_KEY = 'exile-appraiser.dust_ui'
const LS_BOSS_KEY = 'exile-appraiser.boss_profit_ui'
const LS_ATLAS_BUILDS_KEY = 'exile-appraiser.atlas_build_poe1'
const LS_ATLAS_UI_KEY = 'exile-appraiser.atlas_ui'

class HostTransport {
  get isElectron (): boolean { return window.host != null }
  get version (): string { return window.host?.version ?? 'dev' }
  /** 純瀏覽器(沒有 host)一律當備援視窗版面。 */
  get windowMode (): WindowMode { return window.host?.windowMode ?? 'window' }
  get isOverlay (): boolean { return this.windowMode === 'overlay' }
  /** 在一般瀏覽器裡透過 main 的預覽伺服器執行(不是 Electron 視窗)。 */
  get isPreview (): boolean { return window.host?.isPreview === true }

  /**
   * 最近一次送出的交易站查詢(POST `/api/trade{,2}/search|exchange/…` 的 body),一鍵回報附上「實際送出的查詢」用。
   * 只記 body 與網址,不記回應。
   */
  readonly lastTradeQuery = shallowRef<{ url: string, body: unknown, at: number } | null>(null)

  /**
   * 與 `fetch` 同形狀;交易層透過 `httpFetch` 拿到裝了 429 重試的版本。
   * `init.signal`:經 main 代理時轉成 `requestId` + `http-abort`(`host-fetch.ts`);main 端另有 30 秒預設逾時。
   */
  proxy = async (url: string, init?: ProxyInit): Promise<Response> => {
    if (init?.method === 'POST' && init.body && /\/api\/trade2?\/(search|exchange)\//.test(url)) {
      try { this.lastTradeQuery.value = { url, body: JSON.parse(init.body), at: Date.now() } } catch {}
    }
    // B8:查價延遲打點(效能診斷關著時 perfHooks.trade 是 null,只多一個 `?.`)
    perfHooks.trade?.('request', url)
    const res = window.host ? toResponse(await fetchViaHost(window.host, url, init)) : await fetch(url, init)
    perfHooks.trade?.('response', url)
    return res
  }

  /**
   * 429 Retry-After 等待事件(面板頂端 --warn 細條倒數用)。每次等待都換一個新物件(`seq` 遞增),
   * 同秒數連續兩次也會觸發 watch。
   */
  readonly rateLimitWait = shallowRef<{ seconds: number, seq: number }>({ seconds: 0, seq: 0 })

  /** 最近一次 Retry-After 等待秒數(唯讀;要跟著變化請 watch `rateLimitWait`)。 */
  get rateLimitWaitSeconds (): number { return this.rateLimitWait.value.seconds }

  /** 交給 core 交易層的 HttpFetch(含 Retry-After 一次重試)。 */
  httpFetch: HttpFetch = withRetryAfter(async (url, init) => await this.proxy(url, init), {
    onWait: (s) => { this.rateLimitWait.value = { seconds: s, seq: this.rateLimitWait.value.seq + 1 } }
  })

  async loadConfig (): Promise<string | null> {
    if (window.host) return window.host.loadConfig()
    try { return localStorage.getItem(LS_KEY) } catch { return null }
  }

  async saveConfig (contents: string): Promise<void> {
    if (window.host) return window.host.saveConfig(contents)
    try { localStorage.setItem(LS_KEY, contents) } catch {}
  }

  // ---- Poe Regex 面板狀態(main 寫 userData/regex_state.json;純瀏覽器用 localStorage) ----
  async regexStateLoad (): Promise<string | null> {
    if (window.host) return window.host.regexStateLoad()
    try { return localStorage.getItem(LS_REGEX_KEY) } catch { return null }
  }

  async regexStateSave (contents: string): Promise<void> {
    if (window.host) return window.host.regexStateSave(contents)
    try { localStorage.setItem(LS_REGEX_KEY, contents) } catch {}
  }

  // ---- 拆粉排行面板狀態(main 寫 userData/dust_ui.json;純瀏覽器用 localStorage) ----
  async dustUiLoad (): Promise<string | null> {
    if (window.host?.dustUiLoad) return window.host.dustUiLoad()
    try { return localStorage.getItem(LS_DUST_KEY) } catch { return null }
  }

  async dustUiSave (contents: string): Promise<void> {
    if (window.host?.dustUiSave) return window.host.dustUiSave(contents)
    try { localStorage.setItem(LS_DUST_KEY, contents) } catch {}
  }

  // ---- 王戰收益面板記憶(main 寫 userData/boss_profit_ui.json;純瀏覽器用 localStorage) ----
  async bossProfitUiLoad (): Promise<string | null> {
    if (window.host?.bossProfitUiLoad) return window.host.bossProfitUiLoad()
    try { return localStorage.getItem(LS_BOSS_KEY) } catch { return null }
  }

  async bossProfitUiSave (contents: string): Promise<void> {
    if (window.host?.bossProfitUiSave) return window.host.bossProfitUiSave(contents)
    try { localStorage.setItem(LS_BOSS_KEY, contents) } catch {}
  }

  // ---- 輿圖策略(main 寫 userData/atlas_build_poe1.json / atlas_ui.json;純瀏覽器用 localStorage) ----
  async atlasBuildsLoad (): Promise<string | null> {
    if (window.host?.atlasBuildsLoad) return window.host.atlasBuildsLoad()
    try { return localStorage.getItem(LS_ATLAS_BUILDS_KEY) } catch { return null }
  }

  async atlasBuildsSave (contents: string): Promise<void> {
    if (window.host?.atlasBuildsSave) return window.host.atlasBuildsSave(contents)
    try { localStorage.setItem(LS_ATLAS_BUILDS_KEY, contents) } catch {}
  }

  async atlasUiLoad (): Promise<string | null> {
    if (window.host?.atlasUiLoad) return window.host.atlasUiLoad()
    try { return localStorage.getItem(LS_ATLAS_UI_KEY) } catch { return null }
  }

  async atlasUiSave (contents: string): Promise<void> {
    if (window.host?.atlasUiSave) return window.host.atlasUiSave(contents)
    try { localStorage.setItem(LS_ATLAS_UI_KEY, contents) } catch {}
  }

  // ---- poe.ninja 價格表快取(main 寫 userData/cache/ninja/<game>_<league>.json;純瀏覽器只存在記憶體) ----
  private readonly ninjaMemory = new Map<string, string>()

  async ninjaCacheLoad (game: GameId, league: string): Promise<string | null> {
    if (window.host?.ninjaCacheLoad) return window.host.ninjaCacheLoad(game, league)
    return this.ninjaMemory.get(`${game}|${league}`) ?? null
  }

  async ninjaCacheSave (game: GameId, league: string, contents: string): Promise<void> {
    if (window.host?.ninjaCacheSave) return window.host.ninjaCacheSave(game, league, contents)
    this.ninjaMemory.set(`${game}|${league}`, contents)
  }

  /** 送設定給 main,回傳熱鍵註冊結果;純瀏覽器沒有 main → `null`。 */
  async updateHostConfig (cfg: HostConfigForMain): Promise<HotkeyRegistration | null> {
    if (!window.host) return null
    return await window.host.updateHostConfig(cfg)
  }

  onItemText (cb: (e: ItemTextEvent) => void): () => void {
    return window.host?.onItemText(cb) ?? (() => {})
  }

  onFocusChange (cb: (e: FocusChangeEvent) => void): () => void {
    return window.host?.onFocusChange(cb) ?? (() => {})
  }

  onHideWidget (cb: () => void): () => void {
    return window.host?.onHideWidget(cb) ?? (() => {})
  }

  onSwitchGame (cb: (game: GameId) => void): () => void {
    return window.host?.onSwitchGame(cb) ?? (() => {})
  }

  onOpenSettings (cb: (e: { tab: SettingsTabId | LegacySettingsTabId }) => void): () => void {
    return window.host?.onOpenSettings?.(cb) ?? (() => {})
  }

  trackArea (opts: TrackAreaOpts): void { window.host?.trackArea(opts) }
  focusGame (): void { window.host?.focusGame() }
  usedRecently (isOverlay: boolean): void { window.host?.usedRecently(isOverlay) }

  async openExternal (url: string): Promise<void> {
    if (window.host) return window.host.openExternal(url)
    window.open(url, '_blank')
  }

  async openCaptcha (url: string): Promise<void> {
    if (window.host) return window.host.openCaptcha(url)
    window.open(url, '_blank')
  }

  async hideWindow (): Promise<void> { await window.host?.hideWindow() }
  async resizeWindow (w: number, h: number): Promise<void> { await window.host?.resizeWindow(w, h) }

  /** 設定視窗「結束程式」可用:只有 Electron 視窗(預覽端 / 純瀏覽器沒有 `app-quit`)。 */
  get canQuit (): boolean { return !this.isPreview && typeof window.host?.appQuit === 'function' }
  async appQuit (): Promise<void> { if (this.canQuit) await window.host?.appQuit?.() }
  /** 第五輪 30.5:能不能從設定頁重新啟動(預覽端 / 純瀏覽器不行) */
  get canRelaunch (): boolean { return !this.isPreview && typeof window.host?.appRelaunch === 'function' }
  async appRelaunch (contents: string): Promise<void> { if (this.canRelaunch) await window.host?.appRelaunch?.(contents) }
  /** 第五輪 30.5:這次啟動實際套用的硬體加速;預覽端 / 純瀏覽器回 undefined */
  async hwAccelActive (): Promise<boolean | undefined> {
    if (this.isPreview || typeof window.host?.hwAccelActive !== 'function') return undefined
    return await window.host.hwAccelActive()
  }

  /** 自訂背景圖:只有 Electron 視窗能開檔案對話框(預覽 / 純瀏覽器沒有) */
  get canPickBg (): boolean { return !this.isPreview && typeof window.host?.bgPick === 'function' }
  /** 檔案對話框選圖 → main 複製到 userData/backgrounds → 檔名;取消 / 失敗 / 不支援 → null */
  async bgPick (): Promise<string | null> { return this.canPickBg ? (await window.host?.bgPick?.()) ?? null : null }
  /** 懸浮選單速查表:同上,存 userData/cheatsheets(預覽 / 純瀏覽器沒有對話框) */
  get canPickSheet (): boolean { return !this.isPreview && typeof window.host?.sheetPick === 'function' }
  /** 一次可選多張(2026-11-25);回傳這次匯入的檔名,取消 = [](舊版 main 回單一字串也收) */
  async sheetPick (keep: string[] = []): Promise<string[]> {
    const r = this.canPickSheet ? await window.host?.sheetPick?.(keep) : null
    return r == null ? [] : Array.isArray(r) ? r : [r]
  }

  /** 2026-11-28 計時器音效:同上,存 userData/timer-sounds(只留一個);取消 / 失敗 / 預覽 → null */
  get canPickSound (): boolean { return !this.isPreview && typeof window.host?.soundPick === 'function' }
  async soundPick (): Promise<string | null> { return this.canPickSound ? (await window.host?.soundPick?.()) ?? null : null }

  // ---- 自動更新(main/src/AppUpdater.ts)。純瀏覽器沒有更新器:一律「不支援」。 ----
  async getUpdaterInfo (): Promise<UpdaterInfo> {
    if (window.host) return window.host.getUpdaterInfo()
    return { state: 'not-available', reason: 'not-supported' }
  }

  async checkForUpdate (): Promise<void> { await window.host?.checkForUpdate() }
  async downloadUpdate (): Promise<void> { await window.host?.downloadUpdate() }
  async installUpdate (): Promise<void> { await window.host?.installUpdate() }

  onHotkeyRegistration (cb: (r: HotkeyRegistration) => void): () => void {
    return window.host?.onHotkeyRegistration?.(cb) ?? (() => {})
  }

  onUpdaterState (cb: (info: UpdaterInfo) => void): () => void {
    return window.host?.onUpdaterState(cb) ?? (() => {})
  }

  /** 第 34 步:更新提醒「略過此版本」(只有 Electron 視窗;預覽 shim 沒有 → no-op)。 */
  onUpdateReminderSkip (cb: (version: string) => void): () => void {
    return window.host?.onUpdateReminderSkip?.(cb) ?? (() => {})
  }

  /** 倉庫價格熱鍵在功能關著時按下(只有 Electron 視窗;預覽 shim 沒有 → no-op)。 */
  onStashEnable (cb: () => void): () => void {
    return window.host?.onStashEnable?.(cb) ?? (() => {})
  }

  // ---- 瀏覽器預覽同步(main 在 config-save 後廣播;自己存的不會收到) ----
  onConfigChanged (cb: (e: ConfigChangedEvent) => void): () => void {
    return window.host?.onConfigChanged?.(cb) ?? (() => {})
  }

  /** 另一端存了正則勾選 / 書籤(main 在 regex-state-save 寫檔後廣播;自己存的不會收到) */
  onRegexStateChanged (cb: (e: ConfigChangedEvent) => void): () => void {
    return window.host?.onRegexStateChanged?.(cb) ?? (() => {})
  }

  /** 啟動(或沿用)預覽伺服器並用預設瀏覽器開啟;純瀏覽器沒有 main → null。 */
  async openPreview (): Promise<{ url: string } | null> {
    if (!window.host?.openPreview) return null
    return await window.host.openPreview()
  }

  /** 系統字體清單(設定 › 徽章外觀);純瀏覽器 / 失敗 → [] */
  async listFonts (): Promise<string[]> {
    try {
      const r = await window.host?.listFonts?.()
      return Array.isArray(r) ? r.filter((n): n is string => typeof n === 'string') : []
    } catch (e) {
      console.warn('[fonts] 讀系統字體失敗', e)
      return []
    }
  }

  async getPreviewUrl (): Promise<string | null> {
    if (!window.host?.getPreviewUrl) return null
    return await window.host.getPreviewUrl()
  }

  // ---- 第 28 步:設定 › 記錄(main/src/app-log.ts) ----
  /** 記錄快照(帶 `sinceSeq` 只回較新的);純瀏覽器沒有 main → 空 */
  async getLog (sinceSeq?: number): Promise<LogSnapshot> {
    return (await window.host?.getLog?.(sinceSeq)) ?? { entries: [], lastSeq: 0 }
  }

  /** 記錄分頁開 / 關:通知 main 要不要送 `log-lines`(預覽端 no-op) */
  logSubscribe (on: boolean): void { window.host?.logSubscribe?.(on) }
  onLogLines (cb: (entries: LogEntry[]) => void): () => void {
    return window.host?.onLogLines?.(cb) ?? (() => {})
  }

  /** 2026-12-21 手把熱鍵錄製:只有 Electron 視窗(預覽 / 純瀏覽器讀不到手把) */
  get canRecordGamepad (): boolean { return !this.isPreview && typeof window.host?.gamepadRecord === 'function' }
  gamepadRecord (on: boolean): void { window.host?.gamepadRecord?.(on) }
  onGamepadRecord (cb: (e: GamepadRecordEvent) => void): () => void {
    return window.host?.onGamepadRecord?.(cb) ?? (() => {})
  }
  onGamepadNav (cb: (mask: number) => void): () => void {
    return window.host?.onGamepadNav?.(cb) ?? (() => {})
  }

  /** 預覽端收不到 `log-lines`(不在 PREVIEW_EVENTS),記錄分頁要改輪詢 */
  get logIsPolled (): boolean { return this.isPreview || typeof window.host?.onLogLines !== 'function' }
  /** 開記錄資料夾:只有 Electron 視窗(預覽 / 純瀏覽器沒有) */
  get canOpenLogFolder (): boolean { return !this.isPreview && typeof window.host?.openLogFolder === 'function' }
  async openLogFolder (): Promise<void> { if (this.canOpenLogFolder) await window.host?.openLogFolder?.() }
  /** 匯出記錄檔:只有 Electron 視窗;回傳存的路徑,取消回 null */
  get canExportLog (): boolean { return !this.isPreview && typeof window.host?.exportLog === 'function' }
  async exportLog (summary: string[]): Promise<string | null> { return this.canExportLog ? (await window.host?.exportLog?.(summary)) ?? null : null }
  /** 開設定資料夾:只有 Electron 視窗(預覽 / 純瀏覽器沒有) */
  get canOpenConfigFolder (): boolean { return !this.isPreview && typeof window.host?.openConfigFolder === 'function' }
  async openConfigFolder (): Promise<void> { if (this.canOpenConfigFolder) await window.host?.openConfigFolder?.() }
  get canCreateDesktopShortcut (): boolean { return !this.isPreview && typeof window.host?.createDesktopShortcut === 'function' }
  /** 回 'done' | 'dev' | 'failed' */
  async createDesktopShortcut (): Promise<'done' | 'dev' | 'failed'> {
    try {
      const r = await window.host?.createDesktopShortcut?.()
      return r?.ok ? 'done' : (r?.reason ?? 'failed')
    } catch { return 'failed' }
  }

  // ---- 2026-12-15 過濾器同步(main/src/filter-sync/;只有 Electron 視窗) ----
  get canFilterSync (): boolean { return !this.isPreview && typeof window.host?.filterSyncGet === 'function' }
  async filterSyncGet (): Promise<FilterSyncView | null> { return this.canFilterSync ? ((await window.host?.filterSyncGet?.()) ?? null) : null }
  /** 呼叫失敗(IPC 拋錯)當成 `{ ok: false }`,錯誤字串給畫面顯示 */
  async filterSync (action: 'pair' | 'check' | 'unlink' | 'restore' | 'resolve' | 'folder', arg?: string | boolean): Promise<FilterSyncActionResult | null> {
    if (!this.canFilterSync) return null
    const h = window.host!
    try {
      switch (action) {
        case 'pair': return await h.filterSyncPair!(String(arg ?? ''))
        case 'check': return await h.filterSyncCheck!()
        case 'unlink': return await h.filterSyncUnlink!()
        case 'restore': return await h.filterSyncRestore!(String(arg ?? ''))
        case 'resolve': return await h.filterSyncResolve!(arg === true)
        case 'folder': return await h.filterSyncPickFolder!(arg === true)
      }
    } catch (e) {
      const view = await this.filterSyncGet()
      return view ? { ok: false, error: e instanceof Error ? e.message : String(e), view } : null
    }
  }
  onFilterSyncState (cb: (v: FilterSyncView) => void): () => void {
    return (this.canFilterSync ? window.host?.onFilterSyncState?.(cb) : undefined) ?? (() => {})
  }

  // ---- 第 29 步:設定 › 記錄 › 效能(main/src/perf/perf-monitor.ts;只有 Electron 視窗) ----
  get canPerf (): boolean { return !this.isPreview && typeof window.host?.perfGet === 'function' }
  async perfGet (): Promise<PerfState | null> { return this.canPerf ? ((await window.host?.perfGet?.()) ?? null) : null }
  async perfSet (on: boolean): Promise<PerfState | null> { return this.canPerf ? ((await window.host?.perfSet?.(on)) ?? null) : null }
  async perfOpenFile (): Promise<void> { if (this.canPerf) await window.host?.perfOpenFile?.() }
  /** B8:renderer 指標回報(renderer/src/web/perf/renderer-perf.ts;只在效能診斷開著時送) */
  perfRenderer (r: PerfRendererReport): void { if (this.canPerf) window.host?.perfRenderer?.(r) }
  /** B8:效能診斷開 / 關(main 廣播;預覽端收不到) */
  onPerfState (cb: (e: PerfStateEvent) => void): () => void {
    return (this.canPerf ? window.host?.onPerfState?.(cb) : undefined) ?? (() => {})
  }

  // ---- 靈魂之井揭露面板(褻瀆)自動辨識(main/src/ocr/reveal-scan.ts;只有 overlay 會收到事件) ----
  onRevealScanResult (cb: (e: RevealScanEvent) => void): () => void {
    return window.host?.onRevealScanResult?.(cb) ?? (() => {})
  }

  async revealStats (): Promise<RuneshapeStats | undefined> {
    return await window.host?.revealStats?.()
  }

  /** 純瀏覽器 / 預覽端 → undefined(無從檢查)。 */
  async ocrRevealAvailable (): Promise<OcrAvailability | undefined> {
    if (!window.host?.ocrRevealAvailable) return undefined
    return await window.host.ocrRevealAvailable()
  }

  get canInstallOcrPack (): boolean { return !this.isPreview && typeof window.host?.ocrInstallPack === 'function' }

  /** 一鍵安裝目前辨識語言的 OCR 語言包(跳 UAC,裝完才回) */
  async ocrPickFolder (): Promise<OcrInstallResult | null> { return this.isPreview ? null : await window.host?.ocrPickFolder?.() ?? null }
  async ocrInstallPack (): Promise<OcrInstallResult> { return await window.host?.ocrInstallPack?.() ?? { kind: 'failed' } }

  get canOpenLanguageSettings (): boolean { return !this.isPreview && typeof window.host?.openLanguageSettings === 'function' }

  /** 開 Windows 設定 › 語言與地區(裝 OCR 語言包) */
  async openLanguageSettings (): Promise<void> { await window.host?.openLanguageSettings?.() }

  // ---- WP-S2:在遊戲畫面上框選 OCR 區域(overlay 限定;預覽端 / 純瀏覽器 no-op) ----
  /** overlay 取得焦點(可點擊),框選層開啟時呼叫 */
  async overlayActivate (): Promise<void> { await window.host?.overlayActivate?.() }
  /** 框選確認後請褻瀆自動辨識立刻重看;main 判斷不適用時回 false */
  async ocrRevealNow (): Promise<boolean | undefined> { return await window.host?.ocrRevealNow?.() }
  /** 框選熱鍵:`hotkeyOcrRegion`(target 省略 = 揭露面板)、`hotkeyRuneshapeRegion`(target = runeshape,2026-10-01) */
  onOcrRegionPick (cb: (target?: OcrRegionPickTarget) => void): () => void {
    return window.host?.onOcrRegionPick?.(cb) ?? (() => {})
  }

  // ---- WP-R2:符文塑形面板自動查價(overlay 限定;預覽端 / 純瀏覽器 no-op) ----
  onRuneshapeScanResult (cb: (e: RuneshapeScanEvent) => void): () => void {
    return window.host?.onRuneshapeScanResult?.(cb) ?? (() => {})
  }

  // ---- PoE1 倉庫價格疊層(overlay 限定;預覽端 / 純瀏覽器 no-op) ----
  onStashScanResult (cb: (e: StashScanEvent) => void): () => void {
    return window.host?.onStashScanResult?.(cb) ?? (() => {})
  }

  onStashCursor (cb: (e: StashCursorEvent) => void): () => void {
    return window.host?.onStashCursor?.(cb) ?? (() => {})
  }

  // ---- PoE2 祭祀面板價格(overlay 限定) ----
  onRitualScanResult (cb: (e: RitualScanEvent) => void): () => void {
    return window.host?.onRitualScanResult?.(cb) ?? (() => {})
  }

  async stashStats (): Promise<StashStats | undefined> {
    return await window.host?.stashStats?.()
  }

  /** 除錯「存下倉庫擷取畫面」:只有 Electron 視窗(預覽 / 純瀏覽器沒有) */
  get canStashDump (): boolean { return !this.isPreview && typeof window.host?.stashDump === 'function' }
  async stashDump (): Promise<StashDumpResult> {
    return this.canStashDump ? await window.host!.stashDump!() : { ok: false, reason: 'unsupported' }
  }

  /** 查價面板 / 設定 / 框選層開著 → main 暫停掃描 */
  runeshapeUiState (s: RuneshapeUiState): void { window.host?.runeshapeUiState?.(s) }

  /** 第五輪 30.4:overlay 上有沒有東西要畫(main 據此閒置隱藏 overlay 視窗;overlay/overlay-content.ts) */
  overlayContent (s: OverlayContentState): void { this.lastOverlayContent = s; window.host?.overlayContent?.(s) }
  /** B8:最近一次回報的 overlay 內容(效能診斷只在 overlay 上有東西時量幀間隔;還沒回報 = null) */
  lastOverlayContent: OverlayContentState | null = null

  // ---- 第 33 步:正則書籤快捷存取(main/src/regex-paste.ts) ----
  /** 能交給 main 複製 + 貼進遊戲(Electron 視窗;預覽 / 純瀏覽器沒有 → 呼叫端自己複製) */
  get canRegexPaste (): boolean { return !this.isPreview && typeof window.host?.regexPaste === 'function' }
  /** main 複製 + 貼進遊戲;不支援 → null */
  async regexPaste (req: RegexPasteRequest): Promise<RegexPasteResult | null> {
    if (!this.canRegexPaste) return null
    return (await window.host?.regexPaste?.(req)) ?? null
  }

  /** 快速面板熱鍵(只有 overlay 會收到) */
  onRegexQuickOpen (cb: () => void): () => void {
    return window.host?.onRegexQuickOpen?.(cb) ?? (() => {})
  }

  /** 2026-11-09:計時器熱鍵(只有 overlay 會收到;2026-11-10 起含 pause / undo / skip) */
  onTimerAction (cb: (action: TimerAction) => void): () => void {
    return window.host?.onTimerAction?.(cb) ?? (() => {})
  }

  /** 2026-11-10 speedrun:Client.txt 進入區域(只有 overlay + 自動開始 / 分段開著時) */
  onGameArea (cb: (e: GameAreaEvent) => void): () => void {
    return window.host?.onGameArea?.(cb) ?? (() => {})
  }


  /** 2026-12-06 章節助手熱鍵(只有 overlay 會收到) */
  onGuideAction (cb: (action: GuideAction) => void): () => void {
    return window.host?.onGuideAction?.(cb) ?? (() => {})
  }

  /** 章節助手待辦自動打勾(2026-12-23):Client.txt 新的一筆 */
  onGuideLog (cb: (e: GuideLogEvent) => void): () => void {
    return window.host?.onGuideLog?.(cb) ?? (() => {})
  }

  /** 開始監看某個 Client.txt(遊戲剛開 / 換檔案)→ 該回讀了 */
  onGuideLogReady (cb: () => void): () => void {
    return window.host?.onGuideLogReady?.(cb) ?? (() => {})
  }

  /** 回讀這一輪的進度;遊戲沒開 / 瀏覽器預覽 = null */
  async readGuideLog (req: GuideLogRequest): Promise<GuideLogReplay | null> {
    return (await window.host?.readGuideLog?.(req)) ?? null
  }

  /** Client.txt 監看狀態(設定頁);預覽 / 純瀏覽器沒有 → null */
  async clientLogStatus (): Promise<ClientLogStatus | null> {
    return (await window.host?.clientLogStatus?.()) ?? null
  }

  get canPickClientLog (): boolean { return !this.isPreview && typeof window.host?.clientLogPick === 'function' }
  /** 檔案對話框選 Client.txt → 路徑;取消 / 不支援 → null */
  async clientLogPick (): Promise<string | null> { return this.canPickClientLog ? (await window.host?.clientLogPick?.()) ?? null : null }

  /** 書籤個別熱鍵 */
  onRegexBookmarkRun (cb: (e: RegexBookmarkRunEvent) => void): () => void {
    return window.host?.onRegexBookmarkRun?.(cb) ?? (() => {})
  }

  // ---- 一鍵從 PobTools 送正則分享碼(main/src/regex-share.ts;預覽 / 純瀏覽器沒有) ----
  /** main 之後收到的分享碼請求(第二個行程帶 `--regex-share`) */
  onRegexShare (cb: (req: RegexShareRequest) => void): () => void {
    return window.host?.onRegexShare?.(cb) ?? (() => {})
  }

  /**
   * 啟動參數帶來、還沒送出的那一筆(先掛好 `onRegexShare` 再呼叫);沒有 / 不支援 = null。
   * 預覽分頁也呼叫(main 依來源只交出目標為 preview 的那一筆:overlay 而遊戲沒開時開的瀏覽器設定頁)。
   */
  async regexShareTake (): Promise<RegexShareRequest | null> {
    return (await window.host?.regexShareTake?.()) ?? null
  }

  async runeshapeStats (): Promise<RuneshapeStats | undefined> {
    return await window.host?.runeshapeStats?.()
  }

  /** 第 18 步:畫在遊戲上的徽章 / 提示外框(main 擷取後遮掉;overlay/scan-mask.ts) */
  scanMask (r: ScanMaskReport): void { window.host?.scanMask?.(r) }
}

export const MainProcess = new HostTransport()
export const Host: HostTransport & Pick<HostApi, never> = MainProcess
