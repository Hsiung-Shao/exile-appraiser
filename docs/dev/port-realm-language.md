# 移植耦合點、伺服器、語言、價格來源

> 規則 2–9、15、17 全文。
> 2026-12-26 自 CLAUDE.md 原文搬出;精簡版守則與索引在 [../../CLAUDE.md](../../CLAUDE.md)。

2. **語言無關鍵對接**:詞綴送 trade stat id、物品名送 `refName`(intl)或 `name`(tw)。`items` 端點沒有 id,**禁止位置對位**。
3. **realm 模型**:`intl` = `www.pathofexile.com` + 英文名;`tw` = `pathofexile.tw`(裸 host)+ 繁中名。`useIntlSite` 由 realm+language 推導,不是開關。
`TradeClient` 狀態(限流、快取)每個 realm 各一套(`tradeSession(realm)`)。
**PoE2 國際服網頁在 `pathofexile2.com/trade/{search|exchange}/poe2/{league}/{id}`(2026-12-13,API 仍在 www.pathofexile.com)**:不吃 `?q=`(開成空白搜尋),搜尋 id = `query` 的 JSON → gzip → base64url,沒搜尋過時自己組;網頁網址一律走 core `tradeWebUrl`(`realm/config.ts`),元件不要自己拼。**網域可選**(2026-12-15,設定 `poe2TradeWeb`:`pathofexile2`(預設)/ `pathofexile` = 舊網域 `www.pathofexile.com/trade2` + `?q=`;renderer `main.ts` watch → core `setPoe2TradeWeb`,設定 › 查價只在 PoE2 國際服顯示;測試 `poe2/test/trade-web-domain.test.ts`)。台服 PoE2 與 PoE1 照舊 `?q=`。
**聯盟自動跟上新賽季(2026-11-14,使用者回報 3.30 開季後停在 Standard)**:載入清單時走 core `pickLeagueOnLoad(list, current, seen)` —— 清單第一個賽季軟核聯盟與設定 `leagueSeenBy[game][realm]` 不同 = 新賽季 → 切過去(私人聯盟除外;已選這個賽季的專家模式不動,上一季選專家模式的換到這一季的專家模式),同一個賽季裡使用者改選的照舊沿用;
清單除了啟動 / 切區 / 切遊戲,查價時(`queuePricesFetch` → `useLeagues().loadIfStale()`)超過 1 小時也會重抓(失敗 1 分鐘後才再試,已有清單時失敗不擋畫面);不另開計時器。測試 `core/test/leagues.test.ts`、`renderer/test/league-auto-switch.test.ts`。
4. **版號與 User-Agent**:版號用 `0.x.y` 語意版號(v0.1.0 起),root、`main/` 與各 workspace 的 `version` 保持一致。
Electron 把 `exile-appraiser/<version>` 寫進 User-Agent;GGG 的 Cloudflare 擋過舊版 Awakened PoE Trade 的產品名+版號
(`awakened-poe-trade/0.1.0` 403),但本產品名 0.1.0 / 0.1.1 / 3.29.0 實測皆 200(2026-09-30)——「major.minor 必須等於遊戲版本」是從 APT 照搬、**不適用本專案**。
**發版前跑 `npm run check-user-agent`**(以實際 UA 打 GGG 驗 200);遊戲改版或 GGG 政策改變時重驗。
5. **匿名查詢**:沒有 POESESSID、沒有登入。Cloudflare cookie 靠內建瀏覽器視窗(`openCaptcha`)解一次,與 `session.fetch` 共用。
**給使用者看的交易站網頁一律開系統瀏覽器**(`trade-site.ts` `openTradeSite` / `Host.openExternal`,使用者在那裡已登入);`openCaptcha` 只給「開啟驗證視窗」。
6. **移植檔只切耦合點**,每處加 `// exile-appraiser:` 註解。**例外(使用者 2026-10-14 裁定)**:查價面板**呈現層**(兩代 CheckedItem / FiltersBlock / FilterModifier* / FilterBtn* / TradeListing / TradeItem / PriceTrend / StackValue 等模板與樣式)可直接改寫,檔頭加「2026-10-14 B 改版:本檔呈現層已重寫」一段即可,資料 / 查詢邏輯仍只切耦合點。已切的:
- `poe1/src/assets/data/index.ts`:fetch/import.meta → `configureDataSource(DataSource)`
- `poe1/src/web/price-check/trade/common.ts`:Vue/AppConfig → `createRateLimitRules` / `tradeSession(realm)` / `adjustRateLimits(..., latencySeconds)`;`activeTradeContext()` 由 shell 注入
- `pathofexile-trade.ts`:`Host.proxy` → `ctx.http`,函式第一個參數是 `TradeContext`
- `core/src/http/RateLimiter.ts`:去 Vue,`queue = { value }`,`subscribe()`
- `poe1/src/web/background/Leagues.ts`、`trade/{RateLimiter,Cache}.ts`:轉接殼
- `.vue` 元件的改動見各檔頭 `exile-appraiser:` 註解
- **例外(使用者 2026-10-24 核准:升級到 Tailwind 4 的計畫,以及事後對本條例外的明確裁定)**:Tailwind 4 升級批次改了 poe1 / poe2 / renderer 約 49 個 `.vue` 的 class 名稱與 `<style>` 寫法(`rounded`→`rounded-sm`、`flex-grow`→`grow`、`@apply … !important`→`utility!`、每個含 `@apply` / `theme()` 的區塊加 `@reference`…),**不逐處加註**;範圍僅限**純樣式的 class 名稱與 `<style>` 語法改名,不含資料與查詢邏輯**(那部分仍只切耦合點、逐處加註)。完整對照列在 `docs/poe2-port-notes.md`「Tailwind 4 升級耦合點」;從 apt-patched / ee2-patched 重新同步移植檔後照該節重套(`@reference` 行本身帶 `exile-appraiser:` 註解)
- `poe2/…/trade/TradeItem.vue`(物品浮窗):tippy `appendTo: () => document.body` + flip 後備(第 14 項耦合點,原因見 `docs/poe2-port-notes.md`);設定 › 查價「滑鼠懸停顯示物品」只在 PoE2 顯示
- `poe2/…/trade/pathofexile-trade.ts` `requestResults`(第 19 步,耦合點 15):國際服 + 介面語言繁中 + 懸停浮窗不是「關閉」時,浮窗詞綴 / 物品名經自寫的 `trade/display-zh.ts` 換成 `data/poe2/cmn-Hant` 繁中(code review 第 B 批:不 await 資料,第一次背景載入、下一次查價生效;重用 `@/assets/data` 已載入語系 `LOADED_DATA`)(trade stat id → `ref` 配對、英文行須完整匹配英文 matcher、`negate`/`value` 挑變體,不唯一就保留英文;tier 不動),細節見 `docs/poe2-port-notes.md`「物品浮窗繁中」
- PoE2(`poe2/`)的完整清單見 `docs/poe2-port-notes.md`;`poe2/test/src-coupling.test.ts` 擋 src 再 import `@/web/Config` / IPC / `import.meta.env`
7. **未解析詞綴不丟棄**:`unknownModifiers` 一律顯示(UI 的 UnknownModifier、CLI 的 ⚠ 清單)。
8. Windows 環境:寫含中文的檔案用 Write/Edit,不用 PowerShell 讀改寫;spawn Electron 前移除 `ELECTRON_RUN_AS_NODE`(build/script.mjs 已做)。
9. **介面語言 `uiLanguage` ≠ 客戶端語言 `language`**:`language` 決定資料集與剪貼簿解析(切換要重載資料);`uiLanguage`(`cmn-Hant|cmn-Hans|en`)只換 UI 字串與托盤選單,不重載資料。新增 UI 字串兩語系都要補(`renderer/src/i18n/{cmn-Hant,en}.json` 的 `ppz.*`;簡中 `cmn-Hans*.json`(大陸用詞、遊戲名詞沿用台服譯名;2026-12-08 合併 PR #95)手動維護,沒補的鍵會退回繁中 → 英文;**簡中只是介面語言,查價不支援簡中**(使用者 2026-12-08 裁定:`language` 仍只有 `cmn-Hant|en`、不支援國服客戶端;設定 › 一般選簡中時語言列下方有一句說明 `ppz.ui_language_hans_note`);托盤在 `main/src/tray-strings.ts`;托盤右鍵選單只有 在瀏覽器開啟設定 / 版本灰字 / 檢查更新 / 結束,雙擊圖示叫出視窗;「開啟設定資料夾」在設定 › 更新與關於,IPC `config-open-folder`)。
**第 27 步(查價依物品文字自動判斷語言,`docs/item-language.md`)**:國際服的剪貼簿文字語言 ≠ `language` 時改用文字的語言解析(查詢只用語言無關鍵 → 與客戶端語言設對時逐字相同);
台服一律 `language`(英文文字照舊 `item.wrong_language`)。判斷 = `core/src/realm/item-language.ts`(名牌區 `ITEM_CLASS` / `RARITY` 標頭,**字串取自各語系 client_strings**);
兩代 `assets/data/index.ts` 每個語系一套繫結(`activateLangData`,最多兩套、綁 DataSource、失敗回復),`loadForLang` = 客戶端語言那一套(PoE2 `PRIMARY_DATA` / PoE1 `PRIMARY_LANG`);
adapter `prepareItemText(text, realm)` / `dataLanguage()`,與 `loadData` 共用佇列。renderer `App.vue` `load()` 先 `prepareItemText` 再解析;`dataLanguage`(`web/games/active.ts`)決定 `useIntlSite` 與一鍵回報重算;
⚠ **背景功能(揭露面板 OCR、符文塑形)的「客戶端語言」一律取 primary,不得改回讀 `LOADED_DATA`**(查價時目前那一套可能是另一語言);PoE2 host 選項 `language` 由 adapter 設,renderer provider 不給。
15. **poe.ninja 只有國際服**:只在 `realm === 'intl'` 抓;價格表快照 15 分鐘 TTL(`userData/cache/ninja/`),同一執行抓過後 31 分鐘才更新,且最近 20 分鐘有人查價才上網。
自動驗證/測試**只用錄製檔**(`core/test/recordings/ninja/`),不為了測試真的打 ninja。
17. **拆粉基數以 APT `unique.disenchantValue` 為主**;poe-dust 只補 `goldCost` / `slots` 與排行的**固有勢力**(`inherentInfluencesFromPoeDust`:只接受 n=1/2 且 q0、q20 兩欄恰好吻合),不覆寫 disenchantValue。
單件查價有物品文字,勢力照 parser;資料同步後重跑 `node scripts/dust-crosscheck.mjs` 並更新 `core/test/dust.test.ts` 的統計。
