; electron-builder 會把這個檔 include 進安裝程式(electron-builder.yml `nsis.include`)。
;
; 防呆(2026-12-23,使用者回報「捷徑指向的項目 ExileAppraiser.exe 已變更或移至別處」):
; electron-builder 的安裝流程是「關程式 → 移走舊版 → 解壓 → 複製新版」,後三步之間 exe 不在。
; 1. 中途被關機 / 登出打斷:移走舊版之前先在 HKCU RunOnce 登記「下次登入時把這個安裝檔再跑一次」,新版檔案都在了才刪掉。
;    寫在安裝檔裡(不是程式裡)→ 從沒有這個保護的舊版升級上來的那一次也有效。
; 2. 磁碟空間不夠:解壓失敗不會被檢查,舊版卻已經移走 → 動手之前先檢查,不夠就不裝、舊版照常可用。
; 3. 靜默安裝(自動更新)期間畫面上沒有東西,使用者會再點一次捷徑 → 看到「捷徑指向的項目已變更」:全程顯示一個小視窗。
;    遊戲開著時不顯示;沒開遊戲時放右下角、焦點還給原本的視窗(2026-12-23 使用者:不要影響正在遊玩)。
; 4. Windows OCR 語言包(2026-12-25,使用者要求):自己執行安裝檔時,缺辨識要用的語言包就問一次,按「是」由 Windows 下載安裝。
;    語言包是 Windows 的元件、跟著系統版本,不能直接包進安裝檔。靜默安裝(自動更新)完全不檢查,由程式自己提示。
; 只涵蓋「只為目前使用者安裝」(預設);所有使用者安裝在提升權限的行程裡執行,不會走到 CHECK_APP_RUNNING。
; 測試:main/test/installer-nsh.test.ts;真安裝檔驗證見 docs/release-flow.md「安裝中斷的復原」。

; 定義 customCheckAppRunning 之後,範本不再自己 include / 宣告這兩個
!include "getProcessInfo.nsh"
!include "FileFunc.nsh"
Var pid
!ifndef BUILD_UNINSTALLER
  Var eaBanner
!endif

!define EA_RUNONCE_KEY "Software\Microsoft\Windows\CurrentVersion\RunOnce"
!define EA_RUNONCE_NAME "${PRODUCT_NAME}ResumeUpdate"
; 暫存區:安裝包 + 解壓後的新版;安裝位置:新版(舊版先移走,但可能移到同一顆磁碟的暫存區)
!define EA_NEED_MB_TEMP 1200
!define EA_NEED_MB_INSTALL 700

!macro customCheckAppRunning
  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro _CHECK_APP_RUNNING
  !ifndef BUILD_UNINSTALLER
    !insertmacro eaGuardUpgrade
  !endif
!macroend

!macro eaRequireSpace DIR MB
  ${GetRoot} "${DIR}" $R7
  ClearErrors
  ${DriveSpace} "$R7\" "/D=F /S=M" $R8
  ; 查不到(網路磁碟等)就不擋
  ${ifNot} ${Errors}
  ${andIf} $R8 < ${MB}
    ${if} ${Silent}
      ; 自動更新:程式已經為了更新關掉了,把舊版開回來
      ${if} ${isForceRun}
      ${andIf} ${FileExists} "$appExe"
        ; --relaunched:開回來之後不要馬上再試一次
        Exec '"$appExe" --relaunched'
      ${endIf}
    ${else}
      MessageBox MB_OK|MB_ICONEXCLAMATION "磁碟 $R7 的可用空間不足(剩 $R8 MB,需要 ${MB} MB),沒有安裝。$\r$\nNot enough free space on $R7 ($R8 MB left, ${MB} MB needed). Nothing was changed."
    ${endIf}
    SetErrorLevel 2
    Quit
  ${endIf}
  ClearErrors
!macroend

; 遊戲視窗(PoE1 / PoE2 國際服與台服);找不到 = 0
!macro eaFindGame OUT
  FindWindow ${OUT} "POEWindowClass"
  ${if} ${OUT} == 0
    FindWindow ${OUT} "" "Path of Exile"
  ${endIf}
  ${if} ${OUT} == 0
    FindWindow ${OUT} "" "Path of Exile 2"
  ${endIf}
!macroend

; 移到主螢幕工作區右下角
!macro eaMoveBannerToCorner
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  Push $6
  Banner::getWindow
  Pop $0
  System::Call '*(i, i, i, i) p .r1'
  System::Call 'user32::GetWindowRect(p r0, p r1)'
  System::Call '*$1(i .r2, i .r3, i .r4, i .r5)'
  IntOp $2 $4 - $2
  IntOp $3 $5 - $3
  ; SPI_GETWORKAREA
  System::Call 'user32::SystemParametersInfo(i 0x30, i 0, p r1, i 0)'
  System::Call '*$1(i, i, i .r4, i .r5)'
  System::Free $1
  IntOp $4 $4 - $2
  IntOp $4 $4 - 16
  IntOp $5 $5 - $3
  IntOp $5 $5 - 16
  ; SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE
  System::Call 'user32::SetWindowPos(p r0, p 0, i r4, i r5, i 0, i 0, i 0x15)'
  Pop $6
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
!macroend

!macro eaGuardUpgrade
  !insertmacro eaRequireSpace "$TEMP" ${EA_NEED_MB_TEMP}
  !insertmacro eaRequireSpace "$INSTDIR" ${EA_NEED_MB_INSTALL}
  ; 復原那一次不再登記:一直失敗時才不會每次登入都重裝
  ${GetParameters} $R7
  ClearErrors
  ${GetOptions} $R7 "--ea-resume" $R8
  ${if} ${Errors}
  ${andIf} ${FileExists} "$appExe"
    ; /D 必須在最後、不加引號;舊版移走時安裝位置的登錄值也一起刪了,不帶就會裝回預設位置
    StrCpy $R8 '"$EXEPATH" /S --updated --ea-resume /D=$INSTDIR'
    StrLen $R7 $R8
    ; RunOnce 的命令列上限 260 字元
    ${if} $R7 < 260
      WriteRegStr HKCU "${EA_RUNONCE_KEY}" "${EA_RUNONCE_NAME}" "$R8"
    ${endIf}
  ${endIf}
  !insertmacro eaFindGame $R7
  ${if} ${Silent}
  ${andIf} ${isUpdated}
  ${andIf} $R7 == 0
    System::Call 'user32::GetForegroundWindow() p .R8'
    ; 視窗大小固定,每行放不下約 17 個中文字以上(76 = 上面那行)
    ${if} $LANGUAGE == 1028
      Banner::show /set 76 "ExileAppraiser 正在更新" "完成後自動開啟,請勿關機"
    ${else}
      Banner::show /set 76 "Updating ExileAppraiser" "Reopens when done. Keep PC on."
    ${endIf}
    StrCpy $eaBanner "1"
    !insertmacro eaMoveBannerToCorner
    ; Banner 顯示時會拿走焦點 → 還回去
    System::Call 'user32::SetForegroundWindow(p R8)'
  ${endIf}
  ClearErrors
!macroend

!macro eaOcrPack
  File "/oname=$PLUGINSDIR\ocr-pack.ps1" "${BUILD_RESOURCES_DIR}\ocr-pack.ps1"
  StrCpy $R6 '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\ocr-pack.ps1"'
  nsExec::Exec '$R6'
  Pop $R7
  StrCpy $R8 ""
  ${if} $R7 == 20
    StrCpy $R8 "zh-TW"
  ${elseIf} $R7 == 21
    StrCpy $R8 "en-US"
  ${endIf}
  ${if} $R8 != ""
    ${if} $LANGUAGE == 1028
      StrCpy $R7 "Windows 缺少遊戲畫面辨識要用的語言包($R8)。$\r$\n要現在安裝嗎?Windows 會請你確認權限,下載約需幾分鐘。$\r$\n$\r$\n只影響 PoE2 褻瀆與符文的自動辨識,之後也能在 設定 › 自動辨識 安裝。"
    ${else}
      StrCpy $R7 "Windows is missing the language pack used to read the game screen ($R8).$\r$\nInstall it now? Windows asks for permission, then downloads it (a few minutes).$\r$\n$\r$\nOnly PoE2 auto recognition needs it. You can also install it later in Settings › Auto recognition."
    ${endIf}
    ${if} ${Cmd} `MessageBox MB_YESNO|MB_ICONQUESTION "$R7" IDYES`
      ${if} $LANGUAGE == 1028
        Banner::show /set 76 "正在安裝辨識語言包" "由 Windows 下載,請稍候"
      ${else}
        Banner::show /set 76 "Installing language pack" "Windows is downloading it"
      ${endIf}
      nsExec::Exec '$R6 -Install $R8'
      Pop $R7
      Banner::destroy
      ${if} $R7 != 0
        ${if} $LANGUAGE == 1028
          MessageBox MB_OK|MB_ICONINFORMATION "語言包還沒裝好,ExileAppraiser 本身已安裝完成。$\r$\n之後可到 設定 › 自動辨識 再安裝。"
        ${else}
          MessageBox MB_OK|MB_ICONINFORMATION "The language pack is not installed yet. ExileAppraiser itself is installed.$\r$\nYou can try again in Settings › Auto recognition."
        ${endIf}
      ${endIf}
    ${endIf}
  ${endIf}
!macroend

; 新版檔案已複製完、捷徑已處理
!macro customInstall
  ${if} $eaBanner == "1"
    Banner::destroy
  ${endIf}
  ${if} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${andIf} ${FileExists} "$INSTDIR\resources\app.asar"
    DeleteRegValue HKCU "${EA_RUNONCE_KEY}" "${EA_RUNONCE_NAME}"
  ${endIf}
  ${ifNot} ${Silent}
    !insertmacro eaOcrPack
  ${endIf}
  ClearErrors
!macroend

; 使用者自己解除安裝時,不要留下「下次登入再裝一次」
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "${EA_RUNONCE_KEY}" "${EA_RUNONCE_NAME}"
  ${endIf}
  ClearErrors
!macroend
