/**
 * Windows PowerShell 5.1 腳本開頭要加的一行:模組路徑只用 Windows 內建的那個資料夾。
 *
 * 2026-12-28 使用者回報:`PSModulePath` 被別的程式改掉(前面排了 PowerShell 7 的同名模組、或少了內建路徑)時,
 * 5.1 載入不了 `Microsoft.PowerShell.Utility`(`New-Object` / `Add-Type` 都在裡面,錯誤 `CouldNotAutoloadMatchingModule`)
 * → OCR、手把、Ctrl 偵測、字體清單全部不能用。寫在腳本裡而不是環境變數:5.1 啟動時會自己把使用者的模組資料夾排到前面。
 * 這一行不能用到任何要載入模組的指令。`win-ocr.ps1` 與 `main/build/ocr-pack.ps1` 各有同一行。
 */
export const PS_MODULE_PATH_LINE = "$env:PSModulePath = [Environment]::SystemDirectory + '\\WindowsPowerShell\\v1.0\\Modules'"

/** 腳本 → `-EncodedCommand` 的參數(UTF-16LE base64),開頭帶上模組路徑 */
export function encodePsScript (script: string): string {
  return Buffer.from(`${PS_MODULE_PATH_LINE}\n${script}`, 'utf16le').toString('base64')
}
