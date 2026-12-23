/**
 * 安裝更新前的磁碟空間檢查(2026-12-23)。安裝程式先移走舊版再複製新版,空間不夠時兩版都會沒有。
 * 安裝檔自己也會檢查(`main/build/installer.nsh`,數字要一致);這裡先擋,程式就不必白白關掉重開。
 */
import path from 'node:path'

const MB = 1024 * 1024
/** 暫存區:安裝包 + 解壓後的新版 + 移走的舊版 */
export const NEED_TEMP_MB = 1200
/** 安裝位置:新版 */
export const NEED_INSTALL_MB = 700

export interface DiskShortage { drive: string, freeMb: number, needMb: number }

/** `freeBytes` 查不到(丟例外)就不擋 */
export function findDiskShortage (tempDir: string, installDir: string, freeBytes: (dir: string) => number): DiskShortage | null {
  for (const [dir, needMb] of [[tempDir, NEED_TEMP_MB], [installDir, NEED_INSTALL_MB]] as const) {
    let free: number
    try { free = freeBytes(dir) } catch { continue }
    if (free < needMb * MB) return { drive: path.win32.parse(dir).root.replace(/\\$/, ''), freeMb: Math.floor(free / MB), needMb }
  }
  return null
}
