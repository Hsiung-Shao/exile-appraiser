/** 安裝程式防呆(main/build/installer.nsh):與程式端一致的數字、補裝命令列的格式、更新小視窗放得下的字數。真安裝檔實測:scripts/installer-guard-test.mjs */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { installScript } from '../src/ocr/install-pack'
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
    expect(nsh.indexOf('SetForegroundWindow(p R8)')).toBeGreaterThan(nsh.lastIndexOf('Banner::show', nsh.indexOf('!macro eaOcrPack')))
  })
  it('OCR 語言包:只有自己執行安裝檔時才檢查,自動更新(靜默)不問', () => {
    expect(nsh.match(/!insertmacro eaOcrPack/g)).toHaveLength(1)
    expect(nsh).toMatch(/\$\{ifNot\} \$\{Silent\}\s+!insertmacro eaOcrPack/)
  })
  it('OCR 語言包腳本是 ASCII(PowerShell 5.1 會把沒有 BOM 的檔當 ANSI);安裝的功能名稱與程式內相同', () => {
    const ps1 = fs.readFileSync(path.join(root, 'build/ocr-pack.ps1'), 'utf8')
    expect([...ps1].every(c => c.charCodeAt(0) < 128)).toBe(true)
    expect(ps1).toContain('Language.OCR~~~$Install~0.0.1.0')
    expect(installScript('zh-TW')).toContain('Language.OCR~~~zh-TW~0.0.1.0')
  })
  it('更新小視窗的文字放得下(視窗大小固定,太長會被切掉:2026-12-23 使用者截圖)', () => {
    const shows = [...nsh.matchAll(/Banner::show \/set 76 "([^"]+)" "([^"]+)"/g)]
    expect(shows).toHaveLength(4)
    const width = (s: string) => [...s].reduce((n, c) => n + (c.charCodeAt(0) > 0x2e80 ? 2 : 1), 0)
    for (const [, a, b] of shows) for (const line of [a, b]) expect(width(line), line).toBeLessThanOrEqual(32)
  })
})
