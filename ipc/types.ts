/**
 * main ↔ renderer 的合約(經 preload 的 contextBridge 暴露成 `window.host`)。
 * 上游 APT 是 WebSocket + 本機 HTTP server;本專案直接用 ipcMain.handle / contextBridge,不開 port。
 * 例外:瀏覽器預覽(`main/src/preview-server.ts`,docs/browser-preview.md)用 boot script 在一般瀏覽器裡造出同形狀的
 * `window.host`(`isPreview: true`),方法走 `POST ~rpc`、事件走 SSE。
 * 視窗模式兩種:`overlay`(預設,照 APT 疊在遊戲視窗上)與 `window`(備援:獨立小視窗,`--window` 或設定 overlayMode=false)。
 */
import type { GuideLogEvent } from '../core/src/campaign/todo'

export interface HostFetchInit {
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  body?: string
  /** main 端逾時(ms,預設 30 秒,夾在 1 秒 ~ 5 分鐘;涵蓋讀完 body)。逾時 reject 一般 Error,與網路錯誤同形狀。 */
  timeoutMs?: number
  /** 可中止的請求 id(renderer 的 AbortSignal 觸發時以 `fetchAbort(requestId)` / IPC `http-abort` 中止)。 */
  requestId?: string
}

/** main 端用 session fetch(帶 Cloudflare cookie)後回傳的可序列化結果。 */
export interface HostFetchResult {
  status: number
  statusText: string
  headers: Array<[string, string]>
  body: string
}

export interface ItemTextEvent {
  clipboard: string
  /** 按下熱鍵時的游標螢幕座標(視窗定位用)。 */
  position: { x: number, y: number }
  /** 鎖定查價(`hotkeyLocked`):overlay 取得焦點、面板可點擊,不隨滑鼠移開消失。 */
  focusOverlay: boolean
  /** 2026-11-09:`hotkeyPoedb` / 2026-11-13 `hotkeyWiki` 複製的物品 → renderer 開 poedb / wiki 頁,不開查價面板(省略 = 查價) */
  target?: ItemTextTarget
}

/** 2026-11-18:`map-check` = PoE1 地圖詞綴檢查(`hotkeyMapCheck`,overlay 取得焦點、不查價) */
export type ItemTextTarget = 'poedb' | 'wiki' | 'map-check'

/** APT `MAIN->OVERLAY::focus-change`。 */
export interface FocusChangeEvent {
  game: boolean
  overlay: boolean
  usingHotkey: boolean
}

/** APT `OVERLAY->MAIN::track-area`(座標都是 CSS/DIP 像素,Windows 由 main 轉成實體像素)。 */
export interface TrackAreaOpts {
  holdKey: string
  closeThreshold: number
  from: { x: number, y: number }
  area: { x: number, y: number, width: number, height: number }
  dpr: number
}

export type WindowMode = 'overlay' | 'window'

/** 與 `@exile-appraiser/core/realm` 的 `Game` 相同(ipc 不依賴 core)。 */
export type GameId = 'poe1' | 'poe2'

/** 第 25 步:OCR 辨識語言設定(`follow` = 跟隨客戶端語言) */
export type OcrLangSetting = 'follow' | 'cmn-Hant' | 'en'

export interface HostConfigForMain {
  /** 快速查價主鍵(APT 語意:不含修飾鍵,如 `D`)。 */
  hotkey: string
  /** 快速查價要按住的修飾鍵(`Ctrl` / `Alt`);放開後移動滑鼠面板就關。 */
  hotkeyHold: string
  /** 鎖定查價(如 `Ctrl + Alt + D`)。 */
  hotkeyLocked: string
  /** 切換 overlay/遊戲焦點(如 `Shift + Space`)。 */
  overlayKey: string
  /** 目前遊戲。overlay 模式下與啟動時綁定的遊戲不同 → main 寫設定並重新啟動(overlay 只能綁一次)。 */
  game: GameId
  /** 每款遊戲 overlay 附著的視窗標題(精確比對;預設 `Path of Exile` / `Path of Exile 2`)。 */
  windowTitleBy: Record<GameId, string>
  /** 偵測到另一款遊戲的視窗(且目前這款不在)就自動切換。 */
  autoSwitchGame: boolean
  /** overlay 模式(false = 獨立視窗);變更時 main 立即重新啟動。 */
  overlayMode: boolean
  restoreClipboard: boolean
  /** 客戶端語言:剪貼簿第一行 `物品種類: ` / `Item Class: ` 的偵測依它。 */
  language: 'cmn-Hant' | 'en'
  /**
   * 第 25 步:OCR 辨識語言(褻瀆 / 符文塑形共用):`follow` = 跟隨客戶端語言(預設;舊設定檔 / 舊 renderer 沒有這欄 = follow)、
   * `cmn-Hant` = 固定繁中語言包、`en` = 固定英文語言包。與介面語言、客戶端語言(查價解析)三者獨立。`main/src/ocr/ocr-lang.ts`。
   */
  ocrLang?: OcrLangSetting
  /** 介面語言:main 的托盤選單依它重建(main/src/tray-strings.ts)。 */
  uiLanguage: 'cmn-Hant' | 'cmn-Hans' | 'en'
  /**
   * WP-S:PoE2 靈魂之井揭露面板熱鍵(預設 `Ctrl + Shift + R`;空字串 = 不註冊)。只在 overlay 模式 + PoE2 + `revealAutoEnabled` 時註冊。
   * 2026-10-01 起 = **暫停 / 繼續褻瀆自動辨識**(原本是「按一次辨識一次」)。
   */
  hotkeyOcrReveal: string
  /** 2026-10-01:褻瀆(揭露面板)自動持續辨識(預設開;舊設定檔沒有這欄 = 開)。 */
  revealAutoEnabled?: boolean
  /** 2026-10-01:褻瀆自動辨識的掃描間隔(ms,100–3000,預設 1000;下限 2026-10-01 由 500 放寬)。 */
  revealIntervalMs?: number
  /** WP-S:OCR 搜尋範圍(client 比例座標 0–1);null = 整個遊戲畫面(自動找面板)。WP-S2 起優先用它、區域內沒找到再找整個畫面。 */
  ocrRegion: OcrRegion | null
  /** WP-S2:在遊戲畫面上框選 OCR 區域的熱鍵(預設空字串 = 不註冊);註冊條件同 `hotkeyOcrReveal`(overlay + PoE2 + 遊戲前景)。 */
  hotkeyOcrRegion: string
  /** WP-R2:PoE2 符文塑形面板自動查價(預設關)。 */
  runeshapeEnabled: boolean
  /** WP-R2:符文塑形面板區域(client 比例 0–1);null = 未框選 → 自動尋找面板(低頻整個 client ×1 定位 + 記憶體快取)。 */
  runeshapeRegion: OcrRegion | null
  /** WP-R2:掃描間隔(ms,100–3000,預設 1000;下限 2026-10-01 由 500 放寬)。 */
  runeshapeIntervalMs: number
  /** WP-R2:暫停 / 繼續自動查價的熱鍵(預設空 = 不註冊;overlay + PoE2 + 已啟用才註冊)。 */
  hotkeyRuneshapeToggle: string
  /** PoE1 倉庫價格疊層(碎片頁三子頁;預設開;只在 PoE1 + overlay 有作用)。舊 renderer 沒有這欄 = 開 */
  stashPricesEnabled?: boolean
  /** PoE2 祭祀面板價格(預設開) */
  ritualPricesEnabled?: boolean
  /** 祭祀面板區域(client 比例);null / 省略 = 自動找 */
  ritualRegion?: OcrRegion | null
  /** PoE1 倉庫價格疊層掃描間隔(ms,100–3000,預設 1000) */
  stashPricesIntervalMs?: number
  /** PoE1 倉庫價格疊層搜尋區域(client 比例;倉庫格子大概範圍,只當擬合的先驗;null / 省略 = 預設倉庫面板區,舊版按鈕列區域也當預設) */
  stashRegion?: OcrRegion | null
  /** 2026-10-15:倉庫價值 —— 讀每格堆疊數量算小計 / 整頁總價(預設開;舊 renderer 沒有這欄 = 開;main `StashScan` 依此決定讀不讀數量) */
  stashReadQuantity?: boolean
  /** 2026-10-15:倉庫價格顯示方式(`auto` 一直偵測 / `hotkey` 按 `hotkeyStashToggle` 才偵測;舊 renderer 沒有這欄 = auto) */
  stashTriggerMode?: 'auto' | 'hotkey'
  /** 2026-10-15:伺服器(倉庫價格 / 倉庫價值只支援國際服,台服 main `StashScan` 完全不掃描;舊 renderer 沒有這欄 = 國際服) */
  realm?: 'intl' | 'tw'
  /** 2026-10-01:框選符文塑形面板區域的熱鍵(預設空 = 不註冊;註冊條件同 `hotkeyOcrRegion`:overlay + PoE2 + 遊戲前景)。 */
  hotkeyRuneshapeRegion?: string
  /** 2026-12-28:PoE2 祭祀面板重新辨識(預設空) */
  hotkeyRitualRefresh?: string
  /** 2026-10-14:PoE1 倉庫價格暫停 / 繼續熱鍵(預設空 = 不註冊;overlay + PoE1 就註冊,功能關著時按下 = 啟動)。 */
  hotkeyStashToggle?: string
  /** 2026-10-14:框選倉庫 OCR 區域的熱鍵(預設空 = 不註冊;overlay + PoE1 才註冊)。 */
  hotkeyStashRegion?: string
  /** 自動更新(預設 true):安裝版背景下載新版、結束程式時靜默套用;false = 手動(按下載 → 按安裝)。見 main/src/updater-core.ts。 */
  autoUpdate: boolean
  /** 啟動時在主螢幕右下角短暫顯示「已在背景執行」提示(預設 true;main/src/startup-toast.ts)。 */
  startupToast: boolean
  /** 第 34 步:有新版本時每 10 分鐘在右下角提醒(預設 true;舊 renderer / 缺欄位 = 開;main/src/update-reminder.ts)。 */
  updateReminder?: boolean
  /** 第 34 步:提醒裡按「略過此版本」的版號(同版號不再提醒;null = 沒有略過)。 */
  updateSkippedVersion?: string | null
  /** 2026-10-01:聊天指令熱鍵(兩個遊戲皆可;只在 overlay 模式、遊戲前景時註冊)。 */
  commands?: ChatCommand[]
  /** 2026-10-01:倉庫搜尋一鍵輸入熱鍵(同上)。 */
  stashSearch?: StashSearchEntry[]
  /**
   * 2026-10-01(第 15 步,移植 APT):倉庫頁籤捲動 —— 遊戲在前景時 Ctrl + 滾輪送 ← / →(預設開;舊設定檔 / 舊 renderer 沒有這欄 = 開)。
   * 只在 overlay 模式生效;開著時遊戲在前景期間會持有 uiohook 掛鉤(main/src/stash-scroll.ts)。
   */
  stashScroll?: boolean
  /** 第 33 步:正則書籤快速面板熱鍵(預設空 = 不註冊;只在 overlay 模式、遊戲前景時註冊)。 */
  hotkeyRegexQuick?: string
  /**
   * 第 33 步:正則書籤的個別熱鍵(renderer 由 `regex_state.json` 的書籤整理,`regex/src/quick.ts` `bookmarkHotkeys`)。
   * main 只註冊 `game` = 目前遊戲的(只在 overlay 模式);觸發時把 `{ index, name, game }` 送回 renderer 算出搜尋字串。
   */
  regexBookmarkHotkeys?: RegexBookmarkHotkey[]
  /** 2026-11-09(移植 APT):游標下物品開 poedb / poe2db 頁的熱鍵(預設空 = 不註冊;兩種視窗模式都註冊) */
  hotkeyPoedb?: string
  /** 2026-11-13(移植 APT / EE2 `openWiki`):游標下物品開 poewiki / poe2wiki 頁的熱鍵(註冊條件同 `hotkeyPoedb`) */
  hotkeyWiki?: string
  /** 2026-11-18(移植 APT map-check):PoE1 地圖詞綴檢查熱鍵(預設空;只在 overlay + PoE1 註冊) */
  hotkeyMapCheck?: string
  /** 2026-11-09(移植 APT 碼表):計時器開始 / 暫停、歸零熱鍵(預設空;只在 overlay 且 `timerDisplay` 不是 off 時註冊,不送任何按鍵) */
  hotkeyTimerToggle?: string
  hotkeyTimerReset?: string
  /** 計時器顯示時機(省略 = active:跑著或有時間才顯示;always 一直顯示;off 不顯示也不註冊熱鍵) */
  timerDisplay?: 'active' | 'always' | 'off'
  /** 2026-11-10 speedrun 計時器:暫停 / 撤銷分段 / 跳過分段熱鍵(預設空;註冊條件同 hotkeyTimerToggle) */
  hotkeyTimerPause?: string
  hotkeyTimerUndo?: string
  hotkeyTimerSkip?: string
  /** 目前遊戲的路線開了自動開始或自動分段 → main 監看 Client.txt(overlay + timerDisplay 非 off 才看) */
  speedrunAutoLog?: boolean
  /** Client.txt 手動路徑(空 = 自動找) */
  clientLogPath?: string
  /** 2026-12-06 章節助手開著(只 PoE1)→ main 也監看 Client.txt(overlay 才看) */
  campaignGuide?: boolean
  /** 2026-12-06 章節助手上一區 / 下一區熱鍵(預設空;只在 overlay + PoE1 + 章節助手開著時註冊,不送任何按鍵) */
  hotkeyGuidePrev?: string
  hotkeyGuideNext?: string
  /** 2026-12-23 章節助手小卡縮小 / 展開 */
  hotkeyGuideToggle?: string
  /** 2026-12-21 手把熱鍵(main/src/gamepad.ts):`"LB + RB + A"`;空 / 省略 = 不綁。只在 overlay 模式有作用 */
  gamepad?: { price?: string, priceLocked?: string, menu?: string }
}

/** 2026-12-21 手把錄製(main → renderer `gamepad-record`):`live` = 目前按著的組合,`done` = 錄好(或逾時 / 取消,live 空),`unavailable` = 讀不到手把 */
export interface GamepadRecordEvent { live: string, done: boolean, unavailable?: boolean, /** 用 Sony 手把(DS4 / DualSense)錄的 → 設定頁改顯示 PS 名稱 */ sony?: boolean }

/** 2026-11-10 speedrun 計時器熱鍵(main → renderer `timer-action`) */
/** `away` / `back` 不是熱鍵:main 在 overlay 視窗失焦且焦點不在遊戲時送 away、焦點回到 overlay 時送 back(切窗暫停,2026-11-20) */
export type TimerAction = 'toggle' | 'reset' | 'pause' | 'undo' | 'skip' | 'away' | 'back'
/** Client.txt 進入區域(main → renderer `game-area`) */
export interface GameAreaEvent { area: string, level: number }
/** 2026-12-06 章節助手熱鍵(main → renderer `guide-action`) */
export type GuideAction = 'prev' | 'next' | 'toggle'
/** 2026-12-23 章節助手:回讀 Client.txt 的結果;`upTo` = 讀到的位元組位置(監看事件的 `pos` 不超過它 = 已經算過) */
export interface GuideLogReplay {
  events: GuideLogEvent[]
  upTo: number
  /** 檔案第一行的時間(認是不是同一個檔) */
  head: string
  /** 從頭掃的(第一次、換了檔案、被清空) */
  full: boolean
  /** 停在登入 / 選角畫面:下一個區域是新的一次登入 */
  atLogin: boolean
}
/** `from` = 從這次登入接續;`names` = 已知的自己角色名 */
export interface GuideLogRequest { start: string, lines: string[], names: string[], from: { pos: number, head: string } | null }
/** Client.txt 監看狀態(設定頁) */
export interface ClientLogStatus {
  /** 正在監看的檔案;沒有 = null */
  path: string | null
  /** off = 沒開自動開始 / 分段(或不是 overlay、計時器關閉);no-game = 遊戲沒開(不監看);not-found = 找不到 Client.txt */
  reason: 'ok' | 'off' | 'no-game' | 'not-found'
}

/** 第 33 步:一筆正則書籤熱鍵(`index` = 書籤在 `regex_state.json` `bookmarks` 的位置) */
export interface RegexBookmarkHotkey {
  index: number
  name: string
  game: GameId
  hotkey: string
}

/** 第 33 步:書籤熱鍵觸發(main → renderer `regex-bookmark-run`);renderer 以 `findBookmark` 找回書籤 */
export interface RegexBookmarkRunEvent {
  index: number
  name: string
  game: GameId
}

/**
 * 一鍵從 PobTools 送正則分享碼(`--regex-share <碼>` / `--regex-share-file <檔>`,main/src/regex-share.ts;docs/regex-share-cli.md)。
 * 參數不合格(沒給值、字元集 / 長度不符、讀檔失敗)→ `error`(renderer 顯示錯誤,不套用任何東西)。
 */
export type RegexShareErrorReason = 'missing-value' | 'both-flags' | 'empty' | 'too-long' | 'charset' | 'file-read' | 'file-too-large'

/** main → renderer `regex-share`(或 renderer 啟動時 `regex-share-take` 拿到的那一筆);`code` 與 `error` 二擇一 */
export interface RegexShareRequest {
  /** main 端遞增編號(log 對照用) */
  id: number
  /** 目前只有 PobTools 會用命令列送來 */
  source: 'pobtools'
  /** `share` = 分享碼(覆蓋勾選,`--regex-share`);`bookmarks` = 書籤包(加進書籤,`--regex-bookmarks`;第 40 步) */
  kind: 'share' | 'bookmarks'
  /** 參數來源:`arg` = `--regex-share` / `--regex-bookmarks`、`file` = `--regex-share-file` / `--regex-bookmarks-file` */
  via: 'arg' | 'file'
  /** 已通過字元集 / 長度檢查的分享碼(尚未解碼) */
  code?: string
  error?: { reason: RegexShareErrorReason, detail: string }
}

/** 第 33 步:一鍵貼進遊戲的來源(設定視窗旁的書籤列 / 快速面板 / 書籤熱鍵) */
export type RegexPasteSource = 'bar' | 'quick' | 'hotkey' | 'menu'

/** 第 33 步:renderer → main `regex-paste` */
export interface RegexPasteRequest {
  /** 搜尋字串;空字串 = 書籤產不出東西(main 只顯示提示) */
  text: string
  /** 書籤名(log / 提示用) */
  name: string
  source: RegexPasteSource
  /** 書籤熱鍵觸發時找不到書籤 / 清單載入失敗(main 提示「書籤已不存在」;`text` 為空) */
  missing?: boolean
}

/**
 * 第 33 步:只複製、沒貼進遊戲的原因:`window-mode` 視窗模式、`no-game` 沒有附著的遊戲視窗、`game-inactive` 遊戲與 overlay 都不在前景、
 * `focus-timeout` 焦點交還遊戲後沒等到遊戲取得前景、`busy` 上一次還在送(不複製)、`empty` 搜尋字串是空的(不複製)、
 * `copy-failed` 寫入系統剪貼簿失敗(Electron 44 起剪貼簿寫入是 Promise,可能 reject;不貼也沒複製成功)
 */
export type RegexPasteReason = 'window-mode' | 'no-game' | 'game-inactive' | 'focus-timeout' | 'busy' | 'empty' | 'copy-failed'

export type RegexPasteResult = { pasted: true } | { pasted: false, copied: boolean, reason: RegexPasteReason }

/** 面板掃描(符文塑形 / 褻瀆)的一行 OCR 文字(座標 = 遊戲 client 區實體像素)。比對在 renderer。 */
export interface PanelScanRow {
  text: string
  x: number
  y: number
  w: number
  h: number
}
/** WP-R2:符文塑形的一列(名稱比對在 renderer poe2 `matchRunesRows`) */
export type RuneshapeScanRow = PanelScanRow

/** WP-R2:一次掃描各段耗時(ms)。沒跑到的段省略。 */
export interface RuneshapeTimings {
  /** desktopCapturer 擷取 + 裁 client */
  captureMs: number
  /** 區域縮圖灰階 + 差分 */
  diffMs: number
  /** 前處理 + OCR + 傳輸(wall clock) */
  ocrWallMs?: number
  /** OCR 本身(PowerShell 行程內量測) */
  ocrMs?: number
  totalMs: number
  /** 差分結果(平均絕對差 0–255、變動像素比例 0–1);沒有基準時省略 */
  diff?: { mean: number, changedRatio: number }
  /** 區域來源:`manual` = 使用者框的 `runeshapeRegion`;`auto` = 自動定位的快取區 */
  mode?: 'manual' | 'auto'
  /** 這次有跑自動定位(整個 client ×1 OCR)時的 wall clock */
  locateMs?: number
  /** WinRT 把區域當成直書 → 改走 ×1 定位 + 裁切重辨識 */
  retry?: 'vertical'
  /** 有詞綴行漏讀數字 → 同一區域 ×1 補讀了幾行(GitHub issue #121) */
  reread?: number
  /** 補讀用的倍率 */
  rereadScale?: number
}

/**
 * 面板掃描結果(main `panel-scan.ts`;main → overlay;**不送瀏覽器預覽**)。
 * - `rows`:面板區 OCR 到的行(detector 判定有面板才有;空陣列 = 清除徽章)。
 * - `reason`:`rows` 有內容;`empty` = 連續 2 次 OCR 沒有面板(面板關了);`inactive` = 停用 / 不是 PoE2 overlay / 沒有遊戲視窗 / 資料讀不到;
 *   `user-paused` / `user-resumed` = 暫停熱鍵。
 * (2026-10-01 第 13 步移除 `fallback`:褻瀆有框區域時也只看區域,不再退回自動定位。)
 */
export interface PanelScanEvent {
  seq: number
  ts: number
  reason: 'rows' | 'empty' | 'inactive' | 'user-paused' | 'user-resumed'
  rows: PanelScanRow[]
  client: { w: number, h: number }
  timings?: RuneshapeTimings
}
/**
 * WP-R2:`runeshape-scan-result`。`rows` = 含 CJK 的行(至少要有 1 列面板格式的列 `isPanelRow`,否則視為沒有列)。
 */
export type RuneshapeScanEvent = PanelScanEvent
/**
 * 2026-10-01:`reveal-scan-result`(褻瀆自動辨識)。`rows` = 面板區 OCR 的全部行(≥ 2 行像詞綴才送),比對在 renderer(poe2 `matchRevealLines`)。
 */
export type RevealScanEvent = PanelScanEvent

/**
 * PoE1 倉庫價格疊層:`stash-scan-result`(main `ocr/stash-scan.ts`;main → overlay;**不送瀏覽器預覽**)。
 * - `show`:碎片頁開著、目前子頁 `subtab`(一般 / 綢帶),格子位置 `grid`(2026-11-26 起由畫面擬合;client 實體像素,`core/src/stash/fit.ts` `gridRects` 還原每格)。
 * - `hide`:碎片頁關了 / 換到其他頁 / 子頁不是一般(3.29 的聖甲蟲 / 不滅之火、異能)或判不出 / 停用、不是 PoE1 overlay、沒有遊戲視窗。
 */
export interface StashScanEvent {
  seq: number
  ts: number
  reason: 'show' | 'hide'
  subtab: 'general' | 'threads' | null
  /** 只在 `show`:版面照換算高度 `H` 換算、第一格左上 = (x, y)(client 實體像素) */
  grid?: { H: number, x: number, y: number }
  client: { w: number, h: number }
  /** OCR 耗時(ms;有跑 OCR 的那一次才有) */
  ocrMs?: number
  /**
   * 2026-10-15 倉庫價值:每格堆疊數量(與版面格順序一致;0 = 空格、null = 讀不到 / 還沒讀)。
   * 只在 `show` 且開著「讀取堆疊數量」時有;數量變了 main 會再送一次同子頁的 `show`。省略 = 不讀數量(徽章回單價)。
   */
  quantities?: Array<number | null>
  /** 這次讀數量的耗時(ms;有讀才有) */
  qtyMs?: number
  /**
   * 格子數字被我們的徽章蓋住、需要重讀 → renderer 暫時收起格子徽章(回報遮罩 ack 後 main 用乾淨的畫面重讀,讀完再送一次不帶 peek 的 `show`)。
   */
  peek?: boolean
}
/** `stash-cursor`:游標停在哪一格(該格 refName;不在任何格 = null)。只在疊層顯示中 + 遊戲前景時輪詢、換格才送 */
export interface StashCursorEvent {
  refName: string | null
}
/** PoE2 祭祀面板價格:`ritual-scan-result`(main `ocr/ritual-scan.ts`;main → overlay;**不送瀏覽器預覽**) */
export interface RitualScanEvent {
  seq: number
  ts: number
  reason: 'show' | 'hide'
  client: { w: number, h: number }
  /** 每件獎勵的位置(client 實體像素)與可能的物品(英文 refName;灰色圖示分不出顏色時有好幾個) */
  rewards: Array<{ x: number, y: number, w: number, h: number, items: string[], unique: boolean }>
  /** 整片獎勵格(client 實體像素;清單放在它旁邊) */
  panel?: { x: number, y: number, w: number, h: number }
  /** 游標停在第幾件(遊戲說明框開著 → 只留那一件);沒有 = null */
  hover: number | null
  /** 要重讀畫面 → 暫時收起徽章 */
  peek?: boolean
}
/** 設定頁狀態列(`stash-stats`) */
export interface StashStats {
  /** 最近一次被擋下的原因;null = 正在掃描 */
  block: string | null
  showing: boolean
  subtab: 'general' | 'threads' | null
  /** 最近一次 OCR 的耗時(ms) */
  lastOcrMs: number | null
  ocrCount: number
  /** 2026-10-15:最近一次讀數量的耗時(ms);沒讀過 = null(舊 main 沒有這欄) */
  lastQtyMs?: number | null
  /** 讀過幾格數量(累計) */
  qtyCells?: number
}
/**
 * 除錯「存下倉庫擷取畫面」(`stash-dump`):成功 = PNG 完整路徑(同名 .json 在旁邊,都在 userData/logs);
 * 失敗 `reason`:`not-showing`、StashScan 的停止原因(`disabled` / `not-poe1` / `not-intl` / `user-paused` / `not-overlay` / `no-window`)、
 * `qty-off`、`no-data`、`timeout`、`write-failed`(帶 `message`)、`unsupported`
 */
export type StashDumpResult = { ok: true, file: string } | { ok: false, reason: string, message?: string }

/**
 * 效能修正第 18 步:renderer 回報畫在遊戲上的東西(`scan-mask`;main `scan-mask.ts`)。擷取會截到 overlay 自己,
 * main 擷取後把這些矩形填掉再 OCR、差分不比那幾格。`source` = 哪一層(褻瀆徽章層 / 符文徽章層),每層一份、新的取代舊的。
 */
export interface ScanMaskReport {
  /** 2026-11-09:`timer` = 計時器(可拖到 OCR 區域上;只有外框,沒有 seq / ack) */
  source: 'reveal' | 'rune' | 'stash' | 'ritual' | 'timer' | 'guide'
  /** 這份反映到哪一個掃描事件為止(`PanelScanEvent.seq`,ack;main 送出 rows 後等它才擷取下一張);純外觀變動可省略 */
  seq?: number
  /** overlay 視窗的 CSS 大小(`innerWidth` / `innerHeight`;main 以 client.w / innerWidth 換算成 client 實體像素) */
  viewport: { w: number, h: number }
  /** 目前可見元素的外框(CSS px,`getBoundingClientRect`);清除 = [] */
  rects: Array<{ x: number, y: number, w: number, h: number }>
  /**
   * code review 第 B 批:renderer 畫面沒反映最近收到的 `rows`(收到時資料還沒載好 = 沒畫徽章 / 資料世代改了 = 徽章是舊資料算的)
   * → main 清掉該來源掃描的「相同 rows 不重送」簽章與差分基準,下一個 tick 重新 OCR 並照送。只在資料載好 / 世代改變時送一次。
   */
  resend?: boolean
  /** 符文:`seq` 那次的列裡對不到名稱的原文(去掉「未發現」、重名)→ main 畫面沒變也換倍率重讀這幾列 */
  unread?: string[]
}

/** WP-R2:renderer 回報的 UI 狀態(任一為 true → 暫停掃描)。 */
export interface RuneshapeUiState {
  /** 查價面板 */
  panel: boolean
  settings: boolean
  /** 框選層 */
  picker: boolean
}

/**
 * 第五輪 30.4:renderer 回報 overlay 上目前有沒有東西要畫(IPC `overlay-content`,只有 overlay;main `windowing/overlay-idle.ts`
 * 彙整:全部 false 且 overlay 沒有焦點 → 遊戲在前景時延遲 500 ms 隱藏 overlay 視窗)。
 */
export interface OverlayContentState {
  /** 查價面板(overlay 的 `panelShown`;設定開著時也是 true) */
  panel: boolean
  /** 設定視窗 */
  settings: boolean
  /** 框選層 */
  picker: boolean
  /** 褻瀆徽章層(`OcrBadges.vue` 不是 idle) */
  reveal: boolean
  /** 符文塑形徽章層(徽章或層內提示) */
  rune: boolean
  /** PoE1 倉庫價格疊層(舊 renderer 沒有這欄 = false) */
  stash?: boolean
  /** 2026-11-09:計時器(舊 renderer 沒有這欄 = false) */
  timer?: boolean
  /** 第 33 步:正則書籤快速面板(舊 renderer 沒有這欄 = false) */
  quick?: boolean
  /** 2026-10-08:APT 式懸浮選單(含速查表放大;舊 renderer 沒有這欄 = false) */
  menu?: boolean
  /** 2026-11-18:PoE1 地圖詞綴檢查(舊 renderer 沒有這欄 = false) */
  map?: boolean
  /** 2026-12-06:章節助手小卡(舊 renderer 沒有這欄 = false) */
  guide?: boolean
  /** PoE2 祭祀面板價格 */
  ritual?: boolean
}

/** WP-R2:設定頁顯示的掃描統計(`runeshape-stats`)。 */
export interface RuneshapeStats {
  /** 目前在掃描 */
  active: boolean
  /** 沒在掃描的原因(`disabled` / `not-poe2` / `not-overlay` / `no-window` / `game-inactive` / `ui-open` / `user-paused` / `no-data` / `stopped`) */
  reason?: string
  ticks: number
  ocrRuns: number
  skippedUnchanged: number
  skippedBusy: number
  /** 區域來源:有框 `runeshapeRegion` = manual;沒框 = auto(自動定位) */
  mode: 'manual' | 'auto'
  /** 最近一次看區域的結果:`found` = 有面板列;`not-found` = 沒有;`unknown` = 還沒掃過 */
  panel: 'found' | 'not-found' | 'unknown'
  /** auto:目前快取的面板區(client 比例);沒有 = 尚未找到(低頻全畫面定位中) */
  autoRegion?: OcrRegion
  /** 自動定位(整個 client ×1)次數與沒找到的次數 */
  locates: number
  locateMisses: number
  last?: RuneshapeTimings
  /** 最近 20 次的平均(擷取 / OCR wall) */
  avgCaptureMs?: number
  avgOcrMs?: number
  /** 最近一次失敗(擷取 / OCR);成功後不清,設定頁一併顯示 */
  lastError?: string
}

/** client 比例矩形(0–1,左上原點)。 */
export interface OcrRegion {
  x: number
  y: number
  w: number
  h: number
}

/** 框選熱鍵要框哪一種區域(事件 `ocr-region-pick` 的內容;省略 = 揭露面板) */
export type OcrRegionPickTarget = 'reveal' | 'runeshape' | 'stash'

/** 一行 OCR 文字;座標 = 遊戲 client 區的實體像素(左上原點)。 */
export interface OcrRevealLine {
  text: string
  x: number
  y: number
  w: number
  h: number
}

// 2026-10-01:按熱鍵辨識一次的 `ocr-reveal-result`(OcrRevealEvent / 兩段式 stage)已由持續掃描的 `reveal-scan-result`(RevealScanEvent)取代。

/** `ocrRevealAvailable()` 的結果(設定頁顯示)。 */
export type OcrAvailability =
  | { ok: true, lang: string, langs: string[] }
  /** `lang`(第 22 步)= 想用的語言包(`zh-Hant-TW` / `en-US`,跟著客戶端語言);舊 main 沒有 */
  | { ok: false, error: string, lang?: string, langs?: string[], message?: string, reason?: 'ps-module' | 'ps-restricted' | 'no-ocr-component' | 'ps-blocked' }

/** 一鍵安裝 OCR 語言包的結果;`missing` = 安裝成功但 Windows 還認不到;`code` = Windows 錯誤碼 */
export type OcrInstallResult =
  /** `not-found` = 使用者選的資料夾裡沒有這個語言的資料 */
  | { kind: 'done' | 'restart' | 'cancelled' | 'missing' | 'not-found' }
  | { kind: 'failed', code?: string }

/** `host-config` 的回傳 = main `Shortcuts.updateActions` 的熱鍵註冊結果(設定頁「熱鍵與視窗」顯示)。 */
export interface HotkeyRegistration {
  ok: boolean
  /** 形如 `hotkey "Ctrl + D", "Shift + Space" is already registered by another application`(引號內是熱鍵)。 */
  error?: string
  /** 第一個註冊失敗的 Electron accelerator(如 `Ctrl+D`)。 */
  accelerator?: string
  /**
   * 只在瀏覽器預覽送出時可能為 true:遊戲 / 視窗標題 / overlayMode 與 overlay 目前綁定的不同,
   * main 只存檔不重新啟動(下次啟動 ExileAppraiser 才生效)。
   */
  needsRestart?: boolean
}

/** 設定檔寫入後 main 廣播(Electron 與所有預覽分頁)。`source`:`electron` 或 `preview:<clientId>`(發起端自己會略過)。 */
export interface ConfigChangedEvent {
  contents: string
  source: string
}

/**
 * 設定面板的分頁(`open-settings` 指定要開哪頁,如更新提醒開「啟動與更新」;查價標題列 ⚖ 開 `dust`)。
 * 2026-11-18 重整成三組:設定(一般 / 遊戲與視窗 / 熱鍵 / 啟動與更新)、功能(查價 / 倉庫 / 聊天指令 / 自動辨識 / 計時器)、
 * 工具(正則 / 拆粉排行 / 記錄與效能 / 關於)。舊值 `stash-chat` 仍可送(`LegacySettingsTabId`),renderer `resolveSettingsTab` 映射到新分頁。
 */
export type SettingsTabId = 'general' | 'game' | 'hotkeys' | 'startup' | 'price-check' | 'stash' | 'chat' | 'recognition' | 'timer' | 'guide' | 'regex' | 'dust' | 'boss' | 'atlas' | 'track' | 'filter' | 'log' | 'about'
/** 已不存在的分頁 id(`stash-chat` 拆成倉庫 / 聊天指令) */
export type LegacySettingsTabId = 'stash-chat'

/** 第 28 步:設定 › 記錄。main 常駐環形緩衝(最近約 3000 行)的一筆;`seq` 遞增,renderer 以它去重 / 補洞。 */
export type LogLevel = 'info' | 'warn' | 'error'
export interface LogEntry {
  seq: number
  /** epoch ms */
  ts: number
  level: LogLevel
  text: string
}
export interface LogSnapshot {
  entries: LogEntry[]
  /** main 目前最大的 seq(0 = 還沒有任何記錄) */
  lastSeq: number
}

/**
 * 第 29 步:效能診斷(設定 › 記錄 › 效能;IPC `perf-get` / `perf-set` / `perf-open-file`,三者都只給 Electron 視窗)。
 * main `perf/perf-monitor.ts`;開關存在 `userData/perf.json`(與 config.json 分開),`--perf-log` 參數也會打開。
 */
export interface PerfState {
  /** 目前是否在記錄 */
  enabled: boolean
  /** 這次啟動帶了 `--perf-log` */
  byArg: boolean
  /** 設定開關(userData/perf.json) */
  setting: boolean
  /** 取樣間隔(ms) */
  sampleMs: number
  /** 今天的效能記錄檔完整路徑(`userData/logs/perf-<日期>.log`,JSONL) */
  file: string
  /** 最近一筆:時間、情境鍵、一行摘要(與 app-log 的 `[perf]` 行相同)、依區塊分列的摘要(B8;設定頁逐列顯示) */
  last: { ts: number, scenario: string, summary: string, sections?: PerfSummarySection[] } | null
}

/** B8:摘要的一個區塊(`key` 給設定頁換成兩語標籤;`text` 與 app-log 一行摘要裡的那段相同) */
export interface PerfSummarySection {
  key: 'proc' | 'lag' | 'renderer' | 'query' | 'scan' | 'bg' | 'sys'
  text: string
}

/** B8:main 開 / 關效能診斷時廣播(事件 `perf-state`,不進 PREVIEW_EVENTS);renderer 據此啟動 / 停止自己的指標收集 */
export interface PerfStateEvent {
  enabled: boolean
  sampleMs: number
}

/**
 * B8:renderer 每個取樣間隔送一次的指標(IPC `perf-renderer`,send,`preview: false`;只有效能診斷開著才送)。
 * 數值都是「這段時間內」的量;main `RendererPerfAccumulator` 驗證後累加到下一筆取樣(`renderer/src/web/perf/`)。
 */
export interface PerfRendererReport {
  windowMs: number
  /** PerformanceObserver('longtask'):次數 / 總時間 / 最長(ms) */
  longTask: { n: number, totalMs: number, maxMs: number }
  /** rAF 幀間隔(ms;只在視窗顯示且 overlay 上有東西時量):幀數 / p95 / 最長;n = 0 = 沒量 */
  frames: { n: number, p95: number, max: number }
  /** 查價延遲(ms,每次查價一筆):收到物品文字 → 第一個交易站請求送出(≈ 解析完成)/ → 第一筆交易站結果 */
  query: { parseMs: number[], firstMs: number[] }
  /** 背景圖預先處理:重畫張數、快取換上(adopt)次數、來源圖載入次數與各段耗時(ms) */
  bg: { redraws: number, adopts: number, loads: number, loadMs: number[], drawMs: number[], encodeMs: number[], decodeMs: number[] }
}

/** 聊天指令(移植 APT `commands`):熱鍵 → 在遊戲聊天框輸入 `text`(`@last` 前綴 / 後綴規則見 main/src/text-box.ts);`send` = 直接送出。 */
export interface ChatCommand {
  text: string
  /** '' = 不註冊 */
  hotkey: string
  send: boolean
}

/** 倉庫搜尋一鍵輸入(APT stash-search):熱鍵 → Ctrl+F → 貼上 `text` → Enter。 */
export interface StashSearchEntry {
  text: string
  /** '' = 不註冊 */
  hotkey: string
}

export interface HostApi {
  readonly isElectron: true
  readonly version: string
  /** 瀏覽器預覽頁(boot script 的 shim)為 true;Electron preload 沒有這個欄位。 */
  readonly isPreview?: boolean
  fetch: (url: string, init?: HostFetchInit) => Promise<HostFetchResult>
  /** 中止 `fetch(url, { requestId })` 進行中的請求(IPC `http-abort`;預覽端經 RPC)。找不到 = false。 */
  fetchAbort?: (requestId: string) => Promise<boolean>
  loadConfig: () => Promise<string | null>
  saveConfig: (contents: string) => Promise<void>
  /** Poe Regex 面板狀態(勾選 + 書籤;`regex/src/state.ts` 的 JSON)。`userData/regex_state.json`,沒有檔案回 null。 */
  regexStateLoad: () => Promise<string | null>
  /** 原子寫入:`regex_state.json.tmp` → rename。 */
  regexStateSave: (contents: string) => Promise<void>
  /** 拆粉排行面板狀態(`core/src/dust/ui-state.ts` 的 JSON)。`userData/dust_ui.json`,沒有檔案回 null。 */
  dustUiLoad: () => Promise<string | null>
  /** 原子寫入:`dust_ui.json.tmp` → rename。 */
  dustUiSave: (contents: string) => Promise<void>
  /** 王戰收益面板記憶(`core/src/boss/profit.ts` 的 `BossOverrides` JSON)。`userData/boss_profit_ui.json`,沒有檔案回 null。 */
  bossProfitUiLoad?: () => Promise<string | null>
  /** 原子寫入:`boss_profit_ui.json.tmp` → rename。 */
  bossProfitUiSave?: (contents: string) => Promise<void>
  /** 輿圖策略專案(`core/src/atlas/persist.ts`;PobTools 格式 `pobtools-atlas-builds`)。`userData/atlas_build_poe1.json`,沒有檔案回 null。 */
  atlasBuildsLoad?: () => Promise<string | null>
  /** 原子寫入:`atlas_build_poe1.json.tmp` → rename。 */
  atlasBuildsSave?: (contents: string) => Promise<void>
  /** 輿圖策略介面記憶(面板寬 / 頁籤 / 中英)。`userData/atlas_ui.json`。 */
  atlasUiLoad?: () => Promise<string | null>
  atlasUiSave?: (contents: string) => Promise<void>
  /** poe.ninja 價格表快照(`core/src/ninja/cache.ts`)。`userData/cache/ninja/<game>_<league>.json`,沒有檔案回 null。 */
  ninjaCacheLoad: (game: GameId, league: string) => Promise<string | null>
  /** 原子寫入(`.tmp<pid>` → rename);啟動時 main 清 30 天以上的檔。 */
  ninjaCacheSave: (game: GameId, league: string, contents: string) => Promise<void>
  /** 送設定給 main;回傳熱鍵註冊結果。 */
  updateHostConfig: (cfg: HostConfigForMain) => Promise<HotkeyRegistration>
  onItemText: (cb: (e: ItemTextEvent) => void) => () => void
  openExternal: (url: string) => Promise<void>
  /** 開一個內建瀏覽器視窗到交易站(解 Cloudflare 挑戰用;cookie 與 fetch 共用 session)。 */
  openCaptcha: (url: string) => Promise<void>
  hideWindow: () => Promise<void>
  /** 由 renderer 通知 main 目前視窗想要的大小(內容驅動;overlay 模式無作用)。 */
  resizeWindow: (width: number, height: number) => Promise<void>
  /** 設定視窗「結束程式」(= 托盤「結束」,IPC `app-quit`)。瀏覽器預覽 shim 沒有這個方法(`preview: false`)。 */
  appQuit?: () => Promise<void>
  /** 第五輪 30.5:這次啟動實際套用的硬體加速(`hardwareAcceleration` 只在啟動時生效)。瀏覽器預覽 shim 沒有這個方法(`preview: false`)。 */
  hwAccelActive?: () => Promise<boolean>
  /** 第五輪 30.5:把目前設定整份寫檔後自我重新啟動(設定頁「重新啟動」)。瀏覽器預覽 shim 沒有這個方法(`preview: false`)。 */
  appRelaunch?: (contents: string) => Promise<void>
  /**
   * 自訂背景圖:檔案對話框選 png / jpg / webp → main 複製到 `userData/backgrounds/` → 回傳檔名(取消 / 失敗 = null)。
   * 圖片由 `app://bg/<檔名>`(預覽:`<prefix>bg/<檔名>`)載入。瀏覽器預覽 shim 沒有這個方法(`preview: false`)。
   */
  bgPick?: () => Promise<string | null>
  /** 懸浮選單速查表(2026-10-08):同 bgPick,存 `userData/cheatsheets/`,由 `app://sheet/<檔名>`(預覽 `<prefix>sheet/<檔名>`)載入。 */
  sheetPick?: (keep?: string[]) => Promise<string[] | string | null>
  /** 2026-11-28 計時器音效:選一個音訊檔,存 `userData/timer-sounds/`(只留這一個),由 `app://sound/<檔名>`(預覽 `<prefix>sound/<檔名>`)載入;取消 / 失敗 = null */
  soundPick?: () => Promise<string | null>
  /** main 建立視窗時決定的模式(啟動後不變)。 */
  readonly windowMode: WindowMode
  onFocusChange: (cb: (e: FocusChangeEvent) => void) => () => void
  onHideWidget: (cb: () => void) => () => void
  /** window 模式下偵測器切遊戲:renderer 跟著切 `config.game`(overlay 模式改走重新啟動)。 */
  onSwitchGame: (cb: (game: GameId) => void) => () => void
  /** 更新提醒等:main 已把視窗叫到前景(window 顯示 / overlay `assertOverlayActive`),renderer 開設定到指定分頁。 */
  onOpenSettings: (cb: (e: { tab: SettingsTabId | LegacySettingsTabId }) => void) => () => void
  trackArea: (opts: TrackAreaOpts) => void
  focusGame: () => void
  usedRecently: (isOverlay: boolean) => void
  /** 自動更新(electron-updater,GitHub Releases)。 */
  getUpdaterInfo: () => Promise<UpdaterInfo>
  checkForUpdate: () => Promise<void>
  /** 只在 `reason === 'unsigned-build'` 且 `state === 'available'` 時有作用(`autoUpdate` 關的手動流程);下載完成 → `downloaded`。 */
  downloadUpdate: () => Promise<void>
  /** `downloaded` 後結束並執行安裝程式:`autoUpdate` 開 = 靜默安裝並重新啟動(`quitAndInstall(true, true)`);關 = 顯示安裝程式(`quitAndInstall(false)`)。 */
  installUpdate: () => Promise<void>
  /** 熱鍵註冊結果有變(遊戲回到前景、自動補註冊) */
  onHotkeyRegistration: (cb: (r: HotkeyRegistration) => void) => () => void
  onUpdaterState: (cb: (info: UpdaterInfo) => void) => () => void
  /** 第 34 步:更新提醒裡按了「略過此版本」→ renderer 寫進設定 `updateSkippedVersion`(只有 Electron 視窗收得到;不在 PREVIEW_EVENTS)。 */
  onUpdateReminderSkip?: (cb: (version: string) => void) => () => void
  /** 倉庫價格熱鍵在功能關著時按下 → renderer 把 `stashPricesEnabled` 設成 true(只有 Electron 視窗;不在 PREVIEW_EVENTS)。 */
  onStashEnable?: (cb: () => void) => () => void
  /** 另一端(Electron 視窗或其他預覽分頁)存了設定;自己存的不會收到。 */
  onConfigChanged: (cb: (e: ConfigChangedEvent) => void) => () => void
  /** 另一端存了正則勾選 / 書籤(`contents` = regex_state.json 全文) */
  onRegexStateChanged: (cb: (e: ConfigChangedEvent) => void) => () => void
  /** 啟動(或沿用)瀏覽器預覽伺服器並用預設瀏覽器開啟,回傳網址。 */
  openPreview: () => Promise<{ url: string }>
  /** 預覽伺服器目前的網址(沒在跑回 null)。 */
  getPreviewUrl: () => Promise<string | null>
  /** 第 11 步:系統已安裝字體 family 名稱(main `system-fonts.ts`;去重排序,失敗 = [])。預覽端經 RPC 可用。 */
  listFonts?: () => Promise<string[]>
  /** 靈魂之井揭露面板(褻瀆)自動辨識結果(`reveal-scan-result`;只有 overlay 會收到)。 */
  onRevealScanResult?: (cb: (e: RevealScanEvent) => void) => () => void
  /** 褻瀆自動辨識統計(設定頁);預覽端回 undefined。 */
  revealStats?: () => Promise<RuneshapeStats | undefined>
  /** WP-S:Windows OCR 繁中語言包是否可用(會視需要啟動 OCR 行程;瀏覽器預覽端回 undefined)。 */
  ocrRevealAvailable: () => Promise<OcrAvailability | undefined>
  /** 開 Windows 設定 › 語言與地區(固定位址);預覽端沒有 */
  openLanguageSettings?: () => Promise<void>
  /** 安裝目前辨識語言的 Windows OCR 語言包(會跳 UAC;裝完才回);預覽端沒有 */
  ocrInstallPack?: () => Promise<OcrInstallResult>
  /** 偵測不到語言包時由使用者選資料夾(main 開對話框);取消 → null */
  ocrPickFolder?: () => Promise<OcrInstallResult | null>
  /** WP-S2:overlay 取得焦點(可點擊;main `assertOverlayActive`)。框選層開啟時呼叫;預覽端 no-op。 */
  overlayActivate: () => Promise<void>
  /** WP-S2:框選確認後請褻瀆自動辨識立刻重看一次(丟掉差分基準 / 退回狀態)。沒有遊戲視窗 / 不是 PoE2 overlay 時回 false;預覽端 no-op。 */
  ocrRevealNow: () => Promise<boolean | undefined>
  /**
   * WP-S2:框選熱鍵按下 → renderer 開框選層(只有 overlay 會收到)。`target` 省略 = 揭露面板(`hotkeyOcrRegion`);
   * `'runeshape'` = 符文塑形面板(`hotkeyRuneshapeRegion`,2026-10-01)。
   */
  onOcrRegionPick: (cb: (target?: OcrRegionPickTarget) => void) => () => void
  /** WP-R2:符文塑形自動查價的掃描結果(只有 overlay 會收到)。 */
  onRuneshapeScanResult?: (cb: (e: RuneshapeScanEvent) => void) => () => void
  /** WP-R2:回報查價面板 / 設定 / 框選層是否開著(符文塑形:任一開著 → 暫停;褻瀆:設定 / 框選層才暫停);預覽端 no-op。 */
  runeshapeUiState?: (s: RuneshapeUiState) => void
  /** 第五輪 30.4:回報 overlay 上有沒有東西要畫(main 據此閒置隱藏 overlay 視窗);預覽端 no-op。 */
  overlayContent?: (s: OverlayContentState) => void
  /**
   * 第 33 步:搜尋字串複製 + 貼進遊戲搜尋列(Ctrl+F → 貼上 → Enter;overlay 有焦點時先把焦點還給遊戲)。
   * 不能貼(視窗模式 / 沒有遊戲 / 不在前景)時只複製並回原因。瀏覽器預覽 shim 沒有這個方法(`preview: false`)。
   */
  regexPaste?: (req: RegexPasteRequest) => Promise<RegexPasteResult>
  /** 第 33 步:快速面板熱鍵按下(main 已讓 overlay 取得焦點);只有 overlay 會收到 */
  onRegexQuickOpen?: (cb: () => void) => () => void
  /** 2026-11-09:計時器熱鍵(main → renderer `timer-action`;2026-11-10 起含 pause / undo / skip) */
  onTimerAction?: (cb: (action: TimerAction) => void) => () => void
  /** 2026-11-10:Client.txt 進入區域(只有 overlay + 自動開始 / 分段開著時才有) */
  onGameArea?: (cb: (e: GameAreaEvent) => void) => () => void
  /** 2026-12-06 章節助手:Client.txt 升級訊息(監看條件同 onGameArea,另含章節助手開著) */
  /** 2026-12-06 章節助手熱鍵 */
  onGuideAction?: (cb: (action: GuideAction) => void) => () => void
  /** 2026-11-10:Client.txt 監看狀態;預覽端沒有 */
  /** 2026-12-23 章節助手待辦自動打勾:Client.txt 新的一筆 / 開始監看某個檔案 / 回讀這一輪 */
  onGuideLog?: (cb: (e: GuideLogEvent) => void) => () => void
  onGuideLogReady?: (cb: () => void) => () => void
  readGuideLog?: (req: GuideLogRequest) => Promise<GuideLogReplay | null>
  clientLogStatus?: () => Promise<ClientLogStatus>
  /** 2026-11-10:檔案對話框選 Client.txt → 路徑(取消 = null);預覽端沒有 */
  clientLogPick?: () => Promise<string | null>
  /** 第 33 步:書籤熱鍵按下;renderer 算出字串後呼叫 `regexPaste`(source `hotkey`) */
  onRegexBookmarkRun?: (cb: (e: RegexBookmarkRunEvent) => void) => () => void
  /**
   * 一鍵從 PobTools 送正則分享碼:renderer 掛好監聽後呼叫一次,拿走啟動參數帶來、還沒送出的那一筆(沒有 = null)。
   * 之後收到的(第二個行程帶參數)走 `onRegexShare`(只給 Electron)。預覽分頁也能呼叫:只拿到目標為瀏覽器設定頁的那一筆
   * (overlay 模式而遊戲沒開時,main 改用瀏覽器開設定 › 正則)。
   */
  regexShareTake?: () => Promise<RegexShareRequest | null>
  onRegexShare?: (cb: (req: RegexShareRequest) => void) => () => void
  /** WP-R2:掃描統計(設定頁);預覽端回 undefined。 */
  runeshapeStats?: () => Promise<RuneshapeStats | undefined>
  /** PoE1 倉庫價格疊層:碎片頁偵測結果(只有 overlay 會收到) */
  onStashScanResult?: (cb: (e: StashScanEvent) => void) => () => void
  /** PoE1 倉庫價格疊層:游標停在哪一格(只有 overlay 會收到) */
  onStashCursor?: (cb: (e: StashCursorEvent) => void) => () => void
  onRitualScanResult?: (cb: (e: RitualScanEvent) => void) => () => void
  /** PoE1 倉庫價格疊層統計(設定頁);預覽端回 undefined */
  stashStats?: () => Promise<StashStats | undefined>
  /** 除錯:下一次倉庫擷取存成 PNG + JSON(userData/logs);預覽 shim 沒有(`preview: false`) */
  stashDump?: () => Promise<StashDumpResult>
  /** 第 18 步:回報畫在遊戲上的徽章 / 提示外框(main 擷取後遮掉);預覽端 no-op。 */
  scanMask?: (r: ScanMaskReport) => void
  /** 第 28 步:記錄快照(IPC `log-get`);帶 `sinceSeq` 只回較新的。預覽端經 RPC 可用(輪詢)。 */
  getLog?: (sinceSeq?: number) => Promise<LogSnapshot>
  /** 第 28 步:記錄分頁開 / 關時通知 main 要不要送 `log-lines`(IPC `log-subscribe`);預覽端 no-op。 */
  logSubscribe?: (on: boolean) => void
  /** 2026-12-21 手把熱鍵:錄製開始 / 取消(IPC `gamepad-record`,`preview: false`);結果經 `onGamepadRecord` */
  gamepadRecord?: (on: boolean) => void
  onGamepadRecord?: (cb: (e: GamepadRecordEvent) => void) => () => void
  /** 2026-12-21 介面操控:overlay 可互動時的手把狀態(按鍵 + 搖桿方向遮罩,main/src/gamepad.ts);預覽收不到 */
  onGamepadNav?: (cb: (mask: number) => void) => () => void
  /** 第 28 步:記錄即時追加(~200 ms 一批;只在 `logSubscribe(true)` 之後才會收到)。預覽端永遠收不到(不在 PREVIEW_EVENTS)。 */
  onLogLines?: (cb: (entries: LogEntry[]) => void) => () => void
  /** 第 28 步:開啟記錄資料夾(userData/logs)。瀏覽器預覽 shim 沒有這個方法(`preview: false`)。 */
  openLogFolder?: () => Promise<void>
  /** 2026-11-26:匯出記錄檔(存檔對話框;`summary` = 設定摘要行)。回傳存的路徑,取消回 null。預覽 shim 沒有(`preview: false`)。 */
  exportLog?: (summary: string[]) => Promise<string | null>
  /** 步 38:開啟設定資料夾(userData,內含 config.json)。托盤選單已移除該項,改由設定 › 啟動與更新提供;預覽 shim 沒有(`preview: false`)。 */
  openConfigFolder?: () => Promise<void>
  /** 設定 › 一般 › 建立桌面捷徑(只有 Electron 視窗;dev = 開發模式不建立) */
  createDesktopShortcut?: () => Promise<{ ok: true, path: string } | { ok: false, reason: 'dev' | 'failed' }>
  /** 2026-12-15 過濾器同步(分支開發中;main/src/filter-sync/):狀態、配對、檢查、還原、解除。只有 Electron 視窗(`preview: false`) */
  filterSyncGet?: () => Promise<FilterSyncView>
  filterSyncPair?: (code: string) => Promise<FilterSyncActionResult>
  filterSyncCheck?: () => Promise<FilterSyncActionResult>
  filterSyncUnlink?: () => Promise<FilterSyncActionResult>
  filterSyncRestore?: (id: string) => Promise<FilterSyncActionResult>
  /** 資料夾裡的同名檔案不是 EA 寫的:true = 備份後覆蓋、false = 放棄這一版 */
  filterSyncResolve?: (overwrite: boolean) => Promise<FilterSyncActionResult>
  /** 選資料夾(對話框);reset = 回到預設資料夾 */
  filterSyncPickFolder?: (reset?: boolean) => Promise<FilterSyncActionResult>
  onFilterSyncState?: (cb: (v: FilterSyncView) => void) => () => void
  /** 第 29 步:效能診斷狀態。瀏覽器預覽 shim 沒有這三個方法(`preview: false`)。 */
  perfGet?: () => Promise<PerfState>
  /** 第 29 步:開 / 關效能診斷(存進 userData/perf.json,立即生效);回傳新狀態 */
  perfSet?: (on: boolean) => Promise<PerfState>
  /** 第 29 步:用系統預設程式開今天的效能記錄檔(還沒有就開記錄資料夾) */
  perfOpenFile?: () => Promise<void>
  /** B8:renderer 指標回報(只有效能診斷開著時送;預覽端沒有) */
  perfRenderer?: (r: PerfRendererReport) => void
  /** B8:效能診斷開 / 關(main 廣播 `perf-state`;預覽端收不到) */
  onPerfState?: (cb: (e: PerfStateEvent) => void) => () => void
}

/**
 * 更新能力(移植 APT `noDownloadReason`,見 main/src/AppUpdater.ts、updater-core.ts):
 * - `unsigned-build`:安裝版(沒有 code signing)。`autoUpdate` 開 = 背景自動下載、結束程式時套用;關 = 使用者按下才下載(`downloadUpdate`)。
 * - `not-supported`:portable(或非 Windows)沒有就地安裝的能力,只能引導去 Releases 頁。
 * - `disabled-by-flag`:使用者用 `--no-updates` 關掉(連檢查都不做)。
 */
export type NoDownloadReason = 'not-supported' | 'disabled-by-flag' | 'unsigned-build'

/**
 * - `initial`:還沒檢查過(或開發模式不檢查)
 * - `downloading`:下載中(`autoUpdate` 開 = 檢查到就自動下載;關 = 使用者按了下載)
 * - `downloaded`:已下載;`autoUpdate` 開時正常結束程式就會靜默套用
 * - `error`:檢查/下載失敗(含 GitHub repo 或 Release 不存在的 404、斷網);只寫 log,不彈對話框
 */
export type UpdaterState = 'initial' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error'

export interface UpdaterInfo {
  state: UpdaterState
  /** 不能一鍵下載安裝的原因(固定值,啟動時決定)。 */
  reason: NoDownloadReason
  /** main 目前套用的設定 `autoUpdate`(UI 依它顯示「結束程式時自動套用」與按鈕)。 */
  autoUpdate?: boolean
  /** 目前執行中的版本。 */
  currentVersion?: string
  /** `available` / `downloading` / `downloaded`:新版版號。 */
  version?: string
  /** 新版的 GitHub Release 頁(`not-supported` 時 UI 用它導去手動下載);沒有新版時是 Releases 列表頁。 */
  releaseNotesUrl?: string
  /** `error`:一行錯誤說明(`not-found` = 404,多半是 repo / Release / latest.yml 還不存在)。 */
  error?: string
  errorKind?: 'not-found' | 'network' | 'disk-space' | 'other'
  /** 最近一次檢查完成的時間(ms)。 */
  checkedAt?: number
}

declare global {
  interface Window {
    host?: HostApi
  }
}

/** 2026-12-15 過濾器同步(main/src/filter-sync/service.ts `FilterSyncService.view`)給設定 › 過濾器顯示的狀態;不含憑證 */
export interface FilterSyncView {
  linked: boolean
  /** 憑證有用 safeStorage 存檔(false = 不能存,下次啟動要重新配對) */
  persisted: boolean
  game: 'poe1' | 'poe2' | null
  name: string | null
  file: string | null
  folder: string | null
  folderCustom: boolean
  folderExists: boolean
  lastCheckAt: number | null
  lastCheckTrigger: string | null
  lastCheckOutcome: 'updated' | 'unchanged' | 'conflict' | 'error' | null
  lastUpdateAt: number | null
  /** settings = 玩家改了設定、prices = 物價自動套用、restore = 還原備份 */
  lastReason: 'settings' | 'prices' | 'author' | 'restore' | null
  /** 伺服器產生這一版的時間(X-Filter-Updated) */
  filterUpdated: string | null
  message: { kind: 'error' | 'info', text: string } | null
  /** 有一版等玩家決定要不要覆蓋(資料夾裡的同名檔案不是 EA 寫的) */
  conflict: { file: string, receivedAt: number } | null
  backups: Array<{ id: string, at: number, size: number }>
  busy: boolean
  nextCheckAt: number | null
  manualReadyAt: number | null
}

export type FilterSyncActionResult = { ok: true, view: FilterSyncView } | { ok: false, error: string, view: FilterSyncView }
