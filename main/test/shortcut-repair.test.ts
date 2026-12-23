// 啟動時修復失效捷徑、安裝前的空間檢查、安裝程式的中斷復原(2026-12-23,使用者回報「捷徑指向的項目已變更或移至別處」)。
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { NEED_INSTALL_MB, NEED_TEMP_MB, findDiskShortage } from '../src/install-space'
import { isBrokenOwnLink, repairShortcuts, shortcutDirs, type ShortcutRepairDeps } from '../src/shortcut-repair'

const EXE = 'C:\\Users\\u\\AppData\\Local\\Programs\\ExileAppraiser\\ExileAppraiser.exe'
const DESK = 'C:\\Users\\u\\Desktop'
const ROAM = 'C:\\Users\\u\\AppData\\Roaming'

/** 假檔案系統:links = 捷徑 → 目標;files = 存在的檔案 */
function fake (links: Record<string, string>, files: string[], over: Partial<ShortcutRepairDeps> = {}) {
  const updated: Array<[string, string, string]> = []
  const deps: ShortcutRepairDeps = {
    isPackaged: true,
    env: {},
    execPath: EXE,
    desktopDir: DESK,
    appDataDir: ROAM,
    exists: p => p === 'C:\\' || files.includes(p),
    list: dir => Object.keys(links).filter(f => path.win32.dirname(f) === dir).map(f => path.win32.basename(f)),
    read: f => ({ target: links[f] }),
    update: (f, o) => { updated.push([f, o.target, o.cwd]); return true },
    ...over
  }
  return { fixed: repairShortcuts(deps), updated }
}

describe('repairShortcuts', () => {
  const [, menu, pins] = shortcutDirs(DESK, ROAM)

  it('桌面 / 開始功能表 / 工作列上目標不見的捷徑改指到目前的程式', () => {
    const gone = 'C:\\Old\\ExileAppraiser.exe'
    const { updated } = fake({
      [`${DESK}\\ExileAppraiser.lnk`]: gone,
      [`${menu}\\ExileAppraiser.lnk`]: gone,
      [`${pins}\\ExileAppraiser.lnk`]: 'C:\\Users\\u\\AppData\\Local\\Temp\\2abc\\ExileAppraiser.exe'
    }, [EXE])
    expect(updated.map(u => u[0])).toEqual([`${DESK}\\ExileAppraiser.lnk`, `${menu}\\ExileAppraiser.lnk`, `${pins}\\ExileAppraiser.lnk`])
    expect(new Set(updated.map(u => u[1]))).toEqual(new Set([EXE]))
    expect(updated[0][2]).toBe(path.win32.dirname(EXE))
  })
  it('可攜版換新檔名:舊版的捷徑指到新的可攜 exe,不是解壓暫存目錄', () => {
    const portable = 'C:\\Tools\\ExileAppraiser-0.8.6-portable.exe'
    const { updated } = fake({ [`${DESK}\\ExileAppraiser 查價.lnk`]: 'C:\\Tools\\ExileAppraiser-0.8.5-portable.exe' }, [portable], {
      env: { PORTABLE_EXECUTABLE_FILE: portable }, execPath: 'C:\\Users\\u\\AppData\\Local\\Temp\\x\\ExileAppraiser.exe'
    })
    expect(updated.map(u => u[1])).toEqual([portable])
  })
  it('目標還在(另一份安裝)、別的程式、磁碟沒接上 → 不動', () => {
    const other = 'C:\\Another\\ExileAppraiser.exe'
    expect(fake({ [`${DESK}\\ExileAppraiser.lnk`]: other }, [EXE, other]).updated).toEqual([])
    expect(fake({ [`${DESK}\\ExileAppraiser.lnk`]: 'C:\\Old\\ExileAppraiser-Setup-0.8.5.exe' }, [EXE]).updated).toEqual([])
    expect(fake({ [`${DESK}\\ExileAppraiser.lnk`]: 'E:\\Tools\\ExileAppraiser.exe' }, [EXE]).updated).toEqual([])
    expect(isBrokenOwnLink('', () => false)).toBe(false)
  })
  it('不讀檔名不相干的捷徑;一個讀不到不影響其他;開發模式不做', () => {
    const read: string[] = []
    const r = fake({ [`${DESK}\\Notes.lnk`]: 'x', [`${DESK}\\ExileAppraiser (1).lnk`]: 'bad', [`${DESK}\\ExileAppraiser.lnk`]: 'C:\\Old\\ExileAppraiser.exe' }, [EXE], {
      read: (f) => { read.push(path.win32.basename(f)); if (f.includes('(1)')) throw new Error('bad'); return { target: 'C:\\Old\\ExileAppraiser.exe' } }
    })
    expect(read).toEqual(['ExileAppraiser (1).lnk', 'ExileAppraiser.lnk'])
    expect(r.fixed).toEqual([`${DESK}\\ExileAppraiser.lnk`])
    expect(fake({ [`${DESK}\\ExileAppraiser.lnk`]: 'C:\\Old\\ExileAppraiser.exe' }, [EXE], { isPackaged: false }).updated).toEqual([])
  })
})

describe('findDiskShortage', () => {
  const MB = 1024 * 1024
  it('暫存磁碟或安裝磁碟不夠 → 回報是哪一顆;查不到不擋', () => {
    expect(findDiskShortage('C:\\T', 'D:\\App', () => 5000 * MB)).toBeNull()
    expect(findDiskShortage('C:\\T', 'D:\\App', d => (d[0] === 'C' ? 900 : 5000) * MB)).toEqual({ drive: 'C:', freeMb: 900, needMb: NEED_TEMP_MB })
    expect(findDiskShortage('C:\\T', 'D:\\App', d => (d[0] === 'D' ? 10 : 5000) * MB)).toEqual({ drive: 'D:', freeMb: 10, needMb: NEED_INSTALL_MB })
    expect(findDiskShortage('C:\\T', 'D:\\App', () => { throw new Error('ENOENT') })).toBeNull()
  })
})

describe('安裝程式 build/installer.nsh', () => {
  const root = path.resolve(__dirname, '..')
  const nsh = readFileSync(path.join(root, 'build/installer.nsh'), 'utf8')
  it('打包設定有接上;空間門檻與程式內相同', () => {
    expect(readFileSync(path.join(root, 'electron-builder.yml'), 'utf8')).toMatch(/^ {2}include: "build\/installer\.nsh"/m)
    expect(nsh).toContain(`EA_NEED_MB_TEMP ${NEED_TEMP_MB}`)
    expect(nsh).toContain(`EA_NEED_MB_INSTALL ${NEED_INSTALL_MB}`)
  })
  it('範本仍在移走舊版之前呼叫檢查、檔案複製完才呼叫 customInstall(electron-builder 升級時會變紅)', () => {
    const tpl = readFileSync(path.join(root, '../node_modules/app-builder-lib/templates/nsis/installSection.nsh'), 'utf8')
    const at = (s: string): number => { const i = tpl.lastIndexOf(s); expect(i, s).toBeGreaterThan(-1); return i }
    expect(at('!insertmacro CHECK_APP_RUNNING')).toBeLessThan(at('!insertmacro uninstallOldVersion SHELL_CONTEXT'))
    expect(at('!insertmacro installApplicationFiles')).toBeLessThan(at('!insertmacro customInstall'))
  })
})
