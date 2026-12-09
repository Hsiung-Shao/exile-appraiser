# speedrun 計時器(2026-11-10)

使用者實測 11-09 的單純碼表後要求「參考 speedrun 計時器」,選了:分段、與個人最佳比較、自動分段、外觀與毫秒;分段 = 內建章節可編輯。

## 三種模式(2026-11-28,使用者要求)
設定 › 計時器 頂端「模式」:`timerMode` = `speedrun`(本文其他各節)/ `stopwatch` 一般計時器 / `countdown` 倒數計時。
- 一般計時器與倒數共用一個碼表(core `src/timer/simple.ts` `createSimpleTimer`;`timer-state.ts` `simpleTimer`),切模式時重設。熱鍵 / 懸浮選單「開始 / 分段」= 開始 → 暫停 → 繼續;倒數歸零後再按 = 重新開始;暫停 / 重設照常;撤銷 / 跳過分段只有 speedrun 有作用。
- 倒數時長 `timerCountdownSec`(1–86400 秒,預設 300);歸零時畫面變紅、播一次音效(`check()` 只在轉換那次回 true)。一般計時器每 `timerAlertMin` 分鐘播一次(`alertCrossed`;0 = 不提醒)。檢查放在 TimerWidget 每 50 ms 的更新裡(overlay 模式一直掛著)。
- 非 speedrun 不讀 Client.txt(host-config `speedrunAutoLog` 一律 false)、不做切窗自動暫停(倒數常拿來計遊戲外的事)、不自動分段。
- 音效 `timerSound: { file, volume }`:file 空 = 內建(WebAudio 合成三聲 880 Hz 嗶,不帶音檔);設定頁「匯入音效…」→ IPC `sound-pick`(`preview: false`)複製到 `userData/timer-sounds/`(另開資料夾;只留最後匯入的一個;檔名規則同背景圖、只收 mp3 / ogg / wav / m4a,最大 20 MB)→ `app://sound/<檔>`(預覽 `<prefix>sound/<檔>`)。音量 0–1,試聽按鈕;匯入檔播放失敗(被刪 / 格式不支援)退回內建嗶聲。`app://` 協定註冊加 `stream: true`(自訂協定的 `<audio>` 需要)。overlay 視窗設 `autoplayPolicy: 'no-user-gesture-required'`(點擊穿透時沒有使用者互動)。

## 每次嘗試的紀錄(2026-11-28 使用者要求)
- 每次嘗試都存一筆(`core/src/speedrun/history.ts`,存在路線 `history`,跟設定檔一起存):分過一段就新增,之後每次分段 / 撤銷更新同一筆;撤銷到一段都沒有 → 拿掉;只開始沒分段就重設不存。
- 名稱空白 = 開始時間 `MM-DD HH:mm`,設定 › 計時器 › 紀錄可直接改;可展開看各段累計與段時間;刪除要再按一次確定(進行中那筆不能刪)。
- 比較(`route.compare`):計時器差值改跟那筆比(開始時存快照 `base.ref`;計時中才改的下一次生效),計時器多一行「比較:名稱」;**誰是 PB 照舊**(跑完比開始時的 PB 快才換,跑完的金色也只給新 PB)。刪掉比較對象 → 回到跟 PB 比。
- 設為個人最佳:只限跑完、不是中途開始、分段結構相同,且計時器沒在跑(進行中的那次會用開始時的快照把 PB 寫回去)。
- 分段結構(段數 / 觸發區域,`routeShape`)改了:舊紀錄保留但標「分段不同」,只能看和刪,不能比較 / 設 PB。「清除紀錄」只清 PB / 金段 / 次數,不刪這些紀錄。
- 從瀏覽器預覽開的設定頁看不到遊戲裡正在跑的計時(審查 2026-11-28),所以防護放在 core:計時中路線的 PB 被別處改了 → 之後的分段改用新 PB 當基準(`wrotePb`);進行中的那筆被刪了 → 這次不再記(`recorded`)。 調順序後各段區域序列沒變(區域相同的段互換,區域看不出來)才讓 `shapeGen` +1、舊紀錄算分段不同;區域序列有變的不加,點錯再調回原順序舊紀錄恢復相容(同區域的段互換再換回來仍算不同,分不出來)。刪段也一律 +1(全手動段刪一段再加一段,區域序列會跟舊的一樣)。
- 每條路線最多 `HISTORY_LIMIT` 500 筆,滿了刪最舊的(比較對象除外)。實跑旅程 `.claude/skills/verify/features/speedrun-history.md`;測試 `core/test/speedrun-history.test.ts`。

## 中途開始(2026-11-28 修正)
原本 `autoAction` 只比對「目前這段」的觸發區,角色已在第 3 章才按開始時目前段是第 1 段 → 之後進的都是後面章節的區域,永遠不分段。
現在:**這次還沒分過任何一段**時,進入目前段之後任一段的觸發區 → 跳到那段並分段(`run.jumpTo`:中間段記成沒有時間)。分過一段之後只認目前這段(回舊城鎮仍不觸發)。
跳過段的那次標 `partial`:**跑完不寫個人最佳**(總時間少了前面幾章);金段照常(跳過後的第一段因前一段沒時間不算,之後的段照算)。重設 / 開始清掉旗標;撤銷到跳段前的那段也清掉(審查修正)。partial 時畫面不顯示與 PB 累計的差值、跑完不顯示金色(段時間與金段照常)。
測試 `core/test/speedrun-midrun.test.ts`(T1–T5)。

## 畫面(overlay,`renderer/src/web/overlay/TimerWidget.vue`)
- 版面參考 LiveSplit:路線名 + 嘗試次數 → 分段列(名稱 | 這一章花的時間 = 與上一個斷點的差,不跟個人最佳比;跑著的那章即時累加、還沒跑到的留白;跳過的段顯示「—」、時間併進下一段;金段不另外上色、主計時跑著時不依 PB 變紅(金段 / PB 照常記錄);2026-12-09 使用者要求,原本是 PB 差值 + 累計)→「總時間」標籤 + 大字主計時 `M:SS.cc`(全程累計,最後一段分段後停住)→ 本段時間。
- 目前段放在倒數第二列;列數 = 設定 `speedrunRows`(1–20,預設 5)。
- 顏色:領先 `--ok`、落後 `--bad`、金段與新個人最佳 `--gold`、尚未開始 / 暫停灰。跑著的段只有比 PB 慢時才顯示即時差值(LiveSplit 慣例)。
- 只在跑著時每 50 ms 更新;拖曳、位置 `timerPos`、OCR 遮罩(scan-mask 來源 `timer`)、`overlayLayers.timer` 沿用 11-09 的做法。

## 規則(`core/src/speedrun/`,零依賴)
- `run.ts` 狀態機:idle → running ⇄ paused → finished。開始 / 分段同一個鍵(沒在跑 = 開始、暫停中 = 繼續、跑著 = 分段;跑完要先重設)。只算真實時間(RTA),**載入時間不扣**。
- **紀錄寫法(審查 2026-11-10 第 2 輪)**:開始時把路線的 PB / 金段存成快照 `base`;每次分段 / 撤銷都由「快照 + 這次的分段時間」重算路線的紀錄(`apply`)。
  紀錄隨分段立刻寫進設定檔,不靠重設 / 關閉流程(自動換遊戲重啟、當機都不會丟);撤銷誤按的分段連同紀錄一起還原;畫面一律跟快照比(`comparison`,跑完創 PB 那一刻仍看得到快了多少)。
- 金段:這段比快照的最佳段快 → 更新;前一段被跳過時段時間不可靠,不算。
- 個人最佳:跑完且總時間比快照 PB 快(或沒有 PB)→ PB 換成這次每段的累計。
- 撤銷分段回到上一段(跑完後撤銷,跑完到撤銷之間的時間照算);跳過分段把這段記成沒有時間(最後一段不能跳)。
- **每個遊戲一個 run,建立後不換**(`timer-state.ts`):run 每次操作才取目前的路線,不綁路線物件身分 → 設定檔被瀏覽器預覽重新套用、設定頁改名都不會重設進行中的計時;只有分段數改了才重設(對不上新清單)。「清除紀錄」會先重設進行中的計時(否則快照會把紀錄寫回去)。
- Client.txt 變小(被清空 / 截斷)→ 從頭讀;遊戲附著時同一路徑也重開(檔案可能被刪掉重建)。
- `autosplit.ts`:沒在跑 + 自動開始 + 進起跑區 → 開始;跑著 + 自動分段 + 進**目前這段**的觸發區 → 分段(重回之前的城鎮不觸發);還沒分過任何一段時也認後面的段(見「中途開始」)。
- **切窗自動暫停**(2026-11-20 使用者裁定;`timer-state.ts` `timerFocus`,App.vue 在 `focus-change` 以 `game || overlay` 呼叫):遊戲與自己的 overlay 都沒有焦點 → 暫停,回來自動繼續;只繼續因切窗而暫停的(手動暫停、暫停後又手動操作過的不動)。切窗暫停中進了目前這段的觸發區(讀圖時切出去)照樣分段,分完仍暫停。overlay 拿著焦點時直接切到別的視窗沒有 `focus-change` → `OverlayWindow` 在自己的視窗 blur 200 ms 後仍不在遊戲時送 `timer-action` `away`、焦點回到 overlay 視窗時送 `back`(不改 overlay 狀態;overlay 自己開的系統檔案對話框 / 驗證視窗也算離開)。暫停記的是哪個 run(`focusPausedRun`)。沒有開關。**自訂路線若含 `2_6_town` / `2_11_endgame_town`,基塔弗訊息也會讓那兩段提早約 20 秒分段,舊紀錄不會自動清**(只轉換沒改過的內建路線)。遊戲內 Esc 暫停不同步(Client.txt 沒有那一行;使用者裁定不做)。

## 路線(`routes.ts`,存設定 `speedrun.{poe1,poe2}`)
- 區域 id 來自使用者本機 Client.txt 實測(兩代)與 PoE2 GGPK `worldareas`。
- PoE1(2026-11-20 使用者裁定照 speedrun 社群斷點;LiveSplit PoE 元件以「第一次進入指定區域」分段,speedrun.com 第 5 / 10 章以基塔弗抗性懲罰訊息為終點):分段觸發 = 打完王後第一個進入的區域(使用者 Client.txt 5 輪實測)——
  第 1–4、7、8 章 = 下一章第一張圖 `1_2_1`、`1_3_1`、`1_4_1`、`1_5_1`、`2_8_1`、`2_9_1`(比進城早約 40 秒–1 分鐘);第 6、9 章打完直接進城 `2_7_town`、`2_10_town`;
  第 5、10 章 = 基塔弗訊息(`client-log.ts` `parseKitavaLine`:系統訊息行 `] : …奇塔弗…殘酷 / 無情…`,繁中與英文,字串取自 GGPK clientstrings;轉成 `2_6_town` / `2_11_endgame_town` 的區域事件,比進城早約 20 秒),其他語言認不到訊息 → 進城才分段;訊息分段後段落已前進,進城不會重複分段。起跑區 `1_1_1`。
  舊設定檔(`configVersion` < 3)裡**沒改過**的舊內建路線(十段全是城鎮)載入時換成新斷點一次,PB / 金段作廢(`migratePoe1TownPreset`);改過的、之後自己選回城鎮的不動。
- PoE2:第 1–4 章 + 間章 1–3:`G2_town`、`G3_town`、`G4_town`、`P1_Town`、`P2_Town`、`P3_Town`、`G_Endgame_Town`;起跑區 `G1_1`。**間章順序是依名稱推定,待使用者實機確認**。
- **自動開始預設關閉**(使用者 2026-11-10 裁定:沒用計時器的人不會被自動開始)。
- **章節自動分段預設開啟**(使用者 2026-11-18 裁定,推翻 11-10 的預設關;起因是使用者跑 3.30 劇情時開關沒開、過章節不分段)。只在跑著時才分段,不會自己開始計時;開著就會監看 Client.txt(仍需 overlay + 計時器不是關閉 + 遊戲附著)。
  舊設定檔(`configVersion` < 2)存的 `autoSplit: false` 是舊預設 → 載入時兩代各打開一次,`configVersion` 寫成 2,之後使用者關掉的照記住(`Config.ts` `applyLoaded`,測試 `renderer/test/speedrun-config.test.ts`)。
- 設定頁可改名(直接改,不重設進行中的計時)、改觸發區域(內建城鎮 / 只能手動 / 自訂 id)、增刪、排序、還原內建。段數或任一段區域改了 → PB 與金段清空並提示(`replaceSplits`);**調順序一律清空**(兩段區域相同時互換也會錯位)。計時中改結構會重設進行中的計時,設定頁顯示提示。
- **觸發區域選單與「目前」(2026-12-06 使用者選定)**:下拉選單列出兩代全部劇情區域,依章節分組(`core/src/speedrun/areas.ts`,由 `node scripts/sync-speedrun-areas.mjs --poe1-en … --poe1-zh … --poe2-en … [--poe2-zh …]` 從 RePoE 的 `world_areas.json` 產生,不手改;PoE1 3.30.0.6 中英、PoE2 只有英文 + 8 個城鎮的繁中,其他 PoE2 區域在繁中介面顯示英文);不在清單的 id 仍走「自訂區域 id…」。
  每段右側「目前」= 把觸發區域設成最後一次從 Client.txt 讀到的進入區域(`timer-state.ts` `lastAreas`,每個遊戲一個,只在記憶體;基塔弗訊息轉成的城鎮事件不算)。只有監看 Client.txt 時才讀得到(開了自動開始或自動分段 + overlay + 遊戲附著),沒有時按鈕停用、清單上方一句說明;瀏覽器預覽開的設定頁讀不到遊戲裡的區域。改區域照舊走 `replaceSplits`(PB / 金段作廢)。
- 設定檔壞值由 `normRoute` 收斂:路線壞 → 內建;pb / golds 長度或值不對 → 清空。

## Client.txt(`main/src/game-log.ts`,移植 APT GameLogWatcher,MIT)
- 行格式:`… [DEBUG Client N] Generating level <lv> area "<id>" with seed <n>`(與語言無關)。
- 只在 overlay + 計時器不是關閉 + 目前遊戲的路線開了自動開始或自動分段 + **遊戲視窗附著中**時監看(host-config `speedrunAutoLog`;遊戲關掉就停,狀態 `no-game`);`fs.watchFile` 每 250 ms,從檔尾開始、只讀新增,半行等補完。
- 路徑:設定 `clientLogPath`(手動)> 執行中遊戲程式目錄的 `logs\Client.txt`(一次性 PowerShell,只讀;先比對 overlay 綁定的視窗標題,標題經環境變數傳,找不到再依 `PathOfExile*.exe` + 資料夾名分代;遊戲附著時重找)> 預設安裝位置。設定頁顯示狀態(IPC `client-log-status`)與「選擇檔案…」(`client-log-pick`)。
- 實跑(2026-11-10):scratchpad 複本 + 真 `fs.watchFile`:舊行不送、新行約 255 ms 送出、半行等補完。

## 熱鍵(設定 › 熱鍵 › 工具,預設全空,只在 overlay 且計時器不是關閉)
開始 / 分段 `hotkeyTimerToggle`、重設 `hotkeyTimerReset`、暫停 / 繼續 `hotkeyTimerPause`、撤銷分段 `hotkeyTimerUndo`、跳過分段 `hotkeyTimerSkip` → main `timer-action`。懸浮選單工具第二排:開始 / 分段、暫停、重設。

## 測試
`core/test/speedrun.test.ts`(S1–S10、S15、S17)、`main/test/game-log.test.ts`(S11–S13)、`main/test/speedrun-hotkeys.test.ts`(S16)、`renderer/test/speedrun-config.test.ts`(S14、S18)、`renderer/test-vue/speedrun-widget-mount.test.ts`(畫面)。
2026-11-28:`core/test/speedrun-midrun.test.ts`、`core/test/simple-timer.test.ts`、`renderer/test/timer-modes.test.ts`、`main/test/backgrounds.test.ts`(音效檔名)。
2026-11-20:`core/test/speedrun-breakpoints.test.ts`(基塔弗訊息、新斷點、舊路線轉換)、`main/test/game-log-kitava.test.ts`(訊息 → 分段,不重複、聊天不誤觸)、`renderer/test/timer-focus.test.ts`(切窗暫停、設定轉換)。

## 待使用者實機確認
新斷點的分段時機(第一張圖、基塔弗訊息)、切窗暫停與回來繼續(含從自己的面板直接切到別的視窗)、PoE2 間章順序、Client.txt 自動找路徑(遊戲裝在 E 槽)、overlay 上的版面與顏色。
