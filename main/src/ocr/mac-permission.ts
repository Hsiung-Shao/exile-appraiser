/**
 * macOS 擷取要「螢幕錄製」權限;沒授權時 desktopCapturer.getSources 只會拋「Failed to get sources.」。
 * 啟動時記一行目前狀態(granted / denied / not-determined / restricted)。開發模式(`npm run dev`)macOS 把權限算在 Terminal ,不是 Electron.app;打包後才是本程式自己。
 */
import { systemPreferences } from 'electron'

/** macOS 才log;其他平台什麼都不做 */
export function macScreenPermissionLog (log: (msg: string) => void = (m) => { console.log(m) }): void {
  if (process.platform !== 'darwin') return
  let status: string
  try { status = systemPreferences.getMediaAccessStatus('screen') } catch { return }
  log(`[capture] macOS 螢幕錄製權限:${status}`)
}
