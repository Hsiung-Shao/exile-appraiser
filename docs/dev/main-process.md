# Electron main 行程

> 熱鍵、視窗、更新器與提示、預覽伺服器、記錄、效能量測(規則 12、18、22–24 全文)。
> 2026-12-26 自 CLAUDE.md 原文搬出;精簡版守則與索引在 [../../CLAUDE.md](../../CLAUDE.md)。

## `main/src/app-log.ts` + `renderer/src/web/settings/{tabs/Log.vue,log-view.ts}`

**常駐記錄與「設定 › 記錄」(第 28 步)**:環形緩衝 3000 行 + `userData/logs/` 非同步寫檔(20 MB 換 `.1`、保留 7 天)+ 訂閱制批次即時追加;IPC `log-get` / `log-subscribe` / `log-open-folder`,事件 `log-lines`(不進預覽事件,預覽端輪詢);細節見守則 23 | 不要另外攔 console;不自動上傳

## `main/src/preview-server.ts`

瀏覽器預覽(WP-P):Node `http` 供應 `renderer/dist` + 注入 boot script 造 `window.host`,`POST ~rpc` + SSE `~events`;入口:托盤、設定 › 一般、`--preview`。見 `docs/browser-preview.md`。

**效能修正第 9 步(2026-10-01)**:給 cid 的回覆送達後只留 5 秒供重連補送、cid 全斷超過 5 秒丟未送達回覆(從沒連上的 cid 留 30 秒),廣播照舊;上限以 UTF-8 位元組計(512 則 / 32 MB,≥ 256 KB 大項目另限 4 MB);靜態檔 `assets/` 帶 hash → `immutable`、其他檔與背景圖 `ETag` + 304、`index.html` 維持 `no-store` | 測試 `main/test/preview-server.test.ts`(純 Node)

## `main/`

Electron main + preload:熱鍵(`Shortcuts.ts`,globalShortcut + uiohook Ctrl+C)、uiohook 全域掛鉤開關 `uiohook-gate.ts`(2026-10-01 效能修正:不在啟動時 start,只在 `WidgetAreaTracker` 追蹤查價面板期間 acquire,歸零 5 秒後 stop,結束 / 重新啟動 `shutdown()` 強制停;`keyTap` / `keyToggle` 走 `SendInput` 不需要掛鉤,window 模式從不 start;測試 `main/test/uiohook-gate.test.ts`;**例外:倉庫頁籤捲動開著時,遊戲在前景且按住 Ctrl 期間也持有一份(第五輪 30.1;偵測不到 Ctrl 時退回前景期間一直持有)**,見下;start 連續失敗 3 次後本次執行停止重試,每次失敗只記一行錯誤碼)、**原生模組路徑過長修正** `uiohook-prebuild.ts` + `uiohook-prebuild-init.ts`(2026-10-03 實機回歸:`uiohook-napi.node` 完整路徑 ≥ 252 字元時 `SetWindowsHookEx` 以 0x7E 失敗 —— hMod 是 .node 本身;與延後 start 無關,測試版放在深層 scratchpad 才踩到。超過 240 字元就在載入前複製到 `<userData>\native\uiohook-napi-<雜湊>\…` 並設 `UIOHOOK_NAPI_PREBUILD`;**`uiohook-prebuild-init` 必須是 `main.ts` 第一個 import**;啟動 log 一行 `[uiohook] 原生模組路徑…`;實機檢查 `node scripts/uiohook-hookcheck.mjs [--exe <ExileAppraiser.exe>]`(`--uiohook-selftest`:只註冊 / 解除掛鉤、不送輸入、不拿單一實例鎖);測試 `main/test/uiohook-prebuild.test.ts`)、倉庫頁籤捲動 `stash-scroll.ts`(2026-10-01 第 15 步,移植 APT `Shortcuts.ts` 的 wheel 監聽 + `isStashArea`,MIT;設定 `stashScroll` 預設開、舊檔無此鍵 = 開 → host-config;**只在 overlay 模式**建立;Ctrl + 滾輪、遊戲 `isActive`、游標不在倉庫格子區(client 左側寬 = 高 × 370/600、y 在高 × 154/1600 ~ 1192/1600)→ 往下 ArrowRight / 往上 ArrowLeft;PoE2 沿用同比例(EE2 上游逐字相同);判斷是純函式 `stashScrollKey`;gate:開著且遊戲前景且未 detach 且按住 Ctrl(`ctrl-watch.ts`;第五輪 30.1)→ acquire 一份,失焦 / detach(`GameWindow.onDetach`)/ 關閉 / `dispose` → release;overlay 取得焦點時遊戲非 active → 不干擾查價面板滾動;設定 › 倉庫與聊天「倉庫頁籤捲動」Ctrl + 滾輪 / 停用(第 39 步前在熱鍵分頁);測試 `main/test/stash-scroll.test.ts`、`renderer/test/stash-scroll-config.test.ts`;真實送鍵只能使用者在遊戲裡測)、`windowing/`(照 APT 的 overlay:`electron-overlay-window` 附著遊戲視窗、WidgetAreaTracker、`GameDetector` 自動切換;**macOS:overlay 可互動時視窗層降到 `floating`、交還遊戲恢復 `screen-saver`**(2026-11-30,`OverlayWindow.applyLevel`;套件設的 screen-saver 層會蓋住輸入法候選字視窗,使用者回報搜尋框打中文看不到候選字;**層級要在通知閒置隱藏之後套,閒置隱藏的再顯示也呼叫 `applyLevel()`**,否則被 `showInactive` + screen-saver 蓋回);**Windows 的 overlay 不可縮放**(2026-12-15,`overlay-bounds.ts`:套件預設 `resizable: true` 有看不見的縮放邊框,從螢幕邊緣開始拖(框符文面板、拖設定視窗)會把整層縮小,框選與徽章一直偏到重開;另在叫出 overlay / 切回遊戲時 `restoreBounds` 對不上就拉回,log `[overlay] 視窗與遊戲對不上`);**APT 的 OverlayVisibility(按住 Alt 隱藏 overlay)2026-10-01 使用者裁定移除、不留開關**;`--window` / `overlayMode:false` 為獨立視窗備援)、`AppUpdater.ts` + `updater-core.ts`(electron-updater,GitHub Releases;自動下載、結束時套用)、`tray-strings.ts`(托盤選單雙語字串,跟 `uiLanguage`)、剪貼簿輪詢、session fetch(帶 Cloudflare cookie)、設定檔、`app://` 協定。

外部網址規則 `external-links.ts`(有測試):IPC `open-external` 只收 http(s);主視窗與驗證視窗 `setWindowOpenHandler` 一律 deny、http(s) 轉系統瀏覽器(不讓 Electron 自開沒有登入狀態的新視窗);主視窗 `will-navigate` 非 app 頁面攔下並轉系統瀏覽器 | session fetch(`http.ts` `ALLOWED_HOSTS`)只准 www.pathofexile.com / pathofexile.tw / poe.ninja / web.poecdn.com 與 webtw.poecdn.com(通貨交易所)/ 過濾器網站;**預設 30 秒逾時**(`HostFetchInit.timeoutMs` 可覆寫,1 秒 ~ 5 分鐘,含讀 body;core `HttpRequestInit.timeoutMs` 經 `Host.proxy` 原樣轉交;poe.ninja `NINJA_TIMEOUT_MS` 120 秒,交易站 API 不傳 = 30 秒),帶 `requestId` 的可經 IPC `http-abort`(預覽端也開放;鍵含來源 / 預覽 cid)中止 —— renderer `Host.proxy(url, { signal })` 由 `web/background/host-fetch.ts` 轉接,逾時 / 中止在 main 端丟一般 `Error`(與網路錯誤同形狀,`withRetryAfter` 不重試);

Set-Cookie 剝 `Partitioned` 的 `onHeadersReceived` 只掛 `COOKIE_PATCH_URLS`(`*.pathofexile.com`、`*.pathofexile.tw`、`*.poe.ninja`、`challenges.cloudflare.com`);更新檢查由 electron-updater 直連 github.com

---

12. **更新器**(2026-09-30 使用者裁定改為自動):設定 `autoUpdate`(預設開)+ 安裝版 = 背景自動下載、**下次開啟程式時提示後靜默套用**(2026-12-23 起;`startup-update.ts`,記錄 `userData/pending_update.json`,同一版最多自動試 2 次、30 秒內取回才裝、`--relaunched` / `--preview` 不裝;**不可改回結束時安裝**:使用者結束後馬上關機,舊版已移除、新版還沒複製,整個程式不見),
關於頁另有「立即重啟並更新」(`quitAndInstall(true, true)`);`autoUpdate` 關 = 手動下載 / 安裝;portable 只導去 Releases。狀態機與旗標規則在 `main/src/updater-core.ts`(有測試)。
`autoInstallOnAppQuit` 一律 false。
**安裝中斷與捷徑防呆(2026-12-23)**:`main/build/installer.nsh` 移走舊版前檢查磁碟空間、在 HKCU RunOnce 登記「下次登入補裝」,檔案齊全才刪(寫在安裝檔 → 從舊版升上來那次就有效);
靜默更新的小視窗**遊戲開著時不顯示、平常放右下角不搶焦點**(使用者裁定:不要影響正在遊玩),新版提醒在遊戲前景時也不跳(`canShow`);`install-space.ts` 門檻與 nsh 一致(測試鎖住);
`shortcut-repair.ts` 啟動 10 秒後修指向不存在檔案的本程式捷徑;所有使用者安裝不自動裝、只提醒;可攜版解壓到各自的暫存目錄(`unpackDirName: true`,`portable-temp.ts` 清殘留)。
改安裝程式後跑 `node scripts/installer-guard-test.mjs [--quick]`(真安裝檔、另一個名稱;會短暫出現小視窗,**使用者在玩遊戲時不要跑**)。docs/release-flow.md「安裝中斷的復原」。
**設定檔**:`config-file.ts` 暫存檔換名 + `.bak`;讀不到又沒有備份 → 這次執行不存檔(不蓋掉原檔)。**熱鍵被佔用**:`Shortcuts.ts` 每 10 秒 / 喚醒 / 解鎖時只補註冊被佔用的,狀態經 `hotkey-registration` 即時到設定頁。
無輸入控制:第二個行程帶 `--quit`(= 托盤「結束」)/ `--install-update`(= 立即重啟並更新)轉交主行程(`second-instance`)。
本機真安裝檔實測:`scripts/make-local-update-test.mjs`(docs/release-flow.md「本機實測」)。`electron-builder` 永遠 `-p never`;發版照 `docs/release-flow.md`,**使用者說「發」才 `gh release create`**。
發版紀錄:v0.1.1 為線上更新測試版,已撤下(Release / tag 刪除,版號還原為 0.1.0 重新發佈)。Release 建立後約 1 分鐘內 GitHub `releases/latest` 可能仍回舊版。
**啟動提示**(`main/src/startup-toast.ts` 純邏輯有測試 + `main.ts` `showStartupToast`):第一次收到 Electron 視窗的 host-config 時在工作區右下角顯示約 3 秒
(所有提示畫在**遊戲所在螢幕**,`toastWorkArea`;沒有遊戲視窗 → 主螢幕;code review 第 B 批)
(不搶焦點 `showInactive`、點擊穿透、data URL 無腳本);`userData/last_run.json` 的 `lastRunVersion` 較舊 = 更新後第一次啟動 → 顯示「已更新至 vX」。
設定 `startupToast`(一般分頁,預設開);控制參數 / `--preview` / 預覽端 / 第二實例 / selftest 不顯示;`--toast-selftest <png>` 只截自己的 webContents(docs/release-flow.md「啟動提示」)。
第 16 步:overlay 模式遊戲視窗「不在 → 附著」時再顯示一次(`shouldShowGameAttachToast`;啟動時遊戲已在 = 第一次 attach 且 5 秒內 → 不重複);
褻瀆 / 符文暫停熱鍵按下顯示「褻瀆辨識:已啟動 / 已暫停」等通知(`scanToastMessage`,`--toast-selftest --toast-scan=reveal:on,rune:paused`);
所有提示共用一個視窗(`presentToast`,畫面上已有就換內容重新計時)。兩個暫停熱鍵相同 → `shortcut-actions.ts` 合併成 `scan-toggle-both`
(`nextScanPaused`:任一在執行 → 全停,全停 → 全開),設定頁 `hotkey-conflicts.ts` 標 `shared` 不標重複(docs/reveal-ocr.md)。
**更新提醒(第 34 步,2026-10-04)**:`main/src/update-reminder.ts`(純邏輯)+ `main.ts` `showUpdateReminder`:有新版(`downloaded` → 安裝;`available` 安裝版 → 開關於並下載;
`available` portable → Releases 頁;版號取自 updater 回報)時右下角立刻一次、之後每 10 分鐘(「稍後」/ 約 5 秒淡出,滑鼠停住暫停淡出),「略過此版本」存設定 `updateSkippedVersion`
(main 送 `update-reminder-skip` → renderer 寫檔,不在 `PREVIEW_EVENTS`);**沒有新版絕不彈**;設定 › 關於 `updateReminder`(預設開)、`--preview` / selftest / 安裝中不彈。
提醒是**可點擊**的獨立視窗(`focusable: false` + `showInactive`,不搶焦點,不經 overlay → 不受 30.4 閒置隱藏影響);頁面無腳本,按鈕 = `https://ppz-reminder.invalid/<動作>` 連結,
main `will-navigate` 攔下判斷(⚠ 不可改回 `#` 錨點:data: 頁面不發 `did-navigate-in-page`)。與一般提示同位置:一般提示優先(提醒收回、稍後再出),提醒等其他提示結束才出現。
常駐期間每 2 小時重新檢查更新(`UpdaterCore.periodicCheck` / `shouldPeriodicCheck`;原本 16 小時)。開發模式 `install()` 一律拒絕(假 feed 的假 exe)。
`scripts/make-fake-update-feed.mjs` 預設版號 = package.json patch + 1(原本寫死 3.29.1)。
**桌面捷徑(2026-11-16,v0.3.11)**:設定 › 一般「建立桌面捷徑」→ IPC `desktop-shortcut-create`(`main/src/desktop-shortcut.ts`,安裝版與可攜版都能用;同檔設 `APP_USER_MODEL_ID`);安裝檔每次安裝都建立桌面與開始功能表捷徑;釘選工作列 Windows 不給程式做,只有文字說明。
**查價熱鍵延遲(2026-12-12,使用者要求叫出面板不能有延遲)**:① `HostClipboard` 送出複製鍵後前 100 ms 每 8 ms 讀剪貼簿(Windows 計時器實際約 16 ms),之後 48 ms(原本固定等 48 ms 才第一次讀);讀到就交出,還原剪貼簿在背景做。② `main/src/hotkey-priority.ts`:按住 Ctrl 的前 1.5 秒、查價進行中、讀到物品後 300 ms,三個掃描(`hotkeyHold`)不擷取 / 不 OCR,擷取與放大編碼之間讓一次事件迴圈(實機記錄:掃描撞上按鍵會讓複製鍵晚 62 ms)。**main 上新增同步的重工作(> 10 ms)時一律先看 `hotkeyHold`**。測試 `main/test/{hotkey-priority,host-clipboard}.test.ts`。
**聊天輸入框有游標時查價沒反應(2026-12-13,Discord 回報 + 實機記錄)**:遊戲這時不會複製游標下的物品(log `與按鍵前相同(遊戲沒有複製)`);視窗失焦再回來游標就消失。`main/src/copy-refocus.ts`:送出複製鍵 150 ms 沒讀到物品 → overlay 取得焦點 → 還給遊戲 → 重送複製鍵(最多兩輪,第二輪失焦停 150 ms:只停 50 ms 實機約一成游標沒消失;只在 Windows overlay 模式;程式分不出聊天游標與「游標下沒有物品」,兩者都會切換焦點)。重送後修飾鍵已放開 → 一律開鎖定面板。鎖定熱鍵的修飾鍵一律先放開再送 Ctrl + C(2026-12-25 起不再送 Alt)。**不可改送 Esc**(會關掉聊天視窗、物品浮窗跟著不見)。測試 `main/test/copy-refocus.test.ts`(假遊戲);使用者 2026-12-13 實機確認單輪版 8 次成功 7 次,第二輪是之後補的、**待實機確認**。重送時 Ctrl+D 的使用者可能還按著 Ctrl:`trackHeldKeys` 落空後才短暫開全域掛鉤讀真實修飾鍵狀態,還按著就不送放開(否則同一次按住的下一次查價、Ctrl + 點擊失效)。
**查價熱鍵偶爾沒反應(原因未明,只有診斷)**:`Shortcuts.ts` 在全域掛鉤開著時看到查價熱鍵的主鍵按下、300 ms 內全域熱鍵沒觸發 → app-log 一行 `[shortcuts] 按了 … 的按鍵但全域熱鍵沒觸發:多按 … 少按 …`;**不改行為、不另外持有掛鉤**(掛鉤沒開就沒有這行)。驗證參數(非 packaged):`--reminder-interval-ms=`、`--reminder-auto=later,skip`、`--toast-display=secondary`(docs/release-flow.md「更新提醒」)。
18. **瀏覽器預覽伺服器只綁 `127.0.0.1` + 每次啟動隨機 token(`/t/<32 hex>/`,錯一律 404)+ `Host` 必須正好是 `127.0.0.1:<port>`(否則 421)**,跨站 `Origin` 403。
RPC 權限不得多於 Electron renderer(`http-fetch` 仍受 `ALLOWED_HOSTS`);`item-text` 不送預覽(避免重複查價)。
**預覽端改遊戲 / 視窗標題 / overlayMode 不 relaunch**,只回 `needsRestart: true` 顯示「下次啟動才生效」(overlay 綁定只能在啟動時做)。
22. **renderer 錯誤一律進 main log**(2026-10-03):main 只收得到 renderer console 的訊息字串(沒有堆疊),所以 `renderer/src/web/renderer-errors.ts` 自己組成一行 `[renderer-error] <位置>(<Vue 來源>) <錯誤> + 堆疊`;
入口 = `app.config.errorHandler`、`window` error / unhandledrejection(renderer `main.ts`)、查價區的 `ui/ErrorBoundary.vue`(子元件 setup / 渲染 / watch 出錯 → 錯誤框 + 重試,換物品清除;事件處理出錯只記 log)。
**查價面板空白一律先搜 log 的 `[renderer-error]`**;沒有 = 不是拋錯,是 v-if 把整塊藏掉(例:PoE2 未鑑定傳奇沒掛 UnidentifiedResolver,`docs/poe2-port-notes.md`「renderer 接線」;PoE1 同樣問題 2026-10-08 使用者回報羊毛之鞋,補移植 APT `unidentified-resolver/UnidentifiedResolver.vue` 逐字,測試 `renderer/test-vue/poe1-unidentified-mount.test.ts`)。
23. **常駐記錄 + 設定 › 記錄**(第 28 步,2026-10-03):`main/src/app-log.ts` 在 `main.ts` 最前面**只攔一次** console.log / warn / error(`captureConsole`;`--ppz-log-file` 的同步附加寫檔改掛 `appLog.onLine`,行為不變),
renderer 轉印(`console-message`)改依等級走 `console.log / warn / error`(行首仍是 `[renderer] `,renderer-error 因此是 error 等級)。**不要再另外攔 console**。三個出口:
① `LogRing` 環形緩衝最近 3000 行(每行 `seq` 遞增、單行上限 8000 字元);② `LogFileWriter` 寫 `userData/logs/exile-appraiser-<YYYY-MM-DD>.log`
(**非同步** write stream、單檔上限 20 MB 超過換 `.1`(只留一份,覆蓋舊的)、跨日換檔、whenReady 後先 `purgeOld()`(依修改時間刪 7 天前、只動符合檔名規則的檔)再 `attachFile` 補寫已在緩衝裡的行、寫檔失敗只回報一次且不再進 console 鏈);
③ `LogBatcher` 即時追加(~200 ms 一批,**只有 renderer 送 `log-subscribe(true)` 之後才累積 / 送**;視窗 `did-start-loading` 重置訂閱)。
IPC(都在 `main.ts` 登錄表):`log-get`(invoke、預覽可讀;`sinceSeq` 只回較新的 → `{ entries, lastSeq }`)、`log-subscribe`(send、預覽 no-op)、`log-open-folder`(invoke、`preview: false`);事件 `log-lines` **不進 `PREVIEW_EVENTS`**,預覽端記錄分頁每 2 秒用 `sinceSeq` 輪詢(`Host.logIsPolled`)。
renderer:`settings/tabs/Log.vue`(`SettingsTabId` `log`,在「關於」前;`.settings-body` 加 `.fill`;虛擬捲動重用 `virtual-window.ts`、列高依 `useSettingsFs`;自動捲到底 / 往上捲暫停 / 捲回恢復;
「清除畫面」只清畫面,模組層級記 `clearedUpTo` seq,不刪檔)+ `settings/log-view.ts`(**純函式**:`filterLogEntries`、`matchesFilter` 以行內容 tag 判定 OCR / 查價 / 熱鍵、`isErrorLine`、`mergeLogEntries` seq 去重、複製格式 `formatLogLine` 與 main `formatLogEntry` 逐字相同)。
**新增記錄 tag 要讓篩選抓得到,就改 `log-view.ts` 的三組 tag 清單**(子字串比對,含 `[renderer] ` 轉印行)。**隱私**:記錄只存本機、不自動上傳;回報問題請使用者在「設定 › 記錄」自己複製貼上,或按「匯出記錄檔」(2026-11-26,IPC `log-export` `preview: false`:存檔對話框,內容 = 版本 / 系統 / 設定摘要 `log-view.ts` `logExportSummary`(不含帳號)+ 今天與昨天的記錄檔 `pickExportLogFiles`,上限 30 MB 留最後面)。
**查價 / 倉庫辨識的診斷記錄點(2026-11-26,使用者回報「啟動正常但查價沒反應」)**:查價一次依序是 `[shortcuts] 觸發` → `送出複製鍵` → `讀到物品文字`(逾時 = `[ClipboardPoller] No item text found.(… describeClipboard)`:剪貼簿空 / 與按鍵前相同 / 第一行不是支援的標頭;**剪貼簿可能是密碼,只有 ≥ 3 行且像「標頭: 值」才記冒號前的標頭名;匯出檔的使用者資料夾換成 `%USERPROFILE%`(`maskHomeDir`)**)→ renderer `[app] 收到物品文字` → `[app] 解析` → `[http]`(`http.ts` `httpLogLine`:交易站每筆、poe.ninja 只記失敗;失敗附 HTML(Cloudflare)/ JSON 錯誤開頭)。倉庫:`[stash] 設定:` / `擷取:`(有變才記)、沒找到按鈕(顯示中或熱鍵等待時認到 0 顆也記,30 秒一次)、判不出子頁(p99)、`收起倉庫價格(原因)`(`hide` 一律帶 `why`,測試守門)、renderer `[stash] 徽章 …`(各狀態格數,有變才記)。測試 `main/test/diagnostic-logs.test.ts`。
24. **效能量測**(第 29 步,2026-10-03,`docs/perf/README.md`):內建診斷 `main/src/perf/perf-monitor.ts`(`--perf-log` 或設定 › 記錄 › 效能;開關存 `userData/perf.json`,**不進 config.json / host-config**;預設關)每 5 秒記 getAppMetrics、卡頓(`perf/lag-probe.ts`,capture-bench 共用)、uiohook 事件、兩個 PanelScan 與 PoE1 `StashScan`(B8,`stashSnapshotOf`,情境 `+stash`)擷取 / OCR / 被擋原因、GameDetector 列舉與**情境鍵**(`deriveScenario`),寫 app-log `[perf]` 一行 + `userData/logs/perf-<日期>.log`(JSONL schema 2,共用 `LogFileWriter` 的 `fileName` / `isOwnFile`)。
**B8(2026-10-14)整個 app**:renderer 指標 `renderer/src/web/perf/renderer-perf.ts`(longtask、rAF 幀間隔 p95(只在視窗顯示且 overlay 有內容時)、查價延遲 = 物品文字 → 第一個交易站請求 / 第一筆結果(`IPC.ts` `proxy` 的 `perfHooks.trade`)、背景圖載入 / 繪製 / 編碼 / 解碼 / 快取換上(`perfHooks.bg`))只在 main 廣播 `perf-state` 開著(或啟動時 `perf-get` 開著)才啟動,每個取樣間隔送 IPC `perf-renderer`(send、`preview: false`;main `RendererPerfAccumulator` 驗證累加);摘要依區塊分列(`perfSummarySections`:行程 / main 卡頓 / renderer / 查價 / 辨識 / 背景圖 / 系統,設定頁逐列);背景圖旗標用記憶體(`config-save` 時 `bgActiveFromConfigText`),**取樣不再讀 config.json**;背景圖每次重畫一行 `[bg]` app-log(不論 perf 開關)。
**關著必須零成本**:不開計時器 / 監聽 / 寫檔器,模組計數只准 `++`(`detectorCounters`、PanelScan `sched.captures` / `blockCounts`、StashScan `counters` / `blockCounts`);renderer 0 observer / 0 rAF / 0 計時器、`perfHooks` 為 null。IPC `perf-get` / `perf-set` / `perf-open-file` / `perf-renderer` 全部 `preview: false`,事件 `perf-state` 不進 `PREVIEW_EVENTS`。
外部量測 `scripts/perf-scenario.mjs`(只讀:Win32_Process + Get-Counter,PresentMon 有才量 FPS;**只印提示等使用者按 Enter,絕不送輸入**);基準表 `docs/perf/baseline-v0.1.2.md` 由使用者實機跑。
**第五輪閒置降耗**(`docs/perf/changes-round5.md`,改前改後數字):30.2 PanelScan 被 `scanBlock` 擋下不再每秒重排(`nextTickDelay`:停用 / 不是 PoE2 不排、其他原因 10 秒保底;
事件 `poke()` / `wake()`(attach / detach / moveresize)立刻重看)。**新增會改變 scanBlock 結果的狀態時,記得在那個事件 `poke()` 掃描**,否則最壞要等 10 秒保底(停用時永遠不會重看)。
30.3 GameDetector 兩款遊戲都不在時列舉退避 2 → 5 → 10 秒(`absentDelayMs`;有任一款 / 候選確認期每 2 秒,連續 2 次條件不變),退避中 `nudge()`(attach / detach / active-change / powerMonitor resume、unlock-screen)立刻重查;
另一款遊戲啟動沒有事件可接(overlay 原生只回報綁定標題)→ 最壞偵測延遲約 12 秒(`docs/game-auto-switch.md`)。
30.8 poe.ninja 4 分鐘定期更新不再常駐:`queuePricesFetch` 才 `touch()`(`renderer/src/web/background/interest-refresh.ts`),最近一次查價 20 分鐘後關掉計時器;**新的「有人在查價」入口一律呼叫 `queuePricesFetch`**,不要自己 `load()`。
30.6 背景圖:關閉 / 容器隱藏時圖層整個不掛載(`BgLayer.vue` 閘門 + `bgBakeCache` 保留畫好的圖),霧面 0 也預先處理;**新增會藏起 `.bg-host` 的狀態要同步傳給 `<bg-layer :shown>`**。
30.7 調查(不改程式):electron-overlay-window 的原生 hook thread(83 ms 計時器 + 全系統 FOREGROUND / MINIMIZEEND + 前景 NAMECHANGE)**沒有 stop API、attach 後常駐到結束**;遊戲沒開時約 0.045 % 單核,比 GameDetector 一次 `getSources` 列舉便宜得多,延後 attach 得不償失。
30.4(未量測,使用者裁定略過):overlay 視窗閒置隱藏 —— 遊戲在前景、overlay 沒焦點、renderer 回報(IPC `overlay-content`,`renderer/src/web/overlay/overlay-content.ts`)
面板 / 設定 / 框選層 / 兩個徽章層都沒有 → 延遲 500 ms `hide()`,有東西立刻 `showInactive()`(`main/src/windowing/overlay-idle.ts`;只藏 / 只再顯示自己藏的,遊戲失焦 / detach 交還套件;
`OverlayWindow.isInteractable` setter 在 `activateOverlay` 前同步顯示;查價熱鍵讀剪貼簿前 `wake()`)。**新增畫在 overlay 上的東西一定要接進 `overlayLayers` / App.vue 的回報**,否則遊戲前景時視窗可能藏著;
限流狀態鈕只在 `panelVisible` 時掛載(展開時的 1 秒輪詢跟著停)。
30.1(未量測,使用者裁定):倉庫頁籤捲動只在「開著 + 遊戲前景 + **按住 Ctrl**」才持有 uiohook 掛鉤(`stashScrollShouldHold`);Ctrl 由 `main/src/ctrl-watch.ts` 常駐 PowerShell + `Add-Type` C# 每 50 ms `GetAsyncKeyState` 偵測
(只在前景 + 開著時輪詢、10 分鐘不需要就關;不裝掛鉤、不送輸入);用不了(Wine 沒有 PowerShell 等)→ 退回前景期間一直持有。
30.5(未量測):硬體加速改為設定 `hardwareAcceleration`(預設 false = 改版前一律關;`main/src/hw-accel.ts`):main 在 `migrateLegacyConfig` 之後、ready 前同步讀 config.json,selftest / 控制參數 / 第二實例一律關;
不進 host-config,改了要重新啟動(設定 › 一般「立即重新啟動」= IPC `app-relaunch`:renderer 送整份設定、main 寫檔再 `relaunchSelf`;`hw-accel-active` 回這次啟動的值;兩者 `preview: false`)。
