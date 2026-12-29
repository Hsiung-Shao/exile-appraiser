# PoE2 adapter 移植筆記(**已完成**,2026-09-28)

來源:`D:\codeproject\過時專案\ee2-patched`(Exiled Exchange 2 zh-TW fork,MIT)@ `fc7de73c`。
架構同 poe1(衍生自 Awakened PoE Trade),內容已分歧:Parser.ts 2,293 行 vs 1,750,多 `augment-builder.ts`、`calc-base.ts`。

## 結果一覽
| 項目 | 位置 |
|---|---|
| workspace | `poe2/`:`src/{parser,assets,web/price-check/{filters,trade,item-editor,trends},web/{background,ui}}` 與 E 的 `renderer/src` 同路徑、同 `@/…` 匯入 |
| 對外入口 | `poe2/src/index.ts`(`poe2Adapter`、`createPresets`、`createTradeRequest(preset, item)`、`searchPrices`、`webSearchUrl`)|
| renderer 入口 | `poe2/src/renderer-entry.ts`(Vite alias `@poe2-entry`;型別宣告 `renderer/src/web/games/poe2-entry.d.ts`,一致性由 `renderer-entry.check.ts` 把關)|
| CLI | `poe2/src/cli.ts`;root `npm run check -- <檔> --game poe2 --realm both [--online]`(`scripts/check.mjs` 依 `--game` 轉 workspace)|
| 資料 | `data/poe2/{cmn-Hant,en}/`、`item-drop.json`、`remnants.json`(逐位元組自 E);`*.index.bin` 由 `make-index-files --game poe2` 產生(與 E 本機產物逐位元組相同)|
| 交易站 data 快照 | `data/poe2/trade/{intl,tw}/{stats,items}.json`(`scripts/fetch-poe2-trade-data.mjs`;抓取時間記在 MANIFEST `sources["data/poe2/trade"].fetchedAt`)|
| 測試 | `poe2/test/`:E 的 `renderer/specs/` + `golden-query` + `trade-client` + `src-coupling`,共 546 項 |

## 實際切的耦合點(每處檔內有 `// exile-appraiser:` 註解)
| # | 檔案 | 上游 | 替換 |
|---|---|---|---|
| 1 | `assets/data/index.ts` | `fetch(import.meta.env.BASE_URL + 'data/…')` ×7 | `source().text/binary(...)`;`configureDataSource` 由 `assets/data/source.ts` 持有並 re-export |
| 2 | `assets/client-string-loader.ts` | 動態 `import(BASE_URL + client_strings.js)` | `source().module(...)` |
| 3 | `web/background/TradeData.ts`(整檔取代) | Vue `createGlobalState` + `Host.proxy` 線上抓 www `/api/trade2/data/{stats,items}`,30 分鐘重抓 | 同形狀的非 Vue 單例;來源是可注入的 `TradeDataLoader`,預設讀 DataSource 的 `trade/intl/*.json` 離線快照;拿掉計時器 |
| 4 | `parser/Parser.ts`(錯語系提示) | `AppConfig().language` | `hostOptions().language`(`parser/host-options.ts`)|
| 5 | `parser/magic-name.ts` | `AppConfig().language === 'cmn-Hant'` | `hostOptions().language` |
| 6 | `parser/augment-builder.ts` | `AppConfig('price-check').savedAugments` | `hostOptions().savedAugments`(預設 `{}`)|
| 6b | `parser/augment-builder.ts` `augmentEffectValues` / `augmentText`、`parser/Parser.ts` `modifiedBfs` / `determineAugments`(2026-12-24)| `zipHashAndValues`:沒有 `#` 的句子不佔格 → 數值錯位、不同組數值輸出 `ve(shouldn't see this)`;辨識插槽符文時混進別的部位的數值、到上限回傳的 `[]` 被當成最短組合 | 依效果順序取值並照物品印的寫法顯示;`determineAugments` 改寫:只看該部位、插槽數以內找效果加總剛好相等的組合(`modifiedBfs` 刪除,`test/Parser/augment.test.ts` 的 BFS 案例改用真實數值)。資料由規則 P37 重建(CLAUDE.md 規則 1);守門 `poe2/test/augment-effects.test.ts` |
| 7 | `web/price-check/filters/fill-augments.ts` | `AppConfig('price-check').searchStatRange` | `hostOptions().searchStatRange` |
| 8 | `trade/common.ts` | `shallowReactive` 單例 `RATE_LIMIT_RULES`、`AppConfig().apiLatencySeconds`、`getTradeEndpoint` re-export | `tradeSession(realm)`(每 realm 一套限流 + 快取)、`adjustRateLimits(..., latencySeconds)`、`getTradeEndpoint()` 讀 `activeTradeContext()`;provider 持有者在 `trade/context.ts` |
| 9 | `trade/pathofexile-trade.ts` | `Host.proxy`、`opts.accountName` | `ctx.http`、`ctx.accountName`;函式第一參數 `TradeContext`;URL 用 core `tradeApiBase(realm, 'poe2')`(`/api/trade2/*`,聯盟 encode);快取鍵含 realm;`pathofexile-trade.ts` 的 `TradeRequest` 型別改 export(符文塑形點選查交易站 `runeshape/trade-lookup.ts` 直接組 body) |
| 10 | `trade/trade-api.ts`(Vue composable) | `AppConfig().accountName` | `activeTradeContext()` |
| 11 | `trade/RateLimiter.ts` / `Cache.ts` | Vue 版 | 轉接 core(core `Cache` 併入 E 的 `purgeIfDifferentCurrency`)|
| 12 | `web/background/Prices.ts`(整檔取代) | poe.ninja(EE2 自家代理 `api.exiledexchange2.dev`) | 第 24 步起是**轉接殼**:renderer 以 `setPriceSource()` 注入 poe.ninja 價格源(`renderer/src/web/background/poe2-price-source.ts`),本檔包成上游 `usePoeninja()` 介面(`findPriceByQuery` 回 divine 計價的 `primaryValue` / `volumePrimaryValue` / `maxVolumeCurrency` / `sparkline` / `url` / `cx`,`autoCurrency`、`cachedCurrencyByQuery`、`xchgRate` = 1 div 換幾 ex、區間運算);沒注入或沒有價格表 = 原本的「沒有價格」行為。型別、`DivCurrency`、`displayRounding` 照抄。不 import Vue(getter 讀 renderer 的 shallowRef)|
| 13 | `.vue` | 見各檔頭 | `CheckedItem.vue`:移除 PricePrediction / Tip / 贊助區塊(PriceTrend / StackValue 第 24 步加回,見「通貨價格區」),`useEn` 改 `AppConfig().useIntlSite`,網址 encode;`TradeListing.vue`:網址 encode、外開走 `Host.openExternal`;`TradeLinks.vue`:`Host.openExternal`;`UnknownModifier.vue`:移除「重載交易站資料」鈕(離線快照重載無意義、`Host.selfDispatch` 不存在);`RateLimiterState.vue` 沿用 poe1 的改寫版 |
| 14 | `trade/TradeItem.vue`(2026-10-01,檔案是 CRLF,保持) | 結果列物品浮窗:`tippy(row, { interactive: true, placement: "left", … })` 沒設 `appendTo`,interactive 預設掛在 reference 的 parentNode(結果表格內);祖先 `.price-main` `overflow-y:auto`、`.price-panel.is-overlay` / `.bg-host` `overflow:hidden` 把面板左側的 popup 裁掉 | 加 `appendTo: () => document.body`(脫離所有 overflow 祖先);`.pob-dark`(Popover.vue `setDefaultProps`)與 `item-tooltip` 樣式是全域規則、色票在 `:root`,掛點改變不影響。另加 `popperOptions` flip 後備 `right → bottom → top`:window 模式面板佔滿視窗寬、左右都放不下時預設 flip 失敗(實測 popup left = -445px),後備讓它落在列的上下並由 preventOverflow 夾回視窗內。overlay 模式照 EE2 放面板左側 |
| 16 | `filters/{UnknownModifier,FiltersBlock}.vue`、`trade/TradeListing.vue`(2026-10-08 就地回報;PoE1 同名三檔同樣改) | 回報按鈕只在查價面板最下方,使用者不知道有這個功能 | 各加一個 `<report-inline>`(renderer `web/ui/ReportInline.vue`,經 `@/web/ui/` 退回 renderer):未解析詞綴旁「回報這條」(`mode="mod"`)、詞綴清單上方條數 +「回報問題」(`mode="summary"`,`showUnknownMods` 時)、查價錯誤框 actions「回報問題」(`mode="trade"`,帶錯誤訊息)。元件 `inject(REPORT_INLINE_KEY)`,App.vue provide;沒注入(CLI / 測試)整個不畫。報告內容同底列「回報這件」,另帶一行 `error` 說明是哪條詞綴 / 哪個錯誤(`renderer/src/web/report-inline.ts`)。**2026-12-19**:`trade/TradeListing.vue` 的 `<p>Error: {{ error }}</p>` 換成 `<trade-error-text :error="error" />`(renderer `web/ui/TradeErrorText.vue`):限流 / Cloudflare / 交易站故障 / 網路不通顯示一般說明,`mode="trade"` 這時不畫回報鈕 |
| 18 | `CheckedItem.vue`(2026-12-19;PoE1 同名檔同樣改) | 官方通貨交易所每小時成交 | 2026-12-26 起併進 `<price-trend>` 畫的 `web/price-panel/CurrencyPrices.vue`(原 `<exchange-card>`);不能在交易所買賣的物品整塊不畫;台服用台服自己的資料(2026-12-24) |
| 17 | `filters/{FilterModifier,FiltersBlock,create-presets}`(2026-10-14 破裂切換鈕 + 破裂詞綴預設可見;PoE1 同名三檔同樣改) | 破裂物品的破裂詞綴預設送 explicit id,破裂版本是 `hide_for_crafting` 的隱藏孿生;顯示的 explicit 列又常被 pseudo 合計吃掉(PoE1 戒指破裂智慧)或因「用在 DPS 屬性」隱藏(PoE2 弓破裂物理)→ 使用者只在「已隱藏」看到破裂詞綴(實機回報) | `create-presets` 在 pseudo 預設建好後加一行 `revealFracturedRows(pseudoPreset.stats, item)`:每條破裂詞綴挑一列代表列顯示(有 explicit 列用它、被 pseudo 吃掉就把孿生拿出來,同組其他列維持隱藏;不可再製作的物品沒有孿生 → 唯一來源、無倍率的 pseudo 列)。孿生當代表列時改成一般詞綴(tag explicit、送 explicit id、鈕不亮,與有自己 explicit 列時起始狀態一致);pseudo 合計列照上游不動。**查詢差異**:孿生雖未勾選仍以 `disabled: true` 隨查詢送出,這條的 id 由 fractured 變 explicit(快照 `poe1/test/fixtures/en/ring-rare-01.query.intl.json` 一行,2026-10-14 使用者接受);其餘情況只改 hidden。`FilterModifier.vue` 只加 import + 註冊 + 一個 `<filter-modifier-fractured>`(PoE2 在 `flex-col` 內、元素詞綴按鈕下方;PoE1 在詞綴列下方 `ml-5 mt-1`);`FiltersBlock.vue` 只加 `provide(FRACTURED_FILTERS_KEY, () => props.stats)`。自寫 `filters/FilterModifierFractured.vue`(圓角膠囊 + 閃電圖示 +「破裂」,送破裂 id 時 = 金框 / 淡金底 / 金色粗體,`aria-pressed`;字串 `ppz.fractured_toggle.*`)與純邏輯 `filters/fractured-toggle.ts`:可見、來源全部是破裂詞綴的列才有鈕(PoE2 explicit 類來源會合併,混了一般詞綴不給);打開 = tradeId 換 `stat.trade.ids.fractured`、勾選、其他送同一組 fractured id 的列取消勾選;關閉 = 換回 explicit(pseudo 退路列回 pseudo id);切換時不改 tag。測試 `poe{1,2}/test/**/fractured-{toggle,visible}.test.ts`、`renderer/test-vue/fractured-toggle-mount.test.ts` |
| 15 | `trade/pathofexile-trade.ts` `requestResults`(2026-10-02 第 19 步) | 浮窗詞綴 / 物品名照 fetch 回應顯示(國際服 = 英文) | `displayZhFor(ctx.realm)` 一行(code review 第 B 批起同步、不 await)+ `parseFetchResult` 之後套 `toZh(displayItem, result.item)` 一行;邏輯全在自寫的 `trade/display-zh.ts`(下方「物品浮窗繁中」)|
| 19 | `CheckedItem.vue`、`trade/common.ts`、`filters/create-item-filters.ts`(2026-12-24;PoE1 同名檔同樣改)| 有兌換代碼就查「以物易物」(`/exchange`,`TradeBulk.vue` / `pathofexile-bulk.ts` / `bulk-api.ts`)| 一律查「搜尋道具」,以物易物的檔案刪掉;從上游重新同步時不要帶回來,見「任何查價都不查以物易物」 |

## 行為修正(非耦合點,ee2-patched 同樣有這些問題、尚未回補)
| 檔案 | 問題 | 修正 | 回歸 |
|---|---|---|---|
| `parser/Parser.ts` `parseNamePlate` | 沒有 `Item Class:` 行一律當寶石(上游 meta 技能寶石 hack)→ 交易站「複製物品」文字(無 Item Class)的傳奇 / 稀有 / 魔法 / 普通物品全部 `item.unknown` | 稀有度是物品稀有度時不強制歸類,交給 `findInDatabase` | `test/Parser/auspex-and-magic-tablet.test.ts`(觀鳥者:英文原文 + GGPK 組的繁中) |
| `parser/magic-name.ts` `magicBasetype` | 只比長度、同長取先出現 → 詞綴名含物品名時挑錯底材(繁中「昇華的幻像異界之譫妄碑牌」→「幻像異界」) | `anchorRank`:繁中底材必在名稱結尾、英文底材緊接 `of` 之前或在結尾,位置優先再比長度 | 同上 + `test/Parser/magic-name-collisions.test.ts`(`scripts/scan-magic-name-collisions.mjs --from ../Pob2/pob-zh-engine` 產生的 GGPK 詞綴名 × 底材潛在碰撞,已知歧義列在測試檔) |

**與原計畫不同處**:`Parser.ts:1420,1425` 的 `useAugment` 沒有改成回呼 —— 它來自 `web/price-check/item-editor/augment.ts`,
實際是純 TS(無 Vue / 設定依賴),所以整檔照搬,Parser 的 import 不動;只有 `savedAugments` 為空(預設)時它不會被呼叫,
行為與「預設 no-op」相同,但使用者在物品編輯器存了符文時也能正確預填。

## renderer 接線
- 設定 `game: poe1 | poe2`(設定面板「遊戲」),`main.ts` 監看 `[game, language]` → 重載該遊戲資料集 + `app_i18n`
  (`./data/<game>/<lang>/app_i18n.json`),載完才更新 `web/games/active.ts` 的 `loadedGame`;App.vue 依它選 parser、
  `CheckedItem`、`RateLimiterState`,切換時清掉舊物品。不必重啟。
- 聯盟:`leagueBy[game][realm]`(舊 `leagueByRealm` 讀檔時併入 `poe1`);PoE2 清單 `/api/trade2/data/leagues`,
  預設規則照 E(清單 > 2 取 index 2)。
- 切到 PoE2 時若視窗標題仍是 `Path of Exile`,自動改 `Path of Exile 2`(反之亦然;自訂過的不動)。
- **未鑑定傳奇(2026-10-03 修空白面板)**:上游 `PriceCheckWindow.vue` 在 `CheckedItem` 上方掛 `unidentified-resolver/UnidentifiedResolver.vue`,
  本專案移植時沒掛 → 未鑑定傳奇(`noUniqueSelection`)整塊不畫、也沒有任何錯誤,查價面板只剩標題列(v0.1.1 起就有)。
  現在元件逐字移植到 `poe2/src/web/price-check/unidentified-resolver/`,經 `@poe2-entry` 的 `UnidentifiedResolver` 由 App.vue 掛在 PoE2 `CheckedItem` 上方;
  行為照上游:列出這個基底的傳奇(`ITEMS_ITERATOR` 找 `unique.base`,變體不分;只有一個就自動選),選定 = 物品 `info` 換成那個傳奇
  (`App.vue` `onIdentify` → `parsed = ok(identified)`,同上游 `handleIdentification`),之後照一般傳奇查(名稱 + 基底 + `identified: false`)。
  查價區另包 `renderer/src/web/ui/ErrorBoundary.vue`:元件出錯時顯示錯誤框 + 寫 `[renderer-error]`(含堆疊)進 main log,不再整塊空白。
- `main/src/HostClipboard.ts`:加 `Rarity: ` / `稀有度: ` 開頭(E 的 `uncutSkillGemLine`,PoE2 未切割技能寶石沒有「物品種類」行)。
- **`@/…` 解析依 importer**:`renderer/vite.config.mts` 的 `gameAwareAtAlias()` —— importer 在 `poe2/src` 時先找 poe2/src 再退回 renderer/src;
  其餘維持「parser / assets/data / web/price-check → poe1」。型別版是 `poe2/tsconfig.vue.json` 的 `@/*: [poe2/src, renderer/src]`。
  renderer 的 tsconfig **不讀** poe2 原始碼(同一 program 的 `@/parser` 只能指一邊),renderer 以 `@poe1/…`、`@poe2/…`、`@poe2-entry` 引用。
- `renderer/public/images` 補 E 的 `404.png`、`annul.png`、`extractor.png`、`jeweler.png`、`socket2.png`、`augments/`、`item-display/`;
  tailwind `content` 加兩個 package 的 .vue、colors 補 E 多的 fire/cold/lightning/normal/magic/rare/unique/rose/fuchsia/slate。

## 測試對照(E 562 項 → 本 repo)
| E 的 spec | 處置 |
|---|---|
| Parser/*、data/dataLoader、web/price-check/**、web/useTradeApi、zhTW/*(dataset-invariants 的 `KNOWN_STAT_GAPS` 棘輪、14 組 fixture) | 全搬,517 項全綠 |
| `web/client-log.test.ts`(30)、`web/item-check.test.ts`(4)、`web/library/libraryChaos.test.ts`(5) | 不適用:客戶端 log、物品檢查 widget、library 不在查價範圍,未搬 |
| `web/prices.test.ts`(2) | 不適用:測的是 EE2 自家代理的 blob 切割;價格源改由 renderer 注入,轉接殼另測 `test/web/background/prices-adapter.test.ts`(第 24 步) |
| `Parser/parsers.test.ts` 的 ja / ko / ru 三列 | 移除:本 app 只出貨 en / cmn-Hant 資料 |
| `zhTW/stat-coverage.test.ts`「其他語系只准變少」 | 移除(同上);cmn-Hant / en 兩個零缺陷斷言保留 |
| 新增 `golden-query`(16)、`trade-client`(8)、`src-coupling`(5) | |

`vitest.setup.ts` 的三個 mock → `setupTests()`:`configureDataSource(nodeDataSource(data/poe2))` + `configureTradeDataLoader(snapshot)` +
`setHostOptions`(照上游 mock:language 預設 en、savedAugments `{}`、searchStatRange undefined)+ 拒絕網路的 TradeContext provider。

## trade2 API(實測 2026-09-28)
- `/api/trade2/search/{league}`、`/api/trade2/fetch/{ids}?query=`、`/api/trade2/data/leagues`;兩區相同。
- 聯盟清單兩區結構相同 `{ result: [{ id, realm: 'poe2', text }] }`,台服 id 為繁中(`阿德爾的符文` 等),路徑段必須 encode。
- 網頁 `/trade2/search/poe2/{league}/{id}`。
- 搜尋 id 已是新式 gzip+base64url(`H4sI…`)。

## 資料規格差異(vs poe1)
- `items.ndjson`(4,072 筆):namespace 只有 ITEM/UNIQUE/GEM;多 `tags[]`、`augment`(符文/魂核)、`map.tier`、`gem.awakened`。
- `stats.ndjson`(2,524 筆,無群組列):多 `id`(GGPK stat id)、`trade.count`。
- 索引演算法與 poe1 不同(stats 的 `string` 與 `advanced` 都進索引;items 名稱索引沿用上游 `namespace::refName` 去重),見 `scripts/make-index-files.mjs`。
- 上游缺交易 id 還缺 42 條,清單在 `ee2-patched/ee2-交易id缺口清單.md` 與 `poe2/test/zhTW/dataset-invariants.test.ts` 的 `KNOWN_STAT_GAPS`。

## 物品浮窗(結果列滑鼠懸停,2026-10-01 第 14 步)
- 元件(`TradeItem.vue` / `TooltipItem.vue` / `UiDetailedItemImg.vue`、`pathofexile-trade.ts` `parseFetchResult` / `getTier`)原本就已移植;補的是設定頁選項(設定 › 查價,**只在 PoE2 顯示**(2026-10-15 起 PoE1 也有浮窗、兩代都顯示,見下「PoE1 查價結果懸停浮窗」),`renderer/src/web/settings/tabs/PriceCheck.vue` + `price-check-options.ts`;三選一 關閉 / SHIFT + 懸停 / 始終懸停顯示,預設 keybind,綁 `priceCheck.itemHoverTooltip`,字串 `ppz.item_hover*`)與上表第 14 項的掛點修正。
- 切換選項要重新查價(新結果列)才生效:tippy 在列 mounted 時依當時設定建立(與 EE2 相同)。
- 資源:`/images/item-display/*.png` 24 張、`/images/augments/*` 皆在 `renderer/public/images/`;`item.*` 字串在 `data/poe2/<lang>/app_i18n.json`。上游缺 `item.duplicates`(繁中,會退回英文)與 `item.map_item_quantity`(程式裡已註解掉),資料單向同步不手補。物品圖示是 `web.poecdn.com` 外部圖。
- 驗證:node 單元測試 `renderer/test/price-check-options.test.ts`;畫面以無頭 Chrome + 假 `window.host`(錄製的 `poe2/test/docs/fetchResponses*.json` 當 search / fetch 回應)驗過 overlay / window 模式、背景開關、淺色主題、三種選項。

## 物品浮窗繁中(2026-10-02 第 19 步)
- 條件:**國際服**且**介面語言** `uiLanguage === 'cmn-Hant'`(浮窗的 `item.*` 標籤本來就跟介面語言,詞綴跟著它);英文介面、台服(回應本身是繁中)完全不動。`HostOptions` 新增 `uiLanguage`(renderer `main.ts` provider 傳 `AppConfig().uiLanguage`,型別 `Poe2HostOptions`)。
- 資料:`data/poe2/en/stats.ndjson` + `data/poe2/cmn-Hant/{stats,items}.ndjson`,與目前載入的客戶端語言無關,第一次需要時由 DataSource 讀一次(`loadDisplayZhData`,失敗只記錄、浮窗維持英文)。**不自行翻譯任何字**。
- 載入不擋查價(2026-10-02 code review 第 B 批):懸停浮窗設成「關閉」(`HostOptions.itemHoverTooltip === 'off'`,renderer 傳 `AppConfig().priceCheck.itemHoverTooltip`)→ 不載不翻;
  `requestResults` 不 await 資料 —— 已載好就同步翻,還沒載 → 這次英文、背景載入,載好後下一次查價(含快取結果)就是繁中。
  重用 `@/assets/data` 已載入的那一個語系(`LOADED_DATA`,`loadForLang` 全部載完才設):客戶端繁中 → 繁中 stats / items 用記憶體的 `STATS_ITERATOR` / `ITEMS_ITERATOR`,只另讀 `en/stats.ndjson`;
  客戶端英文 → en stats 用記憶體的,另讀繁中 stats / items。建出的對照表與三個檔直接讀**深度相同**(測試守著);換語系載入中(`LOADED_DATA` 為 undefined)就三個檔都讀。
- 對接(語言無關鍵,不做位置對位):每行自己的 trade stat id(新格式 `mods[i].hash`,去掉 `stat.` 前綴;舊格式 `extended.hashes[type][i][0]`;選項型 `…|64921` 退回去掉選項;完整 id 查不到才用 `stat_N` 跨類別)→ 繁中條目的 `trade.ids` → 以 `ref` 配英文條目。英文行(`parseAffixStrings` 後、`
` 兩側空白正規化)必須**完整匹配**某個英文 matcher(`#` = 數值、其餘字面相同);繁中 matcher 以 `negate` / `value` 旗標挑(英文 value 單數形而繁中沒有對應變體時,退用同 negate、無 value、恰一個 `#` 的繁中 matcher;選項型詞綴不退)。數值依 `#` 順序原字串代入,模板字面 `+#` / `-#` 的正負號兩邊對齊。結果不唯一(同旗標多種寫法)→ 保留英文。
- 物品名:傳奇 `name` → `UNIQUE::refName`;`typeLine === baseType` → `ITEM` / `GEM`;繁中名必須唯一。稀有隨機名、魔法物品 typeLine(帶詞綴名)保留英文。
- 不動:tier 標籤、顏色、行數與順序、veiled、物品屬性 / 標籤(`Corrupted` 等仍是上游原樣;類別行與需求行 2026-10-14 起翻、預設分支的屬性名 2026-10-30 起翻,見下)。
- 覆蓋率(錄製回應 `poe2/test/docs/fetchResponses*.json` + 符文塑形 fetch 錄製):92 / 104 行。保留英文 12 行:同旗標多種繁中寫法 6(`explicit.stat_3917489142` 物品稀有度、`2065500219` 怪物效用、`2777224821` 換界石數量、`1825943485` 精髓、`1276056105` 金幣、`1263695895` 照亮範圍);英文模板對不上 3(`791928121` ×2「Causes …Stun Buildup」:繁中條目 ref 是不帶 Causes 的另一條;`3793155082` 交易站文字少了「Map has」);資料沒有的 id 1(`explicit.stat_3076483222|64921` 最後通牒獻祭);回應沒有 hashes 2(Vase Relic)。清單與逐行結果在 `poe2/test/web/price-check/trade/__snapshots__/display-zh.test.ts.snap`。
- 測試 `poe2/test/web/price-check/trade/display-zh.test.ts`(逐行快照、覆蓋率、tier 不變、刻意破壞、錯置 hashes、英文介面 / 台服不翻、`requestResults` 端到端);畫面以第 14 步同法(無頭 Chrome + 假 `window.host`)截圖比對繁中 / 英文介面。
- **2026-10-14 補翻(使用者實機 Viper Coat 領主鎖甲:符文詞綴、類別行、需求行仍是英文)**:
  - 根因:符文詞綴 `rune.stat_3523867985`「#% increased Armour, Evasion and Energy Shield」的繁中條目有兩種同旗標寫法(`增加#%護甲、閃避、和能量護盾` / `增加#%護甲值、閃避和能量護盾`)→ 判為不唯一保留英文(不是符文合計值的問題);類別行(`properties[0]`)與需求行原本就不在翻譯範圍。
  - 同旗標多種寫法:另讀台服交易站快照 `data/poe2/trade/tw/stats.json`,同一個 trade stat id 的文字代入同樣數值後**恰好命中其中一個候選**才採用(只用來挑、不產生新字串;交易站只有正向寫法,reduced 行仍保留英文)。錄製回應覆蓋率 92 → 97 / 104(物品稀有度、怪物效用、換界石數量、精髓、照亮範圍解開;金幣 `1276056105` 仍不唯一)。
  - 類別行(2026-10-15 改用遊戲本身的物品種類名,使用者裁定):`properties[0]`(無數值)名稱 → GGPK `ItemClasses` 繁中名(`data/poe2/item-classes/item-classes.json`,`node scripts/sync-poe2-item-classes.mjs --from ../Pob2/pob-zh-engine` 由 pob-zh-engine 的 PoE2 GGPK 抽取表 `itemclasses` 單向同步,MANIFEST 前綴 `data/poe2/item-classes` 記 fetchedAt / game_version / 來源 sha256,不手改)。對接:交易站名稱 = GGPK `Id` 或英文名(`Body Armour` → 胸甲、`Helmet` → 頭部、`Tablet` → 碑牌),沒有才比「英文名去掉結尾 s」(`Charm` ↔ `Charms` → 護符、`Waystone` ↔ `Waystones` → 換界石);繁中名必須唯一。對不上保留英文(`Quarterstaff`:GGPK 英文 `Quarterstaves`、`Flask`:GGPK 只有生命 / 魔力藥劑)。
  - 需求行:依 `requirements[].type`(62 等級 / 63 力量 / 64 敏捷 / 65 智慧)取繁中 `client_strings` 的 `REQUIRES`(`需求: `)與 `REQUIRES_LINE` 裡的字 → `需求: 等級 ` + `80, 67 力量, 67 敏捷`;有未知 type 整行保留英文。
  - 三份補充資料各自載入,失敗只記錄、該部分維持英文。測試 `poe2/test/web/price-check/trade/display-zh-props.test.ts`。
  - **啟動後預先載入(2026-10-15,使用者回報重啟後第一次查價浮窗全英文)**:`scheduleDisplayZhPreload(realm)`(`@poe2-entry` 匯出),renderer `main.ts` 在 PoE2 資料載好後與 遊戲 / 資料語言 / 伺服器 / 介面語言 / 浮窗設定 改變時呼叫;符合翻譯條件且還沒載才排到 `requestIdleCallback`(最多等 5 秒;沒有就 `setTimeout` 2 秒),不拖慢啟動。查價時的背景載入仍是後備。量測(Node,同一份資料):整份載入約 50 ms、常駐約 6 MB(客戶端繁中時重用記憶體裡的 stats / items,增加更少);翻 21 件約 9 ms(第一次編 RegExp)/ 2.4 ms —— 與使用者 log 的記憶體 560 MB → 1.1 GB、1.4 秒 longtask 不在同一量級,不是它造成。
- **屬性名(2026-10-30,PoE1 同類修正後的交叉審查發現)**:`buildNameBlock` 的常見屬性(護甲、每秒攻擊次數、地圖階級…)本來就是 `item.*` 介面鍵、由 TooltipItem 翻;
  走預設分支的屬性名是英文原樣 —— 文字是 `<英文> `,`Quality` 是 `<英文>: {0}`。`translatePropLabels` 只換這兩種形狀的英文部分、保留後綴與數值;`item.*` 鍵行、查不到的行不動。
  資料:`item-classes.json` 新增 `strings`(`sync-poe2-item-classes.mjs` 加讀 GGPK `clientstrings` 白名單 `Quality` / `Level` / `ItemDisplayStackSize` / `UltimatumItemisedTrialLevel` / `ItemDisplaySanctumFloors`
  + `alternatequalitytypes.Description` 整張(飾品 / 珠寶催化劑品質類型 13 種,例 `Quality (Life Modifiers)` → `品質（生命詞綴）`);PoE2 GGPK 字串帶顯示標記 `[Quality]` / `[Tag|文字]`,
  同步時照 EE2 `parseAffixStrings` 剝掉;非 clientstrings 的 id 帶 `表名:` 前綴)。同一英文對到多個繁中就不收。品質類型的交易站寫法已用國際服唯讀查詢確認與 GGPK 英文相同。
  帶佔位的屬性行(藥劑 / 護符 `Lasts {0} Seconds` 等)與寶石標籤行仍是英文(同 PoE1)。測試 `poe2/test/web/price-check/trade/display-zh-prop-names.test.ts`。

## PoE1 查價結果懸停浮窗(2026-10-15,計畫 `cheerful-riding-pearl.md`「二」)
- PoE1 原本沒有浮窗;移植 EE2(MIT)的 `TooltipItem.vue` / `TradeItem.vue` tippy 設定與 `parseFetchResult` / `parseModBlock` / `getTier`,改寫成 PoE1 版:
  `poe1/src/web/price-check/trade/display-item.ts`(`parseFetchItem`:PoE1 `frameType` → 稀有度、新格式詞綴依 `domain` 分到破裂 / 隨機 / 工藝區、舊格式字串以 `extended.hashes` 取 tier 與 trade id、
  勢力 / 破裂 / 追憶 / 分化 / 汙染 / 複製 / 未鑑定 → 底部標籤、插槽 `B-G B`、多值屬性各自上色;每行帶語言無關的 `key` 與 `tradeId`)、
  `TooltipItem.vue`(物品卡片;插槽以文字行顯示,不疊在圖示上 —— PoE1 插槽是顏色 + 連線,與 PoE2 `UiDetailedItemImg` 的符文插槽不同,故不共用)、
  `TradeItem.vue`(一筆掛單:長條 `<tr>` / 方塊 `.listing-tile` 原本寫在 TradeListing,搬過來並持有 tippy;設定照 PoE2:interactive、left、`appendTo` body、flip 後備;
  `itemHoverTooltip` off = 不建 tippy 也不畫掛點、keybind = 按住 Shift 才啟用、always)。合併掛單顯示 `groupedResults` 第一筆的物品。
- `pathofexile-trade.ts`:`FetchResult.item` 加 `FetchItem` 型別、`PricingResult.displayItem`、`requestResults` 解析(try / catch,失敗只記錄);**查詢組法不動**(golden-query 0 差異)。
- 繁中化 `poe1/.../trade/display-zh.ts`:演算法同上一節(PoE2 耦合點 15),改接 PoE1:`stats.ndjson` 有群組 → 攤平;
  台服交易站快照 `data/poe1/trade/tw/stats.json`(`node scripts/fetch-poe1-trade-data.mjs`,2026-10-15 抓一次,2.6 MB / 17757 條)當同旗標多寫法的決勝;
  類別行 / 屬性名 / 物品等級 / 插槽 / 需求行 / 底部標籤 → `data/poe1/item-classes/item-classes.json`(`node scripts/sync-poe1-item-classes.mjs --from ../Pob2/pob-zh-engine`:
  PoE1 GGPK `itemclasses` + `clientstrings` 白名單,GGPK 3.29.0.1;2026-10-30 起改 3.29.3 並加讀 `alternatequalitytypes.Description`
  (催化劑 / 地圖品質類型 `Quality (Attribute Modifiers)` 等 18 種)與 `keywordpopups.Term`(`Intangibility`)、白名單補 `ZanaInfluencedItem`
  (`Memory Strands`),這些屬性名之前保留英文;資料檔裡非 clientstrings 的 id 帶 `表名:` 前綴)。PoE1 client_strings 沒有 `REQUIRES`,需求行改用 GGPK `ItemRequirementsLabel` / `Level` / `StrengthShort`…;
  依 `requirements[].type` 重組成 `需求 等級 68, 103 敏捷`。PoE1 `@/assets/data` 沒有 `LOADED_DATA` → 用 `ACTIVE_LANG` + `STATS_ITERATOR` / `ITEMS_ITERATOR` 重用目前繫結的語系。
  宿主注入 `configureDisplayZh({ options, source })`(renderer `main.ts`;CLI / 測試不注入 = 不翻),idle 預載 `scheduleDisplayZhPreload` 同 PoE2(`main.ts` 的 watch 擴及 PoE1)。
- 設定 › 查價「滑鼠懸停顯示物品」兩代都顯示(`hasItemHover` 一律 true)。
- 錄製:`poe1/test/docs/fetchResponses.json`(`node scripts/record-poe1-fetch.mjs`,2026-10-15 國際服 Standard 實查 6 類 × 2 件:稀有戒指 / 傳奇金縷帽 / 電弧寶石 / 破裂手套 / 工藝弓 / 塑者胸甲;
  已剝帳號名 / 角色名(→ sellerN)、whisper、倉庫、非標價備註)。覆蓋率:有 trade id 的詞綴 55 / 55 行全翻;寶石詞綴(回應沒有 hash)6 行保留英文、寶石標籤行與寶石屬性值(`20 (Max)`、`29 Mana`)保留英文。
- 測試:`poe1/test/display-item.test.ts`(P1)、`poe1/test/display-zh.test.ts`(P3–P5)、`renderer/test-vue/poe1-item-tooltip-mount.test.ts`(P6)、`renderer/test/price-check-options.test.ts`(P7)。
  **待使用者實機確認**:真實 overlay 浮窗位置、Shift 模式、繁中化結果與圖示載入。

## 通貨價格區(2026-10-02 第 24 步,使用者要求 PoE1 / PoE2 都要有)
- 元件:PoE2 `web/price-check/trends/PriceTrend.vue`、`stack-value/StackValue.vue`、`web/ui/CoreCurrencyImg.vue`(EE2 移植,檔頭 MIT 出處);PoE1 同名兩檔在 `poe1/src/web/price-check/{trends,expected-value}/`(APT 移植 + EE2 的成交量區塊)。兩代 `CheckedItem.vue` 把它們掛回原位(filter-name 之後 / 搜尋鈕與結果之後)。
- 改動(`exile-appraiser:` 註解):走勢圖 `vue3-apexcharts` → 手繪 SVG `renderer/src/web/ui/PriceSparkline.vue`(y 軸 drawMin / drawMax、面積填到底,漲 `--ok` 跌 `--bad` 持平 `--ink-3`;不加依賴);**只對 poe.ninja exchange 類顯示**(`cx` / `exchange`;傳奇等 item overview 不顯示);沒有價格整塊不顯示(上游的「? ×」後援刪掉);`trade_result.highest_volume` 只有 en → `ppz.highest_volume`、`/hr` → `ppz.per_hour`;外開 `window.open` → `Host.openExternal`;成交量顯示依設定 `priceCheck.currencyVolume`(`price-trend.ts` `volumeParts`)。
- **走勢與「漲跌 %」跟著卡片上的價格單位(2026-12-23)**:poe.ninja 原始走勢的計價基準逐列不同(PoE1 對混沌石、PoE2 對神聖石;基準自己那列例外:PoE2 神聖石對混沌石、PoE1 混沌石對神聖石),
  直接畫會與價格反向(實例:PoE2 神聖石寫 306 崇高石,面板 ▼23%、懸浮選單 +57.7%)。`findPriceByQuery` 因此不再給原始走勢(`graph` / `sparkline`),改給 `trendIn(單位)` = 懸浮選單 / 物價追蹤同一支 `overlay/price-track.ts` `trackTrendIn`,
  兩代 PriceTrend 以 `trendIn(price.currency)` → `price-hero.ts` `marketChangeOf` 組卡片;換算要用的那列沒有走勢 → 不畫。
  漲跌 % 與箭頭改成 **7 天首尾漲跌**(與懸浮選單相同,一位小數),不再用上游的標準差 × 2(波動幅度)與「多數日子在 0 以上」的箭頭判斷。掛載測試 `renderer/test-vue/price-trend-mount.test.ts`。
- 價格源 / 單位見上表第 12 項與 `docs/ninja-poe2.md`「查價面板『通貨價格區』」。PoE2 剪貼簿查價也呼叫 `queuePricesFetch`(節流不變);台服 / 私人聯盟沒有價格表 → 整塊與 StackValue 都不顯示、不發 poe.ninja 請求。
- 設定 › 查價「通貨每小時成交量」四選一(不顯示 / 通貨 / 物品 / 兩者,預設兩者;兩代都顯示)。
- **連帶影響(價格源接上後 PoE2 開始有值,行為 = EE2)**:結果列「(X ex)」換算價(`pathofexile-trade.ts` `requestResults` 的 `normalizedPrice`;掛單幣別不是 ex / div 才顯示)、`ExtractionValue`(第一筆掛單低於「符文合計 − 萃取石」時紅框)、`ItemSumPrice`(物品編輯器 / 結果列的符文合計)、`FilterModifierAnointment`、`QualityEditor` 的觸媒總價。符文塑形 `priceOf` 不經這條路,行為不變。上游已知小毛病照舊:`normalizedPrice` 是 `displayRounding` 字串(小數點兩側有 hair space),`ExtractionValue` 以 `parseFloat` 讀回時小數會被截掉。
- 驗證:`core/test/ninja.test.ts`「走勢與成交量」、`core/test/units.test.ts`、`renderer/test/price-trend.test.ts`、`poe2/test/web/background/prices-adapter.test.ts`;畫面以無頭 Chrome + 假 `window.host`(錄製的 ninja 快照 + 錄製的 trade2 exchange 回應)截圖:PoE1 神聖石、PoE2 破裂石(錄製檔沒有 Delirium / 液態情緒類別)× 成交量「兩者」/「不顯示」、台服、PoE1 傳奇(不顯示)。

## 相關物品(2026-10-06,使用者要求「過去 APT 有的這個功能」)
- 元件:PoE2 `web/price-check/related-items/RelatedItems.vue`(EE2 移植)、PoE1 同名檔在 `poe1/src/web/price-check/related-items/`(APT 移植),兩者模板 / 樣式與上游相同;`getItemPrices` 等搬到 core `games/related-items.ts`(純函式、兩代共用),上游 id 找不到物品時整塊變英文 `Can't find "…"`,這裡改成略過那一筆 + log `[related]` 一次。
- 資料 `data/poe{1,2}/item-drop.json`(本來就同步進來);**耦合點 12 補充**:轉接殼 `web/background/Prices.ts` 的 `ITEM_DROP` 原本寫死空陣列,改成 getter 讀 `@/assets/data` 已載入的 `ITEM_DROP`(上游 EE2 由價格源附帶)。
- 接線(renderer `App.vue`,上游 PriceCheckWindow.vue 同位置):overlay 在側欄、緊貼查價面板、限流鈕上方(包 ErrorBoundary);window 模式沒有側欄 → 查價區 CheckedItem 下方;`relatedItemsComponent` 依 `loadedGame` 切兩代;**只在國際服**(價格只有 poe.ninja,台服整塊不出現)。
- 已知資料缺口(測試鎖數字):PoE1 2 筆(The Beachhead 系列傳奇地圖不在 items.ndjson)、PoE2 6 筆(`Techrod's Revenge`、`Zarokh's Reliquary Key: …`、`Sekhema's Resolve // Ring`、`Edyrns Tusks` 少撇號等)。
- 驗證:`poe1/test/related-items.test.ts`、`poe2/test/related-items.test.ts`(真實資料 + ninja 錄製檔 / 假價格源、全量 id 對照)、`renderer/test-vue/related-items-mount.test.ts`(兩代真掛載 + App.vue 接線守門)。

## 查價面板 B 改版(2026-10-14,設計稿 B,計畫 `cheerful-riding-pearl.md`)
使用者裁定:為了差異化,查價面板**呈現層**可直接改移植檔(推翻守則 6「只切耦合點」在這一層的限制);資料 / 查詢邏輯不動(`createPresets`、filters 資料結構、trade / bulk API),golden-query 快照 0 差異。改到的移植檔檔頭加一段「2026-10-14 B 改版:本檔呈現層已重寫」,不再逐處加 `// exile-appraiser:`。

### P3 詞綴卡片
- 共用元件(renderer `web/price-panel/`,移植檔以 `@/web/price-panel/…` 引用):`mod-cards.ts`(純函式 `splitModCards` / `modCardOf`:pseudo → 「偽屬性(總和)」卡、其餘 → 「詞綴」卡,PoE1 群組列看 `meta`;順序不變、已選數 = 沒停用的列)、`ModCard.vue`(卡片標題 + 「N / M 選用」,`data-card` / `data-part` 錨點)、`ModSwitch.vue`(`role="switch"` 開關)、`ModRange.vue`(最小–最大範圍膠囊,輸入框以具名插槽放入)、`ModSeg.vue`(二選一分段鈕)。顏色全用主題 token(`--edge-*`、`--surface-*`、`--ink-*`、`--gold*`),尺寸用 em。
- 兩代 `FiltersBlock.vue`:可見詞綴(`filteredStats`,含「顯示已隱藏」時)分兩張卡;詞綴卡另放未解析詞綴、空清單提示(PoE2 另有「無法判斷破裂詞綴」提示),只有偽屬性列時詞綴卡不畫;`report-inline mode="summary"` 掛點保留在卡片上方;預設組合改分段鈕、收合鈕改膠囊;隱藏 / 收合 / 詞綴來源切換照舊。物品標頭膠囊列(物品等級、品質、「已選 N 項」等 FilterBtn)維持在卡片上方。
- 兩代 `FilterModifier.vue`:勾選框 → `ModSwitch`(同一個 `toggleFilter`、同 `type`:PoE1 `submit`、PoE2 `button`,行為等同勾選);最小 / 最大 → `ModRange`(ref / v-model / focus / 右鍵清除 / 滾輪不變);偽屬性列的「偽屬性 x N」標籤改「來自 N 條詞綴」;未選用列文字變淡;第二列縮排由 `w-5` 改成開關寬度(`.lead`)。PoE2 的勾選框原本與文字同一顆按鈕,改成開關 + 文字按鈕兩顆(都呼叫 `toggleFilter`)。PoE1 群組展開時的未勾選提示動畫改在開關底色上。
- 兩代 `FilterModifierFractured.vue`(自寫):單一「破裂」切換鈕 → 「一般 / 破裂」二選一(`ModSeg`,`data-action="fractured-toggle"`、`data-choice`);邏輯仍是 `fractured-toggle.ts`,只新增呈現用包裝 `fracturedMode` / `selectFracturedMode`(選到目前那一邊不做事)。代表列 / 隱藏規則(`revealFracturedRows`)不變。
- 兩代 `FilterBtnLogical.vue` / `FilterBtnNumeric.vue`:外觀改膠囊(選用中 = 金色淡底),行為不變。
- 新字串(只新增 `ppz.*`):`ppz.mod_cards.{mods,pseudo,count,from_n,switch}`、`ppz.fractured_toggle.{normal,group,title_normal}`。
- 驗證:`renderer/test/mod-cards.test.ts`(分組純函式)、`renderer/test-vue/mod-cards-mount.test.ts`(兩代 FiltersBlock 真掛載:兩張卡 + 已選數、開關切換 `filter.disabled`、範圍膠囊、來自 N 條詞綴)、`renderer/test-vue/fractured-toggle-mount.test.ts`(二選一)。`test-vue/mini-dom.ts` 補了 no-op `addEventListener` 與 `<select>` 的 `options`(v-model 指令需要)。

### 實機後調整(2026-10-14)
- 一般物品頂端「建議售價」價格區(`PriceHero` `mode="item"`、`buildItemHero`、兩代 `price-hero-adapter.ts`、CheckedItem 讀 TradeListing ref 的接線)使用者看過實機後移除;一般物品只看掛單卡標題列「最低」。通貨市價卡 / 你的這一疊保留。
- 掛單卡被壓扁:CheckedItem 是 `.layout-column`(height 100%),掛單根節點 / 卡片帶 `min-h-0` 被 flex 壓到 22px、內層 `overflow-y-auto` 再裁掉掛單 → 兩代 TradeListing / TradeBulk 改 `.listing-root` / `.listing-card` / `.listing-body`(`flex: none`、不另開捲動區),跟著面板捲動。
- 金額 `fmtAmount(n, unit)`:div / exalted / mirror 保留一位小數(12.5 div 不再顯示 13)。
- 市價卡補回「底材」標示(有價值的底材,原本 ItemQuickPrice `#item` 插槽的 `:base_item`;新字串 `ppz.hero.base_item`)。
- 範圍膠囊「最小 / 最大」placeholder 與「–」改 `--ink-2`(placeholder 選擇器原本寫成 `:slotted(input::placeholder)`,編出來無效)。

### 通貨價格卡:兩個來源並排(2026-12-26,使用者要求)
使用者看截圖:「顯示大小會有種誤導哪邊比較準確的感覺,但是事實上準確度時常會互換」。原本 poe.ninja 是大字「市價」卡、通貨交易所是下方小字表格、「你的這一疊」只用 poe.ninja 算。
- 三張卡(`PriceHero` / `StackCard` / `ExchangeCard`,連同兩代 `StackValue.vue`)合成 renderer `price-panel/CurrencyPrices.vue`:列 = 神聖石 / 崇高石 / 混沌石,欄 = poe.ninja 與通貨交易所,字級與顏色相同;**不可替任何一邊放大、上色或標「建議」**。
- 同一列兩邊用同一個換算方向(`price-hero.ts` `compareRows`:「1 個物品 = N 單位」或「1 單位 = N 個物品」),一疊的價值兩邊各算各的、同一個單位(`compareStack`)。
- 每個來源標自己的資料時間(poe.ninja = 快照抓取時間);「非即時價格」標在整張卡上;說明一行寫明兩邊都不是現在的價格。
- poe.ninja 才有的 7 天漲跌 / 成交量放在下方一行,漲跌寫明計價單位(不放在換算列旁:反向列會看成相反方向)。
- 只有一邊有資料就只剩一欄(台服沒有 poe.ninja;命運卡不在交易所清單)→ 兩代 `CheckedItem` 一律掛 `<price-trend>`,不看有沒有 poe.ninja 價格。PoE1 的崇高石列只在交易所有成交時出現。
- 測試 `renderer/test/price-hero.test.ts`、`renderer/test-vue/{currency-prices,exchange-card,price-trend}-mount.test.ts`;實跑旅程 `.claude/skills/verify/features/currency-prices.md`。

## 魔法 / 稀有底材預設查 type(2026-10-15,使用者裁定,與 APT / EE2 不同)

使用者回報 PoE1 查術士手套 / 螺旋戒指 / 動能魔杖時預設只查類別(「類別:戒指」),結果混進其他底材。使用者原話:查詢內容本身照查價面板調整,「固定查底材只是為了確保查詢不出現其他底材」。

APT / EE2 規則:魔法 / 稀有走 pseudo preset,`searchRelaxed = { category, disabled: opts.exact }` → 預設查類別;另有工藝價值時多一個「底材」preset(預設不選)。

改法(兩代 `filters/create-item-filters.ts`,`// exile-appraiser:` 註解):`isMagicOrRareBase(item)`(魔法 / 稀有的武器 / 防具 / 飾品 / 箭袋,範圍同 `trends/getDetailsId.ts` `isValuableBasetype`;因 getDetailsId 反向 import 本檔,為免循環引用另寫一份)時 `searchRelaxed.disabled = true` —— 預設查該底材 `type`、不送 `category`,**不看物等、成品也一樣**。preset 仍是 pseudo,詞綴勾選 / DPS / 防禦等照上游;FilterName 點一下可切回類別。普通物品本來就查 `type`;珠寶、換界石、地圖、星團等不動。

(同日先試過「預設切到底材 preset」(commit 7236d68),會把詞綴與 DPS 換成底材 preset 的查法,使用者否決後撤回。)

影響(golden-query 逐筆比對 8294d40,每份只有 `type_filters.filters.category` 移除 + `query.type` 新增):PoE1 `en/ring-rare-01.query.intl`(Opal Ring);PoE2 `boots-rare-luxurious-slippers-01`、`helmet-rare-kamasan-tiara-01`、`spear-rare-soaring-spear-01`、`wand-rare-dueling-wand-01` 各 intl / tw + `en-` intl(共 12 份)。測試 `poe1/test/default-base-preset.test.ts`、`poe2/test/web/price-check/filters/default-base-preset.test.ts`;`poe2/test/zhTW/trade-query.test.ts`「sends English names/types」的法杖 / 便鞋改為預期 `type`。

## 工藝詞綴「一般 / 工藝」二選一(2026-10-16,使用者回報)

> **已被取代**(2026-10-16 同日):由下一段「詞綴全部列出 + 統一機制選擇」接手;`crafted-toggle.ts`、`FilterModifierCrafted.vue`、`ppz.crafted_toggle.*` 與三支測試已移除。以下保留當時的紀錄。

回報:PoE2 稀有藍寶石「海怪 裂毀者」的「增加20%法術暴擊傷害加成」是**已工藝**後綴,面板卻標「隨機」、送 `explicit.stat_274716455`。原因:`filters/create-stat-filters.ts` 有 explicit id 時把工藝併成 explicit 列,另推隱藏的工藝孿生(`crafted.stat_…`、`hide_for_crafting`)—— 與破裂同構。

做法(照「一般 / 破裂」):自寫 `filters/crafted-toggle.ts`(`craftedIds` / `canToggleCrafted` / `craftedMode` / `selectCraftedMode`)+ `FilterModifierCrafted.vue`(`ModSeg`,`ppz.crafted_toggle.*`),掛在 `FilterModifier.vue` 破裂二選一旁。只對可見、來源全部是工藝、同時有 explicit / crafted id 的非 pseudo 列;選工藝 = 改送 crafted id 並勾選、孿生取消勾選;選一般 = 換回 explicit。預設一般 = golden-query 0 差異。只做 PoE2(PoE1 工藝台詞綴本來就是獨立的工藝列);褻瀆同樣有隱藏孿生,可同法擴充。

上線實測(Forbidden Rites,四條不帶數值):一般 9 筆(1–36 div,交易站 explicit id 也命中工藝貨)、工藝 7 筆(1–20 div)。使用者實機回報「一般仍出現工藝詞綴」→ 一般且勾選時,`trade/pathofexile-trade.ts` 另加 `not` 群組排除這條的 crafted id(已有勾選中的列直接送同一組 crafted id 時不加,避免矛盾),實測一般 2 筆(27、36 div)+ 工藝 7 筆 = 原本 9 筆。同日先做過「無工藝詞綴」按鈕(整件物品排除工藝,條件須用 `not` 群組排除工藝數 ≥ 1,`max 0` 對無工藝掛單一筆都不中),使用者改採本做法後已 revert。測試 `poe2/test/web/price-check/filters/crafted-toggle.test.ts`、`renderer/test-vue/crafted-toggle-mount.test.ts`、`renderer/test/crafted-toggle-i18n.test.ts`。

## 詞綴全部列出 + 統一機制選擇(2026-10-16,計畫 `rustling-shimmying-charm.md`,PoE1 / PoE2)

回報(PoE2 胸甲「末日的 真實之衛」):防禦詞綴被併進護甲 / 閃避合計(`hide_used_in_prop`)、抗性與生命被偽屬性合計**直接丟掉**、工藝火焰抗性只剩隱藏孿生、符文詞綴被藏起。

**A 詞綴全部列出**(兩代 `filters/`):
- 偽屬性吃掉的詞綴:`create-stat-filters.ts` `initUiModFilters` 在 `filterPseudo` 前後比對 `ctx.statsByType`,被拿掉的照常產生自己的列(`pushAggregatedRows`)—— 可見、`disabled: true`、`revealed` + `fromAggregate`。可再製作的物品,沒有 explicit id 的破裂 / 褻瀆 / 工藝稍後會被推回自己的列,這裡略過。PoE1 另把 `filterEquipmentProps` 用掉的(防禦 / DPS 合計)同樣列出並標 `fromAggregate`(上游原本直接丟掉)。
- PoE2 防禦 / DPS 合計用掉的(`item-property.ts` `removeUsedStats`):不再設 `hide_used_in_prop`,改標 `revealed`(本來就以未勾選條件送出,查詢不變)。
- PoE2 傳奇的符文 / 增幅詞綴(`hideAllAugments`):不再 `hide_const_roll`,改標 `revealed`、預設不勾。
- `revealed` = preset 自動勾選(`enableAllFilters` / `enableGoodRolledFilters`、PoE1 Variant / Foulborn / Vestigial 預設勾選)跳過、傳奇「可見列 ≤ 3 全勾」不計入;`fromAggregate` = 未勾選時**不送進查詢**(兩代 `trade/pathofexile-trade.ts`,避免條件數暴增 / Query is too complex)。
- 破裂:`fractured-toggle.ts` `revealFracturedRows` 不拿 `fromAggregate` 列當代表列(照舊孿生 / pseudo 退路);已有代表列的同一條 `fromAggregate` 列收成 `hide_for_crafting` 免得重複;`canToggleFractured` 對 `fromAggregate` 列回 false。

**B 統一機制選擇**:兩代 `filters/mechanism-toggle.ts`(`mechanismOptions` / `mechanismMode` / `selectMechanism` / `mechanismNotIds`)+ `FilterModifierMechanism.vue`(`ModSeg`,`data-action="mechanism"`,`ppz.mechanism.*`),掛在 `FilterModifier.vue`,取代 PoE2「一般 / 工藝」二選一;一般列不再出現 `FilterModifierFractured`,只有 pseudo 退路列保留。
- 選項:非 pseudo / property、來源全部是隨機詞綴(PoE1:explicit / fractured / crafted;PoE2 另加 desecrated / rune(符文)/ added-rune)、stat 有 explicit id 的列 → `normal` + 該 stat 有 id 的機制(PoE1:破裂 / 工藝;PoE2:破裂 / 工藝 / 褻瀆 / 增幅 = `rune`);只有一般不顯示;固定 / 附魔不列。id 一律取自 `trade.ids[ModifierType.X]`。
- 只對魔法 / 稀有物品(主對話裁定):傳奇 / 普通、地圖類(PoE2 換界石 / 碑牌 / 地圖 / 地圖碎片;PoE1 地圖 / 異界地圖 / 邀請 / 探險日誌)不給選項。元件與 PoE2 查詢傳 item 判斷;兩代 `create-presets.ts` 另包一層 `markMechanismEligibility` 在不適用物品的列標 `noMechanism`(PoE1 `createTradeRequest` 沒有 item)。golden-query / en-client 0 差異。
- 模式由 tradeId 對應(PoE1 工藝台詞綴送 crafted id → 預設「工藝」;PoE2 符文列 → 「增幅」)。選非一般 = 改送該機制 ids、勾選、送同一組 ids 的孿生取消勾選;選一般 = 換回 explicit(勾選不動)。
- 「一般」排除(使用者 2026-10-16 裁定,code review 後改):**只排除該列「來源本身」的機制** —— 勾選中、模式一般、來源全部是單一機制 X(PoE1 破裂 / 工藝;PoE2 破裂 / 工藝 / 褻瀆)的列,`not` 只放該列 X 的 ids;一般隨機來源與符文(增幅)列不排除。原因:交易站 `not` 群組是「整件物品含該 stat id 即排除」,符文與隨機詞綴可同 stat 並存、PoE1 工藝混合詞綴亦同,排除其他機制會誤殺正常掛單(且 base_item preset 預設查詢會帶 not)。多列合併成**一個** `not` 群組(去重;已被勾選列直接送出的 id 不放)。PoE2 取代 v0.3.1 每列一組的工藝排除;PoE1 併進既有的 `qNot`。
- **「不限」(2026-10-18,使用者回報:機制開關關著也帶 `not`;破裂 / 褻瀆在哪條詞綴因物品而異,排除會漏掉大部分同類掛單)**:來源本身是破裂 / 工藝(PoE2 另有褻瀆)且該機制有 id 的列,選項最前面多一個「不限」(`any`,送 explicit、不排除)並為**預設**;「一般」改成使用者選了才排除(`StatFilter.mechanismExclude`,`selectMechanism(…, 'normal')` 設、選其他清掉)。來源是一般隨機的列沒有「不限」(一般本來就不排除)。`mechanismDefault` 對這種列回 `any` → 機制開關關著時不顯示按鈕、也不帶 `not`。

**呈現(使用者實機回饋:機制按鈕太佔畫面、新列出的詞綴要另一區折疊;純呈現層,查詢組法不變)**:`renderer/src/web/price-panel/mod-cards.ts` `splitModCards` 多分「原始詞綴」卡(`raw`:`revealed` 且非 pseudo,PoE1 群組看 meta),兩代 `FiltersBlock.vue` 放在詞綴卡與偽屬性卡之間、`ModCard` `collapsible`(標題列 `data-part="card-toggle"`)、預設收起、換物品回收起;底部「機制」開關(`data-action="mechanism-visible"`,設定 `priceCheck.showMechanism`,預設關,`mechanism-visibility.ts` / `useShowMechanism.ts`)—— 關著時只有模式被改過(不等於該列原本機制 `mechanismDefault`:tag 本身是機制就是它,例如符文列 = 增幅、PoE1 工藝台詞綴 = 工藝,其餘一般)的列顯示機制按鈕。測試 `renderer/test/raw-card.test.ts`、`renderer/test-vue/raw-card-mount.test.ts`。

測試:`poe{1,2}/test/**/mechanism-toggle.test.ts`、`renderer/test-vue/mechanism-mount.test.ts`、`renderer/test/mechanism-i18n.test.ts`;破裂既有測試不動。

## Tailwind 4 升級耦合點(2026-10-24,計畫 `drifting-swimming-kay.md` 階段 5)
Tailwind 3.4 → 4.3 的批次改名,poe1 / poe2 / renderer 共約 49 個 `.vue`;**不逐處加 `exile-appraiser:` 註解**(守則 6 例外),從 apt-patched / ee2-patched 重新同步移植檔後照下表重套。
| 項目 | 改法 | 原因 |
|---|---|---|
| `rounded` | → `rounded-sm`(class 與 `@apply` 皆是;`rounded-full` / `rounded-lg` 等不動) | v4 把 v3 的 `rounded`(4 px)改名 `rounded-sm`,裸 `rounded` 變成 0.25rem 的新刻度,外觀不同 |
| `flex-grow` / `break-words` / `outline-none` | → `grow` / `wrap-break-word` / `outline-hidden` | v4 改名 |
| `bg-gradient-to-*` | → `bg-linear-to-*/srgb` | 改名 + v4 預設 oklab 內插,加 `/srgb` 維持 v3 色階 |
| `bg-[size:2rem]` | → `bg-size-[2rem]` | v4 任意值語法 |
| `bg-opacity-50`(poe2 `AugmentEditor.vue`) | 刪除 | v4 移除該 utility,且該元素本來就沒有背景色,沒有視覺差 |
| `@apply … !important`(poe1 `TradeBulk.vue`) | → `@apply bg-gray-700!` | v4 的 important 寫法 |
| 含 `@apply` / `theme()` 的 `<style>` 區塊 | 區塊開頭加 `@reference "<相對路徑>/renderer/src/theme/tailwind.css"; /* exile-appraiser: … */`(38 處 / 35 檔) | v4 的 SFC 樣式是獨立編譯單位,不 `@reference` 就認不得 utility |
| `RateLimiterState.vue`(兩代) | module CSS 的巢狀 `:global { animation: shakeX … }` → 另一個非 module `<style>` 的全域 class `ppz-limited-shake`,模板 `:class` 同時掛 `$style.limited` | v4 的處理順序把巢狀 `:global { 宣告 }` 靜默丟掉(按鈕不再搖),無錯誤訊息 |
| `theme('spacing.2')`、`theme('borderRadius.DEFAULT')` 等 | **不改**(由 `tailwind.css` 的 `@config` 讀 `renderer/tailwind.config.cjs`,v4 相容層照常解析) | 省去 60 處改寫;日後完全移除 `@config` 時才需要換成 `var(--…)` |
另外三個**不在移植檔內、但同一次升級必須處理**的項目(bug 審查與實測發現,commit 見下):① Font Awesome / animate.css / `assets/font.css` 的 `@import` 從 App.vue 搬到 `renderer/src/main.ts` 的 JS `import`(`@tailwindcss/postcss` 內嵌 `@import` 不重寫 `url()`,dist 有 18 個字型 `url()` 指向不存在的檔案,圖示與遊戲字型在正式版壞掉);② FA 7 圖示預設等寬(`width: var(--fa-width, 1.25em)`),相容層 `tailwind-preflight.css` 把根的 `--fa-width` 設 `auto` 維持 v6 外觀;③ `renderer` 的 `build` 接 `scripts/check-dist-css-urls.mjs`,dist CSS 的 `url()` 有缺檔就失敗。
驗證方式(2026-10-24,Electron 的 Chromium 156 逐規則比對計算樣式;**這個方法只比規則、不查資源檔**,所以漏掉上面的字型遺失,資源檔另由 `check-dist-css-urls` 把關):7 個情境(四主題、`.pob-dark`、`.bg-host`、token 覆寫)× v3 與 v4 的每條 CSS 規則,另做 preflight 的基礎元素逐元素比對,並以「v3 對 v3」當對照組(差異 0 = 量測本身穩定);已知且刻意保留的差異只有上表的預設值相容層(`renderer/src/theme/tailwind-preflight.css`)。**新增含 `@apply` 的區塊時別忘了 `@reference`**,漏掉的症狀是 build 報 `Cannot apply unknown utility class`。

## 掛單卡「線上」選單自動記住(2026-10-29,使用者要求,PoE1 / PoE2)
選單裡改的設定寫進設定檔,之後查任何物品、重開程式都沿用;聯盟不記(以標題列為準)。純邏輯 `renderer/src/web/price-panel/online-filter-memory.ts`,設定 `priceCheck.onlineFilterMemory`(`{ poe1: { offline, listed, currency }, poe2: { tradeListing, listed, currency } }`,沒有的鍵 = 沒記過,`null` = 任何時間 / 任何通貨;載入時 `normOnlineFilterMemory` 逐欄驗值);PoE1 僅限商人沿用既有 `merchantOnly`。
- **PoE1 通貨要記在記憶裡,不能只靠 `defaultCurrency`**(第 2 輪審查):上游對不可工藝的非傳奇物品在通貨為空時強制「混沌 + 神聖」,`defaultCurrency` 的 null 分不出「沒選過」與「選了任何」,只存它會讓「任何通貨」換物品後又變回「混沌 + 神聖」。`rememberPoe1` 同時寫記憶與 `defaultCurrency`;設定頁「預設價格通貨」用 `poe1CurrencySetting` 顯示、點選改走 `rememberPoe1`,並補「混沌 + 神聖」選項(選單可選它,設定頁原本只有三顆)。
- **PoE1 離線開關寫入時連上架時間一起記**:離線 = 至多 2 個月、在線 = 任何時間,與上游一般選單切離線的規則相同;只記離線會讓一般查價套成「離線 + 任何時間」或殘留「至多 2 個月」。
- **只在使用者操作處寫入**(不監看 filters:PoE2 `pathofexile-trade.ts` 會正規化 listingType,監看會誤存):PoE1 `OnlineFilterCore.vue`(離線 / 上架時間 / 僅限商人 / 通貨,`v-model` 改 `:modelValue` + handler;離線開關連上游順帶改的上架時間一起記)、PoE2 `OnlineFilter.vue`(掛單類型、上架時間、通貨)。PoE2「價格疑似被操縱 → 只看崇高 + 神聖」按鈕是一次性動作,不記。
- **套用**:PoE1 `CheckedItem.vue` 在 `createPresets` 後對每個 preset `applyPoe1Memory`;PoE2 同樣對每個 preset `applyPoe2Memory`。PoE2 原有的 `rememberCurrency` / `rememberListingType`(只記在記憶體)保留不動。
- 從上游重新同步這幾個檔時重套上述接線;測試 `renderer/test/online-filter-memory.test.ts`(純函式、設定往返、接線守門:選單不得再用裸 `v-model` 綁這四類欄位)、`renderer/test-vue/online-filter-memory-mount.test.ts`(掛載:選單寫入、換物品沿用、一次性按鈕不寫入)。

### 上架時間限制看得見、0 筆時一鍵放寬(2026-12-13,GitHub issue #111,PoE1 / PoE2)

回報「點選查價就顯示至多一天前」:預設是任何時間,選過的上架時間會被記住並套到之後每件物品,按鈕上卻只有顏色不同。

- 按鈕標示:兩代 `OnlineFilter.vue` 在文字後加「· 1 天內」(`ppz.listing.within.*`)。
- 查到 0 筆而且有限制:`TradeListing.vue` 在掛單上方放 `ListingTimeHint.vue`,按「改查任何時間」→ `filters.trade.listed` 清掉 + 寫進記憶,CheckedItem 既有的 watch 重新查詢。
- 判斷都走 `online-filter-memory.ts` `listedLimit`;PoE1 切離線自動帶的「至多 2 個月」不算使用者選的限制。
- 測試 `renderer/test-vue/listing-time-limit-mount.test.ts`(掛真的 CheckedItem)。

## 任何查價都不查以物易物(2026-12-24,使用者裁定,PoE1 / PoE2 / 符文塑形自動查市集)

使用者回報:交易市集「以物易物」分頁的價格和「搜尋道具」不一致。先裁定通貨交易所買不到的物品改查「搜尋道具 › 即刻購買」,同日擴大成「任何查價都不要查詢以物易物」。

- 所有物品(含有兌換代碼的通貨)一律查 `/search`,預設即刻購買;選過別的掛單類型時沿用那個選擇(「線上選單自動記住」)。
  以物易物的元件、端點、網頁網址、限流規則、掛單卡的「用什麼買」與設定欄位(`listingLayout.bulk`、`onlineFilterMemory.poe2.bulkListing`,舊檔的值忽略)全部刪掉。
- **官方通貨交易所買賣的物品(神聖石、崇高石、抹滅石、命運卡…)在即刻購買一定是 0 筆**(實測 2026-12-24,兩代國際服、PoE2 台服):遊戲不讓它們標即刻購買。
  價格看面板上方的「通貨交易所上 1 小時均價」與 poe.ninja。掛單區說明這個原因(`price-panel/listing-hint.ts` `listingHint`,優先於「上架時間」提示:記住過上架時間的人按「改查任何時間」仍是 0 筆、還會清掉自己的設定);按「也查線上賣家」會出現假低價(神聖石 6,140 筆,最低 2 個標 1 崇高石),掛單上方固定提醒。
- 兌換代碼(`tradeTag`)還留在資料裡,用來判斷「庫存」條件、不帶「稀有度 = 普通」(交易站不把它們算成普通;實測遠古危機碎片帶了 392 → 0 筆)。
  「庫存」條件送 `misc_filters.stack_size.min`。
- PoE1 有兌換資格、但沒有代碼的物品(命運卡 466 種等共 791 種)2026-12-26 起也照使用者的「僅限商人」設定查(使用者裁定:查價一律照設定)。
  上游在這裡強制改成 `available`,設了即刻購買仍列出面對面掛單(實測 The Doctor:即刻購買 0 筆、含面對面 1 筆)。
- **PoE2 跟網站價格不同不等於查錯**(2026-12-26 使用者回報幽暗之衣:面板最低 1 蛻變石、網站最低約 3 崇高石):同條件即刻購買 2,387 筆、面對面 270 筆,前 100 筆重疊 0,低價那幾筆都有手續費(`listing.fee`)= 真的即刻購買。
  網站沒帶條件時符合數超過 10,000(回應 `inexact: true`),價格排序就不完整,最低的不一定列得出來;加上「未汙染」或詞綴條件才看得到 1 富豪石 / 1 蛻變石的掛單。先比符合筆數與條件再判斷。
- 「超過 1 萬筆自動加價格上限再查」做過又撤回(2026-12-26 使用者裁定:壓得太低,只剩亂標的低價;實作見 commit bd69dc4)。不要再自動加價格上限。
- 以物易物的價格為什麼不能用:華麗之胎贈 540 筆,不管哪種通貨幾乎都標 1 換 1,面板顯示「1 神聖石」;即刻購買 6,000 多筆,最便宜約 1 混沌石,而且分得出物品等級(70 級約 1 混沌石、82 級約 3–5 混沌石)。
- 測試:`renderer/test/no-barter.test.ts`(原始碼不准再出現以物易物的端點)、`poe{1,2}/test/no-barter.test.ts`(整份資料每一種有代碼的物品)、`renderer/test-vue/no-barter-mount.test.ts`(兩代真掛載)。

## 標題列聯盟 ↔ 掛單選單聯盟同步(2026-11-09,使用者回報兩處不同步,PoE1 / PoE2)
- 上游的選單聯盟只是「這次搜尋」的覆寫(`filters.trade.league`,換物品時才從標題列 `leagues.selectedId` 抄一次),兩處各改各的。
- 兩代 `CheckedItem.vue` 加兩個 watch(耦合點,`exile-appraiser:` 註解):標題列改 → 這件物品所有 preset 的 `trade.league` 跟著改;選單改 → 寫回 `selectedId`(全域聯盟,會存進設定)。
- 因此「聯盟不記」(上一節)改為:選單選的聯盟會變成標題列的聯盟,之後的物品都用它(使用者要的就是兩處一致)。
- 測試 `renderer/test-vue/league-sync-mount.test.ts`(兩代真掛載,拿掉修正 4 條全紅)。

## 物品開 poe2db(2026-11-09,移植 EE2 `item-check/hotkeyable-actions.ts`)
- `poe2/src/web/item-check/poedb.ts` `poe2dbUrl`:`getPoe2dbPath` + `POE2DB_CONVERSIONS` 逐字;只留組網址,開啟走 renderer `poedb-open.ts`(系統瀏覽器)。
- 耦合點:語言只對應本專案兩種(`en`→`us`、`cmn-Hant`→`tw`);沒有 category 時上游回 undefined(網址 `/undefined`),這裡退回 refName。
- 經 `renderer-entry.ts` 匯出,`renderer/src/web/games/poe2-entry.d.ts` 手寫宣告。

## 未做 / 待辦
- 預測價(PricePrediction)。
- GUI 實機(熱鍵 → overlay 附著 PoE2 視窗 → 台服真實掛單)由使用者實測。
- 交易站 data 快照是手動更新(`node scripts/fetch-poe2-trade-data.mjs`);新賽季要重跑。

## 相關文件
- [game-auto-switch.md](game-auto-switch.md)(PoE1/PoE2 自動切換)
- [regex-port.md](regex-port.md)(PoE2 的 Poe Regex 頁面)
- [phase2-summary.md](phase2-summary.md)(Phase 2 摘要)
- 專案守則:[../CLAUDE.md](../CLAUDE.md)

## 沒有數字的反向詞綴(2026-11-28,使用者回報)
- 2026-12-24(GitHub issue #198,兩代同改)顯示照物品上印的那句:`parser/modifiers.ts` `translateStatWithRoll` 挑字順序 = 來源的寫法 → 沒標 `superseded` 的 → 其餘;`dp` 判斷改 `roll?.dp`(`filters/create-stat-filters.ts` `calculatedStatToFilter` 同改;只有一個來源有數值時原本拋錯)。`trade/display-zh.ts` `candidatesForPair` 有填得進數值的現行寫法就不拿 `superseded` 當候選;`parseTemplate` 不把範圍的連字號(`#%-#%`)當負號。解析與查詢不變。測試 `poe2/test/stat-display-current.test.ts`、`poe1/test/stat-display-printed.test.ts`。
- 「敵人擊中你的閃電傷害相當不幸」這類沒有數字、資料裡標 `negate` 的寫法(PoE2 共 8 條,PoE1 沒有):上游沒有 roll 時 `translateStatWithRoll` 挑正向那句 → 畫面顯示「相當幸運」、查詢不帶範圍(幸運與不幸都查到)。
- `create-stat-filters.ts`:沒有 roll 且每個來源對到的都是反向寫法 → 文字用來源的那句、標 `negatedFlag`;`pathofexile-trade.ts` `tradeIdToQuery`:`negatedFlag` 送 `value: { max: -1 }`(交易站同一個 id 以負值表示不幸;2026-11-28 實查 Standard:max -1 有 10000 筆、min 1 為 0 筆)。正向寫法不變(查詢快照 0 差異)。同一條詞綴要另有一句正向寫法才算反向(審查第 1 輪:「裝備 / 技能寶石沒有能力值需求」資料只有標 negate 的一句,實查交易站全是正值 min 1 有 2685 / 2654 筆、max -1 為 0 筆);實際適用 6 條(7 個 id),2026-11-28 逐一實查 Standard 都是「正值 = 幸運、負值 = 不幸 / 厄運」:閃電 / 貧血 / 效果期間閃電 / 物理只有負值物品,格擋與招架只有正值物品(目前市場沒有厄運的)。同一 stat 兩個以上來源時 `statSourcesTotal` 會給 roll,不適用。
- 測試 `poe2/test/web/price-check/filters/negated-flag-stats.test.ts`(全部 8 條反向寫法、中英一致)。

## 插槽條件與實機印法容錯(2026-12-28,使用者回報與 GitHub issue #224–#228)

- **插槽綁定(拔不起來)的增幅 → 查總增幅插槽**:交易站 `rune_sockets`(可增幅插槽)不算那些格子,`total_augment_sockets` 才算(匿名實測帶「可骰出毀滅詞綴」的物品:兩洞 254 筆 vs 1005 筆)。`create-item-filters.ts` `hasSocketBoundAugment` 看符文詞綴的 id 是否只屬於 `socketBound` 的增幅;沒有的照舊 `rune_sockets`。
- **#224** 遊戲組不出詞綴標頭時印 `[STRING FORMAT ERROR: … ORIGINAL TEXT: 前綴 "{0"}]` → `itemTextToSections` 留下原文、拿掉沒填的名稱與階層(這種物品沒有階層可顯示)。
- **#227 #228** 「每級使所有能力值+-1」→ 整份把 `+-1` 當 `-1`。
- **#225** 「X減少#%」= 「減少#%X」:`looseChineseForms` 其他方法都認不出時才把句尾的增加 / 減少搬到句首。
- **#226** 碑牌「地圖有#個額外變動詞綴」與「…隨機詞綴」遊戲兩種都印 → 正則 `gen.ts` `altPair`:沒有共同片段的兩種寫法合成 `a|b`。
- **#229 #231**(2026-12-29)「的守護」=「的保護」、「增加15%機率」=「增加有15%機率」:一樣放在 `looseChineseForms`。
- **#232** poe.ninja 網頁的分類名稱不一定等於請求參數(Ritual → omens、Abyss → abyssal-bones、Delirium → liquid-emotions、Breach → breach-catalyst;PoE1 星盤 / 餘燼 / 邀請是複數)→ `core/src/ninja/lookup.ts` `CATEGORY_SLUG`。

### 傳奇武器的 DPS / 攻速 / 暴擊可以篩(2026-12-29,使用者回報「二元性」)

- 上游 `Parser.ts` `parseWeapon` 讀到傳奇的武器數值後整組清掉,所以沒有這幾列;已拿掉(PoE1 本來就有)。防具的 `parseArmour` 同樣會清,目前維持上游。
- 同名傳奇有普通 / 符鍛 / 符煉底材,基礎數值不同(二元性暴擊 10% / 15%)。
- 列可見、預設不勾,也不參與自動勾選(`isUniqueWeaponProp`)→ 預設查詢不變(golden-query 0 變動);詞綴照舊是自己的列。固定值的列最小值 = 物品的值。
- **沒汙染的傳奇,交易站的 DPS 照品質 20% 算**(掛單 `extended.pdps` 實測:印 178–295 × 1.69 = 400,交易站 479);汙染的照印出來的算 → `calc-q20.ts` `isUntouchedUnique`。
- 測試 `poe2/test/unique-weapon-props.test.ts`。
