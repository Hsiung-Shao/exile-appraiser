# 查價面板

> 通貨市價卡、詞綴卡、掛單卡、相關物品、懸停浮窗、縮圖、回報、開交易站。
> 2026-12-26 自 CLAUDE.md 原文搬出;精簡版守則與索引在 [../../CLAUDE.md](../../CLAUDE.md)。

## `core/src/exchange/` + `renderer/src/web/{background/currency-exchange.ts,price-panel/CurrencyPrices.vue}`

**官方通貨交易所每小時成交**(2026-12-19,使用者要求):`web.poecdn.com/api/currency-exchange[/poe2]/<整點 unix 秒>` 匿名可用(**台服是 `webtw.poecdn.com`**,2026-12-24 補上:格式與物品 Id 相同,聯盟名 = 台服交易站的繁中聯盟名;網域在 core `CX_HOST[realm]`,快取鍵含區服),回 `[hour, hour+1h)` 的成交彙總(均價 = 兩邊 `volume_traded` 相除;整點後約 6 秒就有新資料,還沒結束的小時回 404);**2026-12-26 使用者裁定:與 poe.ninja 並排在同一張「市價」卡、份量完全相同,不可替任何一邊放大 / 上色 / 標建議(哪邊準常常互換;`docs/poe2-port-notes.md`「通貨價格卡」)**;查價面板在掛單卡上方列出對神聖石 / 崇高石 / 混沌石的均價、最低–最高、成交件數。

**使用者裁定:一定要看得出是 1 小時內的資訊、不是即時價格** → 標題旁「非即時價格」、資料時段(帶日期)、說明三樣固定顯示,不可改成提示氣泡或可關閉;時段取自資料本身。查到交易所清單物品時才抓(兩區都抓),同一小時一次、沒有計時器;超過 3 小時前的資料不顯示 | 物品 Id ↔ 英文 refName:`data/poe{1,2}/exchange-ids.json`(`scripts/sync-exchange-ids.mjs --game … --from …`,GGPK `currencyexchange`;已接進 `season.mjs`,不手改);測試 `core/test/currency-exchange.test.ts`(真實回應 `recordings/currency-exchange/`)、`renderer/test-vue/exchange-card-mount.test.ts`

## `core/src/games/related-items.ts` + `poe{1,2}/src/web/price-check/related-items/RelatedItems.vue`

**相關物品**(2026-10-06,移植 APT / EE2 RelatedItems,MIT):`data/poe{1,2}/item-drop.json` 同組物品(Boss 碎片 ↔ 可換的傳奇 / 寶石 / 鑰匙 / 命運卡)+ poe.ninja 價格(沒有價格顯示「?」);純邏輯 `relatedItemPrices` 兩代共用,id 找不到物品就略過 + log `[related]`(上游會整塊變錯誤字串);renderer `App.vue` `relatedItemsComponent`:overlay 掛側欄緊貼查價面板(上游 PriceCheckWindow 同位置)、window 模式在 CheckedItem 下方;**只在國際服**(`showRelated`)。

**大小**:移植檔內部用 rem(根字級 13px < APT 16px)→ 外層 CSS `zoom` = 1.23 × 設定 `relatedItemsScale`(70–400 %,預設 100 = APT 原本大小;設定 › 查價 › 面板顯示,`renderer/src/web/related-items-scale.ts`)。

**配色**:overlay 外層 `.related-host` 是 `.bg-host`(`<bg-layer host="panel" instance="related">`:沿用查價面板的顯示位置,`instance` 分開預先處理快取、不回寫 `bgHostSize`),跟著背景圖 / 面板不透明度 / 可讀性規則;名稱的 `text-gray-600`(= 邊框色)在外層改 `--ink-2`,移植檔 class 不改 | PoE2 轉接殼 `ITEM_DROP` 改讀 `@/assets/data`(`docs/poe2-port-notes.md`「相關物品」);已知資料缺口數字鎖在 `poe{1,2}/test/related-items.test.ts`,資料同步後看過再改

## `renderer/src/web/price-panel/` + `core/src/price/summary.ts`

**查價面板 B 改版(2026-10-14,設計稿 B,`docs/poe2-port-notes.md`「查價面板 B 改版」)**:通貨市價卡 `CurrencyPrices.vue`(2026-12-26 起 poe.ninja 與通貨交易所並排,含「你的這一疊」,取代 PriceHero / StackCard / ExchangeCard;純邏輯 `price-hero.ts` `compareRows` / `compareStack`;**走勢與漲跌 % 跟價格同單位**(2026-12-23,`trendIn(price.currency)` = 懸浮選單同一支 `trackTrendIn`,% 是 7 天首尾漲跌;poe.ninja 原始走勢的基準逐列不同,不可直接畫),有價值的底材標「底材」`MarketView.baseItem`;兩代 `trends/PriceTrend.vue` 組資料)、金額 `price-hero.ts` `fmtAmount(n, unit)`(< 1 兩位有效、< 10 一位小數;10 以上 chaos 取整、div / exalted / mirror 保留一位小數)、詞綴 / 偽屬性兩張卡片(`ModCard` / `ModSwitch` / `ModRange` / `ModSeg`,分組 `mod-cards.ts`)、掛單「方塊 / 長條」(`ListingLayoutToggle.vue`(含 `.listing-*` 共用樣式);設定 `priceCheck.listingLayout: {item}` 預設 `grid`,`listing-layout.ts` / `useListingLayout.ts`);

通貨圖示一律走 `currency-icon.ts` `currencyIcon(game, key)`:PoE1 `/images/`、PoE2 `/images/poe2/`(`renderer/public/images/poe2/` + `SOURCE.json`,`scripts/fetch-poe2-currency-icons.mjs` 重抓)。core `summary.ts`(`summarizeListings` / `summarizeConverted`)現在只有符文塑形自動查市集用。

**一般物品頂端「建議售價」價格區(與兩代 `price-hero-adapter.ts`)使用者看過實機後移除(2026-10-14)**,一般物品只看掛單卡標題列「最低」。

**使用者 2026-10-14 裁定:查價面板呈現層可直接改移植檔**(見守則 6 例外),查詢組法不動(golden-query 0 差異)。**底材:預設查物品類型、名稱列並排顯示「類型 | 基底」兩個選項(使用者 2026-11-15 裁定,推翻 2026-10-15 的「預設查 type」)**:兩代 `filters/FilterName.vue` 有 `searchRelaxed` 時畫成 radiogroup(`choices` / `pick`,點基底 = `searchRelaxed.disabled = true`),`create-item-filters.ts` 的 `isMagicOrRareBase` 已刪除、預設回到上游(查類別);測試 `poe{1,2}/test/**/default-base-preset.test.ts`,golden-query 變動只有 `type` → `category`。

以下為 2026-10-15 的舊描述(已不適用):**魔法 / 稀有底材預設查 type(使用者 2026-10-15 裁定,與 APT / EE2 不同)**:兩代 `filters/create-item-filters.ts` `isMagicOrRareBase`(魔法 / 稀有的武器 / 防具 / 飾品 / 箭袋,範圍同 `trends/getDetailsId.ts` `isValuableBasetype`,不看物等)時 `searchRelaxed.disabled = true` = 預設查該底材 `type`、不查類別(避免混進其他底材);preset 仍是上游 pseudo、詞綴 / DPS 照上游,FilterName 可切回類別;珠寶 / 換界石 / 地圖不動;測試 `poe{1,2}/test/**/default-base-preset.test.ts`,golden-query 變動只有 `category` → `type`。

**詞綴全部列出 + 統一機制選擇(2026-10-16,兩代,取代 v0.3.1 PoE2「一般 / 工藝」二選一)**:被偽屬性 / 防禦 / DPS 合計吃掉的詞綴與符文詞綴都列出、預設不勾(`revealed`;偽屬性吃掉的標 `fromAggregate`,未勾選不送查詢);每條隨機詞綴依 stat 資料給機制分段鈕 `filters/mechanism-toggle.ts` + `FilterModifierMechanism.vue`(PoE1 一般 / 破裂 / 工藝,PoE2 另有褻瀆 / 增幅;固定 / 附魔不列),選一般(勾選中)時只排除該列來源本身的機制(來源是破裂 / 工藝 / 褻瀆的列送該機制 ids,一般隨機 / 符文不排除;`not` 是整件物品排除),多列合併成一個 `not` 群組;**2026-10-18 起來源是破裂 / 工藝 / 褻瀆的列預設「不限」(送 explicit、不帶 `not`),使用者選「一般」才排除(`mechanismExclude`)**;破裂 pseudo 退路列仍用 `FilterModifierFractured`;新列出的詞綴在「原始詞綴」卡(預設收起、換物品回收起),機制按鈕由底部「機制」開關控制(設定 `showMechanism`,預設關 = 只有改過機制的列顯示;來源本身是破裂的列一律顯示(兩代),2026-11-28 使用者回報找不到「查破裂」,`mechanismVisible`)。

**汙染篩選照按鈕送(兩代)**(2026-11-28 使用者裁定,與上游不同;PoE2 聖化條件開著時照上游不送):顯示「已汙染」送 `corrupted: true`、「未汙染」送 false(上游「已汙染」= 不限)(`docs/poe2-port-notes.md`「詞綴全部列出 + 統一機制選擇」)。

**整件物品是否破裂(2026-12-23,使用者要求「像已汙染那樣、不規定哪條詞綴」,兩代)**:名稱列「汙染」左邊的按鈕(`filters.fractured {value: true|false|null, selectable}`,`fractured-toggle.ts` `nextFracturedItem`)輪流切 不限 → 破裂 → 未破裂,送 `misc_filters.fractured_item`;預設值照改版前(PoE1 沒破裂的物品預設未破裂,其餘不限;查詢快照 0 變動);只有魔法 / 稀有裝備與珠寶畫按鈕;勾選中的詞綴指定查 fractured id 時不送 false(互斥、必 0 筆,`fracturedItemOption`);測試 `renderer/test-vue/fractured-item-mount.test.ts`。

**稀有度選單(2026-12-25,GitHub issue #210,兩代)**:條件列的膠囊 `price-panel/RarityPicker.vue` 可選 不限 / 普通 / 魔法 / 稀有(純函式 core `games/rarity-choice.ts`,`filters.rarity.choices` 有值才畫;選了一定 0 筆的不列:藥劑類沒有稀有、聖物 / 硬幣只列魔法),取代原本唯讀 / 只能開關的「魔法」「普通」膠囊與 PoE2 低等魔法物品的隱藏列「Rarity: Magic」;預設值照上游、換物品不記住(查詢快照 0 變動);測試 `renderer/test-vue/rarity-picker-mount.test.ts`。

**物品等級條件不封頂(2026-12-23,使用者裁定,GitHub issue #177,兩代,與上游不同)**:直接用物品的等級(上游以 `maxUsefulItemLevel` 封頂:長杖 / 法杖 81、聖物 80、其他 82;該函式仍用在「值得當底材賣」與低等提示;PoE1 上游封頂 86);星團珠寶維持區間。測試 `poe1/test/item-level-filter.test.ts`、`poe2/test/issues-1.0.test.ts`。

**PoE2 碑牌固定詞綴預設勾選(2026-12-23,使用者要求,與上游不同)**:多數碑牌的固定詞綴由 pseudo「# uses remaining」一列代表(本來就勾);1.0 神廟碑牌(瓦爾烽塔)不在那份對照 → 固定詞綴自己一列,`createExactStatFilters` 不再略過(交易站上它的數值 = 剩餘次數,匿名實測;測試 `poe2/test/tablet-default-implicit.test.ts`)。

**掛單卡「線上」選單自動記住(2026-10-29,使用者要求,兩代)**:離線與在線 / 僅限商人(PoE2 掛單類型)/ 上架時間 / 通貨在使用者操作處寫進設定 `priceCheck.onlineFilterMemory`(PoE1 商人沿用 `merchantOnly`;PoE1 通貨同時寫記憶與 `defaultCurrency`,**不能只存 `defaultCurrency`**:它的 null 分不出「沒選過」與「選了任何」,上游會把不可工藝物品強制成混沌 + 神聖;設定頁「預設價格通貨」用 `poe1CurrencySetting` 顯示;PoE1 離線寫入一律連上架時間:離線 = 至多 2 個月),換物品時 `createPresets` 後套用;聯盟不記;**不可改成監看 filters 自動存**(PoE2 查詢函式會正規化 listingType),一次性按鈕(PoE2「只看崇高 + 神聖」)不記(`online-filter-memory.ts`,`docs/poe2-port-notes.md`「掛單卡『線上』選單自動記住」)。

**上架時間限制標在按鈕上、0 筆時「改查任何時間」**(2026-12-13,GitHub issue #111,兩代:`listedLimit` + `price-panel/ListingTimeHint.vue`,測試 `renderer/test-vue/listing-time-limit-mount.test.ts`)。

**任何查價都不查以物易物(`/exchange`),一律查搜尋道具、預設即刻購買**(2026-12-24 使用者裁定,兩代 + 符文自動查市集;通貨交易所買賣的物品在即刻購買一定 0 筆,價格看面板上方的交易所均價 / poe.ninja;從上游同步時不可把 `TradeBulk` / `pathofexile-bulk` 帶回來,守門 `renderer/test/no-barter.test.ts`、`poe{1,2}/test/no-barter.test.ts`,原因見 `docs/poe2-port-notes.md`「任何查價都不查以物易物」)。

**掛單只看 D/C、D/E、E/C 標價**(2026-12-15,使用者要求「市集維持原狀、透過我們顯示來過濾」:交易站兩代各只有一種兩通貨組合;掛單卡第 2 行 `ListingCurrencyPair.vue`,設定 `priceCheck.listingCurrencyPair` 兩代各記一個(`currency-pair.ts`),兩代 `useTradeApi(keeps)` 分組前濾掉、補抓頁數照濾過的筆數算、切換時 `refill()` 接著抓(上限同原本 100 筆,不重查);測試 `renderer/test-vue/listing-currency-pair-mount.test.ts`)。

**掛單卡標出「只含符合 N 條詞綴條件」+「不看詞綴再查」**(2026-12-23,GitHub issue #181,兩代:`ListingModsHint.vue` + `mods-condition.ts`,只換這次送出的條件(空詞綴清單 + 改查基底),不動使用者勾的詞綴;測試 `renderer/test-vue/listing-mods-hint-mount.test.ts`)。

**只查可直接購買(`securable`,兩代預設)而 0 筆 →「也查線上賣家」**(2026-12-13,GitHub issue #120:沃拉娜的圍攻國際服有掛單但沒有一件可直接購買;改成 `available` 只影響這一件、不寫進記憶,同一個元件與測試檔)。

**匯率列可自選通貨、最多三組(2026-12-19,使用者要求)**:`overlay/RateBoxes.vue`(「+」加一組),點通貨圖示 / 名稱開選擇面板 `overlay/RatePicker.vue`(搜尋 + 類別 + 移除這組),⇄ 對調也在選擇面板裡(匯率框不放箭頭與對調鈕:三組要在預設 460px 面板排成一行,使用者裁定);設定 `ratePairs`(兩代各 1–3 組,值 = 快照鍵 `currency|<英文名>`),共用狀態 `overlay/use-rate-pair.ts`,懸浮選單「市況」列出全部(標題列「+ 新增匯率」),設定 › 查價 › 面板顯示也有一份(使用者 2026-12-19 在選單與設定都找不到新增入口);選擇面板跟著查價面板 / 換物品收起;換算 `market-rate.ts` `marketRateOf(snap, target, pair)`,左邊較便宜時改寫數量不換邊(測試 `renderer/test/rate-pair.test.ts`)。

以下「固定神聖石」為原始描述,`divineRate` 已改成 `ratePairs`。**神聖石匯率列(2026-11-16,v0.3.11,使用者要求)**:`App.vue` 查價內容最上方 `.rate-row`(`divineRate`:PoE1 1 神聖石 = N 混沌石、PoE2 = N 崇高石;重用 `market-rate.ts`,**只讀 ninja 快照、不呼叫 queuePricesFetch**,只在國際服且有匯率時出現);外觀同拆粉列(虛線框、靠左);**外層一定要多包一層 div**(背景圖模式的可讀性規則套在 `.price-main > * > *`,少一層會套到圖示上、圖示被內距擠成破圖);底色固定 `color-mix(--surface-3-c 90%)`,**不跟面板不透明度**(使用者裁定)。

**交易鈕(2026-11-16,v0.3.11,使用者裁定)**:兩代 `TradeLinks.vue` 的按鈕 class `trade-link-btn`(底色 `--gold`、字 `--on-gold` = 跟主題強調色;不加粗體),放在掛單標題列第 2 行靠左(`.listing-head-row2`,`flex-basis: 100%`;版面切換留在第 1 行右側),樣式在 `ListingLayoutToggle.vue` 全域 `<style>`;`.trade-link-btn` 列在 `pobtools.css` 背景圖模式「不加文字光暈」的例外清單(少了會字體暈開)。

**PoE1 地圖(2026-11-16)**:3.30「輿圖掉落物」屬性 → `item.map_atlas_drops`(地圖 / 海圖 2026-11-18 起保留但預設不勾,使用者裁定);**多 id 詞綴併組**(2026-11-20,GitHub issue #48):帶 effect_ 新 id 的多 id 詞綴(同一條詞綴的新舊索引)併成同一個 count 群組、min = 有勾的條數(匿名查詢 3 條各一組會被拒 Query is too complex;實測新舊 id 不會同時索引同一件物品),其餘多 id 照上游各自一組;台服過濾靠物件身分逐條處理,查詢物件從 createTradeRequest 到 requestTradeResultList 之間不能複製(測試 poe1/test/multi-id-group.test.ts);**傭兵契約書條件數提醒**(2026-11-18,使用者要求:`trade/query-complexity.ts` 算有啟用群組的條件數,> 30 在搜尋鈕下方提醒可能被拒(Query is too complex);門檻來自實測,交易站沒公開上限;2026-11-22 issue #63 實測:啟用的 `mercenary` 型群組條件合計 4 條可查、5 條就拒,停用的群組不算 → 先看這個門檻 `MERCENARY_FILTER_LIMIT`);

**武器 / 防具每個預設都有可輸入的品質條件**(2026-11-18,品質 > 20 自動勾(GitHub issue #31;傳奇也勾,使用者裁定)、其餘預設不勾;掛單的品質欄只在勾選時顯示;測試 `poe1/test/quality-filter.test.ts`);「更多 綢帶」只讀不送(2026-11-26 使用者裁定:More Scarabs 是 3.30 已刪除的聖甲蟲條件,也不算更多掉落;推翻 2026-11-16 的「當成更多聖甲蟲送 pseudo」;測試 `poe1/test/map-atlas-drops*.test.ts`)。

**window 模式相關物品**:`.price-panel.is-window .price-main > .layout-column` 改 `height: auto; flex: none`(否則 CheckedItem 被擠扁、內容被相關物品蓋住) | 掛單卡**不可再帶 `min-h-0` / 內層捲動區**:CheckedItem 是 `.layout-column`(height 100% = 面板捲動區),可縮的掛單會被壓到只剩標題列(2026-10-14 修正);根 `.listing-root` / `.listing-card` / `.listing-body` 一律 `flex: none`、跟著 `.price-main` 捲動(守門 `renderer/test/listing-card-layout.test.ts`)。範圍膠囊提示字用 `--ink-2`(`renderer/test/mod-range-style.test.ts`)。

測試 `core/test/price-summary.test.ts`、`renderer/test/{price-hero,price-trend,listing-layout,mod-cards,currency-icon}.test.ts`、`renderer/test-vue/price-hero-mount.test.ts`

## `poe1/src/web/price-check/trade/{display-item.ts,display-zh.ts,TradeItem.vue,TooltipItem.vue}`

**PoE1 查價結果懸停浮窗**(2026-10-15,移植 EE2 MIT 改寫):`display-item.ts` `parseFetchItem`(fetch `item` → 浮窗資料;新格式詞綴依 `domain` 分破裂 / 隨機 / 工藝區、舊格式以 `extended.hashes` 取 tier / trade id;每行帶語言無關 `key` / `tradeId`);`TradeItem.vue` = 一筆掛單(長條 / 方塊,原本在 TradeListing)+ tippy(設定照 PoE2,off 不建、keybind 按住 Shift、always),合併掛單顯示第一筆;`display-zh.ts` 同 PoE2 耦合點 15 演算法(國際服 + 介面繁中 + 浮窗非 off;宿主 `configureDisplayZh` 由 renderer `main.ts` 注入,CLI / 測試不注入 = 不翻;idle 預載同 PoE2);資料 `data/poe1/trade/tw/stats.json`(`scripts/fetch-poe1-trade-data.mjs`)、`data/poe1/item-classes/item-classes.json`(`scripts/sync-poe1-item-classes.mjs`,GGPK itemclasses + clientstrings 白名單:類別 / 屬性名 / 需求行 / 標籤;2026-10-30 加讀 `alternatequalitytypes` 品質類型與 `keywordpopups` `Intangibility`,**屬性名只以英文全字比對,交易站新出現的屬性名要補進腳本的白名單或 `EXTRA_STRING_TABLES` 才會翻**) | 查詢組法不動(golden-query 0 差異);

細節 `docs/poe2-port-notes.md`「PoE1 查價結果懸停浮窗」;錄製檔 `poe1/test/docs/fetchResponses.json`(`scripts/record-poe1-fetch.mjs`,已剝帳號 / 角色名);測試 `poe1/test/display-{item,zh,zh-props}.test.ts`、`renderer/test-vue/poe1-item-tooltip-mount.test.ts`;**待使用者實機確認**

## `renderer/src/web/trade-site.ts`

**開交易站網頁的唯一入口** `openTradeSite(url)`:預設系統瀏覽器(`Host.openExternal`,與查價「交易」鈕 TradeLinks 同一條路,使用者已登入);只有上游 `priceCheck.builtinBrowser`(設定頁不提供、預設 false)開著才用內建視窗 `Host.openCaptcha`。App.vue `provide('builtin-browser', openTradeSite)`(兩遊戲錯誤框「瀏覽器」鈕)、拆粉排行「交易 ↗」都走它 | `Host.openCaptcha` 只留給「開啟驗證視窗」(Cloudflare cookie,沒有登入狀態);**不要**再把看交易站接到 openCaptcha(使用者回報要重新登入)

## `poe2/src/web/price-check/item-editor/AugmentEditor.vue` + `renderer/src/web/ui/item-icon.ts`

**PoE2 符文選單與物品縮圖(2026-12-21,使用者回報「選了符文按 Save 沒反應、DPS 不變」與未鑑定候選縮圖破圖)**:符文選單選了符文直接放進第一個空插槽(`item-editor.ts` `firstEmptySocket`;沒有空插槽只選取、再點插槽替換),儲存 / 清除顯示「已儲存 / 已清除」1.5 秒,分頁 / 按鈕 / 類別名走 `ppz.augment.*` 與 `item_category.*`(呈現層例外,守則 6)。縮圖一律 `itemIconSrc`(空 / `%NOT_FOUND%` → `/images/404.png`;PoE1 有 219 件傳奇沒有圖示)+ `@error` `onItemIconError`(換替代圖一次、記錄 `[icon]` 最多 20 行);目前接在兩代 UnidentifiedResolver、ItemEditorItem、AugmentEditor。

符文選單整排破圖在 Electron 重現不出來(280 個圖示 0 失敗),留 `[icon]` 記錄追查 | 測試 `renderer/test/item-icon.test.ts`、`poe2/test/augment-editor.test.ts`、`renderer/test-vue/{augment-editor,poe1-unidentified}-mount.test.ts`

## `renderer/src/web/{feedback,report,report-inline}.ts` + `renderer/src/web/ui/ReportInline.vue`

一鍵回報:組 issue 標題/內文 → 開預填的 `issues/new`;網址 > 6000 字元改只帶標題、全文進剪貼簿。**就地回報(2026-10-08,使用者回報底列按鈕太不明顯)**:未解析詞綴旁「回報這條」、詞綴清單上方條數 +「回報問題」、查價錯誤框「回報問題」、解析失敗框主按鈕「回報這件物品」;移植檔各加一個 `<report-inline>`(耦合點 16,`docs/poe2-port-notes.md`),App.vue `provide(REPORT_INLINE_KEY)`,沒注入不畫;報告 = 同一件物品 + 一行 `error`(`inlineReportError`)。PoE2 `item.wrong_language|…` 改翻成 `ppz.wrong_language`(原本原字串外露)。

**查價失敗的外部狀況(2026-12-19,使用者裁定,GitHub issue #166–#170)**:限流(本機排隊 / 429)、Cloudflare 驗證、交易站故障(5xx)、網路不通都不是程式問題 → 錯誤框用 `ui/TradeErrorText.vue` 以介面語言說明狀況與怎麼辦、**不畫「回報問題」**;分類只在 `web/trade-error.ts` `classifyTradeError`(依訊息文字;**改了產生點的訊息要同步**,測試 `renderer/test/trade-error.test.ts` 由真的產生點產生輸入),回 null 的(查詢被拒、回應格式不對)照舊顯示原文並可回報;面板最下方「回報這件」不受影響 | 不自動上傳;不含 accountName

---

13. **一鍵回報不含 accountName**(`feedback.ts` 也會遞迴剝掉 account/token/cookie 類鍵);只開預填網址,不自動上傳。
**預填網址的長度要量「沒登入 GitHub 時被導去的登入網址」**(`issueUrlCost`:整個網址再編碼一次,中文每字 15 字元;超過約 7000 GitHub 回 500「Whoops」,2026-11-15 實測);放不下先拿掉查詢 JSON、再拿掉解析摘要,還是不行才走剪貼簿(網址仍帶不含原文的摘要:使用者常沒貼上)。
