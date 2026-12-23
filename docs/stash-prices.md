# PoE1 倉庫價格疊層(Stash-Ninja 式)

2026-10-14 使用者需求:PoE1 打開倉庫「碎片」頁時,overlay 在每格疊 poe.ninja 價格。參考 Exile-UI 的 Stash-Ninja
(https://github.com/Lailloken/Exile-UI/wiki/Stash‐Ninja,MIT)。

## 範圍
- **3.30(2026-11-18 起)**:碎片頁子頁按鈕 = 一般 / 綢帶 / 異能。畫**一般**(52 格)與**綢帶**(10 格,2 列 × 5);「異能」不畫。
  3.29 的「不滅之火」(2026-10-14 使用者決定不做)、「聖甲蟲」(2026-11-07 因 3.30 移除)已不存在。
  下文提到聖甲蟲頁 / 3.29 一般頁 60 格的量測(掃描條下緣、徽章擺法、數字模板)都是 3.29 量的,結論沿用;
  3.29 截圖 / 錄影類 fixture 用凍結的 3.29 版面 `core/test/stash/fixtures/layout-3.29.json`(`core/test/stash/layout-329.ts`;數字模板腳本也讀它)。
- 只在 PoE1 + overlay 模式;國際服才有價格(台服沒有 poe.ninja → 只顯示名稱,提示一次)。
- 第二段(2026-10-15,倉庫價值):讀每格堆疊數量 → 徽章顯示小計、整頁總價,見下方「倉庫價值」。

## 為什麼物品身分不靠 OCR
格子裡只有圖示 + 數量,名稱要滑鼠移上去才看得到。物品身分改用**固定版面**依位置對應:
`data/poe1/stash/layouts.json` 由 `scripts/sync-stash-layouts.mjs --from <Exile-UI clone>` 從 Exile-UI
`data/global/[stash-ninja] tabs.json` 轉出(取 fragments 與 threads;3.30 版 = Exile-UI 2026-11-14 commit)。

- **Exile-UI 寫錯的格子以 GGPK 為準**(腳本 `FIXES`,來源沒有該名稱就失敗):3.30 一般頁 (154,676) Exile-UI 寫 Divine Vessel,
  GGPK `FragmentStashTabLayout` 在同一位置新增 `CurrencyFaridunBossKey`(**The Black Barya**),使用者 3.30 截圖該格圖示也是 Black Barya。
- 綢帶頁格子邊長 h/20(一般 h/24)、間距同 Round(h/72)(Exile-UI `tabs.threads`)。物品順序與使用者錄影的說明框名稱對過 8 格(第 1 列 通牒 / 祭祀 / 戰亂 / 穿越 / 探險;第 2 列 裂痕 / 凋落 / 深淵 —— 第 3、4 格反叛 / 獸獵錄影沒停到)。

- 座標:1440 基準;x 或 y 為 0 = 接續前一格。換算 `core/src/stash/layout.ts` `cellRects`,與 Exile-UI `stash-ninja.ahk` 逐格相同
  (x 先 `Format("{:.10f}")` 取 10 位小數再乘、y 直接 Floor;fragments box = h/24、gap = Round(h/72))。
- 名稱:以**英文全名**對 `data/poe1/en/items.ndjson` 的 refName;表的第 4 欄 ID(= tradeTag)有過期項,不拿來對接。
- 驗證:使用者錄影(client 2012×1432 / 1976×1432,倉庫不在資料夾)三子頁逐格對齊;13 格滑鼠說明框名稱與版面對照一致
  (`core/test/stash/annotations.json`);預測框比實際底框約偏右下 2–5 px(Exile-UI 原式,不另校正)。

## 偵測:格子擬合(2026-11-26 起,取代按鈕列 OCR)
使用者 2026-11-26 裁定(方案 B):按鈕列 OCR + 依 client 高度推算座標的缺點太多(非 16:9 / UI 縮放 / 黑邊算錯整片偏掉、介面語言、
說明框蓋住按鈕列、OCR 漏讀、子頁只靠約 15 灰階的亮度差)。改成**把版面表本身當錨點**:碎片頁每個格位都畫成固定的深色方框(數量 0 也畫)。

`main/src/ocr/stash-scan.ts` `StashScan`(預設每 1 秒;不用 WinOcr,與褻瀆 / 符文共用擷取):
1. 擷取遊戲 client,取**搜尋範圍**(core `detect.ts` `stashSearchClientRect`:x「黑邊 − 5% 高」起寬 70% 高、y 10%–85% 高;
   使用者框過 `stashRegion` → 那塊各邊外擴 10%,只當先驗)的灰階縮圖;與上次相同 → 不算。框選層目標 `stash` 沒框過時顯示預設 `defaultStashRegion`。
   舊版存的「按鈕列」區域(高 < 0.25 × client 高,`isLegacyStashRegion`)當成沒框過,改用預設範圍,擷取 log 註明。
   自訂區域寬度上限 = client 高,從「黑邊 − 5% 高」與框的左緣取右邊那個起算(超寬螢幕從最左邊框起也找得到)。
2. 顯示中先以快取的格子位置驗證(core `fit.ts` `scoreGrid`,一次評分,便宜);分數 ≥ `minFitScore`(一般 0.4、綢帶 0.8)就沿用。
   被我們自己的徽章遮罩擋到看不到的格不算(分子分母都不計;名稱開時兩行徽章撐到格寬、會蓋住格子左右兩邊)。
   「看不到」只限每條邊都被遮或在影像外;看得到但內側太亮 = 沒對上(否則換頁 / 關倉庫後只剩碰巧又暗的幾格計分,舊徽章卡在畫面上)。
   **顯示中一律不重搜**:驗證不過 = 一次沒對上(游標停在格上維持,否則連續 2 次收起,熱鍵模式不在這裡解除);
   收起後下一個 tick 才在沒有自己徽章的畫面上重找(帶著徽章重搜只剩上緣可看,實測整片偏 17–52 px)。代價:換子頁要先收起再出現(驗證不過 2 個 tick + 收起後用設定間隔重找,不套 3 秒閒置下限 = 預設約 3 秒)。
   顯示中 client 大小改變 → 立刻收起,下一個 tick 以新高度重找。
3. 沒顯示時整個擬合(`fitStashGrid`):對「一般 / 綢帶」兩份版面,搜尋換算高度 H(格長 = `cellBox(H)`;常駐掃描只搜先驗 ±8% `STASH_FIT_SIZE_RANGE`,
   PoE1 介面只隨 client 高度縮放)與第一格位置,讓每格落在方框上:
   - 一格的分數 = 方框內側(深藍,灰階約 5–15)比外側(格間底色約 35–50)暗多少,看上緣右 2/3、右緣上 2/3、左緣中段三段**取最小**
     (避開左上數量白字與下緣我們自己的價格徽章;內側太亮(圖示蓋到邊)的邊不算、至少要兩邊);≥ 12 且內側 ≤ 30 算對上。
   - 版面分數 = 對上的格數比例 − **鄰位**(每格上下左右隔一格、不與任何格重疊的位置)對上的比例:綢帶只有 10 格,不扣鄰位的話任何整齊的格子都對得上。
   - 門檻 `minFitScore` = max(0.4, 8 / 格數)(綢帶 10 格要 0.8:0.4 = 4 格在隨機格子畫面 / 聖甲蟲頁上會碰巧對上);兩份都過時取「對上格數」多的。
   - 擬合 / 驗證都略過碰到遮罩(`GrayImage.masks`,我們自己的徽章 / 價值卡)的邊條;搜尋時看不到的格算沒對上(排除會讓錯位置分數虛高)。
   - 粗搜(位置每格長 1/8、只看 14 格)→ 細修兩段(位置每 1/3 步、縮放每 0.4% → 逐像素、縮放 ±0.2%)。
   - **預檢**(`quickReject`):先只用先驗格長粗搜一次,取樣格分數都低於門檻 × 0.6 → 直接回 null(倉庫沒開時每次擷取都會跑)。
   - 擬合到的格位框比 Exile-UI 公式框偏右約格長 4.5%(fixture 量到),輸出時減回去(`FORMULA_DX`),數字模板裁切區與徽章位置都沿用公式框慣例。
   耗時(本機,搜尋範圍大小):1080p 倉庫開著約 0.19 秒、4K 約 0.2 秒;倉庫沒開(預檢擋下)1080p 約 0.013 秒、4K 約 0.03 秒(合成雜訊,真實遊戲畫面待量)。都在 main 執行緒。
4. 送出 `show` 帶 `grid {H, x, y}`(client 實體像素);renderer(`stash-view.ts`)、游標(`stash-cursor.ts`)、讀數量都以 `gridRects` 還原格框,
   數字模板依 `grid.H` 縮放。log 一行 `[stash] 擬合:<子頁>,分數 一般 x / 綢帶 y,… 第一格 …(舊公式 …)`,可直接比對新舊位置差多少。
5. 沒對上:游標停在已顯示子頁的**格子上**(`StashCursor.onCell()`;遊戲說明框只在游標停在物品格上才出現)→ 維持(不重搜),
   但連續最多 `STASH_HOLD_LIMIT` = 5 次,之後照常累計;對上時歸零。否則連續 2 次才收起。顯示中 / 熱鍵等待時記一行 `[stash] 沒對上倉庫格子…`(30 秒一次)。
   疊層顯示中沒對上時作廢差分基準 → 下一 tick 一定重算;沒顯示時照常記基準,畫面靜止不重算。
   - 「異能」頁:兩份版面都對不上 → 不畫(與舊行為相同)。
   - 驗證:`core/test/stash-fit.test.ts`(F1–F9:3.29 / 3.30 真實擷取、縮放 0.75–1.11、左右黑邊、平移、資料夾下移、蓋住三成、負樣本、空面板)、
     讀數量用擬合格框 52/52 與原本相同。綢帶頁沒有真實截圖(門檻未驗)。
6. host-config 還沒送到 main 前不掃描(`enabled: hostCfg != null && …`;否則 PoE2 使用者啟動空窗也會擷取 + OCR)。
7. **沒顯示時放慢**(2026-10-15 使用者裁定):疊層沒顯示(不在倉庫 / 還沒對上格子)時 tick 間隔 = max(設定間隔, `STASH_IDLE_INTERVAL_MS` 3000 ms);
   顯示中照設定間隔,偵測到倉庫後下一個 tick 起立刻回到設定間隔(最壞開倉庫後約 3 秒才出現疊層)。
8. **擷取全黑時不掃描**(2026-10-15 效能審查):overlay `screenshot()` 因「全黑」鎖存時(全螢幕獨占,overlay 本來就畫不出來;`overlay-shot.ts`)
   擷取只會走每次卡 main 300–480 ms 的 getSources → 被擋原因 `capture-black`(暫停類,疊層不收;計入 `blockCounts`),不擷取;
   保底重看不晚於鎖存剩餘時間(`blackLatchRemainingMs`),遊戲 attach(`clientCapture.reset()` 後 `poke()`)/ 視窗位置大小改變(`wake()`)/ 30 秒期滿後恢復。
   進入 / 離開各記一行 `[stash] 暫停:capture-black…` / `[stash] 繼續掃描`。褻瀆 / 符文行為不變。

**綢帶頁錯開半格(2026-12-23 修,使用者實機錄影:綢帶 10 格裡 6 格「?」)**:記錄印「第一格 190,510」,正確是 225,512(當天三次都一樣)。整片偏左 35 px,
數字右半被裁掉 → 105 / 128 / 67 / 99 / 29 疑似漏讀、108 低分;更糟的是 63 讀成 6、117 讀成 1 直接算進總價。數字模板沒有問題:同一畫面放回正確位置 10 格全對。
原因:位置只依「平均對比」排名;錯開時預測框的邊落在圖示上,內側太亮的邊不算、外側的亮圖示讓剩下的邊對比更大 → 錯位置(對上 0.80)贏過正確位置(1.00)。
改法(`fit.ts` `sumAt` 的 `edgeW`,只有綢帶):排名用的對比再乘「內側夠暗的邊 / 看得到的邊」的平方;對上格數的算法、門檻與 `scoreGrid` 驗證不變,一般頁結果逐一相同。
錄影 4 張 × 4 種大小 × 銳化 × 6 種明暗 = 192 組,差 > 6 px 的由 79 組變 0 組。一般頁也乘的版本量過:對得更準,但對上的分數變低(原生 0.67 → 0.63)、離門檻更近,不採用。
**不採用**:改用「對上格數」排名(一般頁會偏 8 px 以上)、降低對比上限(綢帶偏 6–13 px)。測試 `core/test/stash-threads-fit.test.ts`(fixture `qty/threads-video-1440.png` = 錄影裁出的 10 格區域,不進模板訓練)。

## 游標與說明框
遊戲說明框畫在格子附近,overlay 在遊戲上層會蓋住它。`main/src/stash-cursor.ts`:只在「疊層顯示中 + 遊戲前景」時每 80 ms 讀
`screen.getCursorScreenPoint()`(換成實體像素),換格才送 `stash-cursor`;renderer 只留那一格、放大並帶全名。不裝鍵盤滑鼠掛鉤、不送任何輸入。

## 呈現(照符文塑形徽章)
`renderer/src/web/overlay/StashPrices.vue` + `stash-view.ts`:徽章貼在格子下緣、格寬內置中;外觀沿用 `.rs-badge`、`config.ocrBadgeStyle`
的 `--badge-*` 變數與三段價格色(`badgeStyleVars(…, 'stash')`);門檻 `stashThresholds`(混沌石,預設 5 / 50);≥ 1 神聖石改神聖石。
價格單位:混沌石 **C**、神聖石 **D**(2026-10-14 使用者指定,兩語相同)。名稱那一行 = 辨識檢視(`stashShowNames`,預設開)。
設定在 **設定 › 倉庫**(2026-11-18 設定重整:倉庫相關集中一頁,自動辨識頁只在 PoE2;2026-10-14 ~ 11-18 曾在「自動辨識」):倉庫頁頂端是倉庫價格的熱鍵唯讀列,接著共用 OCR 卡片(`OcrSharedSection.vue`)、
「倉庫價格」卡片(顯示方式為兩張選項卡)與「徽章外觀」(字體 / 大小 / 外框與 PoE2 共用 `ocrBadgeStyle`;價格門檻改綁 `stashThresholds`,單位 C,預覽顯示 C / D);褻瀆 / 符文卡片只在 PoE2。
倉庫價格卡片與褻瀆 / 符文**同一個元件** `OcrScanSection.vue kind="stash"`(2026-10-14 統一樣板;差異在 `settings/scan-card-specs.ts` `SCAN_SPECS.stash`:
統計 = `Host.stashStats` 每 2 秒輪詢、區域清除鈕 =「還原預設」、沒框過顯示預設搜尋範圍(倉庫面板);台服警告在 `#top`、顯示物品名稱 `stashShowNames` 在 `#extra`;
`stash-*` data-setting 錨點不變)。舊的 `StashPricesSection.vue` 已刪除。懸浮選單的開關列(PoE1)也可直接開關倉庫價格與格子名稱。

## 熱鍵(2026-10-14 使用者補充)
`hotkeyStashToggle`(暫停 / 繼續倉庫價格)與 `hotkeyStashRegion`(框選倉庫 OCR 區域),預設空,在「熱鍵」總表的「自動辨識」組(PoE1)編輯。
路徑同符文塑形:Config → host-config → `shortcut-actions.ts`(`stash-toggle` / `stash-region`,只在 overlay + PoE1 註冊;暫停熱鍵另要 `stashPricesEnabled`;
遊戲保留鍵不註冊)→ `Shortcuts.ts` → `StashScan.toggleUserPause()`(暫停 = 立刻送 `hide` 收掉疊層、block `user-paused` 不排計時器;繼續 = 立刻 `poke()`)
+ 右下角通知「倉庫價格:已暫停 / 已啟動」(`scanToastMessage` kind `stash`);框選熱鍵送 `ocr-region-pick { target: 'stash' }`。兩者都不送任何按鍵。

### 熱鍵顯示模式(2026-10-15)
設定 › 倉庫 › 倉庫價格「顯示方式」= `stashTriggerMode`:`auto`(預設;舊設定檔 / 壞值也是 auto)= 上述一直偵測;`hotkey` = 平常**不擷取**,按 `hotkeyStashToggle` 才偵測。
- 設定走 Config → host-config(`HOST_CONFIG_IMMEDIATE_KEYS` 與 main `scanConfigKey` 都有這欄,守門 `renderer/test/host-config-sync.test.ts`)→ `StashScanConfig.triggerMode`。
- `StashScan` 的 `armed`:hotkey 模式沒 armed → `stashBlock` 回 `not-armed`(判斷在 `user-paused` 之後;屬停止類 = 收疊層、不排 tick、0 擷取)。
- `arm()`:armed、清差分基準與使用者暫停、立刻 `poke()`;armed 期間沒顯示也照設定間隔(不套閒置 3 秒下限)。
- 解除:疊層收起(倉庫關掉 = 連續沒對上格子、再按熱鍵、或停止類原因)時自動解除;**判不出目前子頁的暫時收起不解除**(code review:一個 tick 判不出就要再按太嚴),比照沒偵測到倉庫由下述 miss 累計;
  **顯示模式改變(hotkey ↔ auto)一律解除**(`syncTriggerMode`:host-config 的 `poke()` 與每個 tick 開頭;auto 的收起不解除,否則切回 hotkey 時殘留 armed 會沒按熱鍵就擷取並跳提示);arm 後連續 `STASH_ARM_MISS_LIMIT`(3)個 tick 沒顯示(沒對上格子 / 畫面沒變 / 不是碎片頁)→ 解除;這次 arm 後**顯示過**倉庫(= 關倉庫,2026-11-26 起位置驗證不過的收起不在當下解除)→ 安靜解除,**從沒顯示過**才 `onArmMiss` → main 右下角提示「倉庫價格:沒有偵測到倉庫」(`stashArmMissToastMessage`,跟 `uiLanguage`)。
- 熱鍵(`main.ts` `onStashToggle` → `stashHotkeyAction(enabled, mode)`):auto = 暫停 / 繼續(不變);hotkey = `StashScan.hotkeyPress()`(沒顯示 = arm、顯示中 = 收起並解除,不另外通知);
  功能關著 = 照舊送 `stash-enable`,hotkey 模式另外先 `arm()`(設定送達前 `stashBlock` 仍是 `disabled`,armed 保留到 host-config 的 `poke()`)。
- 狀態列:`not-armed` =「等待熱鍵(熱鍵)」;`capture-black` =「擷取全黑(獨占全螢幕)」。
- 測試 `main/test/stash-hotkey-mode.test.ts`(K1–K6、K8、K9 模式切換 / 子頁判不出)、`renderer/test/stash-trigger-mode.test.ts`(K7)。

## 只支援國際服(2026-10-15 使用者裁定)
台服(`realm` tw)時 main `StashScan` 完全不掃描(不找格子、不讀數量):`stashBlock` 回 `not-intl`(收掉疊層、不排計時器);
host-config 帶 `realm`(`HOST_CONFIG_IMMEDIATE_KEYS`、main `scanConfigKey` 都有 → 切換時立刻 poke)。設定 › 倉庫 › 倉庫價格狀態「只支援國際服」(`ppz.stash.status_not_intl`),
懸浮選單倉庫列在台服停用並顯示同樣說明(`ppz.menu.stash_tw`)。測試 `main/test/stash-scan.test.ts` S21、`renderer/test/stash-value.test.ts` V16。

## 價格
`usePoeninja().priceOf(refName)`;poe.ninja 類別 Fragment 原本就有,綢帶在 3.30 新類別 **`Thread`**(2026-11-18 加進 `NINJA_CATEGORIES`,錄製檔 `core/test/recordings/ninja/exchange_Thread.json`,Covens 聯盟)(Scarab 2026-11-08 因 3.30 移除而不抓)(曾為不滅之火補 `AllflameEmber`,刪除不滅之火時一併撤回)。層顯示時 `queuePricesFetch()`。

## 倉庫價值(2026-10-15,讀堆疊數量)
設計稿 `StashValue`(https://claude.ai/artifact/8G1wDzZxwYDtEMv3KU7U81)。設定 › 倉庫 › 倉庫價格「讀取堆疊數量並計算總價」`stashReadQuantity`(預設開;
在 `HOST_CONFIG_IMMEDIATE_KEYS` 與 main `scanConfigKey`)。

- **判讀(core `src/stash/quantity.ts`,純函式)**:不用 WinOCR(研究:拼圖法 57–77%)。裁切 x = 格 x − 3、寬 = 格寬 × 0.85,y = 格 y、高 = 格高 × 0.65 →
  依 client 高把裁切區面積平均縮放到模板基準(1125)→ 白色程度 `max(0, min(R,G,B) − (max − min) − 100)` → **描邊過濾**(下述)→ 11×15 數字模板 NCC(積分影像算視窗平均 / 變異、
  只算非 0 像素、模板交錯排列)≥ 0.5 候選、NMS → 最強者為錨同列 ±1 px、間距 7–12 px 串接最多 3 位 → 門檻:每位 ≥ 0.6、與次佳差 ≥ 0.05、
  **低分(最低位 < 0.70)時次佳差須 ≥ 0.15**(使用者 2026-10-15 選「放寬一點」)、開頭非 0、**單獨的「0」→ null**(堆疊數不可能是 0)、
  漏讀檢查(① 末位右側純白像素 ≥ 4;② 首位前 / 末位後一個字距的筆畫帶白色程度 ≥ 串接數字最少者 × 1.3 —— 縮放 / 模糊後 ① 抓不到「87 只讀到 8」;
  ① 的檢查區超出裁切區(三位數頂到右緣)時改看往右多 8 基準像素的延伸裁切區,三位數另在延伸區做 ② 的右側檢查 → 4 位數堆疊回不確定;延伸區超出影像 = 不確定)。
  沒有候選 = 空格;**裁切區超出影像 = null(`outside`)**。寧缺勿錯:任何一項不過 → null(徽章只顯示單價 +「?」、不計入總價)。
  回傳數字帶 `band`(數字列 ± 2、左緣到末位右側再一位)給掃描判斷「徽章有沒有蓋到數字」。
- **描邊過濾(2026-10-15,`outlineGate`)**:遊戲數字是白字 + 黑色描邊,聖甲蟲等圖示的白 / 銀色塊旁邊沒有接近黑的像素。白色像素周圍(基準像素)最亮通道的最小值 m
  < 90 照舊、90–180 線性減弱、≥ 180 歸 0;比對用的白色程度看 3×3,RGB(漏讀檢查 ① 純白像素、訓練連通元件)看 5×5(粗筆畫中心離描邊 2 像素,3×3 會把真的漏讀位數濾掉);
  漏讀檢查 ② 的筆畫量用過濾前的 `ink`。掃參數(舊截圖 + 原生擷取 + 糊化 σ 0.6 / 1.0 + 放大 1440,只用舊截圖訓練):全部情境錯 1 → 0、不確定 46 → 42、留一 0 錯;
  **硬門檻**(m < 60 才算)在原生畫面最好,但糊化 σ 0.6 就 29 格錯(描邊變淺 → 筆畫被切斷),**不可改回硬門檻**;暗度 60–70、RGB 也用 3×3、不用 `ink` 都會多出高信心錯。
  原生擷取加進訓練沒有好處(反而出現高信心錯),只當驗證 fixture(V19)。
  **被遮罩的像素當成暗**(2026-10-15 H3,採用):算 m 時我們徽章蓋住的像素 = 0(可能是描邊),不削弱旁邊的筆畫;遮罩蓋到數字帶的格本來就直接 `masked`,行為一致。
  V1–V19 數字全部不變(模板逐位元組相同),測試 V20「被遮罩的鄰居當成暗」。
  **裁切區邊緣補邊**(四周多取 `outlineRgbRadius` 基準像素算描邊再裁回):**已評估、不採用**。重產模板後 V1 全模板 169 / 0 / 6、留一 167 / 0 / 8、σ 0.6 / 1.0 錯 0 不確定 6 / 16、
  1440 169 / 0 / 6 都不變,但 V18 112 / 0 / 3 → 111 / 0 / 4(多 #58 8)、V19 170 / 0 / 5 → 169 / 0 / 6(多聖甲蟲 #24 100)= 不確定合計多 2。
  V20「不補邊」鎖住現況:與往右延伸裁切區的差異只在右緣(126 像素,全在最右 2 欄)。
- **模板** `data/poe1/stash/digit-templates.json`:`node scripts/build-stash-digit-templates.mjs`(`--check` 只比對)由 `core/test/stash/fixtures/qty/`
  (使用者 2000×1125 截圖裁左側 700 px + 人工判讀 `truth.json`)產生,數字連通元件數 = 真值位數的格才採樣;記來源截圖 sha256、逐位元組可重現;
  MANIFEST 前綴 `data/poe1/stash/digit-templates.json`(不手改)。數字 9 只有 3 個樣本。補截圖:放進 fixture、補 truth、重跑腳本。
  第二批(2026-10-15,`truth.more`):`scarabs2-1125.png`(使用者全螢幕 webp 有損截圖裁左側 700 px,無徽章)**只當驗證 fixture**(`train: false`):
  加入訓練後 V1 不確定 7 → 9、V5 6 → 8、本張 4 → 5,且 V4「87 截掉 7 的右半」變成讀出 8(錯讀)→ 不採用;這張的 115 格數量與第一批逐格相同(沒有新的數字樣本)。
  要真的改善需要**原解析度(2560×1440)無損 PNG**整頁截圖。
  第三批(2026-10-15,`core/test/stash/fixtures/qty-native/`):使用者以「存下倉庫擷取畫面」存的原生 2560×1440 格子區(聖甲蟲 115 + 一般 60,人工逐格確認),
  **只當驗證**(V19):描邊過濾前 正確 168、錯 0、不確定 7;之後 170 / 0 / 5(剩聖甲蟲 49、39、19 —— 原生解析度的低分;7 —— 圖示緊貼的漏讀檢查;一般 1 —— 同)。
  第四批(2026-11-24,使用者回報「不精準」):0.3.17 實機 3.30 一般頁擷取 `qty-native/general-330-1440.png`(52 格)裡 **39 被讀成 30 並算進總價**(0.64 / 差 0.21),錄影的綢帶頁 79 / 99 / 29 的 9 也被看成 0。
  原因:「9」只有 3 個訓練樣本。改成原生擷取裡 `qty-native/truth.json` `trainDigits`(目前 `[9]`)列的數字也進訓練(9 的樣本 3 → 9;腳本把原生畫面縮到基準高再取樣)。
  結果:新擷取 51 / 0 / 1(剩空虛斷片的 1,漏讀檢查)、原生 175 格不確定 5 → 2、錄影綢帶頁 10 格全對、含原生樣本的留一驗證錯 0(V21);代價:第二批有損截圖的 19 由讀對變不確定(3 → 4)。
  **不採用**:原生全部數字都進訓練(舊截圖不確定變多)、0 也進訓練(留一 19 → 10 錯)。還沒有綢帶頁的原生擷取(只用錄影驗證)。
  注意:原生聖甲蟲組、第二批(V18)與訓練樣本 A 是同一批實物(同樣的 49 / 39 / 19),原生組的 9 進訓練後 V18 / V19 對「9」不再是獨立估計(第三批「只當驗證」只對 9 以外成立);獨立性看 V21 N5 的留一驗證。
- **漏讀檢查 ① 的物品例外(2026-11-24 使用者裁定)**:`QTY_RESID_EXEMPT`(目前只有 Fragment of Emptiness)的格略過 ①、② 照舊;`readCellQuantity` 的 `refName` 由掃描 / 自測傳入。
  空虛斷片圖示的白色斜光緊貼「1」,末位右側有 8–14 個純白像素;真的下一位「5」(15 / 25 / 35)也只有 4–6 個、都在上半部 → 沒有通用門檻可分,只能逐格加。
  已知限制:這格堆到 10 以上且第二位沒成為候選時會少讀一位。測試 V22。
- **準確度**(以下為描邊過濾前;之後 全模板 169 / 0 / 6、留一 167 / 0 / 8、1440 169 / 0 / 6、σ 0.6 錯 0 不確定 6、σ 1.0 錯 0 不確定 16、第二批 112 / 0 / 3)
  (175 格 + 合成空格 14;2026-10-15 低分門檻 < 0.70 且次佳差 < 0.15 後):全模板 正確 168、錯 0、不確定 7(改前 169 / 0 / 6);
  留一驗證 正確 166、錯 0、不確定 9(改前 166 / 1(19 → 10 @0.693/0.123)/ 8);放大到 1440 高 正確 169、錯 0、不確定 6(改前 170 / 0 / 5);
  空格 14 / 14;高斯 σ 0.6 錯 0、不確定 8;σ 1.0 錯 1(11 → 14 @0.718/0.226,不標高信心;較嚴的 < 0.72 / 0.23 擋得到但不確定約翻倍,使用者選放寬)、不確定 14。
  第二批驗證 fixture:正確 111 / 115、錯 0、不確定 4(31 低分;右側單獨欄 7 / 87 —— 灰白聖甲蟲圖示緊貼 / 疊在數字上,漏讀檢查擋下;20 低分)。
  耗時:聖甲蟲 115 格(1440)Node 約 30–40 ms;Electron 暖機後 13 ms(一般)/ 28 ms(聖甲蟲)(測試門檻 < 200 ms 只防退化)。
  `npx electron main/dist/main.js --stash-selftest <png> [--out <png>] [--stash-subtab=…]` 印每格讀數 / 準確度(同資料夾有 `truth.json`)/ 耗時並輸出標註圖。
- **掃描(main `StashScan`)**:判定子頁後在同一張擷取讀;第一次顯示讀全部格,之後每格以簽章(數字區 4 條直帶白色程度)比對,變了才重讀那一格;
  游標停在格上(遊戲說明框 / 游標上的物品)不讀。事件 `stash-scan-result` 的 `show` 帶 `quantities`(0 = 空格、null = 讀不到)與 `qtyMs`;數量變了再送一次同子頁的 `show`。
  計數 `qtyRuns / qtyCells / qtyPeeks / qtyCursorSkips / maskWaits` 只 `++`;`stash-stats` 多 `lastQtyMs`、`qtyCells`。
- **我們的徽章蓋住數字**:擷取截得到 overlay。疊層走 `useScanLayer`(遮罩 source `stash`,每個事件 ack,main `drawPending` 等 ack 才擷取);
  遮罩蓋到**數字帶**(上次讀到的數字列;沒讀過 / 空格 = 整個裁切區)的格不讀、沿用舊值(裁切區內其他地方的遮罩:像素不算、讀的時候一併遮掉);
  蓋到的格露出部分變了(同一組遮罩比上次被遮時的簽章;剛被蓋住 / 遮罩換位置時比上次乾淨讀數的字形 NCC < 0.97,徽章陰影變暗不算)→ 送 `peek`
  → renderer 暫時收起格子徽章 → ack 後**延後一個遮罩保留期**(`MASK_LINGER_MS` + 50 ms)才重看(`maskReported`;其他遮罩報告不插 tick)→ 乾淨畫面重讀
  → 送不帶 peek 的 `show`(等太久才放棄:至少 3 tick 且超過 `STASH_PEEK_TIMEOUT_MS` = 1.8 秒)。切換子頁時畫面上還有舊子頁的徽章 → 同樣先 peek。
  **游標換格**(`stash-cursor` 沒有 ack,renderer 只畫停的那格 ↔ 畫回全部):main `cursorMoved()` → **固定等滿 `MASK_LINGER_MS`(300 ms)** 才讀數量
  (code review 第 2 輪:換格前就在路上的舊報告分不出來,不因收到報告提早解除;改用 cursor 序號要動三個掃描層共用的遮罩回報器,不划算)。
  **防 peek 循環**(第 2 輪):peek 重讀出的值與舊值相同 = 字形比對誤判(例如陰影)→ 該格停止字形比對,剛被蓋住時直接以被蓋住的狀態為新基準;
  連續 2 次 peek 重讀沒讀到新數量也停止;乾淨讀到不同的值才恢復(子頁變更 = 狀態重建)。
  像素區右界含延伸裁切(`extW` × k):否則最右欄的三位數延伸區出界 → 永遠不確定(selftest 同改)。
  顯示名稱時(兩行徽章約 30 px)徽章實際蓋到數字(數字在格子上 55–65%),一般 / 聖甲蟲每格都算蓋住 → 數量只能靠露出部分的變化觸發 peek;
  一行徽章(不顯示名稱)一般頁 1125 / 1440 高 0 / 60 格算蓋住。
- **呈現**:徽章 = 小計(三段色 / C・D 依小計);空格不畫(停格時畫);停格明細卡(單價 / 數量 / 小計);倉庫面板**底部**「本頁價值」卡(總計 C、≈ D、已讀 / 未讀格數;
  `stashValueCardPos`:格子區下方的面板框飾之下、搜尋列上方的空白帶,1440 基準 y 1066–1146、x 24–864,跟著資料夾偏移,兩行、高寬受限;
  2026-10-15 使用者實機回報原本放在面板右緣外會蓋住倉庫頁籤清單);共用狀態 `renderer/src/web/overlay/stash-value.ts` → 懸浮選單「倉庫本頁價值」列。台服沒有價格 → 不顯示價值卡。
  **未計入總價的標記**(2026-10-15 使用者要求):`stash-view.ts` 徽章 `mark` = `qty-unknown`(數量讀不到)/ `no-price`(有數量但沒價格;讀取中不算)→
  徽章左側警示色圓角標記「?」/「無價」(N/A)+ 虛線框(`.st-mark` / `.st-flagged`,顏色 `var(--badge-warn, var(--warn))`),停格明細卡寫「數量未讀取 / 沒有價格,未計入總價」;
  本頁價值卡加「數量以畫面辨識,可能讀錯…」說明與「未計入 N 格(數量未讀 a、無價 b)」(`stashPageValue().excluded` = unknown + noPrice)。
  **價值卡拖曳(2026-10-15)**:設定 `stashValueCard: {x,y} | null`(null = 上述預設帶);懸浮選單開著時(overlay 可互動)卡片出現把手可拖,放開才寫設定、顯示時夾回;選單價值列有「還原位置」。
  卡片可能被拖到格子上 → **`peek` 期間價值卡也收起**(不進遮罩回報,拖曳中例外),peek 結束再出現(code review;否則那幾格永遠讀不到數量)。
  **徽章擺法(2026-10-15,依名稱開關;`layoutStashBadges` 省略 `placement` 時由 `showNames` 決定)**:原生 1440 聖甲蟲頁徽章高 > 格高 35%,`current`(底邊貼格子下緣往上長)每格都蓋進數字帶 → 讀數量 115 / 115 格要 peek。
  - 名稱關(單行,只有價格)= `STASH_BADGE_PLACEMENT` = `below`:上緣 = 數字帶下緣 + 遮罩外擴 3 CSS px、往下長 → 自己的數字帶 0 / 115、他格數字帶下緣擦邊 12 格。
  - 名稱開(兩行約 31 px)= `STASH_BADGE_PLACEMENT_NAMED` = `current`(使用者裁定):`below` 往下長會壓到下方格子的數字帶 93 格(`renderer/test/stash-value-card.test.ts` 鎖數字,不採用的依據),改回格內底邊往上長、讀數量時照舊 peek。
  `fit`(限高 0.33,仍 98 格擦邊)保留比較。
- **待使用者實機確認**:2560×1440 一般頁的數量與總價、移動物品後更新(含 peek 時徽章短暫收起的觀感)、停格明細;準確度不足時請補原解析度 PNG 再調模板。

## 除錯:存下擷取畫面(2026-10-15)
實機上有些格「讀到正確數字但信心不足」被標「?」時,用**程式實際擷取到的原解析度畫面**重訓數字模板(`core/src/stash/quantity.ts`、
`scripts/build-stash-digit-templates.mjs` → `data/poe1/stash/digit-templates.json`)。
- 入口:設定 › 記錄「存下倉庫擷取畫面」(只有 Electron 視窗;`Log.vue`,結果文案 `settings/stash-dump-view.ts`)→ IPC `stash-dump`(invoke、`preview: false`)→ `StashScan.requestDump()`。
- 時機:**下一次顯示中、會讀數量的擷取**(游標停在格上 / 剛換格的 tick 跳過,與讀數量相同);讀完那一格的數量後存,JSON 的讀數 = 這個 tick 的結果。
  停止原因(停用 / 不是 PoE1 / 台服 / 暫停熱鍵 / 非 overlay / 沒有遊戲視窗)、疊層沒顯示、「倉庫價值」關閉 → 立刻回原因;
  掃描暫停中(設定視窗開著 / 遊戲失焦 —— 從設定頁按一定是這種)等 30 秒(`STASH_DUMP_WAIT_UI_MS`):關掉設定回到倉庫後下一個 tick 存;否則等 3 秒(`STASH_DUMP_TIMEOUT_MS`)。等待中再按 = 同一個請求;疊層收起 → `not-showing`。
- 內容(`main/src/ocr/stash-dump.ts`,存在 `userData/logs/`):`stash-capture-<YYYYMMDD-HHmmss>-<子頁>.png` = 讀數量那一塊 `cap.pixels`(所有格的數字裁切區外框 + 右側延伸 `QTY_PARAMS.extW`,原解析度 BGRA → `nativeImage` 無損 PNG,**沒有**遮罩填色,徽章照原樣在畫面上);
  同名 `.json` = 版本號、client 尺寸、擷取偏移、像素區原點 `origin`(擷取影像座標)、子頁、格子位置 `grid`、`baseClientH`、遮罩矩形、每格 `rect` / `crop`(像素區座標)/ `value` / `pending` / `why`(讀不到的原因、讀到的字、分數 / 差)。
  存完寫一行 `[stash] 已存擷取畫面 <檔名>`。
- 清理:記錄檔的 `purgeOld` 只認 `exile-appraiser-<日期>.log`;啟動時另以 `isStashCaptureFile` 跑一次 `LogFileWriter.purgeOld`,刪 7 天前的擷取檔。
- 效能:沒按時只多 `dumpReq` 一個 null 判斷;測試 `main/test/stash-dump.test.ts`、`renderer/test/stash-dump.test.ts`。

## 測試
3.30(2026-11-18):`core/test/stash-330.test.ts`(T1–T3 版面;T5–T8 按鈕與子頁 2026-11-26 隨按鈕 OCR 刪除)、`core/test/ninja-thread.test.ts`(T10)、`main/test/stash-threads-scan.test.ts`(T9)、`renderer/test-vue/stash-threads-mount.test.ts`(T11)。
`core/test/stash-quantity.test.ts`(V1–V6、V14 code review:4 位數 / 單獨 0 / 超出影像 / 已知錯讀;V18 第二批、V19 原生擷取)、`main/test/stash-quantity-scan.test.ts`(V7 / V8 / V13 / peek;code review:游標換格競態、peek 時序與放棄、陰影不算變化、數字帶)、`renderer/test/stash-value.test.ts`(V9 / V10 / V13)、
`renderer/test-vue/stash-prices-mount.test.ts`(V11)、`renderer/test-vue/float-menu-mount.test.ts`(V12);
`core/test/stash-layout.test.ts`(S1–S4c)、`core/test/stash-fit.test.ts`(格子擬合 F1–F9;`stash-detect.test.ts` 與按鈕列 OCR 快照 2026-11-26 刪除)、`main/test/stash-scan.test.ts`(S8–S12c、S9e–S9g、S19 暫停熱鍵)、`main/test/shortcut-actions.test.ts`(倉庫價格熱鍵)、`renderer/test/stash-prices.test.ts`(S13–S17,含 S14d 單位 C / D;S20 統一樣板)、`renderer/test/settings-ia.test.ts`(自動辨識頁兩代顯示)。

## 實機確認
- **已確認(2026-10-14,使用者 2560×1440、倉庫不在資料夾)**:繁中介面與英文介面的一般 / 聖甲蟲子頁都出現徽章與價格;滑鼠停格只留該格;倉庫頁在資料夾內;自訂 OCR 區域框選。
  過程中修了兩個只在實機出現的問題:掃描條切到倉庫頁籤字(上緣改 170)、英文小型大寫字(比對改不分大小寫)。
- **超寬螢幕黑邊(2026-11-09)**:遊戲畫面比 12:5(2.4:1)寬時 PoE 左右補黑邊,倉庫貼著遊戲畫面左緣。
  `core/src/stash/layout.ts` `stashLeft(w, h)` = max(0, round((w − h × 2.4) / 2))(Exile-UI `oGamescreen` 同式,那邊是選項、這裡一律套用),
  按鈕列 / 掃描範圍 / 每格 / 游標 / 價值卡全部右移這麼多;≤ 2.4:1(16:9、21:9)為 0 = 行為不變。依據:使用者 32:9 縮圖遊戲畫面 ≈ 2.40:1;
  **待使用者實機確認**。測試 `core/test/stash-ultrawide.test.ts`、`main/test/stash-scan.test.ts` S22、`renderer/test/stash-prices.test.ts` S22。
- **3.30 待使用者實機確認(2026-11-18)**:一般頁 52 格與綢帶頁 10 格的徽章位置、一般 ↔ 綢帶切換時疊層跟著換、一般頁第 6 列第 1 格是「黑帆船」、
  綢帶頁的堆疊數量(2026-12-23 錄影畫面 10 格全對,修正格子錯開後待實機再看一次;還沒有綢帶頁的原生擷取)、第三顆按鈕「異能」位置(照間距推)。
- **待確認**:格子擬合在真實遊戲的其他解析度 / 非 16:9 / 200% 縮放(使用者 2026-11-26 提供 3840×2160 200% 截圖,原檔待放進 fixture)。說明框遮住按鈕:使用者判斷以目前辨識速度幾乎不會發生,不另處理(保留維持上限 5 次的保護)。
