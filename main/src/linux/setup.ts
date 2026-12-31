/** Linux 啟動設定(app ready 之前) */
import { spawn } from 'node:child_process'
import { openSync } from 'node:fs'
import { app, safeStorage } from 'electron'
import { isGamescope } from './session'

export const X11_ARG = '--ozone-platform=x11'

/**
 * Wayland 桌面要改走 X11(XWayland)重新啟動:Wayland 不讓程式知道別的視窗在哪,overlay 貼不到遊戲上。
 * 這個參數要在行程一開始就有,程式裡再加已經太晚。
 */
export const needsX11Relaunch = (platform: string, env: Record<string, string | undefined>, argv: readonly string[]): boolean =>
  platform === 'linux' && Boolean(env.WAYLAND_DISPLAY) && !argv.some(a => a.startsWith('--ozone-platform='))

/** 等舊行程結束(最多約 20 秒)再執行 AppImage;參數一律走位置參數,不拼進指令字串 */
export const relaunchArgs = (pid: number, appImage: string, args: readonly string[]): string[] =>
  ['-c', 'p=$1; shift; i=0; while kill -0 "$p" 2>/dev/null && [ $i -lt 100 ]; do sleep 0.2; i=$((i+1)); done; exec "$@"', 'sh', String(pid), appImage, ...args]

/**
 * AppImage 重新啟動(呼叫端接著結束程式);不是 AppImage → false。
 * 不能用 `app.relaunch`:它的小幫手放在 AppImage 的掛載點裡,舊行程一結束掛載點就卸載,新的起不來(實測)。
 */
export function relaunchAppImage (args: readonly string[]): boolean {
  const appImage = process.env.APPIMAGE
  if (process.platform !== 'linux' || !appImage) return false
  // 從啟動腳本(run.sh)開的:重新啟動後的錯誤輸出繼續寫進同一個 launch.log
  let err: number | 'ignore' = 'ignore'
  try { if (process.env.EXILE_LAUNCH_LOG) err = openSync(process.env.EXILE_LAUNCH_LOG, 'a') } catch (e) { console.warn('[linux] 開不了 launch.log', e) }
  spawn('/bin/sh', relaunchArgs(process.pid, appImage, args), { cwd: '/', detached: true, stdio: ['ignore', 'ignore', err] }).unref()
  return true
}

export function setupLinux (): void {
  if (process.platform !== 'linux') return
  // 桌面模式有鑰匙圈、遊戲模式沒有:用鑰匙圈加密的憑證到另一邊解不開,會被當成沒連結 → 兩邊都用固定金鑰
  app.commandLine.appendSwitch('password-store', 'basic')
  void app.whenReady().then(() => { safeStorage.setUsePlainTextEncryption(true) })
  console.log(`[linux] ${isGamescope() ? 'SteamOS 遊戲模式' : '桌面'} DISPLAY=${process.env.DISPLAY} 工作階段=${process.env.XDG_SESSION_TYPE} 桌面環境=${process.env.XDG_CURRENT_DESKTOP}`)
}
