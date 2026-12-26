# 畫面辨識(OCR)

> 褻瀆揭露面板、符文塑形、PoE1 倉庫價格、徽章外觀、褻瀆 Tier 資料(規則 19–21 全文)。
> 2026-12-26 自 CLAUDE.md 原文搬出;精簡版守則與索引在 [../../CLAUDE.md](../../CLAUDE.md)。

## `core/src/stash/{layout,detect,fit}.ts` + `main/src/ocr/stash-scan.ts` + `main/src/stash-cursor.ts` + `renderer/src/web/overlay/{StashPrices.vue,stash-view.ts,stash-data.ts}`

**PoE1 倉庫價格疊層**(2026-10-14,Stash-Ninja 式,參考 Exile-UI MIT):碎片頁「一般」與 3.30「綢帶」(2026-11-18;poe.ninja 類別 `Thread`)每格疊 poe.ninja 價格(不滅之火 2026-10-14 使用者決定刪除、聖甲蟲 2026-11-07 因 3.30 移除而刪除,截圖留作數字樣本 `core/test/stash/fixtures/qty/truth.json` `samples`;單位 C / D)。

**物品身分靠固定版面**(`data/poe1/stash/layouts.json`,`scripts/sync-stash-layouts.mjs` 由 Exile-UI `[stash-ninja] tabs.json` 轉出,英文全名對 refName;換算 `cellRects` 與 stash-ninja.ahk 逐格相同;Exile-UI 寫錯的格子在腳本 `FIXES` 以 GGPK 為準,3.30 一般頁 Divine Vessel → The Black Barya;3.29 fixture 用凍結的 `core/test/stash/fixtures/layout-3.29.json`),**格子擬合偵測**(2026-11-26 使用者裁定,取代按鈕列 OCR:`StashScan` 在搜尋範圍(core `detect.ts` `stashSearchClientRect`)內以 core `fit.ts` `fitStashGrid` 讓版面表的格子落在畫面上的格位方框 → 子頁(一般 / 綢帶,異能對不上不畫)(綢帶的排名另乘「內側夠暗的邊比例」平方:10 格等距兩列,2026-12-23 錄影整片偏 35 px、63 讀成 6,測試 `core/test/stash-threads-fit.test.ts`)+ 格子位置 `StashGrid {H,x,y}`(client 實體像素;事件 `grid`,renderer / 游標 / 讀數量一律 `gridRects`,**不要再用 `cellRects(…, yOffset, stashLeft)` 自己推**);顯示中先 `scoreGrid` 驗證快取位置,不過才重搜;常駐掃描格長 ±8% + 預檢;輸出框減 `FORMULA_DX` 對齊公式框慣例;沒變不算;游標在格上沒對上 = 說明框蓋住 → 維持;不用 WinOcr);

游標換格(`StashCursor`,只在顯示中 + 遊戲前景每 80 ms 讀游標,不裝掛鉤)→ 只留那一格放大;呈現照符文徽章(`.rs-badge`、`badgeStyleVars(…, 'stash')`、三段色 `stashThresholds` 混沌石);設定 › **自動辨識** › 倉庫價格(2026-10-14 起與褻瀆 / 符文同一個元件 `OcrScanSection.vue kind="stash"`,差異在 `settings/scan-card-specs.ts`;`StashPricesSection.vue` 已刪除;暫停 / 框選熱鍵 `hotkeyStashToggle` / `hotkeyStashRegion` → `StashScan.toggleUserPause`,見 `docs/stash-prices.md`「熱鍵」;含搜尋區域框選 `stashRegion`(2026-11-26 起 = 格子大概範圍、外擴 10% 當先驗;null = 預設 `defaultStashRegion`,框選層目標 `stash`);自動辨識頁 2026-10-14 起兩代都顯示,PoE1 只放倉庫卡片 + 共用 + 徽章外觀(門檻改綁 `stashThresholds`),PoE2 只放褻瀆 / 符文) | 只 PoE1 + overlay + 國際服有價格;

細節 `docs/stash-prices.md`;**倉庫價值**(2026-10-15):`core/src/stash/quantity.ts` 數字模板讀每格堆疊數量(模板 `data/poe1/stash/digit-templates.json` 由 `scripts/build-stash-digit-templates.mjs` 產生、不手改),白字黑描邊過濾 `outlineGate`(柔性門檻,**不可改硬門檻**:糊化即大量錯讀;原生擷取 `core/test/stash/fixtures/qty-native/` 只當驗證 V19),徽章改小計 + 本頁價值卡 + `stash-value.ts` 給懸浮選單;疊層走 `useScanLayer`(source `stash`),徽章蓋到數字 → `peek`;設定 `stashReadQuantity`;新增會改變 `stashBlock` 的狀態記得 `poke()`;測試 `core/test/stash-{layout,detect}.test.ts`、`main/test/stash-scan.test.ts`、`renderer/test/stash-prices.test.ts`;**待使用者實機確認**位置 / 子頁切換 / 說明框 / 資料夾內;**價值卡拖曳**(2026-10-15):設定 `stashValueCard: {x,y} | null`(overlay 比例,null = 倉庫面板底部預設;`stashValueCardPlace`、共用幾何 `float-menu-geom.ts` `overlayPlace` / `overlayPosOf`),**只在懸浮選單開著(overlay 可互動,App.vue `floatMenuOpen` → `StashPrices` `interactive`)時可拖**,選單價值列有提示與「還原位置」;

徽章擺法依名稱開關(使用者 2026-10-15 裁定;`layoutStashBadges` 省略 `placement` 時看 `showNames`):名稱關(單行)= `STASH_BADGE_PLACEMENT` `below`(上緣放在數字帶下緣、往下長,2026-10-15 依聖甲蟲頁量測選定)、名稱開(兩行)= `STASH_BADGE_PLACEMENT_NAMED` `current`(below 會壓到下方格子數字帶 93 格,測試鎖數字;讀數量照舊 peek);`fit` 保留比較;peek 期間價值卡也收起(可能被拖到格子上);**熱鍵顯示模式**(2026-10-15,使用者要求):設定 `stashTriggerMode` `auto`(預設,自動偵測)/ `hotkey`(平常不擷取,`hotkeyStashToggle` 按下 `arm()` 才掃描;倉庫關掉 `hide()` 自動解除(判不出子頁的暫時收起不解除、由 miss 累計)、arm 後連 3 次沒偵測到解除並提示、顯示中再按收起、顯示模式改變一律解除(`syncTriggerMode`);被擋原因 `not-armed` 屬 IDLE_STOP);**閒置與全黑**(2026-10-15 效能審查,使用者裁定):疊層沒顯示時掃描間隔 = max(設定, 3 秒)(`STASH_IDLE_INTERVAL_MS`);

overlay 擷取全黑鎖存中(獨占全螢幕,`blackLatchRemainingMs`)→ 被擋原因 `capture-black`、不擷取(不走 getSources);**除錯「存下倉庫擷取畫面」**(設定 › 記錄按鈕 → IPC `stash-dump`(`preview: false`)→ `StashScan.requestDump`,下一次顯示中的讀數量擷取存 `userData/logs/stash-capture-*.png` + `.json`(`main/src/ocr/stash-dump.ts`,啟動時清 7 天前),重訓數字模板用;`docs/stash-prices.md`「除錯:存下擷取畫面」)

## `poe2/src/desecration/`

PoE2 褻瀆詞綴 Tier 推定(WP-R):`infer.ts`(`inferDesecratedTiers`,Parser 末段 virtual;`matchStats()` 與 ParsedItem 解耦)、`display.ts`(推定/候選字串)、`types.ts`。一般格式詞綴區由 `Parser.ts` 的 `parsePlainModifiers` 解析 | 見 `docs/desecration-tiers.md`;測試 `poe2/test/desecration/`

## `main/src/ocr/{panel-scan,reveal-scan}.ts`

**2026-10-01 褻瀆自動持續辨識**:符文塑形掃描骨架泛化成 `PanelScan` + `PanelDetector`(排程 / 暫停 / 變化偵測 / 自動定位快取 / 事件節奏),符文與褻瀆各注入偵測器。褻瀆 `RevealScan`:`revealAutoEnabled`(預設開)+ `revealIntervalMs`、`tiers.json` 模板索引定位(`locatePanel`)與判定(≥ 2 行像詞綴且 ≥ 2 組,再過否決規則)、送全部行、**有 `ocrRegion` 時只看區域**(2026-10-01 第 13 步起與符文相同:區域內沒面板送 empty、設定頁「區域內沒找到面板」,**不退回整個畫面**;`panel-scan.ts` 的退回機制 / `fallback` 欄位 / `recognizeRegionFirst` 已移除)、**查價面板開著不暫停**;事件 `reveal-scan-result`、IPC `reveal-stats`;`hotkeyOcrReveal` 改為暫停 / 繼續;與符文共用 WinOcr(對方忙碌丟 tick、符文首 tick 延後半個間隔)。

**排程與退避(效能修正第 6 步)**:大幅變化 = 8×8 小塊最大差(平均 ≥ 6 或變動 ≥ 0.15,真實截圖推導)→ 一律立即 OCR / 定位;手動區域沒面板時小變化 OCR 退避(× 2 遞增、上限 2.5 秒);自動定位連續沒找到退避 3 → 6 → 12 → 15 秒、client 沒變不定位、15 秒保底;兩個掃描共用 `SharedLocateOcr`(1 秒內整個 client ×1 只跑一次);tick 進入即設 `ticking`;相同 `rows` 10 秒內不重送(狀態轉換照送),renderer `scan-dedupe.ts` 同一份列不重算;renderer 收到 rows 時資料沒載好 / 徽章是舊資料集算的 → 資料載好(`dataGeneration` / `loadedGame` 改變)時 `scan-mask` 帶 `resend: true` 一次 → main `resendRows()` 清簽章與基準、立刻重 OCR 照送(code review 第 B 批)。

**擷取與 OCR 傳輸(效能修正第 7 步)**:影像寫暫存檔 `os.tmpdir()/exile-appraiser-ocr/` 送路徑(寫不進去退回 stdin base64)、runtime `words:false`、ps1 快取 `AsTask<T>` / `Esc` 改 Regex(輸出逐位元組相同)、兩個掃描 `SharedCapture` 共用 100 ms 內的擷取;**放大 / JPEG 維持 main 執行緒 `resize('best')` + `toJPEG(95)`**(WIC 放大、無損 BMP 實測都會改 OCR 文字;utilityProcess 沒有 nativeImage);差分不改小縮圖(`getSources` 每次卡 main 300–480 ms 與縮圖大小無關)。

**擷取改用 overlay 原生 `screenshot()`(效能修正第 17 步,2026-10-02)**:`overlay-shot.ts`(純函式:`clientCropOnDisplay` 兩條路共用裁切、`planOverlayShot`、`looksBlack` 抽樣、`createGameClientCapture`)+ `capture.ts` `createOverlayClientCapture`,`SharedCapture` 改用它:先 `OverlayController.screenshot()`(BitBlt attach 的遊戲 client,同步約 20 ms vs getSources 卡 main 250–500 ms),throw / 尺寸不符 / 全黑才退回 `captureGameClientViaSources`(每種原因只 log 一次;2026-10-02 code review 第 B 批:擷取前重讀 `targetBounds`,視窗剛移動不再退回;同一原因連續 3 次鎖存、直接 getSources,遊戲 attach(`clientCapture.reset()`)/ bounds 改變 / 30 秒後再試);視窗模式不傳 screenshot(掃描本來不跑);fixture 1:1 顯示比對:像素 / JPEG 逐位元相同、OCR 三路徑 × 6 張全相同;

量測 `--capture-bench`(`capture-bench.ts` + `scripts/capture-bench-bitblt.ps1`)。**遮掉自己畫的東西(效能修正第 18 步,2026-10-02)**:擷取會截到 overlay 自己 → 徽章文字被 OCR 併進詞綴行 → 3 組 → 2 組 → 清除約 3 秒一循環(使用者 log #32–#40)。renderer `overlay/scan-mask.ts`(`OcrBadges.vue` / `RuneshapePrices.vue` 在 DOM 更新後、paint 前量直接子元素外框,送 IPC `scan-mask` `{source, seq, viewport, rects}`(CSS px),**每個掃描事件都帶 seq 當 ack**;2026-10-02 code review 第 C 批起兩層共用 `overlay/scan-layer.ts` `createScanLayer` / `useScanLayer.ts`:處理丟例外也 ack、ack 前等褻瀆重排完成、遮罩追外觀 / 全域字級 / i18n locale + 子元素 ResizeObserver、褻瀆字級讀 `config.fsBase` 且換字級 / 語言重排,**新的掃描徽章層一律用它,不要再各自接線**)→ main `ocr/scan-mask.ts` `ScanMaskStore`(每來源一份、被取代的再遮 300 ms;擷取當下 CSS × client.w / innerWidth、外擴 3 CSS px、減擷取偏移)→ `toScanCapture(cap, ocr, mask)`:`prepareRect` 裁切後填掉(`fillMaskRects` `feather` = 外緣中位色 + 4 px 漸變;沒交集時位元組不變)、`grayFingerprint` 標 `Fingerprint.ignore`(`frameDiff` / `tileMaxDiff` 任一張標了就不比 → 徽章出現 / 消失不算變化);

競態:送出 rows 後 renderer ack 前 tick 不擷取(`drawPending` → `mask-wait`,ack 到 `drawSettled()` 補 tick,最多等 1 秒)。

**不用 `setContentProtection`**(使用者自己的截圖 / 錄影會看不到徽章)。不含查價面板與右下角提示視窗。徽章 `OcrBadges.vue` 跟著事件持續更新(empty / inactive / 暫停才清,沒有 15 秒 TTL / 再按清除)。舊 `RevealOcr` / `ocr-reveal-result` 已移除。

**設定頁(2026-10-01 使用者要求對等)**:褻瀆與符文(2026-10-14 起加上 PoE1 倉庫價格 = 三張卡片統一樣板:標題列 = 標題 +「?」+ 狀態標籤 + 重新整理 + 開關,專屬選項在虛線分隔後;差異表 `settings/scan-card-specs.ts`)共用 `settings/OcrScanSection.vue`(啟用、目前狀態、掃描間隔 100–3000 ms 且 < 500 顯示 CPU 提示、區域 + 框選 / 清除、最近耗時;專屬:褻瀆多候選開關、符文台服提示;**第 39 步起在「自動辨識」分頁**,辨識語言 / OCR 語言包狀態在共用卡片、符文顏色門檻在徽章外觀卡片、四個辨識熱鍵在「熱鍵」總表),衝突提示走 `settings/useHotkeyIssues.ts`(涵蓋全部熱鍵,聊天指令分頁共用);褻瀆的手動比例欄位已移除(`ocrRegion` 舊值照讀)。

狀態列在框選 / 清除區域、開關後自動重讀統計:掃描開關 / 區域 / 間隔列入 `Config.ts` `HOST_CONFIG_IMMEDIATE_KEYS`(不經 300 ms 去抖,與 main `scanConfigKey` 同欄位),且先 `hostConfigSettled()` 等設定送到 main 再 300 ms 才讀(code review 第 C 批;原本固定 300 ms 與去抖撞期,會讀到舊狀態)。

**誤判修正(第 13 步,使用者回報背包物品的進階詞綴說明被當成面板)**:否決規則 `poe2/src/desecration/panel-veto.ts`(零依賴、main 只准相對路徑 import;main `findPanelHits` 每簇、renderer `selectPanel` 每段套用):組數 > 3 / 一組 > 3 行、命中框附近有冒號或「前綴 / 後綴 / 詞綴 / 階級 / 物品等級」(需求 / 品質只在沒有 % 時)、≥ 2 行緊貼下一條詞綴的未命中標頭行 → 否決(2026-10-02 code review 第 A 批:標頭改「貼下一條、上一條也貼或沒有」且要 ≥ 2 行;挑窗前只用 `rawRunVeto` 擋明顯浮窗(> 4 組 / 連續 > 3 段),挑出 3 組後才套全部規則;正樣本補 ×1 `locate` 快照);「確認」/「靈魂之井」只加分;三張正樣本比對結果逐位元組不變。

**漏讀數字補讀(2026-12-13,GitHub issue #121)**:×3 把「+34最大能量護盾」讀成沒有數字 → 只在有這種行時同區域 ×1 再讀一次併回;仍讀不到 → 徽章列階級範圍 +「數字沒讀到」,不挑 T1(docs/reveal-ocr.md「漏讀數字的補讀」)。徽章 `layoutBadges` 左緣對齊 + 上下推開不重疊(`stackBadges`,畫出來後量實際高度再排)、一組多候選預設只列一個 +「+N」(設定 `revealShowAllCandidates`,預設關);「?」交集為空時改「依全部可能底材推算」(`guessNoteKey`)。

**2026-10-03 提示否決**:最近查價的物品(profile 提示)下有組「擲不出」、改用三選項共同的可能底材(交集;空 = 全部)對不上的組更少 → `profileSource: 'hint-rejected'`、「?」說明註明那件物品(`ppz.ocr.guess_title_hint` / `_all`)、log 記原因(`rejectedHintLog`);提示全部對得上 = 行為不變(docs/reveal-ocr.md「比對規則」第 8 步) | 見 `docs/reveal-ocr.md`「自動持續辨識」「設定頁(與符文塑形對等)」「面板判定:否決規則」「徽章排版與「?」文案」;測試 `main/test/reveal-scan.test.ts`、`renderer/test/reveal-scan.test.ts`、`poe2/test/desecration/panel-veto.test.ts`(真實負樣本 `fixtures/ocr/tooltip-gloves-advanced-01.png`,`node scripts/ocr-fixture.mjs --with-locate tooltip`);泛化後符文行為不變(`runeshape-scan.test.ts`)

## `main/src/ocr/` + `poe2/src/desecration/ocr-match.ts` + `renderer/src/web/overlay/{OcrBadges.vue,ocr-reveal.ts}`

靈魂之井三選一揭露面板 OCR(WP-S;以下為 2026-09-30 單次辨識時的描述,觸發方式已改為上一列的自動辨識):`win-ocr.ps1`(常駐 PowerShell 5.1 + WinRT OCR,esbuild text loader 內嵌)、`WinOcr.ts`、`capture.ts`(第 17 步起先 overlay `screenshot()`、後援整個螢幕 desktopCapturer → 裁 client → 放大 → JPEG)、`reveal.ts`(廣播 `ocr-reveal-result`)、`selftest.ts`(`--ocr-selftest`);比對在 renderer(`@poe2-entry` 的 `matchRevealLines`);熱鍵 `hotkeyOcrReveal` 預設 `Ctrl + Shift + R`,只在 overlay + PoE2 註冊。

WP-S2 框選辨識區域:`renderer/src/web/overlay/{OcrRegionPicker.vue,region-geom.ts}`(在遊戲畫面上拖曳 → `ocrRegion` client 比例 → `focus-game` → 150 ms 後 `ocr-reveal-now`)、`strategy.ts` `recognizeRegionFirst`(優先區域、命中 < 2 退回整張;**2026-10-01 第 13 步已移除**,有框區域只看區域)、`shortcut-actions.ts`(熱鍵動作表純函式;`hotkeyOcrRegion` 預設空)、IPC `overlay-activate` / `ocr-reveal-now`(`preview: false`)、事件 `ocr-region-pick` | 見 `docs/reveal-ocr.md`;`WinOcr.ts` 只用可抹除 TS 語法(`scripts/ocr-fixture.mjs` 以 Node 型別剝除直接 import);快照 `poe2/test/desecration/fixtures/ocr/*.ocr.json` 由 fixture 腳本產生

## `poe2/src/runeshape/row-format.ts` `findRunePanel` + `main/src/ocr/panel-scan.ts` `PanelClassify.confirm`

**是不是面板要有固定元素當證據(2026-12-19,使用者回報沒開面板也出現徽章)**:符文 = 標題「符形組合」,或 ≥ 3 列排得像面板;褻瀆 = 「靈魂之井」標題或「確認」鈕。證據不足時到附近多讀一次確認(可超出手動區域,只確認、不收列)。標題與左邊的聊天 / 好友名不送(兩列時第一列「?」就是標題)。計價通貨設定 `runeshapePriceUnit`(`overlay/rune-unit.ts`)。

**徽章價格 = 官方通貨交易所上 1 小時成交均價,沒有成交才 poe.ninja(標「ninja」)**(2026-12-20 使用者裁定,`overlay/rune-price.ts`;時段 +「非即時」固定顯示;**2026-12-24 起國際服可改成先用 poe.ninja**:設定 `runeshapePriceSource` `exchange`(預設)/ `ninja`,沒有價格才用另一邊並在徽章標來源,匯率跟著選的那一邊;台服用台服自己的均價、不顯示這個選項,沒有成交 = 「無價格」) | 細節 `docs/runeshape.md`「是不是符文面板」「計價通貨」、`docs/reveal-ocr.md`「要有標題或確認鈕」;**放寬判定前先跑 `main/test/{runeshape,reveal}-scan.test.ts` 的負樣本**;英文標題是手寫字體 → 比第一個字像不像 `Runeshape` + 第二個字 C 開頭(2026-12-24,兩列的英文面板)

## `renderer/src/web/overlay/badge-style.ts` + `renderer/src/web/settings/BadgeStyleSection.vue` + `main/src/system-fonts.ts`

**OCR 徽章外觀**(第 11 步,2026-10-02):符文與褻瀆徽章共用 `config.ocrBadgeStyle`(字體 = 系統已安裝字體 / 跟隨介面、大小 10–72 px / 跟隨、粗體、外框 / 陰影;符文價格三段色各自可設,褻瀆語意色保留);徽章層根元素設 `--badge-*` CSS 變數,樣式 `var(--badge-x, 原值)`,**預設不輸出變數 = 外觀與改版前逐像素相同**;系統字體走 main IPC `list-fonts`(一次性 PowerShell、base64 UTF-8、快取、失敗回 `[]` 且 5 分鐘負快取,預覽端可用);設定卡片在「自動辨識」分頁辨識卡片之後(PoE2:褻瀆 / 符文之後;2026-10-14 起 PoE1 也有:倉庫價格之後,門檻改綁 `stashThresholds`、單位 C / D),含即時預覽與符文價格門檻(第 39 步搬來) | 改徽章 CSS 時新樣式也要寫成 `var(--badge-x, 原值)`(`renderer/test/badge-style.test.ts` 守門:無後援只准繼承屬性);細節 `docs/runeshape.md`「徽章外觀」

## `main/src/ocr/{runeshape-scan,runeshape-selftest}.ts` + `poe2/src/runeshape/{row-format,match-core,match}.ts` + `renderer/src/web/overlay/{RuneshapePrices.vue,runeshape-view.ts}` + `renderer/src/web/background/price-of.ts`

PoE2 符文塑形面板自動查價(WP-R2,計畫 `wise-seeking-hippo.md`,規則全文 `docs/runeshape.md`):main 掃描迴圈(`runeshapeEnabled` + PoE2 + overlay + 遊戲前景;**有框 `runeshapeRegion` 優先用它(沒找到面板不改掃全畫面,設定頁顯示「區域內沒找到面板」),沒框就自動定位**:沒快取時每 3 秒最多擷取一次(連續沒找到退避到 15 秒,見上一列「排程與退避」)整個 client ×1 → `locateRunePanel`(≥ 2 列面板列、右緣對齊)→ 外擴框記憶體快取(鍵 = client 大小 + 擷取偏移),連續 5 次框內沒面板列清快取;每 `runeshapeIntervalMs` 100–3000(2026-10-01 下限由 500 放寬)擷取 → 區域寬 64 灰階縮圖差分,沒變不 OCR → 共用 `WinOcr` ×3(直書 `looksVertical` → ×1 找列 + 只裁面板列重辨識並記住),揭露面板忙碌就丟 tick;沒有任何 `isPanelRow` 的結果當成沒有列;連續 2 次無列送空結果)→ 事件 `runeshape-scan-result`(不進 `PREVIEW_EVENTS`)→ renderer `matchRunesRows`(前綴限定 namespace:`技能等級N:` / `技能:` → 技能寶石、`輔助:` → 輔助寶石、`Nx` / 無前綴 → ITEM;items.ndjson 繁中名精確 → 模糊 0.85(數字須相同)→ 類別優先序,無法唯一 = ambiguous 不查價;技能 / 輔助寶石 poe.ninja 沒有 → 自動查市集;面板外的列、「未發現」列(`isUndiscoveredRow`,只認繁中)不畫)→ `priceOf`(`currency|<refName>`)→ 徽章(崇高石計價、≥ 1 div 改神聖石、數量 > 1 總價 + 單價、三段顏色 `runeshapeThresholds`)。

renderer 以 `runeshape-ui-state` 回報查價面板 / 設定 / 框選層開著 → 暫停;選用熱鍵 `hotkeyRuneshapeToggle`、框選熱鍵 `hotkeyRuneshapeRegion`(2026-10-01,皆預設空;後者 main 動作 `runeshape-region` → `ocr-region-pick` 帶 `{ target: 'runeshape' }`)。框選沿用 `OcrRegionPicker.vue`(`ocr-reveal.ts` `REGION_PICKER_SPECS` 參數化,不帶 target = 揭露面板)。`--runeshape-selftest <png> [--runeshape-selftest-region=x,y,w,h]`(自動定位 + 手動區域兩條路,印耗時、定位框、每列比對與錄製檔價格) | 台服沒有 poe.ninja → 交易所那 1 小時沒有成交的通貨顯示「無價格」+ 一次提示(寶石照查市集);**自動查市集**(`poe2/src/runeshape/trade-lookup.ts` `createRuneTradeQueue` + `runeshape-view.ts` `runeTradeBadge`,docs/runeshape.md「自動查市集」;2026-10-01 取代舊的 Shift+Space 點選模式 —— **overlayKey 不給徽章用(2026-10-08 起叫出懸浮選單)、徽章整層點擊穿透,不要再加可點模式**):無 ninja 價的可查列自動排入單一佇列(同時一筆、30 分鐘記憶體快取、重複不重排、每筆最多 1 search + 1 fetch),查詢**必帶與產物相符的篩選**(gem:`misc_filters.gem_level` min = max、`misc_filters.corrupted` false、`type_filters.quality` max 0;通貨交易所買賣的物品不查、顯示「無價格」);

**不影響一般查價**:送出前 `runeTradeWaitMs` 預估要等就延後(不進限流器佇列)、查價面板 / 設定開著暫停(App.vue `runeshapeTradeHold`)、429 整個佇列暫停(佇列用原始 `Host.proxy` + `withRuneTrade429`,一般查價的 `rateLimitWait` 也 `pauseFor`)、面板消失 `clearPending`;徽章 `市 … · L20` → `市 查詢中` → `市 80 崇高 · L20`(< 3 筆最低價 + 「少」),完整篩選寫 log,台服拿不到交易所匯率時原幣;**價格分段(第 20 步)**:已換算崇高石的有價格狀態依 `runeTradeTier`(主價 × 列數量,與 ninja 總價同口徑、同 `runeshapeThresholds` 與 `--badge-low/mid/high`)套 `.rs-badge.market.mt-*`,原幣 / 無匯率 / 非價格狀態不分段;錄製回應 `poe2/test/runeshape/fixtures/trade/`(已剝帳號 / 角色名);不送任何輸入;`row-format.ts` / `match-core.ts` 零依賴(main 經 esbuild 打包,只准相對路徑);名稱只用 repo 資料、不自行翻譯;測試 `main/test/runeshape-scan.test.ts`(假時鐘,含自動定位 / 快取 / 失效 / 直書)、`poe2/test/runeshape/`(兩張真實截圖快照 `fixtures/ocr/*.ocr.json`,`node scripts/ocr-fixture.mjs --set runeshape` 產生)、`renderer/test/runeshape-*.test.ts`

## `data/poe2/desecration/`

`tiers.json`(**schema 2**:profiles / entries / diagnostics;parts 的 `text.enVariants` = 英文客戶端 OCR 用的同 stat 其他英文寫法,第 22 步)、`base_profiles.json`(refName → profile);`scripts/build-desecration-tiers.mjs` 由 PoB2 `Data/*.lua`(`--git <commit>` 從 GitHub 抓,或 portable)+ `data/poe2/*/stats.ndjson` 產生;目前是 1.0 資料(2026-12-13) | 不手改;**遊戲改數值後要重跑**(OCR 與一般複製的 Tier 靠數值範圍判斷);MANIFEST `commit` = PoB2 commit

## `data/poe2/runeshape/`

`recipes.json`:符文塑形配方結果泛稱(GGPK `expedition2recipes` Description,29 筆;`zhPlain` / `enPlain` 已剝 `[Rarity|X]`);`scripts/sync-runeshape-data.mjs` 由 pob-zh-engine 本機 GGPK 抽取表產生 | 不手改;MANIFEST 記 `fetchedAt` = 抽取時間 + game_version + 來源檔 sha256(來源在 gitignored `tools/`,沒有 commit)

---

19. **褻瀆 Tier:進階複製以遊戲給的為準(不動);一般複製是推定,UI 一律標「推定」**(候選多個就列候選、範圍外不硬給)。
**複製鍵兩個遊戲都只送 `Ctrl + C`(2026-12-25 使用者裁定:QQ 截圖、AI 助理輸入列等被叫出來的問題儘量避免)**:PoE2 0.5.0 / PoE1 3.29 起遊戲複製一律是進階格式,**不要再加 Alt**;熱鍵含 Alt / Shift 時先放開(左右都放)再送,Ctrl 隔 10 ms 放開後才開面板。例外:快速查價「按住」鍵選 Alt 時手還按著(設定頁有說明)。測試 `main/test/copy-refocus.test.ts`。
v0.9.2 以前的版本回報「改了查價熱鍵還是觸發別的程式」= 當時送的 `Ctrl + Alt + C` 造成的,見 `docs/desecration-tiers.md`「熱鍵」。
20. **PoB2 資料版本鎖 = `--git` 的 commit(逐檔驗 git blob sha1),或 portable `manifest.xml` 的逐檔 sha1**:`build-desecration-tiers.mjs` 驗證磁碟檔與 manifest 相符才產生(`--allow-mismatch` 只給本機實驗);
輸出不含時間戳、可逐位元組重現;profile id(`p000…`)隨 PoB2 版本漂移,不得存到資料檔以外的地方。
21. **揭露面板 OCR 不送任何輸入、不上傳**:自動辨識只截圖 + 本機 Windows OCR;`reveal-scan-result` 不進 `PREVIEW_EVENTS`;
**OCR 語言包預設跟著客戶端語言**(第 22 步,`main/src/ocr/ocr-lang.ts`:PoE2 `language === 'en'` → `en-US`,其他 → `zh-Hant-TW`;換語言 `WinOcr.setLang` 重啟行程、兩個掃描 `ocrLangChanged()`);
**第 25 步起辨識語言獨立**:`ocrLang`(`follow` / `cmn-Hant` / `en`,預設 follow)與介面語言、客戶端語言三者獨立,**有效辨識語言**(`effectiveOcrLang`,main / renderer 各一份純函式、測試對照)決定 OCR 語言包與比對索引;`ocrLang` 在 `HOST_CONFIG_IMMEDIATE_KEYS`;符文塑形辨識語言 ≠ 客戶端語言時 `ensureRuneshapeIndex` 另讀那個語言的 `items.ndjson`(輸出 `name` 仍是客戶端語言;`docs/runeshape.md`「辨識語言獨立設定」),褻瀆 `matchRevealLines(rows,{lang})`;UI 只放一處(設定 › 自動辨識 › 共用卡片,兩者共用;第 39 步前在褻瀆卡片);
**語言包是必要檢查**(2026-12-25 使用者要求):啟動時與使用者操作辨識後檢查,缺就提示;設定 › 自動辨識依辨識語言顯示一鍵安裝(`main/src/ocr/install-pack.ts`,跳 UAC;指令寫死不收參數;`OcrInstallRow.vue`,不列手動步驟),自己執行安裝檔時也會問要不要裝(`main/build/ocr-pack.ps1`,靜默更新不問);遊戲在前景時啟動檢查不跳提示(docs/reveal-ocr.md「缺 OCR 語言包」);
英文比對另走 `normalizeOcrTextEn` / `EN_FUZZY` / 英文否決關鍵字,**繁中函式省略 `lang` = 改版前行為,不得改動繁中路徑**(docs/reveal-ocr.md「英文客戶端」、docs/runeshape.md「英文客戶端」);
OCR 腳本只有 `main/src/ocr/win-ocr.ps1` 一份(runtime 內嵌、fixture 工具讀同檔);比對結果一律標出 profile 不精確(「?」)與模糊命中(「≈」),對不上的行顯示原文。
**框選區域(WP-S2)只在 overlay 的無頭頁面 / 假 host 驗證**(CDP `Input.dispatch*` 只作用於無頭頁面);`ocrRegion` 一律存 client 比例,main 以 client 尺寸換算再減擷取偏移;
**框了區域就只看區域**(2026-10-01 第 13 步使用者裁定,推翻原本「區域內沒找到必須退回整張」):區域內沒找到面板 → 清徽章、設定頁顯示「區域內沒找到面板」,不改找整個畫面(會把物品浮窗當成面板);
沒框區域才自動定位整個畫面;`ocr-region-pick` 不進 `PREVIEW_EVENTS`。
