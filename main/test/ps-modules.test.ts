// 2026-12-28 使用者回報:PSModulePath 被改掉 → PowerShell 5.1 載不到內建模組,OCR / 手把 / 字體全部不能用,而且掃描每幾秒重開一次
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { PS_MODULE_PATH_LINE, encodePsScript } from '../src/ps-modules'
import { CTRL_WATCH_SCRIPT } from '../src/ctrl-watch'
import { GAMEPAD_SCRIPT } from '../src/gamepad'
import { LIST_FONTS_SCRIPT, parseFontList } from '../src/system-fonts'
import { ocrStartReason } from '../src/ocr/WinOcr'
import { findTitlesWith, nativeFindTitles, type User32 } from '../src/windowing/window-titles'

const win = process.platform === 'win32'
const read = (f: string) => readFileSync(path.join(__dirname, '..', f), 'utf8')

describe('PowerShell 模組路徑', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ppz-psmod-'))
  afterAll(() => { rmSync(dir, { recursive: true, force: true }) })
  // 只有 PowerShell 7 才能用的同名模組排在最前面
  const mod = path.join(dir, 'Microsoft.PowerShell.Utility')
  mkdirSync(mod)
  writeFileSync(path.join(mod, 'Microsoft.PowerShell.Utility.psd1'), "@{ModuleVersion='7.0.0.0';GUID='1DA87E53-152B-403E-98DC-74D7B4D63D59';PowerShellVersion='7.0';CompatiblePSEditions=@('Core');CmdletsToExport=@('New-Object','Add-Type')}")
  const run = (encoded: string): string => {
    const env: NodeJS.ProcessEnv = {}
    for (const [k, v] of Object.entries(process.env)) if (k.toLowerCase() !== 'psmodulepath') env[k] = v
    env.PSModulePath = dir
    try {
      return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
    } catch (e) { return String((e as { stderr: string }).stderr) }
  }
  const SCRIPT = "$ErrorActionPreference = 'Stop'; $null = New-Object System.Text.UTF8Encoding($false); 'ok'"

  it.runIf(win)('路徑壞掉時:不處理會失敗(且認得出原因),帶上那一行就正常', () => {
    expect(ocrStartReason(run(Buffer.from(SCRIPT, 'utf16le').toString('base64')))).toBe('ps-module')
    expect(run(encodePsScript(SCRIPT))).toBe('ok')
  }, 60_000)

  it('獨立的腳本檔也有同一行;啟動 PowerShell 的地方都帶', () => {
    expect(read('src/ocr/win-ocr.ps1')).toContain(PS_MODULE_PATH_LINE)
    // 主體 + 提權後的內層
    expect(read('build/ocr-pack.ps1').split("SystemDirectory + '\\WindowsPowerShell\\v1.0\\Modules'")).toHaveLength(3)
    for (const f of ['src/ctrl-watch.ts', 'src/system-fonts.ts', 'src/ocr/install-pack.ts']) expect(read(f), f).toContain('encodePsScript')
    for (const f of ['src/main.ts', 'src/windowing/GameDetector.ts']) expect(read(f), f).toContain('PS_MODULE_PATH_LINE + ')
  })

  it('原因判斷只看錯誤代碼;認不得 → undefined', () => {
    expect(ocrStartReason('FullyQualifiedErrorId : CannotCreateTypeConstrainedLanguage,Microsoft')).toBe('ps-restricted')
    expect(ocrStartReason('Unable to find type [Windows.Media.Ocr.OcrEngine, …] FullyQualifiedErrorId : TypeNotFound')).toBe('no-ocr-component')
    expect(ocrStartReason('別的錯誤')).toBeUndefined()
  })
})

describe('直接查視窗標題', () => {
  const api = (wins: Array<{ t: string, visible?: boolean }>): User32 => ({
    findNext: (after, title) => {
      const from = after == null ? 0 : (after as number)
      const i = wins.findIndex((w, n) => n >= from && w.t.toLowerCase() === title.toLowerCase())
      return i < 0 ? null : i + 1
    },
    title: (h) => wins[(h as number) - 1].t,
    visible: (h) => wins[(h as number) - 1].visible !== false
  })
  it('大小寫要完全相同、隱藏的不算,同名的往下找;空標題不找', () => {
    expect(findTitlesWith(api([{ t: 'path of exile' }, { t: 'Path of Exile', visible: false }, { t: 'Path of Exile' }]), ['Path of Exile', 'Path of Exile 2', ''])).toEqual(['Path of Exile'])
    expect(findTitlesWith(api([{ t: 'path of exile' }]), ['Path of Exile'])).toEqual([])
  })
  it.runIf(win)('真的 user32 載入得了、查不存在的標題回空', () => {
    const find = nativeFindTitles()
    expect(find).not.toBeNull()
    expect(find!(['ppz 不存在的視窗 7f3a'])).toEqual([])
  })
})

// v0.9.8 仍有使用者載不到(模組路徑正確、模組本身壞了):把自動載入整個關掉 = 任何模組裡的指令都不存在
describe.runIf(win)('腳本完全不需要 PowerShell 模組', () => {
  const run = (script: string, input = '', env: NodeJS.ProcessEnv = {}) => spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand',
    encodePsScript("$PSModuleAutoLoadingPreference = 'None'\n" + script)], { input, encoding: 'utf8', timeout: 30_000, env: { ...process.env, ...env } })

  it('對照:這樣關掉之後 New-Object 真的不能用', () => {
    expect(run("$ErrorActionPreference = 'Stop'; $null = New-Object System.Object; 'ok'").stdout).not.toContain('ok')
  }, 30_000)
  it('Ctrl / 手把輪詢器編譯得起來、回報 ready,stdin 關閉就結束', () => {
    for (const s of [CTRL_WATCH_SCRIPT, GAMEPAD_SCRIPT]) {
      const r = run(s)
      expect(r.stdout, r.stderr).toMatch(/^ready/)
      expect(r.status).toBe(0)
    }
  }, 60_000)
  it('字體清單列得出來', () => { expect(parseFontList(run(LIST_FONTS_SCRIPT).stdout).length).toBeGreaterThan(5) }, 30_000)
  it('OCR:就緒,而且真的讀得出字', () => {
    const img = path.join(__dirname, '../../poe2/test/runeshape/fixtures/ocr/runeshape-currency-en-05.png')
    const r = run(read('src/ocr/win-ocr.ps1'), JSON.stringify({ id: '1', path: img }) + '\n', { EXILE_OCR_LANG: 'en-US' })
    const out = r.stdout.trim().split(/\r?\n/).map(l => JSON.parse(l))
    if (out[0].error === 'lang-missing') return // 這台沒裝英文語言包:走到這裡已經證明不需要模組
    expect(out[0].ready, r.stderr).toBe(true)
    expect(out[1].lines.map((l: { text: string }) => l.text).join('|')).toContain('Divine Orb')
  }, 40_000)
  it('查行程的指令(遊戲視窗確認、遊戲路徑)也不用模組', () => {
    const cmds = [...read('src/windowing/GameDetector.ts').matchAll(/UTF8; ([^']+)'/g), ...read('src/main.ts').matchAll(/runPs\("([^"]+)"/g)].map(m => m[1])
    expect(cmds).toHaveLength(3)
    for (const c of cmds) {
      const r = run(c, '', { PPZ_GAME_TITLE: 'ppz none' })
      expect(r.stderr, c).not.toContain('FullyQualifiedErrorId')
      expect(c).not.toMatch(/Get-Process|Select-Object/)
    }
  }, 60_000)
})
