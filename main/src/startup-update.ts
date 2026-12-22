/**
 * 「下次開啟程式時才安裝更新」的純邏輯(2026-12-23,使用者回報:結束程式後馬上關機 → 靜默安裝停在中間 → exe 不見、捷徑失效)。
 *
 * NSIS 是先移走舊版再複製新版,中途被關機打斷就兩版都沒有。原本在**結束程式時**安裝,正好是使用者要關機的時候;
 * 改成:下載完成 → 記在 `userData/pending_update.json` → 下次啟動檢查更新時從快取取回同一版(electron-updater 會重驗 sha512)→
 * 顯示提示 → 靜默安裝並自動重新開啟。
 *
 * 防呆:
 * - 每版最多自動試 `MAX_STARTUP_ATTEMPTS` 次,**安裝前先寫入次數**(裝失敗又開起舊版時才不會無限重裝);超過就只剩右下角提醒 / 手動更新。
 * - 啟動後超過 `STARTUP_INSTALL_WINDOW_MS` 才取回(網路慢、要重新下載)→ 這次不裝,使用者可能已經在玩。
 * - 換遊戲等自我重新啟動(`--relaunched`)、瀏覽器預覽啟動不裝。
 */
export const MAX_STARTUP_ATTEMPTS = 2
export const STARTUP_INSTALL_WINDOW_MS = 30_000
/** 提示先顯示一下再開始安裝(安裝時本程式會關閉,提示跟著消失) */
export const STARTUP_INSTALL_NOTICE_MS = 2500
/** `relaunchSelf` 帶給新行程的旗標:這不是使用者自己開啟程式 */
export const RELAUNCHED_FLAG = '--relaunched'

export interface PendingUpdate {
  version: string
  /** 已經在啟動時自動安裝過幾次 */
  attempts: number
}

export interface PendingUpdateStore {
  read: () => PendingUpdate | null
  /** null = 刪除;回傳有沒有寫成功 */
  write: (p: PendingUpdate | null) => boolean
}

/** 解析 `pending_update.json`(損毀 / 欄位不對 → null) */
export function parsePendingUpdate (raw: string | null): PendingUpdate | null {
  if (!raw) return null
  try {
    const p = JSON.parse(raw) as Partial<PendingUpdate> | null
    if (typeof p?.version !== 'string' || !/^\d+\.\d+\.\d+/.test(p.version)) return null
    if (!Number.isInteger(p.attempts) || p.attempts! < 0) return null
    return { version: p.version, attempts: p.attempts! }
  } catch {
    return null
  }
}

/** 重新啟動要帶的參數(旗標只留一個) */
export function withRelaunchedFlag (args: readonly string[]): string[] {
  return [...args.filter(a => a !== RELAUNCHED_FLAG), RELAUNCHED_FLAG]
}

export interface StartupInstallInput {
  /** 啟動時讀到的記錄(不是這次才下載的) */
  pendingAtLaunch: PendingUpdate | null
  downloadedVersion: string
  autoUpdate: boolean
  msSinceStartupCheck: number
  /** 這次啟動准不准(使用者自己開啟、不是預覽) */
  allowed: boolean
}

export function shouldInstallAtStartup (i: StartupInstallInput): boolean {
  return i.allowed && i.autoUpdate &&
    i.pendingAtLaunch?.version === i.downloadedVersion &&
    i.pendingAtLaunch.attempts < MAX_STARTUP_ATTEMPTS &&
    i.msSinceStartupCheck <= STARTUP_INSTALL_WINDOW_MS
}
