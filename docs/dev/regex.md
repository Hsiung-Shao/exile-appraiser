# 正則(Poe Regex)

> 產生器、書籤、分享碼、資料產生(規則 11、16 全文)。
> 2026-12-26 自 CLAUDE.md 原文搬出;精簡版守則與索引在 [../../CLAUDE.md](../../CLAUDE.md)。

## `renderer/src/web/regex/`

Poe Regex UI(`RegexPanel/RegexList/RegexBookmarks.vue`、`store.ts`);書籤與勾選存 `userData/regex_state.json`(main tmp + rename)。

**第 32 步(2026-10-04)**:地圖 / 換界石數值條件改為 `map_mods` / `waystone_mods` 頁頂端的可收合數值區(`RegexNumericSection.vue`,重用 `RegexAlgoList.vue` `embedded`),與詞綴合成同一條正則,獨立頁從下拉選單移除;state schema 3 / 分享碼 v2,舊格式讀入即遷移(`docs/regex-port.md`「第 32 步」)。

**第 33 步(2026-10-04)書籤快捷存取 + 一鍵貼進遊戲**:設定視窗旁書籤列 `RegexBookmarkBar.vue`(設定 `regexBookmarkBar` 預設開,`quick-geom.ts` `placeBookmarkBar` 跟設定視窗走、不重疊)、快速面板 `RegexQuickPanel.vue`(熱鍵 `hotkeyRegexQuick` 預設空)、書籤個別熱鍵(書籤 `hotkey`,state schema 4,啟動就讀狀態 → `bookmark-hotkeys.ts` → host-config `regexBookmarkHotkeys`);字串 `regex/src/quick.ts` `bookmarkQuery`(= 單頁輸出),送出 `regex/quick.ts` → IPC `regex-paste` → `main/src/regex-paste.ts`(能貼:交還焦點等遊戲前景 → Ctrl+F → 貼上 → Enter;**overlay 可互動時一律先交還焦點、等 overlay 視窗失去焦點才送**electron-overlay-window mac 原生碼在 overlay 有焦點時不送 blur,`targetHasFocus` 一直 true,原本按鍵送進 overlay 自己),剪貼簿不還原、送鍵時 `StashScroll.quietCtrl`;

不能貼只複製並回原因)(`docs/regex-port.md`「第 33 步」)。**第 35 步(2026-10-04)數值區嚴格寫法 + 稀有度列**:地圖 / 換界石數值區改 `標籤[:：] *\+?<數值> *%`(`frag.ts` `strictPropertyFragment`,數值 `numeric.ts` `readableRangeRegex` 只寫 `[0-9]`、開放上界 `[1-9][0-9]{n,}`)、階級改比對名稱「（階級 N）」/「(Tier N)」(`mapTierFragment`;剪貼簿沒有「地圖階級」行)、新增稀有度 select 列(`稀有度[:：] *稀有`,clientstrings `ItemDisplayString*`);商店頁與 `rangeRegex` 不變(`docs/regex-port.md`「第 35 步」)。

**第 37 步(2026-10-04)物品詞綴數值頁** `item_mod_values`(PoE1)/ `item_mod_values_poe2`(PoE2):`RegexItemModList.vue`(搜尋 + 分類 + 只看已勾選,已勾選置頂、其餘最多 150 列,列 UI 沿用 `RegexAlgoList.vue` `rows-only`);清單載入時只放空頁,第一次選到 / 存檔 / 書籤 / 分享碼 / 範本 / 快捷書籤引用時 store `ensureItemMods` 才 fetch 兩語 `data/<game>/{cmn-Hant,en}/stats.ndjson`(換新 `slot.cat` 再還原該頁勾選;沒載入前不還原),片段與唯一性在 `regex/src/pages/item-mods.ts`(`docs/regex-port.md`「第 37 步」)。

**第 36 步(2026-10-04)書籤資料夾 + PoE1 / PoE2 分頁**:資料夾只有一層,書籤 `folder`(空 = 未分類)、`folders[game]`(名稱 / 順序 / 收合)+ `uncatCollapsed`(state schema 5,舊檔 = 全部未分類、不為版號寫回),純函式 `regex/src/folders.ts`;**同遊戲書籤在 `ui.bookmarks` 永遠依資料夾順序排好(只在該遊戲的格子裡換,另一遊戲索引不變)= 顯示順序 = 熱鍵註冊順序**,新寫的書籤操作一律走 folders.ts(別直接 splice `ui.bookmarks`);管理卡片 `RegexBookmarks.vue` 上方 PoE1 / PoE2 分頁(預設 = 清單遊戲 `selGame`;另一代可改名 / 刪除 / 設熱鍵 / 移資料夾 / 排序,「載入」切清單遊戲,「更新」停用)、資料夾 CRUD(刪除 `.modal` 確認)、下拉選單 + pointer events 拖曳 + 上移 / 下移按鈕;書籤列 / 快速面板依資料夾分組可收合(收合狀態共用,沒有資料夾 = 外觀同前),快速面板鍵盤 `quick-geom.ts` `quickGroupedKey`(↑↓ 跳過展開的標題、← / → 收合 / 展開、1–9 照看得見的順序);熱鍵總表書籤列標資料夾名(`bookmark-hotkeys.ts` `regexBookmarkFolders`,不進 host-config);

選填熱鍵「未設定」灰字(`HotkeyInput` `optional`、`hotkey-table.ts` `OPTIONAL_HOTKEY_FIELDS`;倉庫與聊天頁的聊天指令 / 倉庫搜尋熱鍵同樣 `optional`)(`docs/regex-port.md`「第 36 步」)。

**第 40 步(2026-10-06)稀有度 | 汙染條件列**:第 35 步稀有度列擴充為一列兩組按鈕 `普通 魔法 稀有 傳奇 | 未汙染 已汙染`(`regex/src/rarity.ts`,input kind `rarity`;稀有度多選、汙染二選一可取消;choice 字母編碼 `mr|u`,舊單字照讀 → 存檔格式不變),一列輸出兩個 AND term(`AlgoEntry.terms`;未汙染 `"!^已汙染$"`,combine 對 `!` 開頭加引號);地圖 / 換界石數值區最後一列(`item_rarity_class`)、商店頁取代原「已汙染」列(id 仍 `corrupted`、預設 `|c`),並以嵌入條件區加到物品基底 / 碑牌詞綴 / 物品詞綴數值(`conditionSections`、`SECTION_HOSTS` `*_cond`;物品詞綴數值頁的數值與條件區共用 `numeric[宿主]`,書籤 / 分享碼合併)(`docs/regex-port.md`「第 40 步」;第一版全域按鈕已撤回)。

**數值條件跟著模式 + 兩端同步(2026-12-19,使用者裁定)**:「含任一個」時數值條件也是任一成立(`AlgoEntry.followMode`;階級 / 稀有度 / 汙染仍一定要成立,none 模式數值不反轉);`regex-state-save` 後廣播 `regex-state-changed`,遊戲內視窗與瀏覽器設定頁立即同步(store `applyExternalState`,測試 `renderer/test-vue/regex-sync.test.ts`)。

**實機印的另一種寫法(2026-12-26,GitHub issue #213)**:`EXTRA_ZH_MATCHERS` 有實機剪貼簿的列標 `printed: true` → 物品詞綴數值頁兩種寫法都命中(改完重跑 `regex/scripts/gen-item-mod-forms.mjs`,`docs/regex-port.md`)。

**自訂字串書籤(2026-11-12)**:會自己寫正則的人直接把字串存成書籤;仍是 `RegexBookmark`,`page` = 保留值 `@custom`、字串在 `keys[0]`(存檔格式不變 → 資料夾 / 熱鍵 / 排序 / 書籤列 / 快速面板 / 懸浮選單照用),判斷一律走 `regex/src/quick.ts` `isCustomBookmark`、建立走 `customBookmark`;字串原樣貼、不驗證;管理卡片「自訂書籤」與輸出區「存成自訂書籤」(輸出框可直接輸入自己的字串,`RegexPanel.vue` `manual` / `shown`,改勾選不蓋掉手動內容;store `customBookmarkDraft`)共用一個對話框,該列以「編輯」取代「載入」「更新」(`docs/regex-port.md`「自訂字串書籤」) **版面(2026-11-18,設計稿 P10-RegexGen / P11-RegexBookmarks)**:產生器的控制列不包卡片(遊戲 / 清單 / 繁中|English 分段鈕 `data-regex="lang"` / 模式,右側雙語顯示與單頁 | 合併檢視);`.rx-gen` 在容器 `rx-panel` ≥ 52em 時分兩欄:左 `.rx-col`(清單)、右 `<aside class="rx-side">`(輸出卡片,sticky),窄時單欄且右欄疊在清單上方;

數值條件區**展開時畫在左欄清單上方、收合時畫在右欄當摘要**(`sectionCollapsed`,同一元件兩個 v-if,狀態都在 store);設計稿沒畫的既有功能(存成自訂書籤、加到倉庫搜尋、貼上分享碼、範本、合併 / 單頁輸出)在輸出卡片的次要列 `.rx-out-more`。書籤與快捷:子分頁是 `.tabs` / `.tab` 底線樣式,地圖詞綴檢查與書籤列兩張小卡包在 `.rx-bm-cards` 並排,書籤列用開關。⚠ 這些 `<style>` 都不是 scoped,**新類別名先全域 grep**(`.rx-main` 是 RegexList 列文字的既有類別,撞名會讓 T17 標籤換行) | UI 用的純邏輯放 `regex/src/view.ts`(有 vitest);狀態 ↔ 勾選 / 書籤 / 分享碼轉換走 `regex/src/embed.ts`,store 不另寫一套

## `main/src/regex-share.ts` + `regex/src/bookmarks-share.ts` + `renderer/src/web/regex/{incoming-share,incoming}.ts`

**從命令列送正則分享碼 / 書籤包(2026-10-07,PobTools 一鍵送)**:書籤包 `--regex-bookmarks=<碼>` / `--regex-bookmarks-file=<路徑>`(格式 `{kind:"regex-bookmarks",v:1,folders,bookmarks}`,JSON 鍵順序固定、不帶 hotkey;`mergeBookmarks` 只加書籤 / 資料夾、同遊戲同資料夾同名改名「 (2)」…、不動勾選;確認後 `addBookmarksFromPack`,書籤卡片顯示剛加入的),參數規則與下述分享碼共用(四個參數只能給一個)。分享碼:`--regex-share=<碼>` / `--regex-share-file=<路徑>`(首次啟動 argv 與 `second-instance` 都處理;只接受 base64url、≤ 4 MiB = `share.ts` `SHARE_MAX_CODE_CHARS`,解壓 JSON ≤ 8 MiB;不合格 → log + 錯誤對話框、不做其他事)→ 信箱依顯示目標交出(視窗模式 / overlay 且遊戲在 = Electron 視窗;overlay 而遊戲沒開 = 用預設瀏覽器開設定 › 正則,預覽分頁啟動時 `regex-share-take` 拿走;剛啟動先等遊戲 attach 或追蹤後 2.5 秒)→ renderer 確認對話框(來源 / 遊戲 / 會覆蓋的清單 / 找不到幾項),按「套用」才走 `applyCombo`;

`relaunchSelf` 不帶這兩個參數 | 介面規格、書籤包格式 / 範例碼與找 exe 的方法(appId UUID v5 機碼 `c805721a-9270-5327-9a8c-78957523e59b`)在 `docs/regex-share-cli.md`(範例碼由 `regex/test/bookmarks-share.test.ts` 守住);測試 `main/test/regex-share.test.ts`、`renderer/test/regex-incoming.test.ts`、`regex/test/bookmarks-share.test.ts`

## `regex/`

`@exile-appraiser/regex`:`gen/data/state/rng/view.ts` 逐函式移植 PobTools `host/regex_gen.cpp` 等(純 TS,可在 renderer 與 Node 跑)、`node.ts`(讀檔)、`cli.ts`;資料 `data/regex/regex_poe{1,2}.json`(schema 2:`labels`、頁 `kind`)。WP-C 自寫:`numeric.ts`(數值範圍 → 最短正則 `rangeRegex`;第 35 步可讀模式 `readableRangeRegex` 給數值區)、`pages/`(演算法頁 `map_numeric` / `waystone_numeric`(第 32 步起是宿主詞綴頁的數值區,`sectionOf`)/ `vendor_items` / `vendor_items_poe2`;第 37 步 `item-mods.ts` 物品詞綴數值頁:stats.ndjson → 以 trade stat id 配對兩語、單一 `#` 模板、片段預設整行 `^…$`(協調者裁定:好讀優先),太長才在詞界往回縮,全部模板語料結構化判斷唯一,不在 `algoPages()` 裡(renderer 延遲載入、`node.ts` `loadItemModData` 給 CLI / 測試))、`combine.ts`(多頁合併 + 聯集 Verify)、`share.ts`(分享碼 gzip+base64url)、`sections.ts` + `embed.ts`(數值區對照、遷移、狀態 ↔ 勾選)、`scripts/gen-labels.mjs` | renderer 不得 import `@exile-appraiser/regex/node`;

對應表與已知差異見 `docs/regex-port.md`

## `data/regex/`

`regex_poe{1,2}.json`(`regex/gen/` 的 Python 產生器由 GGPK 抽取資料產生,`scripts/gen-regex-data.mjs`,見規則 11;2026-11-13 前是 PobTools 單向同步)、`labels.poe{1,2}.json`(clientstrings 暫代標籤,`regex/scripts/gen-labels.mjs`,只補資料檔缺鍵)、`templates.json`(內建範本,手寫)、`item-mod-forms.json`(物品詞綴數值頁多種寫法的 poe2db / poedb 仲裁,`regex/scripts/gen-item-mod-forms.mjs` 由 `regex/scripts/data/item-mod-forms-arb.json` 產生;**不是 PobTools 同步來的**,也不手改;產出帶 `arbSha256`) | 四者在 MANIFEST 各自一個前綴;仍排除的詞綴與出現位置查 `docs/regex-excluded-mods.md`(使用者回報找不到詞綴時先查)

---

11. **Regex 資料由本專案的產生器產生,不手改**(2026-11-13 使用者裁定;PobTools 已移除正則功能,原本的單向同步與「演算法與 C++ 版同步」都作廢):`node scripts/gen-regex-data.mjs --from ../Pob2/pob-zh-engine` 跑 `regex/gen/gen_regex_data{,2}.py`(Python 3.12;自 PobTools 未版控的 `tools/` 搬入,移入時產出與原資料逐位元組相同)→ 寫 `data/regex/regex_poe{1,2}.json` 並重寫 MANIFEST `data/regex`(記 `fetchedAt` + 兩代 `game_version` + `stats.json` sha256)。輸入 = `<from>/tools/{ggpk_zh,ggpk2_zh}/{cache,schema,out}`(**維護者本機的 GGPK 抽取,3.8 GB,不在任何版控**;被清掉就要重抽 GGPK)。要改頁面 / 語料就改產生器的 `PAGES` 再重產;產生器檔是 CRLF,改的時候保留行尾。新增或改頁後 `regex/test/golden/selftest-report.json` 的該頁列由 TS 實作算出後手動更新(C++ 報告已不存在),`perf-equivalence.json` 用 `PERF_EQ_WRITE=1` 重產並逐鍵確認只有預期的頁變動。
16. **Regex 資料 schema 2**:`labels{zh,en}` 以資料檔為準,`data/regex/labels.poe*.json` 只補缺鍵(`regex/scripts/gen-labels.mjs` 從 PobTools clientstrings 以**鍵**取值);
`templates.json` 手寫,鍵必須在資料檔 / 演算法頁找得到(測試擋)。演算法頁、合併、分享碼全部自寫,**不參考 poe.re 原始碼**(無 LICENSE)。
