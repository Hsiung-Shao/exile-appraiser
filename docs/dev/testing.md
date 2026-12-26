# 測試守則(完整)

> 各測試檔驗什麼。
> 2026-12-26 自 CLAUDE.md 原文搬出;精簡版守則與索引在 [../../CLAUDE.md](../../CLAUDE.md)。

- `poe1/test/parser-fixtures`:真實繁中剪貼簿 → ParsedItem 快照(上游移植,86 項)。
- `poe1/test/golden-query`:同一件物品 intl / tw 兩份查詢;不變式:intl 名稱全 ASCII、tw 含 CJK 或語言無關 id、stat id 集合相同、其餘結構相同、`?q=` 有 encode。
- `poe1/test/trade-client`:離線 HttpFetch:host、POST JSON、10+10 分批、快取鍵含 realm、`X-Rate-Limit-*` 對齊、error.message、429 Retry-After。
- `poe2/test/`:E 的 `renderer/specs/`(zhTW 回歸網 14 組 fixture、`KNOWN_STAT_GAPS` 棘輪)+ `golden-query`(快照在 `test/golden-query/`)+ `trade-client`(`/api/trade2/*`)+ `src-coupling`。
- `regex/test/`:合成 T1–T16 + 資料性質測試(兩遊戲 × 兩語言 × 各頁),基準抽自 PobTools `dist/regex_selftest.txt`(`test/golden/selftest-report.json`)。
- `core/test/`:`ninja.test.ts`(錄製的 poe.ninja 回應 `recordings/ninja/`;PoE2 exchange 在 `recordings/ninja/poe2/`)、`dust.test.ts`(公式金標、交叉比對統計、排行含固有勢力)。
- `regex/test/` 另有 `numeric`(0–999 逐值)、`pages`、`combine`、`share`(含範本鍵可還原)、`state`、`sections`(第 32 步:舊 state / 書籤 / 分享碼 v1 / 範本 → 新結構,產出逐字相同)測試。
- 第 35 步(數值區嚴格寫法):`regex/test/strict-fragments.test.ts`(0–999 × 分隔寫法、跨行負例、稀有度不誤中物品 / 怪物稀有度與全部語料行、階級名稱證據、新舊片段命中集合)、`numeric.test.ts` 可讀模式(0–9999 逐值);`golden/perf-equivalence.json` 已重產(只有數值頁相關 120 鍵變)。
- 第 37 步(物品詞綴數值頁):`regex/test/item-mods.test.ts`(唯一性全量:每條 × 兩語的 `[0-9]+` 版片段對該語言全部模板行 × 16 數值 × 有無 `+` 0 命中;自身模板輪替條件 0–999 逐值 + 邊界抽查;常用 10 條片段字串鎖住;好讀守門(預設整行 `^…$`、只在詞界縮);排除統計鎖數字 —— **資料同步後數字變了要看過再改**;分類、篩選、書籤 / 分享碼往返、合併)、`renderer/test/regex-item-mods.test.ts`(字串、延遲載入接線守門)。
  2026-10-09/10:`regex/test/item-mods-marker.test.ts`(行尾 `($| \()`:破裂等括號標記行仍命中、全量唯一性含標記)、`regex/test/item-mod-forms.test.ts`(多種寫法仲裁 T1–T10,收錄數鎖數字)、`regex/test/item-mod-forms-stability.test.ts`(仲裁不改舊 id、>2 選項交替)、`renderer/test/regex-item-mod-forms-degraded.test.ts`(仲裁檔沒載入時保留存檔鍵 + 提示)。
- 第 40 步(稀有度 | 汙染條件列):`regex/test/rarity.test.ts`(條件區接線、商店頁舊輸出不變、一列兩 term、舊單字、書籤 / 分享碼往返含物品詞綴數值頁共用存放鍵)、`strict-fragments.test.ts` ③(14 種組合 × 分隔寫法、物品 / 怪物稀有度 0–999、語料行、剪貼簿、choice 編解碼)、`renderer/test/regex-rarity.test.ts`(字串、RegexAlgoList 分支、條件區標題、物品詞綴數值頁接線);perf golden 既有鍵 0 變動。
- 2026-10-09 碑牌詞綴補缺漏(`docs/regex-port.md`「碑牌詞綴補缺漏」):資料欄位 `altZh` / `altEn`(同一詞綴依 roll 值的其他寫法)+ `gen.ts` `Entry.alts`(token 要同時一定命中每種寫法才算找到;**與 PobTools `regex_gen.cpp` 同步改,selftest T17**);`regex/test/tablet-variants.test.ts`(有 alts 的列單選字串命中每種寫法、碑牌各組列數,GGPK 0.5.5.4.2 重抽後共 83 列、探險 13,與 poe2db 八頁逐條對過)、`synthetic.test.ts` T17;perf golden 只有碑牌 42 鍵變(已重產)。
- 2026-10-09 物品類型條件 class-term(`docs/regex-port.md`「物品類型條件 class-term」):`regex/src/class-term.ts`,有勾選的語料頁**全部**同一類型才在合併字串多一個 AND term;**目前只有 `poe2/tablet_mods`**(`"碑牌"` / `"tablet"`);term 順序 any → all → 演算法 → **物品類型** → 自訂 → none,`CombineResult.classTerm`。R10 條件縮短的防護語料含 alts;只算有產出 token 的語料頁(C3)。PobTools 已移植(46d1ae2、829c19d,selftest C1–C3)。
- 第 36 步(正則書籤資料夾):`regex/test/folders.test.ts`(schema 1–4 → 5 往返:書籤內容 / 順序 / 熱鍵 / 數值 / `bookmarkQuery` 不變;資料夾 CRUD / 排序 / 收合 / 書籤移動;分組顯示;另一代書籤隨機編輯不影響目前遊戲清單與索引;2000 步不變式)、`renderer/test/regex-folders.test.ts`(快速面板跨分組鍵盤、與舊 `quickPanelKey` 逐鍵對照、字串兩語、接線守門)、`settings-ia.test.ts`(選填熱鍵灰字、書籤列資料夾名)。
- 萃取物(2026-11-13):`regex/test/tincture.test.ts`(新頁 `tincture_mods` 分前後綴、36 個萃取物詞綴名都對得到詞綴行、魔力灼燒 / 冷卻行與基底名 / 固有詞綴在 ambient、物品基底「萃取物」組 10 列、新頁屬裝備組);`properties.test.ts` 對該頁繁中放寬「卡住 ≤ 25 %」(8 / 17 列只差在數字兩側)。
- 自訂字串書籤(2026-11-12):`regex/test/custom-bookmark.test.ts`(建立與清理、字串原樣輸出不需清單、存檔往返 schema 不變、熱鍵 / 快捷清單 / 資料夾排序 / 書籤包照常)、`renderer/test/regex-custom-bookmark.test.ts`(接線守門、字串兩語)。
- 第 33 步(正則書籤快捷存取):`regex/test/quick.test.ts`(書籤字串 = 單頁輸出逐字、schema 4 熱鍵往返)、`main/test/regex-paste.test.ts`(假送鍵 / 假焦點的貼上流程、只複製原因、busy、quietCtrl、接線)、`renderer/test/regex-quick.test.ts`(書籤列擺放、快速面板鍵盤、衝突、設定往返、接線)。
- 相關物品(2026-10-06):`poe1/test/related-items.test.ts`、`poe2/test/related-items.test.ts`(真實 item-drop / 物品資料、ninja 錄製檔或假價格源、全量 id 對照鎖已知缺口)、`renderer/test-vue/related-items-mount.test.ts`(兩代真掛載、不在任何一組不輸出、App.vue 接線守門)。`vitest.vue.config.mts` 的 `testTransformMode.web` 另加 `**/.*/**/*`:micromatch 預設不比對點目錄,git worktree(`.claude/worktrees/…`)裡 .vue 會被編成 SSR 版、掛載時 `useSSRContext()` undefined。
- `renderer/test/price-check-options.test.ts`:物品浮窗設定選項(三選一、僅 PoE2、字串兩語、TradeItem `appendTo` 掛點守門)。
- 第 39 步(設定頁資訊架構整理):`renderer/test/settings-ia.test.ts`(分頁表 = `SettingsTabId`、舊 id 映射與跳轉呼叫、預覽 `#tab=` 清單、自動辨識頁兩代都顯示(PoE1 只放倉庫價格,2026-10-14)、熱鍵總表涵蓋 `hotkeySlots` 除聊天指令外的全部欄位 / window 模式只列查價 / 總表沒有聊天指令列(2026-10-14,衝突檢查仍涵蓋)、PoE1 自動辨識組 = 倉庫價格兩列、自動辨識在工具組第一個、倉庫搜尋 / 書籤唯讀列跳轉、功能頁沒有全域熱鍵欄位、條件隱藏、說明一句、隱私 / CPU 只出現一次、「?」無障礙、i18n 兩語)。
- 2026-10-05 設定分頁導覽(使用者回報「熱鍵點了聊天指令後就回不去」):`renderer/test/settings-nav.test.ts`(返回連結 `nextBack`、`#tab=` 與預覽 boot script 同格式、假 history 模擬瀏覽器上一頁 / 下一頁(跳轉後上一頁回熱鍵、不離開預覽頁、捲回原位、手改 hash / 舊 id)、overlay / window / 預覽三情境(只有預覽 / 純瀏覽器寫歷史)、接線、i18n 兩語)。**換分頁一律經 `settingsTab`,由 SettingsWindow 的 watch 同步歷史;頁面間跳轉要顯示返回連結用 `tabState.ts` `jumpToTab`**。
- 第 24 步(通貨價格區):`core/test/ninja.test.ts`「走勢與成交量」(錄製回應 → schema 3 往返)、`core/test/units.test.ts`(PoE1 APT / PoE2 崇高石神聖石單位)、`renderer/test/price-trend.test.ts`(命中欄位、PoE2 價格源轉接 / 台服沒有價格、成交量四選一與字串、走勢圖幾何、兩代接線與「只對 exchange 類顯示」守門、快取讀取中不重抓)、`poe2/test/web/background/prices-adapter.test.ts`(沒注入 = 原本行為、divine 計價、換算快取依版本失效、區間運算、`requestResults` 換算價)。
- **查價面板掛載測試(2026-10-03,`renderer/test-vue/`,`vitest.vue.config.mts`)**:沿用 vite 設定(vue 外掛 + `gameAwareAtAlias`),`test-vue/mini-dom.ts` 是 runtime-core `createRenderer` 的物件樹渲染器(**不裝 jsdom**),
  `setup.ts` 替身 window / document / localStorage / fetch(`./data/` 讀 repo、交易站走 `poe2/test/docs/fetchResponses*.json`、**不連網**)、tippy 換空實例;
  `price-panel-mount.test.ts` 把使用者回報的三件(`poe2/test/zhTW/fixtures/cmn-Hant/jewel-unique-{unid-sapphire,grand-spectrum,unid-ruby}-01`)掛進 App.vue 同結構(ErrorBoundary > UnidentifiedResolver + CheckedItem),
  斷言不空白、無錯誤 / Vue 警告、送出的查詢;另驗 ErrorBoundary(錯誤框、`[renderer-error]` 帶堆疊、`resetKey` 清除)與 App.vue / main.ts 接線。`renderer/test/renderer-errors.test.ts` 測格式 / 去重 / 錯誤來源名稱。
- `renderer/test/`:`feedback.test.ts`(回報網址/剪貼簿路徑/剝帳號鍵)、`trade-site.test.ts`(交易站開啟方式、舊 `dustDockRatio` 相容)等純函式測試。
- `main/test/external-links.test.ts`:`open-external` 只收 http(s)、主視窗導覽放行 / 攔截規則。
- `main/test/preview-server.test.ts`:預覽伺服器(token 404 / Host 421 / Origin 403、防穿越、boot script、RPC 往返、SSE 續傳、自動關閉、回覆保留窗口 / 位元組上限、ETag / 304 / immutable),純 Node。
- `main/test/http.test.ts`:session fetch 逾時 / `http-abort` / 錯誤形狀 / 429 不重試 / cookie patch 範圍(mock electron);`renderer/test/host-fetch.test.ts`:renderer 端 AbortSignal 轉接、`withRetryAfter` 不重試中止、ninja client 傳 signal。
- 第 22 步(英文客戶端):`poe2/test/desecration/ocr-match-en.test.ts`(英文截圖 `well-of-souls-weapon-en-04` 三組 + 英文模板 round-trip + 正規化 / 模糊 + 定位 / 否決 + 合成英文浮窗負樣本)、
  `poe2/test/runeshape/match-en.test.ts`(四張英文截圖每列 refName、Undiscovered、泛稱、列格式)、`main/test/ocr-lang-en.test.ts`(語言包選擇、英文偵測器、換語言重置;**改 OCR / 面板判定 / 辨識語言時一定要連「先繁中、再切成英文」一起測**(2026-12-24 使用者要求):`runeshape-scan.test.ts`、`rune-unit-mount.test.ts`、實跑旅程 `.claude/skills/verify/features/rune-ocr-language.md`)、
  `main/test/ocr-ipc.test.ts`(`WinOcr.setLang`)、`renderer/test/ocr-lang.test.ts`;繁中既有測試全部不改。
- 第 23 步(英文客戶端查價回歸):`poe1/test/en-client.test.ts`(`fixtures/en/` 10 件:傳奇靴 ×2、稀有戒指含 implicit/fractured/crafted、通貨、寶石、珠寶、地圖 ×2、傭兵契約書、最後通牒、血染容器)、
  `poe2/test/en-client.test.ts`(`zhTW/fixtures/en/` 12 件:進階複製稀有靴/頭/杖/矛含褻瀆 Tier、傳奇項鍊/戒指/珠寶、碑牌、Waystone、通貨、技能寶石、稀有珠寶)。
  同名的中英 fixture 必須產生相同 trade query(語言無關鍵對接);已知例外:PoE1 `map-rare-01` 繁中「怪物擊中時獲得耐力球」兩條英文詞綴同字串 → 繁中是 count 群組、PoE2 碑牌 en 資料把 `in Map` 併在泛稱經驗詞綴 → 英文多一個泛稱 id(兩者測試內有註解)。
- 第 27 步(查價依物品文字自動判斷語言):`core/test/item-language.test.ts`(判斷規則)、`poe{1,2}/test/auto-language.test.ts`(客戶端繁中收英文 / 客戶端英文收繁中,
  全部第 23 步 fixture + PoE2 使用者回報的 `Parser/fixtures/gloom-hide-rare-advanced.en.txt`,query 與客戶端語言設對時逐字相同;快取零讀檔;台服仍報錯;載入失敗回復;OCR 語言不跟著換)、
  `renderer/test/auto-language.test.ts`(`useIntlSite` 依 `dataLanguage`、接線守門、設定頁字串)。
- `poe2/test/desecration/`:資料表統計與 poenavi 抽樣逐欄比對(`build.test.ts`)、推定(`infer.test.ts`,含三件真實物品的進階 vs 一般複製)、
  揭露面板 OCR 比對(`ocr-match.test.ts`:真實截圖快照、394 模板 round-trip、模糊、分組;`ocr-fuzzy-equivalence.test.ts`:效能修正第 8 步的模糊比對與改前實作逐位元相同;`ocr-match-hint.test.ts`:2026-10-03 最近查價的物品與面板不符時否決提示,繁中 / 英文快照)。`renderer/test/ocr-reveal.test.ts` 測徽章座標與文字;`renderer/test/region-geom.test.ts` 測框選幾何(WP-S2)。
- `main/test/app-log.test.ts` + `renderer/test/log-view.test.ts`(第 28 步,記錄):環形緩衝上限 / 順序 / `since`、批次節流與訂閱開關(假計時器)、console 攔截、檔案寫入 / 20 MB 輪替 / 跨日 / 7 天清除 / 寫檔失敗只回報一次(假 fs + 假時鐘)、格式與 renderer 複製格式逐字相同、
  篩選 tag 清單 / 關鍵字 / seq 合併 / 自動捲動判定,以及 **IPC 登錄表守門**(`log-get` 預覽可讀、`log-open-folder` `preview: false` 且不在預覽方法表、`log-lines` 不在 `PREVIEW_EVENTS`、preload 對應、`captureConsole` 只出現一次)。
- 第 29 步(效能量測):`main/test/perf-monitor.test.ts`(卡頓探針、行程加總、掃描速率、情境鍵矩陣、JSONL / 摘要格式、關著零計時器 / 監聽、perf 檔輪替 / 清除只動 perf 檔、GameDetector / PanelScan 計數、IPC 守門)、`main/test/perf-scenario-script.test.ts`(腳本參數、行程樹、CPU / GPU 換算、PresentMon CSV、Markdown 表、量測腳本只讀)、`renderer/test/perf-section.test.ts`(字串兩語、接線、開關不進 config)。
- `main/test/updater-core.test.ts`:自動更新狀態轉移(假 updater 模仿 electron-updater 下載完成才註冊 quit handler)、`autoUpdate` 開關、portable / `--no-updates` / 開發模式、錯誤分類。
- 第 34 步(更新提醒):`main/test/update-reminder.test.ts`(假時鐘排程:無新版不彈、立刻一次 + 10 分鐘間隔、稍後、略過版號 / 新版號再提醒、安裝後停止、開關、blocked、暫時狀態、其他提示延後 / 打斷;淡出 hover 暫停;字串兩語與版號來源;HTML 按鈕網址;定期重新檢查 2 小時;開發模式不安裝;假 feed 預設版號;接線守門)、`renderer/test/update-reminder-config.test.ts`(設定往返、`normSkippedVersion` 與 main 逐字相同、關於頁開關、字串、略過事件接線)。
- `main/test/startup-toast.test.ts`:啟動提示是否顯示、更新後首次(版本比較 / `last_run.json`)、訊息組字(熱鍵、兩語)、HTML 跳脫與 CSP、位置、第 16 步遊戲啟動提示判斷(`shouldShowGameAttachToast`)與辨識開關通知(`scanToastMessage`);`renderer/test/startup-toast-config.test.ts`:`startupToast` 設定往返。
- code review 第 C 批:`renderer/test/scan-layer.test.ts`(掃描層共用接線:例外照樣 ack、重排後 ack、外觀 / 字級 / 語言重報、ResizeObserver、resend 保留、兩元件不再各自接線)、`host-config-sync.test.ts`(`settled()`、`HOST_CONFIG_IMMEDIATE_KEYS` 與 main `scanConfigKey` 一致、狀態列時序)、`settings-window-geom.test.ts`(Teleport 對話框 `fs-own`)。
- code review 第 B 批:`main/test/overlay-shot.test.ts`(重讀 bounds、鎖存 / 30 秒再試 / reset / bounds 改變)、`game-detector.test.ts`(否決 10 秒下限、detach 失效)、`host-config-dedupe.test.ts`(註冊失敗不去重)、`startup-toast.test.ts`(`toastWorkArea`)、`system-fonts.test.ts`(負快取)、`cli-flags.test.ts`(`--capture-bench` 只給非 packaged、main.ts 動態 import 守門)、`runeshape-scan.test.ts`(`resendRows`);`renderer/test/scan-mask.test.ts`(`resend`、`createResendTracker`)、`background.test.ts`(`createResizeSettle`)、`host-fetch.test.ts`(ninja `timeoutMs` 120 秒轉交);`poe2/test/web/price-check/trade/display-zh.test.ts`(off 不載、不阻塞、重用記憶體語系與直接讀檔深度相同)。
- `main/test/scan-mask.test.ts`(第 18 步):遮罩換算 / 保留期 / ack 逾時、填色、差分不比格,以及假時鐘 + fullscreen-02 快照的「徽章被自己擷取」循環(不遮重現、遮罩 + ack 不再掉組、IPC 慢於 paint 的競態);`renderer/test/scan-mask.test.ts`:回報去重與 ack。
- `main/test/ocr-strategy.test.ts`:兩段式路徑、WP-S2 區域換算(client / 擷取偏移)、快取清除(「優先區域、失敗退回整張」`recognizeRegionFirst` 第 13 步已移除);`main/test/shortcut-actions.test.ts`:熱鍵註冊條件(含第 16 步合併熱鍵 `scan-toggle-both` 與 `nextScanPaused`)。
- `poe2/test/runeshape/trade-lookup.test.ts`:符文塑形自動查市集的查詢組法(intl / tw 名稱、篩選清單)、錄製回應回放(search / fetch)、中位數規則、429 偵測、佇列(假時鐘 + 假 http:同時一筆、快取命中不重送、重複不重排、限流需等待延後、fetch 前延後、429 整個暫停、面板消失清佇列、查價面板開著暫停、失敗 5 分鐘不重排);`renderer/test/runeshape-trade.test.ts`:哪些列查市集、「未發現」不畫、市價換算與顯示、徽章文字(含篩選短字)。
- GUI(熱鍵、Cloudflare、真實掛單)由使用者實測;不得宣稱已驗。
