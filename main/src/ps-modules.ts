/**
 * Windows PowerShell 5.1 腳本開頭要加的一行:模組路徑只用 Windows 內建的那個資料夾。
 *
 * 2026-12-28 使用者回報:`PSModulePath` 被別的程式改掉(前面排了 PowerShell 7 的同名模組、或少了內建路徑)時,
 * 5.1 載入不了 `Microsoft.PowerShell.Utility`(`New-Object` / `Add-Type` 都在裡面,錯誤 `CouldNotAutoloadMatchingModule`)
 * → OCR、手把、Ctrl 偵測、字體清單全部不能用。寫在腳本裡而不是環境變數:5.1 啟動時會自己把使用者的模組資料夾排到前面。
 * 同日 v0.9.8 仍有使用者(同一則錯誤)路徑正確也載不到,模組本身壞了 / 被擋 → **常駐與偵測用的腳本不准用任何模組裡的指令**
 * (`New-Object` → `[T]::new()`、`Add-Type` → 下面的 `psCompile` / `Assembly.Load`、`Select-Object` → 索引、`Get-Process` → `Process.GetProcesses()`;
 * `ForEach-Object` / `Where-Object` 在引擎裡,可以用)。只有裝語言包(DISM)非用模組不可。
 * 這一行不能用到任何要載入模組的指令。`win-ocr.ps1` 與 `main/build/ocr-pack.ps1` 各有同一行。
 */
export const PS_MODULE_PATH_LINE = "$env:PSModulePath = [Environment]::SystemDirectory + '\\WindowsPowerShell\\v1.0\\Modules'"

/** 腳本 → `-EncodedCommand` 的參數(UTF-16LE base64),開頭帶上模組路徑 */
export function encodePsScript (script: string): string {
  return Buffer.from(`${PS_MODULE_PATH_LINE}\n${script}`, 'utf16le').toString('base64')
}

/** `$src` 的 C# → `$type`(= `Add-Type`,但不需要模組) */
export function psCompile (typeName: string): string {
  return [
    '$opt = [System.CodeDom.Compiler.CompilerParameters]::new()',
    '$opt.GenerateInMemory = $true',
    "$null = $opt.ReferencedAssemblies.Add('System.dll')",
    "$null = $opt.ReferencedAssemblies.Add('System.Core.dll')",
    '$built = [Microsoft.CSharp.CSharpCodeProvider]::new().CompileAssemblyFromSource($opt, [string[]]@($src))',
    "if ($built.Errors.HasErrors) { throw ('C# compile: ' + $built.Errors[0].ToString()) }",
    `$type = $built.CompiledAssembly.GetType('${typeName}')`
  ].join('\n')
}
