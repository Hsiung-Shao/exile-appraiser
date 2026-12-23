/**
 * 啟動時把「指到已經不存在的 ExileAppraiser.exe」的捷徑改指到目前這支程式(2026-12-23,使用者回報捷徑失效)。
 * 常見原因:可攜版換新檔名、安裝位置改了、更新中斷後改裝到別處、從執行中的可攜版釘選(指到解壓暫存目錄)。
 *
 * 只**改既有而且壞掉**的捷徑,不新建(使用者刪掉的捷徑不會自己跑回來),也不動目標還在的。
 * 不 import electron;main.ts 注入 shell / fs。
 */
import path from 'node:path'
import { APP_USER_MODEL_ID, shortcutTarget } from './desktop-shortcut'

const OUR_EXE = /^ExileAppraiser(-\d+\.\d+\.\d+-portable)?\.exe$/i

export interface ShortcutLink { target: string, args?: string }

export interface ShortcutRepairDeps {
  isPackaged: boolean
  env: Record<string, string | undefined>
  execPath: string
  desktopDir: string
  appDataDir: string
  exists: (p: string) => boolean
  /** 資料夾裡的檔名;資料夾不存在 → 丟例外或空陣列都可以 */
  list: (dir: string) => string[]
  /** = shell.readShortcutLink(讀不到會丟例外) */
  read: (file: string) => ShortcutLink
  /** = shell.writeShortcutLink(file, 'update', …) */
  update: (file: string, options: { target: string, cwd: string, icon: string, iconIndex: number, appUserModelId: string }) => boolean
}

export function shortcutDirs (desktopDir: string, appDataDir: string): string[] {
  const ms = path.win32.join(appDataDir, 'Microsoft')
  return [
    desktopDir,
    path.win32.join(ms, 'Windows', 'Start Menu', 'Programs'),
    path.win32.join(ms, 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar')
  ]
}

/** 目標是我們的程式而且真的不見了。磁碟沒接上(隨身碟、網路磁碟)不算不見。 */
export function isBrokenOwnLink (target: string, exists: (p: string) => boolean): boolean {
  if (!OUR_EXE.test(path.win32.basename(target)) || exists(target)) return false
  const root = path.win32.parse(target).root
  return root !== '' && exists(root)
}

/** 回傳修好的捷徑路徑 */
export function repairShortcuts (deps: ShortcutRepairDeps): string[] {
  if (!deps.isPackaged) return []
  const target = shortcutTarget(deps.env, deps.execPath)
  if (!deps.exists(target)) return []
  const fixed: string[] = []
  for (const dir of shortcutDirs(deps.desktopDir, deps.appDataDir)) {
    let names: string[] = []
    try { names = deps.list(dir) } catch { continue }
    for (const name of names) {
      // 只讀檔名像我們的捷徑,不去翻使用者其他捷徑的內容
      if (!/exileappraiser.*\.lnk$/i.test(name)) continue
      const file = path.win32.join(dir, name)
      try {
        if (!isBrokenOwnLink(deps.read(file).target, deps.exists)) continue
        if (deps.update(file, { target, cwd: path.win32.dirname(target), icon: target, iconIndex: 0, appUserModelId: APP_USER_MODEL_ID })) fixed.push(file)
      } catch (e) {
        console.warn('[shortcut] 檢查捷徑失敗', name, e instanceof Error ? e.message : e)
      }
    }
  }
  return fixed
}
