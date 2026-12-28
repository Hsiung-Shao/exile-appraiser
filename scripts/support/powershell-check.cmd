@echo off
rem ExileAppraiser: read-only check of why Windows PowerShell cannot load its built-in modules. Changes nothing, sends nothing.
set "PPZ_SELF=%~f0"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$t=[IO.File]::ReadAllText($env:PPZ_SELF,[Text.Encoding]::UTF8); $m='#'+'PPZ-BEGIN'; & ([ScriptBlock]::Create($t.Substring($t.IndexOf($m))))"
echo.
pause
exit /b
#PPZ-BEGIN
# 只用引擎內建的指令(模組壞了也跑得動);不讀任何個人檔案,使用者名稱會遮掉
$ErrorActionPreference = 'Continue'
$out = [Collections.Generic.List[string]]::new()
function Say([string]$s) {
  if ($env:USERPROFILE) { $s = $s.Replace($env:USERPROFILE, '%USERPROFILE%') }
  $out.Add($s); [Console]::Out.WriteLine($s)
}
function Head([string]$s) { Say ''; Say "== $s" }
function Step([string]$name, [scriptblock]$body) {
  $global:Error.Clear()
  try {
    $r = & $body 2>&1 3>&1 4>&1
    $bad = $false
    foreach ($x in $r) {
      if ($x -is [Management.Automation.ErrorRecord]) { $bad = $true; Fail $name $x } elseif ($null -ne $x) { Say "   $x" }
    }
    if (-not $bad) { Say "OK   $name" }
  } catch { Fail $name $_ }
}
function Fail([string]$name, $rec) {
  Say "FAIL $name"
  Say "   id: $($rec.FullyQualifiedErrorId)"
  $e = $rec.Exception
  while ($null -ne $e) {
    Say ('   {0} (0x{1:x8}): {2}' -f $e.GetType().FullName, $e.HResult, $e.Message)
    if ($e.LoaderExceptions) { foreach ($l in $e.LoaderExceptions) { Say "     loader: $($l.Message)" } }
    if ($e.FileName) { Say "     file: $($e.FileName)" }
    if ($e.FusionLog) { Say "     fusion: $($e.FusionLog)" }
    if ($e.ErrorRecord -and $e.ErrorRecord -ne $rec) { Say "     inner id: $($e.ErrorRecord.FullyQualifiedErrorId)" }
    $e = $e.InnerException
  }
}
function FileInfo([string]$p) {
  if (-not [IO.File]::Exists($p)) { Say "   MISSING $p"; return }
  try {
    $sha = [Security.Cryptography.SHA256]::Create()
    $h = [BitConverter]::ToString($sha.ComputeHash([IO.File]::ReadAllBytes($p))).Replace('-', '').Substring(0, 16)
    $v = [Diagnostics.FileVersionInfo]::GetVersionInfo($p).FileVersion
    Say ('   {0}  {1} bytes  sha256 {2}  {3}  attr {4}' -f $p, ([IO.FileInfo]::new($p)).Length, $h, $v, [IO.File]::GetAttributes($p))
  } catch { Say "   CANNOT READ $p : $($_.Exception.InnerException.Message)" }
}
function Reg([string]$path, [string]$name) {
  $v = [Microsoft.Win32.Registry]::GetValue($path, $name, $null)
  if ($null -ne $v) { Say "   $path\$name = $v" }
}

Say "ExileAppraiser PowerShell check 2  $([DateTime]::Now.ToString('yyyy-MM-dd HH:mm'))"
Head 'environment'
Say "   PS $($PSVersionTable.PSVersion)  CLR $($PSVersionTable.CLRVersion)  edition $($PSVersionTable.PSEdition)  64bit $([Environment]::Is64BitProcess)/$([Environment]::Is64BitOperatingSystem)"
Say "   language mode $($ExecutionContext.SessionState.LanguageMode)  system dir $([Environment]::SystemDirectory)  PSHOME $PSHOME"
$cv = 'HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
foreach ($n in 'ProductName', 'EditionID', 'DisplayVersion', 'CurrentBuild', 'UBR', 'BuildLabEx') { Reg $cv $n }
Reg 'HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full' 'Release'
foreach ($t in 'Process', 'User', 'Machine') { Say "   PSModulePath [$t] = $([Environment]::GetEnvironmentVariable('PSModulePath', $t))" }
$vars = [Environment]::GetEnvironmentVariables()
foreach ($k in $vars.Keys) { if ($k -match '^(__PS|COR_|CORECLR_|COMPLUS_|DOTNET_|DEVPATH|PSExecutionPolicy)') { Say "   env $k = $($vars[$k])" } }

Head 'policy'
foreach ($h in 'HKEY_LOCAL_MACHINE', 'HKEY_CURRENT_USER') {
  Reg "$h\SOFTWARE\Policies\Microsoft\Windows\PowerShell" 'EnableScripts'
  Reg "$h\SOFTWARE\Policies\Microsoft\Windows\PowerShell" 'ExecutionPolicy'
  Reg "$h\SOFTWARE\Microsoft\PowerShell\1\ShellIds\Microsoft.PowerShell" 'ExecutionPolicy'
}
Reg 'HKEY_LOCAL_MACHINE\SOFTWARE\Policies\Microsoft\Windows\Safer\CodeIdentifiers' 'DefaultLevel'
Reg 'HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Control\CI\Policy' 'VerifiedAndReputablePolicyState'

Head 'files'
$mods = [Environment]::SystemDirectory + '\WindowsPowerShell\v1.0\Modules'
foreach ($m in 'Microsoft.PowerShell.Utility', 'Microsoft.PowerShell.Management') {
  $d = "$mods\$m"
  if ([IO.Directory]::Exists($d)) { foreach ($f in [IO.Directory]::GetFiles($d)) { FileInfo $f } } else { Say "   MISSING folder $d" }
}
$gac = "$env:SystemRoot\Microsoft.NET\assembly\GAC_MSIL"
foreach ($a in 'Microsoft.PowerShell.Commands.Utility', 'Microsoft.PowerShell.Commands.Management', 'System.Management.Automation') {
  if ([IO.Directory]::Exists("$gac\$a")) { foreach ($f in [IO.Directory]::GetFiles("$gac\$a", '*.dll', 'AllDirectories')) { FileInfo $f } } else { Say "   MISSING folder $gac\$a" }
}
FileInfo "$PSHOME\powershell.exe.config"
FileInfo "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30399\Config\machine.config".Replace('30399', '30319')

Head 'loading'
Step 'New-Object as is' { $null = New-Object System.Object -ErrorAction Stop }
$env:PSModulePath = $mods
Step 'New-Object with the built-in path only' { $null = New-Object System.Object -ErrorAction Stop }
Step 'load Commands.Utility assembly' { [Reflection.Assembly]::Load('Microsoft.PowerShell.Commands.Utility, Version=3.0.0.0, Culture=neutral, PublicKeyToken=31bf3856ad364e35').Location }
Step 'list types in that assembly' { $null = [Reflection.Assembly]::Load('Microsoft.PowerShell.Commands.Utility, Version=3.0.0.0, Culture=neutral, PublicKeyToken=31bf3856ad364e35').GetTypes() }
Step 'import .psm1 only' { Import-Module "$mods\Microsoft.PowerShell.Utility\Microsoft.PowerShell.Utility.psm1" -Force -ErrorAction Stop }
Step 'import module by full path' { Import-Module "$mods\Microsoft.PowerShell.Utility\Microsoft.PowerShell.Utility.psd1" -Force -ErrorAction Stop }
Step 'import Management by full path' { Import-Module "$mods\Microsoft.PowerShell.Management\Microsoft.PowerShell.Management.psd1" -Force -ErrorAction Stop }

Head 'what the next version needs'
Step 'WinRT bridge' { $null = [Reflection.Assembly]::Load('System.Runtime.WindowsRuntime, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089') }
Step 'Windows OCR languages' {
  $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
  'installed: ' + (@([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object { $_.LanguageTag }) -join ', ')
}
Step 'C# compile' {
  $o = [CodeDom.Compiler.CompilerParameters]::new(); $o.GenerateInMemory = $true
  $r = [Microsoft.CSharp.CSharpCodeProvider]::new().CompileAssemblyFromSource($o, [string[]]@('public class PpzT { }'))
  if ($r.Errors.HasErrors) { throw $r.Errors[0].ToString() }
}

Head 'security software'
Step 'list' {
  $null = [Reflection.Assembly]::Load('System.Management, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a')
  foreach ($p in [Management.ManagementObjectSearcher]::new('root\SecurityCenter2', 'SELECT displayName FROM AntiVirusProduct').Get()) { "$($p['displayName'])" }
}
Head 'timeline: files'
function When([string]$p) {
  $i = if ([IO.Directory]::Exists($p)) { [IO.DirectoryInfo]::new($p) } elseif ([IO.File]::Exists($p)) { [IO.FileInfo]::new($p) } else { Say "   MISSING $p"; return }
  Say ('   created {0:yyyy-MM-dd HH:mm:ss}  written {1:yyyy-MM-dd HH:mm:ss}  {2}' -f $i.CreationTime, $i.LastWriteTime, $p)
}
foreach ($a in 'Microsoft.PowerShell.Commands.Utility', 'Microsoft.PowerShell.Commands.Management', 'System.Management.Automation') {
  if ([IO.Directory]::Exists("$gac\$a")) { foreach ($f in [IO.Directory]::GetFiles("$gac\$a", '*.dll', 'AllDirectories')) { When $f } }
}
foreach ($d in "$env:SystemRoot\OCR", 'C:\Windows\OCR') {
  if ([IO.Directory]::Exists($d)) { foreach ($x in [IO.Directory]::GetDirectories($d)) { When $x } }
}
# 損壞的樣子:開頭是不是程式檔、有多少是 0(寫到一半斷掉常見)
Step 'content of Commands.Utility.dll' {
  foreach ($f in [IO.Directory]::GetFiles("$gac\Microsoft.PowerShell.Commands.Utility", '*.dll', 'AllDirectories')) {
    $b = [IO.File]::ReadAllBytes($f); $zero = 0; $blocks = [Math]::Floor($b.Length / 4096)
    for ($i = 0; $i -lt $blocks; $i++) { if (-not [Array]::Exists([byte[]]$b[($i * 4096)..($i * 4096 + 63)], [Predicate[byte]] { param($v) $v -ne 0 })) { $zero++ } }
    "first bytes $([BitConverter]::ToString($b, 0, 16))  empty blocks $zero / $blocks"
  }
}

Head 'timeline: Windows component installs and updates since 12-10'
function Events([string]$log, [string]$filter, [int]$max) {
  $q = [Diagnostics.Eventing.Reader.EventLogQuery]::new($log, 'LogName', $filter); $q.ReverseDirection = $true
  $r = [Diagnostics.Eventing.Reader.EventLogReader]::new($q); $n = 0
  while ($n -lt $max -and ($null -ne ($e = $r.ReadEvent()))) {
    $m = $e.FormatDescription(); if (-not $m) { $m = (@($e.Properties | ForEach-Object { $_.Value }) -join ' | ') }
    $m = [regex]::Replace($m, '\s+', ' '); if ($m.Length -gt 220) { $m = $m.Substring(0, 220) }
    if ($m -match 'KB2267602|KB777778|\b9[A-Z0-9]{11}-') { continue } # 防毒病毒碼、商店 App
    $n++
    '{0:yyyy-MM-dd HH:mm:ss}  {1}  {2}' -f $e.TimeCreated, $e.Id, $m
  }
  if ($n -eq 0) { 'none' }
}
$since = "TimeCreated[@SystemTime>='2026-12-10T00:00:00.000Z']"
Step 'Setup log' { Events 'Setup' "*[System[$since]]" 60 }
Step 'Windows Update' { Events 'System' "*[System[Provider[@Name='Microsoft-Windows-WindowsUpdateClient'] and (EventID=19 or EventID=20) and $since]]" 40 }
Step 'crash or power loss' { Events 'System' "*[System[(EventID=41 or EventID=6008 or EventID=1001) and $since]]" 20 }
Step 'disk errors' { Events 'System' "*[System[(Provider[@Name='disk'] or Provider[@Name='Ntfs'] or Provider[@Name='Microsoft-Windows-Ntfs']) and (Level=1 or Level=2 or Level=3) and $since]]" 20 }

Head 'timeline: ExileAppraiser (only OCR start / fail / install lines are read out)'
Step 'app logs' {
  $dir = "$env:APPDATA\exile-appraiser\logs"
  $files = [IO.Directory]::GetFiles($dir, 'exile-appraiser-*.log*'); [Array]::Sort($files)
  foreach ($f in $files) {
    $fs = [IO.FileStream]::new($f, 'Open', 'Read', 'ReadWrite'); $sr = [IO.StreamReader]::new($fs, [Text.Encoding]::UTF8)
    $first = @{}; $count = @{}; $last = @{}; $extra = [Collections.Generic.List[string]]::new()
    while ($null -ne ($l = $sr.ReadLine())) {
      $k = if ($l.Contains('CouldNotAutoloadMatchingModule')) { 'module FAIL' } elseif ($l.Contains('[ocr] 行程就緒')) { 'OCR ready' } elseif ($l.Contains('[ocr] 行程結束(exit 1)')) { 'OCR exit 1' } else { $null }
      if ($k) { if (-not $first[$k]) { $first[$k] = $l.Substring(0, 19) }; $last[$k] = $l.Substring(0, 19); $count[$k]++ }
      elseif ($l.Contains('lastRunVersion=') -or $l.Contains('安裝語言包') -or $l.Contains('lang-missing')) { if ($extra.Count -lt 25) { $extra.Add($l.Substring(0, [Math]::Min(180, $l.Length))) } }
    }
    $sr.Dispose()
    "-- $([IO.Path]::GetFileName($f))"
    foreach ($k in $first.Keys) { "   $k x$($count[$k])  first $($first[$k])  last $($last[$k])" }
    foreach ($x in $extra) { "   $x" }
  }
}
Say ''
Say '== end'
$name = 'ExileAppraiser-PowerShell-check.txt'
$file = $null
foreach ($dir in [IO.Path]::GetDirectoryName($env:PPZ_SELF), [IO.Path]::GetTempPath()) {
  try { $file = [IO.Path]::Combine($dir, $name); [IO.File]::WriteAllLines($file, $out, [Text.UTF8Encoding]::new($true)); break } catch { $file = $null }
}
[Console]::Out.WriteLine('')
if ($file) { [Console]::Out.WriteLine("Saved. Please send this file: $file") } else { [Console]::Out.WriteLine('Could not save. Please copy the text above.') }
