/** Linux 上遊戲(Steam + Proton)的檔案位置:Client.txt、過濾器資料夾、執行中的遊戲資料夾。 */
import { existsSync, readdirSync, readFileSync, readlinkSync } from 'node:fs'
import path from 'node:path'

type Game = 'poe1' | 'poe2'
const GAME_DIR: Record<Game, string> = { poe1: 'Path of Exile', poe2: 'Path of Exile 2' }
const APP_ID: Record<Game, string> = { poe1: '238960', poe2: '2694490' }

/** `libraryfolders.vdf` → 遊戲庫資料夾 */
export const parseLibraries = (vdf: string): string[] => [...vdf.matchAll(/"path"\s+"((?:[^"\\]|\\.)*)"/g)].map(m => m[1].replace(/\\(.)/g, '$1'))

/** 所有 Steam 遊戲庫(原生版與 Flatpak 版;含 SD 卡、外接硬碟) */
export function steamLibraries (home: string): string[] {
  const roots = ['.steam/steam', '.local/share/Steam', '.var/app/com.valvesoftware.Steam/.local/share/Steam'].map(d => path.join(home, d))
  const libs = roots.flatMap((r) => {
    try { return [r, ...parseLibraries(readFileSync(path.join(r, 'steamapps/libraryfolders.vdf'), 'utf8'))] } catch { return [] } // 沒裝在這裡
  })
  return [...new Set(libs)]
}

export const clientLogs = (home: string, game: Game): string[] =>
  steamLibraries(home).map(l => path.join(l, 'steamapps/common', GAME_DIR[game], 'logs/Client.txt'))

/** Proton 替這個遊戲準備的「文件」資料夾;找不到 → null */
export function protonDocuments (home: string, game: Game, exists: (p: string) => boolean = existsSync): string | null {
  for (const lib of steamLibraries(home)) {
    const user = path.join(lib, 'steamapps/compatdata', APP_ID[game], 'pfx/drive_c/users/steamuser')
    const found = ['Documents', 'My Documents'].map(d => path.join(user, d)).find(exists)
    if (found) return found
  }
  return null
}

/** 執行中的遊戲程式(Wine 行程的工作資料夾就是遊戲資料夾);格式同 Windows 版:資料夾 + 執行檔名 */
export function gameExePaths (match: (exe: string) => boolean): string[] {
  const out = new Set<string>()
  for (const pid of readdirSync('/proc')) {
    if (!/^\d+$/.test(pid)) continue
    try {
      const exe = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0')[0].split(/[\\/]/).pop() ?? ''
      if (match(exe)) out.add(path.join(readlinkSync(`/proc/${pid}/cwd`), exe))
    } catch {} // 行程剛結束或不是自己的,略過
  }
  return [...out]
}
