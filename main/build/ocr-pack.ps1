# Used by installer.nsh. Keep this file ASCII (PowerShell 5.1 reads BOM-less files as ANSI).
#   (no args)        exit 0 = nothing to do, 20 = zh-TW OCR pack missing, 21 = en-US OCR pack missing
#   -Install <tag>   one UAC prompt, then Windows Update download; exit 0 = installed, anything else = not installed (yet)
param([ValidateSet('', 'zh-TW', 'en-US')][string]$Install = '')
$ErrorActionPreference = 'Stop'
# Same line as main/src/ps-modules.ts: a changed PSModulePath must not break the built-in modules
$env:PSModulePath = [Environment]::SystemDirectory + '\WindowsPowerShell\v1.0\Modules'
$ProgressPreference = 'SilentlyContinue'

if ($Install) {
  try {
    # The elevated part is passed inline: it must not run a script file from the user-writable temp folder
    # Windows.Media.Ocr.dll only reads C:\Windows\OCR; when Windows lives on another drive the data must be copied there
    # (same block as COPY_OCR_DATA in main/src/ocr/install-pack.ts)
    $copy = @'
$src = Join-Path $env:SystemRoot "OCR\$tag"
$dst = "C:\Windows\OCR\$tag"
if ($src -ne $dst -and (Test-Path -LiteralPath $src) -and -not (Test-Path -LiteralPath "$dst\MsOcrRes.orp")) {
  $null = New-Item -ItemType Directory -Force -Path $dst
  Copy-Item -Path "$src\*" -Destination $dst -Recurse -Force
}
'@
    $cmd = "`$ErrorActionPreference = 'Stop'; `$env:PSModulePath = [Environment]::SystemDirectory + '\WindowsPowerShell\v1.0\Modules'; `$tag = '$Install'; try { `$null = Add-WindowsCapability -Online -Name 'Language.OCR~~~$Install~0.0.1.0'`n$copy`nexit 0 } catch { exit 1 }"
    $enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($cmd))
    $ps = Join-Path ([Environment]::SystemDirectory) 'WindowsPowerShell\v1.0\powershell.exe'
    $p = Start-Process -FilePath $ps -Verb RunAs -WindowStyle Hidden -PassThru -ArgumentList '-NoProfile', '-NonInteractive', '-EncodedCommand', $enc
    $null = $p.Handle
    # Do not hold the installer forever; Windows keeps installing in the background
    if (-not $p.WaitForExit(600000)) { exit 2 }
    exit $p.ExitCode
  } catch { exit 1 }
}

try {
  # Same rule as main/src/ocr/ocr-lang.ts: ocrLang first, then the client language; no settings yet = Traditional Chinese
  $en = $false
  $file = Join-Path $env:APPDATA 'exile-appraiser\config.json'
  if (Test-Path -LiteralPath $file) {
    try {
      $c = [IO.File]::ReadAllText($file) | ConvertFrom-Json
      $en = if ($c.ocrLang -eq 'en' -or $c.ocrLang -eq 'cmn-Hant') { $c.ocrLang -eq 'en' } else { $c.language -eq 'en' }
    } catch {}
  }
  $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
  $tags = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object { $_.LanguageTag })
  if ($en) {
    if (-not ($tags -match '^en(-|$)')) { exit 21 }
  } elseif (-not ($tags -match '^zh-(Hant|TW|HK|MO)')) { exit 20 }
} catch {}
exit 0
