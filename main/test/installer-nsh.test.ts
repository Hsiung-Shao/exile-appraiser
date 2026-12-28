/** 安裝程式防呆(main/build/installer.nsh):與程式端一致的數字、補裝命令列的格式、更新小視窗放得下的字數。真安裝檔實測:scripts/installer-guard-test.mjs */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { NEED_INSTALL_MB, NEED_TEMP_MB } from '../src/install-space'

const root = path.resolve(__dirname, '..')
const nsh = fs.readFileSync(path.join(root, 'build/installer.nsh'), 'utf8')
const yml = fs.readFileSync(path.join(root, 'electron-builder.yml'), 'utf8')

describe('installer.nsh', () => {
  it('接在 electron-builder;空間門檻與程式端相同', () => {
    expect(yml).toMatch(/^nsis:[\s\S]*?^ {2}include: "?build\/installer\.nsh"?/m)
    expect(Number(/EA_NEED_MB_TEMP (\d+)/.exec(nsh)![1])).toBe(NEED_TEMP_MB)
    expect(Number(/EA_NEED_MB_INSTALL (\d+)/.exec(nsh)![1])).toBe(NEED_INSTALL_MB)
  })
  it('補裝命令:/D 在最後、不加引號(NSIS 規定);補裝那次不再登記;檔案都在了才刪登記', () => {
    expect(/StrCpy \$R8 '(.*)'/.exec(nsh)![1]).toBe('"$EXEPATH" /S --updated --ea-resume /D=$INSTDIR')
    expect(nsh.indexOf('GetOptions} $R7 "--ea-resume"')).toBeLessThan(nsh.indexOf('WriteRegStr HKCU'))
    expect(nsh).toMatch(/customInstall[\s\S]*FileExists\} "\$INSTDIR\\resources\\app\.asar"\s+DeleteRegValue HKCU/)
  })
  it('遊戲開著時不顯示更新小視窗;顯示時不搶焦點', () => {
    expect(nsh).toMatch(/eaFindGame \$R7\s+\$\{if\} \$\{Silent\}\s+\$\{andIf\} \$\{isUpdated\}\s+\$\{andIf\} \$R7 == 0/)
    expect(nsh.indexOf('SetForegroundWindow(p R8)')).toBeGreaterThan(nsh.lastIndexOf('Banner::show'))
  })
  // 2026-12-28 使用者裁定:語言包有問題才需要裝 → 安裝檔不問、不檢查,由程式在確定缺少時提示
  it('安裝檔不碰 Windows 的語言包', () => {
    expect(nsh).not.toMatch(/ocr|language pack|語言包/i)
    expect(fs.existsSync(path.join(root, 'build/ocr-pack.ps1'))).toBe(false)
  })
  it('更新小視窗的文字放得下(視窗大小固定,太長會被切掉:2026-12-23 使用者截圖)', () => {
    const shows = [...nsh.matchAll(/Banner::show \/set 76 "([^"]+)" "([^"]+)"/g)]
    expect(shows).toHaveLength(2)
    const width = (s: string) => [...s].reduce((n, c) => n + (c.charCodeAt(0) > 0x2e80 ? 2 : 1), 0)
    for (const [, a, b] of shows) for (const line of [a, b]) expect(width(line), line).toBeLessThanOrEqual(32)
  })
})
