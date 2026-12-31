/**
 * 自動更新(electron-updater + GitHub Releases)。移植自 apt-patched `main/src/AppUpdater.ts`,
 * 差別:APT 走 WebSocket broadcast,這裡用 `send('updater-state')`(`Broadcaster`,也送預覽 client)+ `handlers()` 登錄表。
 * 狀態機與旗標規則在 `updater-core.ts`(純邏輯,有測試);這裡只注入真的 `autoUpdater` / `app`。
 *
 * - 啟動後第一次收到 host-config 時檢查一次(`checkAtStartup`,同時帶入設定 `autoUpdate`),之後每 2 小時(第 34 步,原本 16 小時;
 *   `periodicCheck`:已下載 / 下載中 / `--no-updates` / 開發模式不檢查)。有新版時右下角每 10 分鐘提醒(`update-reminder.ts`)。
 * - `--no-updates`:連檢查都不做(`disabled-by-flag`)。
 * - 開發模式(`VITE_DEV_SERVER_URL`)不檢查,只記 log;`--force-update-check` 可繞過(會讀 main/dev-app-update.yml,
 *   離線驗證用,見 `main/dev-app-update.yml.example` 與 `scripts/make-fake-update-feed.mjs`)。
 * - GitHub repo / Release 還不存在時檢查會 404:歸類成 `error`(errorKind `not-found`)**只寫 log,不彈對話框**。
 *
 * **自動下載、下次開啟程式時自動套用(2026-09-30 使用者裁定自動下載;2026-12-23 套用時機由「結束時」改為「下次開啟時」)。**
 *
 * 設定 `autoUpdate`(預設開)+ 安裝版(nsis):檢查到新版就在背景下載(`autoDownload`),下載完成後
 * 下次開啟程式時顯示提示、靜默安裝並重新開啟(`startup-update.ts`:原因、次數上限與例外);關於頁另有「立即重啟並更新」。
 * `autoUpdate` 關 = 原本的手動流程(檢查到 → 按下載 → 按安裝)。portable / 非 Windows 維持 `not-supported`(只導去 Releases)。
 *
 * 前提與取捨:
 * - 本專案**沒有 code signing**。原本拒絕自動下載的理由是「程式不該自作主張抓東西執行」;使用者裁定接受這個風險,
 *   換取不必每次手動更新。被掉包的 Release 在手動 / 自動兩種流程都會中,差別只在少了一次使用者同意。
 * - 就地更新不經瀏覽器下載,安裝檔沒有 Mark-of-the-Web,**不會跳 SmartScreen**(只有第一次從網頁下載的安裝檔會)。
 * - electron-updater 對 nsis 仍比對 `latest.yml` 的 **sha512**(下載檔在傳輸中被改會被擋);`app-update.yml` 沒有
 *   `publisherName`,所以不做 Authenticode 發行者比對。擋不住的仍是「發布來源本身被攻陷」。
 * - 結束程式時**不安裝**(常常接著關機,安裝中斷會讓整個程式不見);換遊戲的自我重新啟動(`--relaunched`)也不安裝。
 */
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { app } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { HandlerTable } from './host-handlers'
import { UPDATE_RECHECK_INTERVAL_MS, UpdaterCore, type SendUpdaterState, type UpdaterLike } from './updater-core'
import { findDiskShortage, type DiskShortage } from './install-space'
import { RELAUNCHED_FLAG, parsePendingUpdate, type PendingUpdateStore } from './startup-update'

/** `userData/pending_update.json` */
function pendingStore (): PendingUpdateStore {
  const file = path.join(app.getPath('userData'), 'pending_update.json')
  return {
    read: () => {
      try { return parsePendingUpdate(fs.readFileSync(file, 'utf8')) } catch { return null }
    },
    write: (p) => {
      try {
        if (p) fs.writeFileSync(file, JSON.stringify(p, null, 2))
        else fs.rmSync(file, { force: true })
        return true
      } catch (e) {
        console.warn('[updater] pending_update.json 寫入失敗', e)
        return false
      }
    }
  }
}

/**
 * 安裝位置寫不進去 = 為「所有使用者」安裝:更新要系統管理員權限。啟動時自動安裝會在程式關掉之後才跳 UAC,
 * 按「否」程式就這樣不見了 → 這種安裝只提醒,由使用者自己按更新。
 */
function canWriteBeside (exe: string): boolean {
  const probe = path.join(path.dirname(exe), `.ea-write-${process.pid}.tmp`)
  try {
    fs.writeFileSync(probe, '')
    fs.rmSync(probe, { force: true })
    return true
  } catch {
    return false
  }
}

/** AppImage 的 execPath 在暫存掛載點裡,更新換掉的是檔案本體 */
const APP_FILE = process.env.APPIMAGE ?? process.execPath

export type { SendUpdaterState } from './updater-core'

export class AppUpdater extends UpdaterCore {
  constructor (
    send: SendUpdaterState,
    announceStartupInstall: (version: string, go: () => void) => void,
    onDiskShortage: (s: DiskShortage) => void
  ) {
    // 只出貨完整的 nsis 安裝檔,沒有 web installer(不設會每次下載都印警告)
    autoUpdater.disableWebInstaller = true
    autoUpdater.logger = {
      info: (m?: unknown) => { console.log('[updater]', m) },
      warn: (m?: unknown) => { console.warn('[updater]', m) },
      // 錯誤另由 'error' 事件歸類記一行;這裡只留第一行(全文夾整份回應標頭)
      error: (m?: unknown) => { console.log('[updater] (detail)', String(m).split(/\r?\n/)[0]) },
      debug: () => {}
    }
    const isDev = Boolean(process.env.VITE_DEV_SERVER_URL)
    if (isDev && process.argv.includes('--force-update-check')) autoUpdater.forceDevUpdateConfig = true
    super({
      // `on` 在 electron-updater 是逐事件多載的型別;UpdaterLike 只取用到的部分
      updater: autoUpdater as unknown as UpdaterLike,
      env: {
        argv: process.argv,
        portableDir: process.env.PORTABLE_EXECUTABLE_DIR,
        platform: process.platform,
        appImage: process.env.APPIMAGE,
        version: app.getVersion(),
        isDev
      },
      send,
      pending: pendingStore(),
      startupInstallAllowed: () => !process.argv.includes(RELAUNCHED_FLAG) && !process.argv.includes('--preview') && canWriteBeside(APP_FILE),
      announceStartupInstall,
      installBlocker: () => {
        const s = findDiskShortage(os.tmpdir(), path.dirname(APP_FILE), (dir) => {
          const st = fs.statfsSync(dir)
          return st.bavail * st.bsize
        })
        if (!s) return null
        onDiskShortage(s)
        return `${s.drive} ${s.freeMb} MB < ${s.needMb} MB`
      }
    })
    // 第 34 步:常駐時每 2 小時重新檢查(原本 16 小時;開著不關也收得到新版 → 提醒)。條件見 `shouldPeriodicCheck`
    setInterval(() => { this.periodicCheck() }, UPDATE_RECHECK_INTERVAL_MS).unref()
  }

  /** 四個 IPC handler(由 main.ts 併入 `host-handlers.ts` 的登錄表;ipcMain 與瀏覽器預覽共用)。 */
  handlers (): HandlerTable {
    return {
      'updater-info': { kind: 'invoke', fn: () => this.info },
      'updater-check': { kind: 'invoke', fn: () => this.check() },
      'updater-download': { kind: 'invoke', fn: () => this.download() },
      'updater-install': { kind: 'invoke', fn: () => { this.install() } }
    }
  }
}
