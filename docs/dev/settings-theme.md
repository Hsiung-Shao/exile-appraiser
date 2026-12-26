# 設定視窗、主題、背景圖

> 設定頁資訊架構、主題 token、Tailwind 4 注意事項、拆粉排行分頁、背景圖。
> 2026-12-26 自 CLAUDE.md 原文搬出;精簡版守則與索引在 [../../CLAUDE.md](../../CLAUDE.md)。

## `renderer/src/theme/pobtools.css` + `renderer/src/web/useTheme.ts`

主題 token(取自 PobTools `pob-zh-engine/ui/src/app.css`,四主題 `data-theme=slate|light|contrast|parchment`)與套用(`<html>` 的 `data-theme`、`--fs-base`、`--accent-user`、`--on-accent-user`) | Tailwind `gray.*` 等色階是 token 的**別名**(`renderer/tailwind.config.cjs`),移植元件的 class 不改。

**Tailwind 4(2026-10-24)**:設定檔照舊,但改由 `renderer/src/theme/tailwind.css` 以 `@config` 載入——JS 設定的值(`var(--ink-0)` 這類)會內嵌進 utility,`.bg-host` / `.pob-dark` 在子層重設 token 時 utility 才跟著變,**不要改成 `@theme` 變數**(在 `:root` 就求值而失效);`tailwind.css`(theme + utilities,**utilities 不放 `@layer`**:維持 v3「出現順序決定優先權」,放進 layer 會讓未分層的元件 CSS 反過來壓過 utility)與 `theme/tailwind-preflight.css`(preflight 放 `layer(base)` + 相容層:預設邊框色 / button 游標 / placeholder / `th` `td` padding / 表單控制項背景)分別由 App.vue 第三段、第一段 `<style>` `@import`;含 `@apply` / `theme()` 的 `<style>` 區塊都要有 `@reference`;module CSS 裡**不要寫巢狀 `:global { 宣告 }`**(v4 會靜默丟掉,`RateLimiterState.vue` 因此改成全域 class `ppz-limited-shake`);

漸層用 `bg-linear-to-r/srgb`(v4 預設 oklab 內插);**含 `url()`(字型)的 CSS 不能在 App.vue `<style>` 用 `@import`**(`@tailwindcss/postcss` 內嵌時不重寫相對路徑,build 後字型檔找不到),Font Awesome / animate.css / `assets/font.css` 改在 `renderer/src/main.ts` 以 JS `import`,守門 `renderer/test/css-import-urls.test.ts` 與 build 後的 `scripts/check-dist-css-urls.mjs`(接在 renderer `build`);FA 7 圖示預設等寬,相容層把根的 `--fa-width` 設 `auto`(守門 `renderer/test/fa-width-compat.test.ts`)。

批次改名的對照見規則 6 例外與 `docs/poe2-port-notes.md`「Tailwind 4 升級耦合點」

## `renderer/src/web/settings/`

`SettingsWindow.vue`(APT 式方正設定視窗:標題列 + 左選單 + 右側捲動內容,選單底部「結束程式」= IPC `app-quit`,`preview: false`)+ 十分頁,**2026-11-18 設定重整(方案 B,設計稿 https://claude.ai/artifact/KApC4XJhMQFnm1dHotpecK;取代下面第 39 步的分組,第 39 步內容只留作歷史)**:左選單三組、每項一個線條圖示、內容區頂端頁首(頁名 + 一句 `tab_lead`)——「設定」一般(介面 / 背景)/ 遊戲與視窗 / 熱鍵(總表,每組一張卡片兩欄、組旁「到 … ›」)/ `Startup.vue` 啟動與更新(更新、啟動、設定資料夾、瀏覽器預覽;更新提醒「立即更新」開這頁);「功能」查價 / `Stash.vue` 倉庫(PoE1 倉庫價格 + 共用 OCR `OcrSharedSection.vue` + 徽章外觀、顯示方式兩張選項卡、頁籤捲動、倉庫搜尋)/ `Chat.vue` 聊天指令 / 自動辨識(**只 PoE2**,`poe2Only` + `fallback: 'stash'`:PoE1 送 recognition 會開倉庫頁)/ `Timer.vue` 計時器;「工具」正則(子分頁「產生器 / 書籤與快捷」= `tabState.ts` `regexView`,RegexPanel `part`;地圖詞綴檢查書籤下拉在 `regex/MapCheckCard.vue`)/ 拆粉排行 / 物價追蹤(2026-12-02,`tabs/PriceTrack.vue`)/ 記錄與效能 / 關於。

舊 id `stash-chat` → `stash`(`LEGACY_SETTINGS_TABS`)。功能頁頂端「這頁的熱鍵」`PageHotkeys.vue` 只唯讀列出(列取自 `hotkeyTable`,連結跳總表),全域熱鍵仍只在總表編輯。守門 `renderer/test/settings-ia.test.ts`、實跑旅程 `.claude/skills/verify/features/settings-ia.md`。

**第 39 步(2026-10-04)起左選單分兩組**:「設定」= `tabs/General.vue`(一般:介面 / 背景 / 啟動 / 瀏覽器預覽)、`Game.vue`(遊戲:遊戲 / 伺服器 / 客戶端語言 / 聯盟 / 交易站驗證;視窗標題 / 自動切換 / overlay / 點面板外關閉)、`PriceCheck.vue`(查價:搜尋條件 / 面板顯示 / 掛單與剪貼簿)、`StashChat.vue`(倉庫與聊天:倉庫搜尋 / 倉庫頁籤捲動 / 聊天指令)、`Hotkeys.vue`(熱鍵**總表**)、`About.vue`(更新與關於;資料來源只留 poe.ninja、支援遊戲版本 = 品牌卡片右側兩個大字塊,2026-10-14);「工具」= `Recognition.vue`(自動辨識,**2026-10-14 起兩代都在選單且移到工具組第一個**:PoE1 = 共用 + 倉庫價格 + 徽章外觀;PoE2 =共用(辨識語言 / OCR 狀態 / 隱私一句)/ 褻瀆 / 符文塑形 / 徽章外觀含符文價格門檻)、`Regex.vue`(正則 + 書籤快捷存取卡片)、`Dust.vue`(拆粉排行)、`Log.vue`(記錄 + 效能);組標題小字、組間分隔線。

分頁表 / 舊 id 映射在 `settings-tabs.ts`(`SETTINGS_TABS`、`resolveSettingsTab(id, game)`:舊 `chat` → `stash-chat`、PoE1 指定 `recognition` 照顯示(2026-10-14 起;`poe2Only` 機制保留)、不認得 → `general`;托盤 / 預覽 `#tab=` / App.vue `openSettingsTo` 都經它;`SettingsWindow` 顯示 `resolveSettingsTab(記住的分頁, 遊戲)`)。熱鍵總表列由 `hotkey-table.ts` `hotkeyTable(config, {overlay})` 產生(依功能分組:查價 / 設定選單 / 自動辨識(PoE2 褻瀆 / 符文四個;PoE1 倉庫價格暫停 `hotkeyStashToggle` / 框選 `hotkeyStashRegion` 兩個,2026-10-14)/ 倉庫搜尋 / 正則,順序 = main 註冊順序;全域熱鍵在這裡編輯、即時衝突沿用 `useHotkeyIssues`;**聊天指令熱鍵不列在總表**(2026-10-14 使用者裁定,推翻 2026-10-05 的 `cmd` 列):只在「倉庫與聊天」頁編輯,衝突檢查(`hotkeySlots`)仍涵蓋;倉庫搜尋 / 個別書籤熱鍵與項目綁定,留在各自頁面編輯、總表唯讀列出可點擊跳過去;window 模式只列查價兩個)。

**功能頁不再放全域熱鍵欄位**(守門 `renderer/test/settings-ia.test.ts`)。文字規則:畫面上的說明一句(`.lead` / `.note`),長說明收進 `HelpTip.vue`「?」(hover / 聚焦 / 點擊固定 / Esc,`aria-label` / `aria-expanded` / `role=tooltip`,氣泡不 Teleport、量位置往內推);只對某遊戲 / 伺服器 / overlay 有效的項目不符條件就**隱藏**(預設價格通貨只 PoE1、成交量只國際服、懸停物品只 PoE2、點面板外關閉只 overlay;倉庫與聊天 / 自動辨識在設定不是 overlay 時整頁換成 `OverlayGate.vue` 一句 +「前往遊戲」;判斷用設定 `overlayMode`),不再只放警告。`HotkeyInput.vue`(移植自 APT)、`tabState.ts`。

overlay:`App.vue` 的 `.settings-layer` 暗幕 + 置中浮動(寬 min(50rem, 92vw)、高 min(38rem, 88vh),rem = `--fs-base` × 1.23),點暗幕 / Esc / ✕ 關閉(點暗幕要按下與放開都在暗幕上,視窗內按下 / 拖曳後在暗幕放開不關;`createBackdropGuard`);**大小 / 位置可調並記住(第 21 步,2026-10-02,只在 overlay)**:四邊 + 四角把手調整大小、標題列空白處移動(按鈕 / 輸入元件上不觸發),pointer events + setPointerCapture,拖曳中只改畫面、放開才寫設定 `settingsWindow: {w,h,x,y} | null`(CSS px 相對 overlay;null = 上述置中預設),最小 480×360,顯示時 `clampSettingsRect` 夾進暗幕層(ResizeObserver;換解析度 / DPI 自動夾回、不回寫設定),標題列 ⟲「還原大小」= null;**獨立字級**:`settingsFontSize`(11–48,null = 跟隨全域 fsBase)→ 根元素 inline 重定義 `--fs-base` 與整組 `--fs-*`(pobtools.css 的 `--fs-*` 在 :root 已算好,只改 `--fs-base` 子元素拿不到)+ class `fs-own`;

設定視窗內沒有 rem,全靠 `--fs-*` / em,查價面板在根元素外完全不受影響;浮動預設大小與徽章外觀預覽改讀 `--app-fs-base`(全域字級)= 字級改變不改視窗大小;共用控制項(.btn/.input/.select/.seg)在 `fs-own` 下高度跟字級長(≤ 13 維持原高);「一般」分頁滑桿 +「跟隨全域」,視窗內 Ctrl + 滾輪 / Ctrl + = / - / 0(0 = 跟隨)快速調整(HotkeyInput 已 preventDefault 的不搶;overlay 選單本來就沒有 zoom 角色,window 模式靠 preventDefault 擋預設選單的 zoom 快捷);`provide(SETTINGS_FS_KEY)`(`settings-fs.ts`)給 DustTable / RegexList 列高(字級變 → rowH 重算)與 Regex 分頁 Teleport 到 body 的提示框 / 對話框;純函式在 `settings-window-geom.ts`;跟隨全域且沒存大小時不輸出任何 inline style = 與改版前逐像素相同。

設定開著時查價面板(含標題列、側邊限流鈕)整個隱藏,只剩設定視窗,關閉後有物品回查價面板、沒物品(overlayKey 叫出)整個收起並還焦點給遊戲;window 模式 / 瀏覽器預覽填滿內容區,容器寬 < 640px 左選單收成上方分頁(container query)。即時套用,沒有儲存 / 取消 | 根元素保留 `.settings-panel`(各分頁 unscoped 選擇器與關於頁授權 modal 以它為範圍);`.srow` 等列樣式在 `SettingsWindow.vue`。

**設定視窗內新寫的尺寸用 `--fs-*` / em,不要用 rem**(rem 跟 html = 全域字級,不跟獨立字級);Teleport 到 body 的元素要綁 `useSettingsFs().style` **與** `useSettingsFs().cls`(`fs-own`;共用控制項補高規則以 `:is(.settings-window, .rx-modal, .rx-tip).fs-own` 為範圍,新的 Teleport 元素 class 要加進這個 `:is()`,code review 第 C 批);測試 `renderer/test/settings-window-geom.test.ts`(含 `--fs-*` 公式與 pobtools.css 一致的守門)。OCR 框選由設定開啟時隱藏設定,確認 / 取消 / 清除後回到自動辨識分頁(`ocr-reveal.ts` `returnsToSettings`;第 39 步前是熱鍵分頁;這條路徑確認後**不**自動試辨識)

## `renderer/src/web/dust/`

拆粉排行面板:`DustPanel.vue`、`DustTable.vue`(虛擬捲動,欄寬依表格寬 container query)、`store.ts`;記憶 `userData/dust_ui.json`(標記/隱藏按聯盟分)。2026-09-30 起**在設定視窗的「拆粉排行」分頁**(`settings/tabs/Dust.vue`);查價標題列 ⚖ = 開設定並切到該分頁。WP-Q 的停靠 / 分隔條 / `dustDockRatio` 已移除(`Config.ts` 只挑已知欄位,舊設定檔帶這個鍵照常載入、不再寫出) | 單件拆粉在 `poe1/src/web/price-check/expected-value/DustValue.vue`(留在查價面板)

## `main/src/backgrounds.ts` + `renderer/src/web/{useTheme.ts,ui/BgLayer.vue,ui/BgLayerImage.vue}`

**自訂背景圖(2026-10-01)**:設定 `bg: { enabled, file, bright, panelOpacity, blur, layout }`(`normBg`;檔名規則 `normBgFile` 照 PobTools 去掉影片,main / renderer 各一份同 regex);設定 › 一般 › 背景「選擇圖片…」→ IPC `bg-pick`(`preview: false`)→ `dialog.showOpenDialog`(png / jpg / webp)→ 複製到 `userData/backgrounds/`(檔名 = 清理後原名 + sha256 8 碼,成功後刪舊圖)→ 設定只存檔名。載入 `app://bg/<檔名>`(`installAppProtocol`,開發模式也有)/ 預覽 `<prefix>bg/<檔名>`(token 保護),都經 `resolveBgPath` 防穿越。

呈現:`useBackground` 在 `<html>` 設 `data-bg` + `--bg-image/--bg-bright/--bg-blur/--bg-panel-pct`;**只畫在 `.bg-host`(`#price-window`、設定視窗)內**的 `.bgimg` + `.bgtint`(absolute、z-index -1、容器 isolation);面板不透明度只在 `.bg-host` 內重算表面色;overlay 的 html / 其他區域維持透明(`:root[data-bg]:not(.ppz-overlay)` 才塗 html)。

**可讀性(2026-10-01 使用者回報「透明面板後字不明顯」)**:`bgReadability` 另算 `--bg-read-pct` / `--bg-lift` / `--bg-halo`:只有圖上那層 `.bgtint` 照使用者的面板不透明度,容器內所有表面色(物品名列、篩選器、輸入框、標題列、表格列、按鈕、設定卡片)= max(使用者值, 地板值)(霧面 0 → 70%,霧面 ≥ 50 → 55%,中間線性);本身沒底色的閱讀區塊補一層 `--bg-lift` 到同一覆蓋率;文字加主題底色的光暈(面板越透明越濃,按鈕 / 輸入框另設 `text-shadow: inherit`,金底按鈕 / 徽章 / 彈出層 / 深色島不加);次要字色(`--ink-2/3`、`text-gray-600`)在背景模式提高對比。量測(四主題 × 面板 0/30/70 × 霧面 0/12,像素取樣):主要文字 ≥ 4.5:1、次要 ≥ 3:1。

**預先模糊(效能修正第 10 步,2026-10-01)**:霧面 > 0 時 `.bgimg` 不再用 CSS `filter: blur()` 即時模糊(本程式關硬體加速,捲動 / 查價結果更新時每次重繪都在 CPU 重做);`renderer/src/web/bg-bake.ts` `BgBaker` + `BgLayer.vue` 在圖 / 亮度 / 霧面 / 框大小 / dpr / 主題底色變了才用 canvas 照**同一串 filter**畫一次(解析度 = 框 × dpr × `BG_SCALE` 1.04,與 CSS `scale(1.04)` 對齊;底色 + cover 圖先畫再整張套 `brightness() blur()`;框外當透明,邊緣淡出與原本相同,刻意不 clamp)→ PNG blob URL → 預先 decode → `.bgimg` 的 `--bg-baked` + `data-baked`(CSS 改貼這張圖、`filter: none`);一次只畫一張、只畫最新、新圖好了才換、舊 blob revoke;霧面 0 / 載入或繪製失敗 = 原本的 CSS;**框大小變動(拖曳設定視窗)去抖**(2026-10-02 code review 第 B 批,`createResizeSettle`):停止變動 200 ms 後才重畫,期間沿用舊圖(`100% 100%` 拉伸,仍是模糊過的圖);

顯示 / 隱藏、還沒有圖、主題 / 霧面 / 圖片變更維持立即。⚠ **不可把 canvas 直接放進 DOM**(自成合成層 → 上面的文字從 LCD 次像素反鋸齒變灰階);⚠ 來源圖以 CORS 載入才能 `toBlob`:main `app://bg/` 回應只對 `APP_ORIGINS`(app://app、開發模式 Vite)回 `Access-Control-Allow-Origin: <該 origin>` + `Vary: Origin`(`backgrounds.ts` `bgCorsHeaders`,不用 `*`、不擴及其他路由)。驗證:改前 / 改後無頭截圖(四主題 × 霧面 0/12/24 × 面板 0/70 × 設定 / 查價)平均差 ≤ 0.53/255、最大差 ≤ 5/255(霧面 0 為 0);捲動拆粉表 rAF 平均 11.9 → 4.9 ms、點陣化時間 −63%。

文字光暈**維持三層**:減為一 / 兩層雖仍達標(最差主要 4.99 / 5.96、次要 3.49 / 4.57),但對比明顯下降(三層 6.14 / 4.83),捲動 rAF 只再快 0.2–0.3 ms,不划算。

**顯示位置與填滿方式(第 26 步,2026-10-03,使用者需求)**:`bg.layout: { panel, settings }` 各一組 `{ x, y, fit, zoom }`(`normBgLayout`;x / y 焦點 0–100 預設 50、fit `cover` 填滿(裁切)/ `contain` 完整顯示(留邊,空白處 = 主題底色 `--surface-0-c`)/ `zoom` 縮放(在 cover 上再 × `zoom` 100–300%,只在 zoom 模式有作用),壞值逐欄回預設;舊設定檔沒有 = 兩組預設 = 改版前的 cover 置中;Config 初始值改用 `normBg(undefined)`,⚠ 不可再淺拷貝 `BG_DEFAULT`(巢狀 layout 會共用、改到常數))。繪製矩形 `bg-bake.ts` `bgLayoutRect`:s = cover ? max(框寬 / 圖寬, 框高 / 圖高) × 倍率 : min(…);x = (框寬 − 圖寬 × s) × x%、y 同理(= CSS `background-position` 百分比語意;圖上 x% 的點永遠落在框的 x% 處 = 焦點保持可見);預設與舊的 `(框 − 圖) / 2` 逐位元相同(`bgCoverRect` 改為它的包裝)。

兩條路徑:預先模糊 `bgBakePlan` 用 `bgLayoutRect`(畫布 = 框 × dpr × 1.04,比例不變),bake 鍵含 fit / 有效倍率 / 焦點;CSS 路徑(霧面 0 / 載入中 / 失敗)`.bgimg` 的 `background` 改為 `var(--bg-pos, center) / var(--bg-size, cover)`,`BgLayer.vue` 依 `host` prop(`App.vue` `<bg-layer host="panel" />`、`SettingsWindow.vue` `host="settings"`)讀 `bgLayouts[host]` 寫 inline `--bg-pos` / `--bg-size`(`bgCssLayout`;預設不寫任何變數;zoom 要圖的原始大小 → 另載一次量大小換成框的百分比,量到前暫用 cover);⚠ 不能直接寫 inline `background-position/size`(會蓋掉 `.bgimg[data-baked]` 的 `0 0 / 100% 100%`)。

`BgLayer` 另把量到的框大小寫進 `bgHostSize` 給設定頁預覽框當長寬比(沒量過:面板 1:2、設定視窗 50:38)。設定 › 一般 › 背景(有圖才顯示)`BgLayoutEditor.vue` × 2:預覽框(高 9em、寬照比例,最寬 15em;只套亮度不套霧面)上拖曳準心 = 焦點(pointer capture、方向鍵 1% / Shift 10%)、水平 / 垂直滑桿、填滿方式三選一、縮放滑桿(非縮放時停用)、還原;拖曳 / 滑桿中只改草稿,放開(pointerup / change)才寫設定;純函式 `settings/bg-layout-ui.ts`;尺寸只用 em。驗證:無頭截圖(Electron `show: false`,900×700,假 host)預設設定下改前 / 改後(slate / light × 霧面 0 / 50 × 面板 0 / 70 × 查價 / 設定,且另一組設成縮放 300%)16 張全部 max 0;焦點左上 / 右下、contain(含右下)、zoom 200%(含左上)× 霧面 0 / 50 × 查價 / 設定都生效;同一 layout 預先模糊 vs CSS 即時模糊 max 4–11 / 平均 0.31–0.89,與預設本身(max 9 / 平均 0.89)同級。

**第 30.6 步(2026-10-03,效能)**:`BgLayer.vue` 改成閘門 —— 背景開著(`bgShownUrl`)且容器顯示中才掛本體 `BgLayerImage.vue`(原 BgLayer 內容);關閉 = 沒有圖層 DOM / observer / watcher;查價面板的 `v-show` 條件抽成 App.vue `panelVisible` 並傳給 `<bg-layer :shown>`,面板藏起時本體卸載,畫好的圖交給 `bg-bake.ts` `bgBakeCache`(`BgBaker.detach` / `adopt`),再顯示第一幀直接換上、鍵相同不重畫;背景關閉 / 換圖時 `useBackground` 清快取。⚠ 本體在 ResizeObserver 第一次回報前不可呼叫 `baker.update`(`measured`;掛載當幀的 rAF 比 RO 早,0 × 0 會把 adopt 的圖丟掉)。

**霧面 0 也預先處理**(`bgBakeSpec` blurPx 0、filter 只有 `brightness()`),CSS 即時路徑只剩載入中 / 失敗;`bgBakePlan` 在畫布取整造成兩軸比例不同時改在框上算落點再各軸換算(與 CSS 矩形重合)。數字見 `docs/perf/changes-round5.md` 30.6(霧面 0 大面積重繪 renderer CPU −41%、霧面 > 0 面板再顯示不再重畫、外觀 max ≤ 8/255)。

**B9(2026-10-14,開設定卡頓)**:解碼後的來源圖(<img>)留在 `bg-bake.ts` `bgSourceCache`(一次一張;BgLayerImage 卸載 / 設定視窗改大小重畫都不再重抓重解碼,換圖 / 背景關閉時 `useBackground` 與 `bgBakeCache` 一起清),畫之前 `redecode()` 非同步 decode(避免 drawImage 在主執行緒同步解碼);設定 › 一般的縮圖與兩個位置預覽框共用一張 ≤ 480 px 預覽圖(`useBgPreview` / `bgPreviewCache`),縮圖預先畫好亮度 + 模糊(`useBgThumb`),**不再對原圖即時套 CSS blur、預覽框不再自己解碼原圖**;⚠ 來源圖**不要轉 ImageBitmap**(重取樣不同,霧面 0 差到 14/255)、降解析度模糊評估後不採用(繪製只佔 2–10 ms,平均差 ~1/255 超門檻)。

數字見 `docs/perf/changes-round6.md` | 測試 `main/test/backgrounds.test.ts`(檔名 / 防穿越 / 預覽路由 / `bgCorsHeaders`)、`renderer/test/background.test.ts`(正規化、網址、CSS 變數、地板值 / 補足層 / 光暈、設定往返、樣式守門、預先模糊的 `BgBaker` 狀態機 / `bgBakePlan`;第 26 步:`normBgLayout` / 舊檔相容 / 不共用 `BG_DEFAULT`、`bgLayoutRect` 矩陣(cover / contain / zoom × 焦點 0/50/100 × 寬圖 / 高圖 × 寬框 / 窄框 + 焦點不變式)與預設逐位元相同、`bgCssLayout`、bake 鍵、`useBackground` 兩組各自套用、`bg-layout-ui.ts`、接線守門;第 30.6 步:霧面 0 預先處理、繪製矩形與 CSS 一致矩陣、`detach` / `adopt` / `BgBakeCache`)、`renderer/test-vue/bg-layer-gate.test.ts`(閘門真掛載:關閉 / 隱藏時 0 DOM / 0 observer / 不 bake、快取圖再顯示不重畫)

---

10. **主題 token 來自 PobTools `app.css`**(`renderer/src/theme/pobtools.css`);Tailwind 的 gray 色階等是指向 token 的別名,**移植的 poe1/poe2 `.vue` 不改 class**(例外:2026-10-24 Tailwind 4 升級的批次改名,見規則 6);要改色改 token。淺色主題下 tooltip 維持深色島。
