/** 使用者 2026-12-29 裁定:「拔掉任何會呼叫 windows OCR 和 PowerShell 的呼叫」。程式與安裝檔都不准再出現。 */
import { readFileSync, readdirSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { findGameExePaths, isCtrlDown, listFontFamilies } from '../src/win-native'
import { createPadReader } from '../src/gamepad-native'
import { nativeFindTitles } from '../src/windowing/window-titles'

const root = path.resolve(__dirname, '..')
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*(\/\/|;|#).*$/gm, '').replace(/\s\/\/ .*$/gm, '')
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true, recursive: true })
  .filter(f => f.isFile() && /\.(ts|ps1|jxa|nsh|yml|vue|json|rs|toml)$/.test(f.name)).map(f => path.join(f.parentPath, f.name))

it('程式、介面、安裝檔都沒有 PowerShell / Windows OCR', () => {
  const files = [...['src', 'build'].flatMap(d => walk(path.join(root, d))), path.join(root, 'electron-builder.yml'),
    ...walk(path.join(root, '../ipc')), ...walk(path.join(root, '../renderer/src')), ...walk(path.join(root, '../native/ocr/src'))]
  expect(files.length).toBeGreaterThan(200)
  const bad = files.filter(f => /powershell(?!_AVAILABLE|Available)|pwsh|win-ocr|Windows\.Media\.Ocr|Windows OCR|winrt/i.test(strip(readFileSync(f, 'utf8'))))
  expect(bad.map(f => path.relative(root, f))).toEqual([])
})

it('安裝程式:範本的 PowerShell 檢查換成固定「不能用」(走 tasklist)', () => {
  const nsh = readFileSync(path.join(root, 'build/installer.nsh'), 'utf8')
  expect(nsh).not.toMatch(/!insertmacro IS_POWERSHELL_AVAILABLE/)
  expect(nsh).toMatch(/Var \/GLOBAL IsPowerShellAvailable\s+StrCpy \$IsPowerShellAvailable 1\s+!insertmacro _CHECK_APP_RUNNING/)
})

describe.runIf(process.platform === 'win32')('直接呼叫 Windows(真的 DLL,只讀)', () => {
  it('Ctrl 狀態、字體清單、視窗標題、遊戲路徑', () => {
    expect(typeof isCtrlDown()()).toBe('boolean')
    const fonts = listFontFamilies()
    expect(fonts).toContain('Arial')
    expect(fonts.length).toBeGreaterThan(20)
    expect(fonts.some(f => f.startsWith('@'))).toBe(false)
    expect(nativeFindTitles()!(['ppz 不存在的視窗 7f3a'])).toEqual([])
    expect(findGameExePaths('ppz 不存在的視窗 7f3a', n => n.toLowerCase() === path.basename(process.execPath).toLowerCase()).paths).toContain(realpathSync.native(process.execPath))
  })
  it('手把:開得起來、沒有手把也正常;停止後不留裝置', () => {
    const out: string[] = []
    const r = createPadReader(l => { out.push(l) })
    r.tick()
    r.tick()
    expect(out[0]).toMatch(/^[xoe]/)
    expect(out.some(l => /^x\d+$/.test(l))).toBe(true)
    r.close()
  })
})

it('更新套件自帶的簽章驗證(用 PowerShell)打包時換掉;換上的一律拒絕,不是放行', async () => {
  const { updaterVerifierPlugin, VERIFIER_STUB } = await import('../build/updater-verifier.mjs')
  const esbuild = await import('esbuild')
  const bundle = async (plugins: object[]) => (await esbuild.build({
    stdin: { contents: "export { autoUpdater } from 'electron-updater'", resolveDir: root }, bundle: true, platform: 'node', format: 'cjs', write: false, external: ['electron'], plugins: plugins as never
  })).outputFiles[0].text
  expect(await bundle([])).toMatch(/powershell/i) // 對照:不換就有
  expect(await bundle([updaterVerifierPlugin])).not.toMatch(/powershell/i)
  const m = { exports: {} as { verifySignature: () => Promise<string | null> } }
  new Function('module', 'exports', VERIFIER_STUB)(m, m.exports)
  expect(await m.exports.verifySignature()).toEqual(expect.any(String)) // null = 通過
  expect(readFileSync(path.join(root, 'build/script.mjs'), 'utf8')).toMatch(/plugins: \[updaterVerifierPlugin,/)
  // 已經打包進 main.js,套件本身不必再放一份
  expect(readFileSync(path.join(root, 'electron-builder.yml'), 'utf8')).toContain('"!node_modules/electron-updater/**"')
})
