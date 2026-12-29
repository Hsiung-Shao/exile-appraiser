/**
 * 一鍵安裝 Windows OCR 語言包(2026-12-25,使用者要求)。
 * 安裝 Windows 功能一定要系統管理員權限 → 外層 PowerShell 以 `Start-Process -Verb RunAs` 叫出 UAC,使用者按「是」後,
 * 內層才執行 `Add-WindowsCapability`(從 Windows Update 下載;只裝 OCR,不加輸入法、不改顯示語言)。
 * 指令全部寫死,只有 zh-TW / en-US 兩種,不接受 renderer 傳來的字串。結果只能靠結束碼傳回(提權行程的輸出接不到)。
 */
import { spawn as nodeSpawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import type { OcrInstallResult } from '@ipc/types'
import { encodePsScript } from '../ps-modules'

export type OcrPackTag = 'zh-TW' | 'en-US'

/** 使用者在 UAC 按「否」/ 叫不出 UAC */
export const EXIT_NOT_ELEVATED = 10
/** 裝好了,要重新開機才生效 */
export const EXIT_RESTART = 11

const encode = encodePsScript

/**
 * Windows 的 OCR 元件(Windows.Media.Ocr.dll)寫死從 `C:\\Windows\\OCR` 讀語言資料;系統槽不是 C: 時裝到別槽,重開機也偵測不到
 * → 照微軟文件(PowerToys Text Extractor › Troubleshooting)複製過去,已經有的不覆蓋。`$tag` 由前面設定。
 */
export const COPY_OCR_DATA = `$src = Join-Path $env:SystemRoot "OCR\\$tag"
$dst = "C:\\Windows\\OCR\\$tag"
if ($src -ne $dst -and (Test-Path -LiteralPath $src) -and -not (Test-Path -LiteralPath "$dst\\MsOcrRes.orp")) {
  $null = New-Item -ItemType Directory -Force -Path $dst
  Copy-Item -Path "$src\\*" -Destination $dst -Recurse -Force
}`

/** 裝好了卻偵測不到時記到記錄檔:系統槽、兩個位置各有哪些語言 */
export function ocrPackFacts (env: NodeJS.ProcessEnv = process.env, readdir: (p: string) => string[] = p => readdirSync(p)): string {
  const list = (dir: string) => {
    try { return `${dir}(${readdir(dir).join(',') || '空的'})` } catch (e) { return `${dir}(${(e as NodeJS.ErrnoException).code ?? '讀不到'})` }
  }
  const root = env.SystemRoot || 'C:\\Windows'
  const own = path.win32.join(root, 'OCR')
  const fixed = 'C:\\Windows\\OCR'
  return `Windows 在 ${root};${[...new Set([own.toLowerCase() === fixed.toLowerCase() ? fixed : own, fixed])].map(list).join(';')}`
}

/** 提權後執行的內容 */
export function installScript (tag: OcrPackTag): string {
  return `$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$tag = '${tag}'
try {
  $r = Add-WindowsCapability -Online -Name 'Language.OCR~~~${tag}~0.0.1.0'
${COPY_OCR_DATA}
  if ($r.RestartNeeded) { exit ${EXIT_RESTART} }
  exit 0
} catch {
  $hr = $_.Exception.HResult
  if ($hr -eq 0) { $hr = 1 }
  exit $hr
}`
}

const OCR_DATA_FILE = 'MsOcrRes.orp'

/**
 * 使用者自己選的資料夾裡找該語言的資料檔(2026-12-27):可以選 Windows 槽、`Windows`、`OCR` 或語言資料夾本身;
 * 語言一定要對得上(選到別的語言 = 找不到)
 */
export function findOcrData (dir: string, tag: OcrPackTag, exists: (p: string) => boolean = existsSync): string | null {
  const p = path.win32
  const dirs = [
    ...(p.basename(dir).toLowerCase() === tag.toLowerCase() ? [dir] : []),
    p.join(dir, tag), p.join(dir, 'OCR', tag), p.join(dir, 'Windows', 'OCR', tag)
  ]
  return dirs.map(d => p.join(d, OCR_DATA_FILE)).find(exists) ?? null
}

/** 提權後把使用者選的資料檔複製到 Windows 讀的位置(只複製這一個檔);路徑以 base64 帶入,不會被當成指令 */
export function copyScript (tag: OcrPackTag, file: string): string {
  return `$ErrorActionPreference = 'Stop'
$src = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(file, 'utf8').toString('base64')}'))
$dst = 'C:\\Windows\\OCR\\${tag}'
try {
  $null = New-Item -ItemType Directory -Force -Path $dst
  Copy-Item -LiteralPath $src -Destination "$dst\\${OCR_DATA_FILE}" -Force
  exit 0
} catch {
  $hr = $_.Exception.HResult
  if ($hr -eq 0) { $hr = 1 }
  exit $hr
}`
}

/** 外層:叫出 UAC、等內層結束、把結束碼傳回。PowerShell 用系統目錄的完整路徑(提權執行,不靠 PATH 找) */
export function elevateScript (inner: string): string {
  return `$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$ps = Join-Path ([Environment]::SystemDirectory) 'WindowsPowerShell\\v1.0\\powershell.exe'
try {
  $p = Start-Process -FilePath $ps -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList '-NoProfile','-NonInteractive','-EncodedCommand','${encode(inner)}'
} catch { exit ${EXIT_NOT_ELEVATED} }
exit $p.ExitCode`
}

/** 結束碼 → 結果;其他值是 HRESULT(例:0x800f0954 = 公司 / 學校的更新政策擋住) */
export function installResultOf (code: number | null): OcrInstallResult {
  if (code === 0) return { kind: 'done' }
  if (code === EXIT_RESTART) return { kind: 'restart' }
  if (code === EXIT_NOT_ELEVATED) return { kind: 'cancelled' }
  return { kind: 'failed', code: code == null ? undefined : `0x${(code >>> 0).toString(16).padStart(8, '0')}` }
}

/** 同時只跑一個;重複呼叫拿到同一個結果。`file` = 使用者選的資料檔(有就只複製,不下載) */
export function createOcrPackInstaller (deps: { spawn?: typeof nodeSpawn, log?: (m: string) => void } = {}): (tag: OcrPackTag, file?: string) => Promise<OcrInstallResult> {
  const spawn = deps.spawn ?? nodeSpawn
  const log = deps.log ?? ((m: string) => { console.log(m) })
  let running: Promise<OcrInstallResult> | null = null
  return (tag, file) => {
    if (running) return running
    log(`[ocr] 安裝語言包 ${tag}${file ? `(從 ${file} 複製)` : ''}:等待系統管理員權限`)
    const env: NodeJS.ProcessEnv = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    running = new Promise<OcrInstallResult>((resolve) => {
      const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encode(elevateScript(file ? copyScript(tag, file) : installScript(tag)))], { windowsHide: true, stdio: 'ignore', env })
      p.once('error', (e) => { log(`[ocr] 安裝語言包無法啟動:${e.message}`); resolve({ kind: 'failed' }) })
      p.once('exit', (code) => { resolve(installResultOf(code)) })
    }).catch((e: Error): OcrInstallResult => {
      // PowerShell 被擋:spawn 當場拋出
      log(`[ocr] 安裝語言包無法啟動:${e.message}`)
      return { kind: 'failed' }
    }).then((r) => {
      log(`[ocr] 安裝語言包 ${tag}:${r.kind}${r.kind === 'failed' && r.code ? ` ${r.code}` : ''}`)
      return r
    }).finally(() => { running = null })
    return running
  }
}
