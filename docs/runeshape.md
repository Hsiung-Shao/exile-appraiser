# 符文塑形面板自動查價(WP-R2)

PoE2 **符文塑形面板**(Runes of Aldur 機制)開著時,自動辨識每一列並在右側標出價格(預設官方通貨交易所上 1 小時的成交均價,沒有成交才用 poe.ninja;設定可改成先用 poe.ninja)。
計畫:`C:\Users\jerry\.claude\plans\wise-seeking-hippo.md`。參考專案 `Barragek0/RuneshapePriceChecker`、`pedro-quiterio/PoeAncientsPriceHelper`
**皆無授權**:只參考 README 層級的功能描述,不看、不抄原始碼與資料檔。

| 段 | 檔案 |
|---|---|
| 掃描迴圈(擷取、變化偵測、自動定位、OCR) | 2026-10-01 起骨架泛化為 `main/src/ocr/panel-scan.ts`(`PanelScan` + `PanelDetector`,褻瀆自動辨識 `reveal-scan.ts` 共用);`main/src/ocr/runeshape-scan.ts` 只剩符文偵測器(`RUNESHAPE_DETECTOR`:`locateRunePanel` / `isPanelRow` / `looksVertical`、區域不退回、查價面板開著暫停)與 `RuneshapeScan`,行為不變(測試 `main/test/runeshape-scan.test.ts`,假時鐘)。與褻瀆掃描共用 WinOcr:對方忙碌丟 tick,main 把符文第一個 tick 錯開半個間隔 |
| 列格式 + 面板定位 + 直書判定(零依賴,main / renderer 共用) | `poe2/src/runeshape/row-format.ts` |
| 名稱比對(零依賴核心 + renderer 入口) | `poe2/src/runeshape/match-core.ts`、`match.ts`(測試 `poe2/test/runeshape/match.test.ts`) |
| 配方結果資料 | `data/poe2/runeshape/recipes.json`(`scripts/sync-runeshape-data.mjs` 產生;renderer 由 `assets/data` 的 `RUNESHAPE_RECIPES` 載入) |
| 價格 | `renderer/src/web/background/{Prices,price-of}.ts`、`core/src/ninja/`(格式見 `docs/ninja-poe2.md`) |
| 徽章 | `renderer/src/web/overlay/{RuneshapePrices.vue,runeshape-view.ts}`(測試 `renderer/test/runeshape-prices.test.ts`) |
| 自動查市集 | `poe2/src/runeshape/trade-lookup.ts`(查詢組法 + 佇列;測試 `poe2/test/runeshape/trade-lookup.test.ts`,錄製回應 `fixtures/trade/`)、`runeshape-view.ts` 市價換算 / 徽章文字(測試 `renderer/test/runeshape-trade.test.ts`)、`App.vue` 查價面板開著 → `runeshapeTradeHold` |
| 設定 | `renderer/src/web/settings/tabs/Hotkeys.vue`「符文塑形自動查價」卡片;2026-10-01 起與褻瀆卡片共用 `settings/OcrScanSection.vue`(同一套列:啟用、目前狀態、掃描間隔 **100–3000 ms**(原 500–3000,< 500 顯示 CPU 提示)、面板區域 + 框選 / 清除、暫停 / 繼續熱鍵 `hotkeyRuneshapeToggle`、**框選區域熱鍵 `hotkeyRuneshapeRegion`**(新增,預設空;main 動作 `runeshape-region` → `ocr-region-pick` 帶 `{ target: 'runeshape' }`)、最近耗時;專屬:台服提示、顏色門檻)。兩個熱鍵已從通用熱鍵卡片移入本卡片,衝突檢查仍涵蓋全部熱鍵。細節見 `docs/reveal-ocr.md`「設定頁(與符文塑形對等)」 |
| 無頭驗證 | `--runeshape-selftest`(`main/src/ocr/runeshape-selftest.ts`)、`node scripts/ocr-fixture.mjs --set runeshape` |

## 列格式(2026-09-30 兩張繁中截圖確認)

截圖與 OCR 快照在 `poe2/test/runeshape/fixtures/ocr/`(`runeshape-skills-01`、`runeshape-rewards-02`)。
文字**靠右對齊**、左邊是符文圖示、列高一致(列距約 2.8 行高)。

| 寫法 | 類型(`kind`) | 例 |
|---|---|---|
| `技能等級 N：名稱` | `gem`(技能寶石 + 寶石等級) | `技能等級 20：傳導符文` |
| `技能：名稱` | `skill` | `技能：排斥` |
| `輔助：名稱` | `support` | `輔助：震盪符文` |
| `Nx 名稱` | `item` + 數量 | `1x 遠古控制符文`、`3x 富豪石` |
| `名稱（等級N）` | `item` + 名稱等級 | `1x 奇術熔劑（等級18）` |
| 沒有前綴 | `item` | `維里西姆堆` |
| `未發現`(尚未解鎖的配方) | `item` + `undiscovered`(不畫徽章) | `未發現` |

`normalizeOcrText` 先刪所有空白、全形轉半形(`：`→`:`、`（`→`(`);OCR 常見誤讀一併容忍:

- `1x` 讀成 `lx` / `Ix` / `1 ×` / `1X`(`l` `I` `|` 當 1);`Nx` 後面必須緊接 CJK(英文 `Ix …` 不算)。
- `技能等級20:` 漏字成 `技能等20:` / `技能級20:`;冒號讀成分號。
- 行尾雜訊:`,`(右緣別的工具畫的數字)、`1`、`丨`(框線);開頭 `…`。
- 等級後綴右括號被吃掉(`奇術熔劑(等級18`)。

**面板列**(`isPanelRow`)= 有前綴且名稱至少 2 個 CJK 字。自動定位、「面板還在不在」、以及「這次 OCR 算不算有列」都用它:
整批 OCR 行裡**沒有任何一列面板列就當成沒有列**(地上物品標籤、其他 UI 的中文字不會被畫徽章);有面板列時,同一批沒前綴的列(`維里西姆堆`)照樣送出比對。

## 名稱比對(`match-core.ts`)

1. 前綴限定 namespace / 類別:`gem` / `skill` → GEM 非輔助(Active / Meta)、`support` → GEM `Support Skill Gem`、`item` → ITEM。
   沒有前綴的列只找 ITEM(寶石名不會被當成物品)。
2. 名稱 → `refName`:**只用目前語系 `items.ndjson` 的 `name`**(GGPK 來源),不自行翻譯。帶等級的物品用含等級的全名比對
   (`奇術熔劑(等級18)` = items.ndjson `奇術熔劑（等級18）` 正規化後)。
3. 精確(正規化後相同)→ 模糊(5–6 個字的繁中名稱另有一條:同長度只錯一個字、而且只有一種物品符合才認,`oneCharLookup`;否則錯一字相似度只有 0.8 / 0.833 必定是「?」,2026-12-23「遠古部族符文」;高階 / 低階都符合時不猜):Levenshtein 相似度 ≥ `FUZZY_MIN_SIM`(0.85)且長度差 ≤ `FUZZY_MAX_LEN_DIFF`(2),與揭露面板同門檻;
   **數字必須完全相同**(`(等級18)` 不會模糊到 `(等級19)`)。短名稱錯一字(6 字錯 1 = 0.83)不猜。UI 在價格前標「≈」。
   (效能修正第 8 步:`lookupRuneName` 依長度剪枝、分桶保原順序、預算 `digitsOf`、結果 LRU,結果與全掃逐位元相同;見 `docs/reveal-ocr.md`「模糊比對」)
4. 重名:ITEM 依類別優先序取最高那層(`ITEM_CATEGORY_PRIORITY`:Currency > SoulCore(符文 / 靈魂核心)> UncutSkillGem > Omen > MapFragment > …;
   不在表上的類別排表後、QuestItem 最後)。最高那層仍有 2 個以上不同 refName(或模糊同分)→ `ambiguous`(候選清單),**不給 refName、不查價**。
   例:`破碎三曲` 通貨 vs 任務物品 → 通貨;`絕望` 靠前綴分技能 `Despair` / 輔助 `Desperation`。
5. 面板外的列:沒前綴且右緣與面板列中位右緣差 > 2.5 行高 → `offPanel`(面板標題「符形組合」、英文紅框殘留),不畫徽章。
   「未發現」列(面板上尚未解鎖的配方,整列只寫「未發現」;2026-10-01 使用者截圖「寶石」分頁)→ `undiscovered`,不比對、不畫徽章
   (以前顯示「?」)。判準 `row-format.ts` `isUndiscoveredRow` / `UNDISCOVERED_ROW_NAMES`(剝掉頭尾 OCR 雜訊後名稱 = `未發現`);英文客戶端見「英文客戶端」(`Undiscovered`,容錯比對)。
6. **配方結果**(只對 `Nx` / 沒有前綴的列):見下節。

## 配方結果(泛稱列)

面板上有些列不是具體物品,而是配方結果的**泛稱**:`維里西姆堆`、`[傳奇]胸甲`(遊戲顯示「傳奇胸甲」)、`5x 隨機通貨`、`未切割的寶石`、`稀有傳奇物品`。
這些不在 items.ndjson(或只有不帶等級的底名),poe.ninja 也沒有單一價格。

- **資料來源**:PoE2 GGPK 表 `expedition2recipes` 的 `Description` 欄(GGPK = 第一真值;poe2db Trade API 沒有「維里西姆堆」、poe.ninja Verisium 類也沒有),
  29 筆。`data/poe2/runeshape/recipes.json`:`{schema:1, source:{table, column, sha256, ggpkVersion, extractedAt}, recipes:[{id, en, zh, enPlain, zhPlain}]}`,
  `*Plain` 剝掉 `[Rarity|X]` 標記只留 X;以 GGPK `id`(如 `3SlotPileofVerisium1`)排序,不用 row 當鍵。
- **同步**(資料只單向同步,維護者管線 `pob-zh-engine/tools/` 不進本 repo):
  ```bash
  node scripts/sync-runeshape-data.mjs --from ../Pob2/pob-zh-engine   # 讀 tools/ggpk2_zh/out/poe2/tables/expedition2recipes.json + meta.json
  ```
  守門:table / column 正確、id 不重複、標記只允許 `[Rarity|…]` 且中英數量相同、`zhPlain` / `enPlain` 不重複;輸出不含時間戳(同來源重跑逐位元組相同)。
  MANIFEST 前綴 `data/poe2/runeshape`:來源在 gitignored `tools/` 沒有 commit → 記 `fetchedAt` = meta.json 抽取時間、`repo` 欄帶 game_version 與來源檔 sha256。
  新賽季重抽 GGPK 後重跑。
- **比對**(`match-core.ts`):繁中索引收 `zhPlain` 正規化後的名稱;英文索引(第 22 步)收 `enPlain`(`Random Currency`、`Rare Unique Item`、`Unique Ring`…)。
  - `Nx` 前綴的列先試 `Nx名稱` 整串(`5x 隨機通貨` 的 5x 是配方文字的一部分)→ 命中時 `quantity` = 1,不當成外加 5 個;
    `2x 維里西姆堆` 這種原文沒有數量的配方照常是外加數量 2;`3x 隨機通貨` 數字不同不模糊到 5x → 對不上。
  - 再試名稱本身;精確 → 模糊(同門檻、數字必須相同)。
  - 與物品名的取捨(`pickItemOrRecipe`):只有一邊命中 → 那邊;物品精確命中 → 物品,**除非**配方也精確且物品 refName 就是配方英文
    (`未切割的輔助寶石` / `精魂寶石` = 不帶等級的 `Uncut Support Gem` / `Uncut Spirit Gem`,poe.ninja 只有帶等級的價)→ 配方;
    物品模糊 → 配方精確勝,都模糊取相似度高者(同分取物品)。
  - 命中:`kind: 'recipe'`、`refName` = `enPlain`、`recipeId`、`category: 'Recipe'`、`ninjaKey: null`、`unpriced: 'recipe'`。
- **顯示**:徽章「無固定價格」(`ppz.runeshape.no_fixed_price`),比「無價格」(有具體物品但價格表沒有 / 技能寶石)更淡、左框虛線、斜體;
  tooltip = 英文名 + 「泛稱獎勵,沒有單一市價」(`recipe_title`)。
- 缺檔(舊安裝)不擋啟動:`[runeshape] 配方結果資料載入失敗` 記在 console,泛稱列回到「?」。

## 辨識語言獨立設定(第 25 步,2026-10-02)

三個語言各自獨立:**介面語言**(`uiLanguage`)、**客戶端語言**(`language`,查價解析 / 台服交易站名稱)、**OCR 辨識語言**(`ocrLang`:`follow` / `cmn-Hant` / `en`,預設 `follow`)。
使用者介面繁中、遊戲英文時,把辨識語言設成 English,OCR 與符文比對就用英文,其餘照舊(不必把客戶端語言改成英文)。

- **符文索引**:`poe2/src/runeshape/match.ts`。辨識語言 = 目前載入的客戶端語言 → 用記憶體裡的 items(同改版前);不同(繁中客戶端 + 英文辨識、或反過來)→ `ensureRuneshapeIndex(lang)` **只另讀**那個語言的 `{en|cmn-Hant}/items.ndjson`(只取 ITEM / GEM 的名稱 / refName / 類別 / tradeTag,配方結果語言無關照用),建好的索引快取(`ITEMS_ITERATOR` / 配方資料換新才重建;同時多次呼叫共用同一個讀取;讀檔失敗 → renderer 退回客戶端語言索引並記 console)。
- **輸出的 `name`**(台服交易站查詢用)一律是**客戶端語言**的名稱(以 `refName + namespace + 類別` 對回記憶體裡的 items;`NameEntry.displayName`),`refName`(英文)與 poe.ninja 鍵不受影響。
- **renderer**:`RuneshapePrices.vue` 以 `effectiveOcrLang(config.ocrLang, config.language)` 選語言;alt 索引沒備妥 → `resend.missed()`,備妥後 `bumpDataGeneration()` 請 main 重送(失敗只在辨識語言改變時重試,避免無限循環)。`@poe2-entry`:`matchRunesRowsFor(lines, lang)`(未備妥 → `undefined`)、`ensureRuneshapeIndex(lang)`。
- **main**:`ocrLangFor(cfg)` = 有效辨識語言 → `en-US` / `zh-Hant-TW`;`ocrLang` 在 renderer 的 `HOST_CONFIG_IMMEDIATE_KEYS`(不去抖,改了立刻重啟 OCR 行程),偵測器語言 = `WinOcr.lang`。測試:`poe2/test/runeshape/match-ocr-lang.test.ts`。

## 英文客戶端(第 22 步,2026-10-02)

OCR 語言包跟著「客戶端語言」(PoE2 英文 → `en-US`,`main/src/ocr/ocr-lang.ts`;換語言的流程與比對方式見 `docs/reveal-ocr.md`「英文客戶端」)。
**第 25 步起辨識語言獨立**:索引語言 = **有效辨識語言**(設定 `ocrLang`,`follow` 才跟客戶端語言;見下「辨識語言獨立設定」),不再直接看載入的客戶端資料。以下以辨識語言 = 英文為例:
renderer 辨識語言是英文 → `buildRuneshapeIndex(items, recipes, 'en')`:items = 英文 `items.ndjson`(`name` → `refName`,英文名本來就等於 refName)、
配方收 `enPlain`;索引帶 `lang: 'en'`,`matchRunesRowsWith` 依它解析列。main 的偵測器 `createRuneshapeDetector(textLang)`(英文:面板列 / 定位 / 直書 / 送出的列都用英文規則)。

**列格式**(四張使用者英文截圖確認;前綴字串取自 GGPK `clientstrings2`,與繁中同一組鍵):

| 寫法 | GGPK 鍵 | 類型 | 例 |
|---|---|---|---|
| `Skill Level N: Name` | `RemnantRecipeLevelXSkillGemAutoDescription`(繁中「技能等級 {0}:{1}」) | `gem` | (截圖沒有;依 GGPK 字串) |
| `Skill: Name` | `RemnantRecipeSkillGemAutoDescription` | `skill` | `Skill: Rain of Blades` |
| `Support: Name` | `RemnantRecipeSupportGemAutoDescription` | `support` | (截圖沒有;依 GGPK 字串) |
| `Nx Name` | — | `item` + 數量 | `1x Thrud's Might`、`3x Exalted Orb` |
| `Name (Level N)` | — | `item` + 等級 | `1x Thaumaturgic Flux (Level 18)`、`1x Uncut Spirit Gem (Level 19)` |
| 沒有前綴 | — | `item` / 配方泛稱 | `Rare Unique Item`、`Unique Ring` |
| `Undiscovered` | `clientstrings` `RemnantRecipeUndiscovered`(繁中「未發現」) | 不畫 | `Undiscovered` |

**OCR 誤讀與對策**(`row-format.ts` 英文段):
- `1x` 讀成 `IX` / `lx`、`3x` 讀成 `3*`:`Nx` 的 N 收 `l` / `I` / `|` / `!`,x 收 `X` / `×` / `*`;**後面要有空白再接字母**(英文 OCR 保留字間空白;避免 `Ixchel's Torment` 被拆成數量)。
- `Skill` 讀成 `Sklll`:前綴比對容許 i / l / 1 / | / I 互換;冒號讀成分號也算。
- `Skill: Powered by Verisium` 被切成兩行(`Skill:` / `Sklll` + `Powered by Verisium` / `• : Powered by Verisium`;×1 整張與定位框 ×3 都遇過)→
  `joinSplitRowsEn`:左行只有前綴、右行在同一列(中心 y 差 ≤ 半個行高、起點在左行中點右邊、間距 ≤ 3 個行高)→ 接成一列(定位與比對都先接)。
- `Undiscovered` 是手寫字體,WinRT 讀成 `UUiscovered` / `UUiscovereÅ` → `isUndiscoveredName`:只留字母後與 `undiscovered` 相似度 ≥ 0.7(12 字錯 3 字)且 ≥ 6 個字母。
- 自動定位時 ×1 漏掉某幾列的 `1x`(Runes 分頁連續兩列沒前綴,第一列被切成另一簇,裁切框少了最上面三列)→ 英文定位在採用的簇上下**延伸**:
  右緣對齊(同 2.5 行高)、行高 ≤ 1.6 倍、離簇邊緣列 ≤ 1.5 個列距、有英文字的列也框進來(不要求前綴;只決定裁切框)。繁中定位不走這段。
- 名稱正規化 `normalizeOcrTextEn`(小寫、刪空白與 `'`,`Thrud's Might` → `thrudsmight`);模糊門檻 `EN_FUZZY`(相似度 0.85,長度差由門檻推得),**數字必須相同**照舊。

**英文截圖比對結果**(`node scripts/ocr-fixture.mjs --set runeshape -en-` 產生快照;錄製檔價格 2026-09-30 Forbidden Rites;`poe2/test/runeshape/match-en.test.ts`;整張 ×3 與定位框 ×3 結果相同):

| 截圖 | 列 → refName(類型、數量、價格) |
|---|---|
| `runeshape-runes-en-03`(Runes,11 列) | Thrud's Might 173 ex、Perfect Orb of Transmutation 17 ex、Perfect Orb of Augmentation 168 ex、Masterwork Rune 608 ex、Rune of Confrontation 305 ex、Rune of Reach 37 ex、Rune of Consistency 18 ex、Rune of the Blossom 56 ex、Rune of the Prism 26 ex、Rune of Foundations 145 ex、Rune of Accumulation 19 ex(全部 item ×1、精確) |
| `runeshape-currency-en-05`(Currency,10 列) | Perfect Orb of Augmentation ×3、Orb of Chance ×2、Divine Orb ×2、Orb of Chance ×1、**5x Random Currency(配方泛稱 `5SlotAstackofrandomcurrency1`,不查價)**、Divine Orb ×1、Chaos Orb ×2、Orb of Alchemy ×3、Exalted Orb ×3、Thaumaturgic Flux (Level 18) Lv18;標題 `Cuneuvj` 與搜尋框在面板外 |
| `runeshape-gems-en-06`(Gems) | Uncut Spirit Gem (Level 19) Lv19 134 ex;`Skill:` Rain of Blades / Hollow Shell / Powered by Verisium / Remnants of Kalguur(skill,無 ninja 價 → 自動查市集);`Undiscovered` ×3 不畫 |
| `runeshape-uniques-en-04`(Uniques,11 列) | 全是配方泛稱:Rare Unique Item、Unique Ring / Belt / Amulet / Wand / Two Hand Mace / Talisman / Staff / Spear / Shield / Sceptre → recipe、不查價。**但整頁沒有任何帶前綴的列 → main 不算面板列、不送列**(與繁中相同的既有限制,見「已知限制」) |

## 價格來源(2026-12-20,使用者裁定:改走通貨交易所)

`renderer/src/web/overlay/rune-price.ts`(純函式,測試 `renderer/test/rune-price.test.ts`)+ `background/currency-exchange.ts`(與查價面板的交易所卡片共用同一份,同一小時只抓一次)。

- 國際服:上一個整點小時的成交均價。同一物品有好幾個市場(對神聖 / 崇高 / 混沌)→ 取**成交總值最大**的;匯率也是(混沌石對崇高石的市場很小,直接用會偏 11%)。成交不到 5 件標「?」。
- 那一小時沒有成交、不能在交易所買賣、或資料抓不到 → poe.ninja,徽章標「ninja」,並換到同一組匯率(崇高石價不變)。兩邊都沒有 → 照舊自動查市集。交易所資料還在讀時顯示「…」,不排市集查詢。
- 最後一枚徽章下面固定寫「通貨交易所 HH:MM–HH:MM 成交均價 · 非即時」,**不可改成提示氣泡或可關閉**(使用者 2026-12-19 裁定:一定要看得出不是即時價格)。
- 台服(2026-12-24 補上,使用者要求):交易所有台服自己的網域 `webtw.poecdn.com`(格式與物品 Id 相同,聯盟名是台服交易站的繁中名)→ 同一套規則;那 1 小時沒有成交的列沒有 poe.ninja 可退 → 自動查市集。
- 四個探險任務符文(奧爾羅斯 / 沃拉娜 / 烏特雷 / 梅德偉的恩惠,GGPK `LogbookQuestRune1–4`)不能交易 → `recipes.json` 補名稱並標 `untradable`,徽章「不可交易」。「烏特雷」OCR 穩定讀成「烏特爾」或漏字 → `match-core.ts` `foldConfusable` 兩邊折成「烏特」。

### 可選價格來源(2026-12-24,使用者要求)

設定 › 自動辨識 › 符文塑形「價格來源」(`runeshapePriceSource`:`exchange` 預設 / `ninja`)。上面是 `exchange` 的規則;選 `ninja` 時順序反過來:

- 先用 poe.ninja 的價格與匯率,不換算。沒有價格的物品才用交易所均價(成交價照 poe.ninja 的匯率換算,同一面板只有一套匯率),徽章標「交易所」,時段說明照樣固定顯示。
- 價格表還在讀(第一次用、剛換聯盟)→ 先用交易所均價並標「交易所」,讀到就換掉。抓失敗而有舊的價格表時沿用舊價,與查價面板相同。
- 兩邊都沒有:poe.ninja 還在讀 → 「…」;已經抓失敗 → 當成沒有價格,自動查市集(兩種來源都一樣;2026-12-24 前會一直停在「…」)。
- 徽章只在價格**不是**來自選的那一邊時標來源;全部都是 poe.ninja 價時不顯示交易所時段。
- 市集價換算、「價格換算成」用選的那一邊的匯率。
- 台服沒有 poe.ninja 價格 → 不顯示這個選項、固定交易所;在國際服選過 `ninja` 再切到台服也一樣。

下面各節寫「poe.ninja 價」的地方,現在都是「選的那一邊的價格,沒有才用另一邊」。

## 計價通貨(2026-12-19,使用者要求)

設定 › 自動辨識 › 符文塑形「價格換算成」(`runeshapePriceUnit`):自動(崇高石,滿 1 神聖石改神聖石)/ 崇高石 / 神聖石 / 混沌石 / poe.ninja「通貨」類任一種。
ninja 價與市集價(已換算成崇高石的)都換算;單位不是主要三種時徽章直接寫通貨名稱。快照沒有那種通貨的價格 → 照自動。顏色門檻一律看崇高石總價。
台服用交易所同一小時的匯率換算(清單只有主要三種 + 已選的那一種);那一小時沒有匯率 → 照自動。純函式 `renderer/src/web/overlay/rune-unit.ts`(測試 `renderer/test/rune-unit.test.ts`)。

## 價格對應

| 類型 | poe.ninja 鍵 | 說明 |
|---|---|---|
| `item` | `currency\|<refName>` | exchange 各類(Currency、Runes、SoulCores、UncutGems、Verisium、Expedition…)的名稱就是英文 refName;帶等級的物品 refName 本身帶 `(Level N)` |
| `gem` / `skill` / `support` | 無(`ninjaKey: null`、`unpriced: 'gem'`) | poe.ninja PoE2 的類別沒有技能寶石;已錄的 `LineageSupportGems` 也沒有這些符文技能 → 不猜 → 自動查市集(見下節);查不了才顯示「無價格」 |
| `recipe` | 無(`ninjaKey: null`、`unpriced: 'recipe'`) | 配方結果泛稱沒有單一價格 → 徽章「無固定價格」,不查 |

兩張樣本在錄製檔(2026-09-30 Forbidden Rites;1 div = 610.9 ex)上的結果:

| 列 | refName | 價格 |
|---|---|---|
| `技能等級 20：傳導符文` 等 6 列、`技能：…` 3 列、`輔助：震盪符文` | Conductive Runes / Repulsion / Frostflame Nova / Fragments Of The Past / Eternal March / Detonate Living / Concussive Runes | 無價格(poe.ninja 沒有技能寶石) |
| `維里西姆堆` | Verisium Pile(配方結果 `3SlotPileofVerisium1`;items.ndjson 沒有,最接近的「維里西姆」相似度 0.8 < 0.85 不會誤中) | 無固定價格 |
| `1x 遠古控制符文` / `崇敬積累符文` / `崇敬巧技符文` / `崇敬狩獵符文` | Ancient Rune of Control / Rune of Accumulation / Rune of Acrobatics / Rune of the Hunt | 1 / 19 / 31 / 26 ex |
| `1x 奇術熔劑（等級18）` | Thaumaturgic Flux (Level 18) | 23 ex(Expedition 類錄製時有等級 13~20;沒有的等級一律無價格,不拿別的等級頂替) |
| `1x 適應合金` | Adaptive Alloy | 50 ex |
| `3x 富豪石` | Regal Orb | 5.3 ex(每個 1.8 ex) |

## 自動查市集(無 ninja 價的列)

poe.ninja 沒有價格的列(技能 / 輔助寶石、ninja 沒收錄的等級、台服那 1 小時沒有成交的)**自動**排隊查交易站,不必點(2026-10-01 使用者回饋:
「市集的功能要在查不到價格時直接顯示」;舊的 Shift+Space 徽章可點模式會讓 Shift+Space 叫不出設定,已移除 —— overlayKey 一律開設定,徽章整層點擊穿透)。
同名寶石價差極大(使用者實例:維里西姆強化 等級 14、品質 20%、已汙染掛 415 c,等級 20、無品質、未汙染只要 3 c),
所以查詢**一定帶與產物相符的篩選**;徽章不能點,關鍵篩選以短字寫在徽章上,完整篩選寫進 log(`[runeshape] 市集排入 / 市集查詢 …`)。

**查詢內容**(`planRuneTradeQuery`;欄位位置以 `GET /api/trade2/data/filters` 2026-09-30 為準:`quality` 在 `type_filters`,
`gem_level` / `corrupted` 在 `misc_filters`):

| 列類型 | 方式 | 完整篩選(log) | 徽章短字 |
|---|---|---|---|
| `gem`(`技能等級 N：`) | search | realm、聯盟、type = 名稱、category = `gem`、`gem_level` min = max = N、`corrupted` = false、`quality` max = 0、status `securable` | `· L20` |
| `skill` / `support`(面板沒寫等級) | search | 同上但不帶 `gem_level`(等級不限,價格可能依等級差異很大) | `· 等級不限` |
| `item` 有 `tradeTag` | bulk exchange(1 次) | realm、聯盟、want = tag、have = `exalted` / `divine`、status `online` | (無) |
| `item` 沒有 `tradeTag` | search | realm、聯盟、type = 名稱、status `securable` | (無) |
| `recipe`、`ambiguous`、對不上、面板外、「未發現」 | 不查 | — | — |

- 名稱:國際服(繁中客戶端)送 refName、台服送繁中 name(`useEnglishNames`,同一般查價;`match-core.ts` 列多帶 `name` / `tradeTag`)。
- 價格:每次 search 只 fetch 一批(最便宜 10 筆);≥ 3 筆給**中位數**,不到 3 筆顯示最低價並標「少」。
  國際服用 poe.ninja 匯率換成崇高石(≥ 1 神聖石改神聖石;換不了的幣別不計);台服用交易所匯率換算,**沒有匯率 → 取筆數最多的幣別原幣顯示**。
- **徽章文字**(`runeshape-view.ts` `runeTradeBadge`,冷色左框 + 「市」字,與 ninja 參考價區分):
  排隊中 `市 … · L20` → 查詢中 `市 查詢中 · L20` → `市 80 崇高 · L20`(筆數少:`市 5 崇高 少 · L20`;沒有掛單:`市 無掛單`;失敗:`市 查詢失敗`)。
- **台服大宗掛單標警示(2026-12-22,使用者裁定「保留但標警示」)**:台服交易站的符文 / 通貨掛單只有零星幾筆、幾乎都標 1 神聖
  (實測巧匠石、保護符文各 1 筆;改查可直接購買 0 筆;崇高換神聖只有 15 與 400 兩筆,推不出匯率)。2026-12-24 起先用台服交易所均價,這種掛單只在那 1 小時沒有成交時才出現
  → realm = tw 且 mode = bulk(`isAskOnly`)改畫「掛單 1 神聖（1 筆）」、警示色 + 虛線左框、不標「少」;筆數 = 交易站總筆數。國際服與寶石 search 不變。
  已知限制:沒有交易所匯率時,混幣別只取筆數最多的幣別(心靈符文 4 筆 1 神聖 + 1 筆 5 崇高 → 顯示 1 神聖)。
- **價格分段(第 20 步,2026-10-02;使用者回報「市 1 神聖」沒依門檻上色)**:summary 已換算成崇高石(`s.converted`,國際服 + 有 poe.ninja 匯率)時,
  `formatRuneTrade` 多帶 `headlineEx`(主價的崇高石等值;主價 = 中位數,< 3 筆 = 最低價,與徽章顯示同一個),`runeTradeTier(display, quantity, th)`
  = `priceTier(headlineEx × max(1, quantity), th)` —— **與 ninja 徽章同口徑**(ninja 用 `p.exalted * qty` 總價;市集主價是**單件**掛單價,所以乘列的數量),門檻同一組 `runeshapeThresholds`。
  只有「有價格」狀態分段(`RuneTradeBadge.tier`):台服原幣 / 無匯率 / 未知幣別(`converted` 為 false)、排隊中 / 查詢中 / 失敗 / 無掛單 → 不分段,維持市集原樣(冷色左框、淡字)。
  CSS `.rs-badge.market.mt-low|mid|high`(元素帶 `data-market-tier`)吃同一組 `--badge-low/mid/high`(字色 + 左條;高段金色外框),「市」小標與「少」標仍是各自的冷色 / 警示色,所以還看得出是市集價;
  ninja 徽章的 class / 樣式完全不動(驗證:預設設定下三枚 ninja 徽章計算樣式與移除新規則前相同)。測試 `renderer/test/runeshape-trade.test.ts`「市集徽章價格分段」。
- **佇列**(`trade-lookup.ts` `createRuneTradeQueue`,renderer 在 `RuneshapePrices.vue` 建一個):
  - 單一佇列、同時一筆,由上而下依列順序;每筆物品最多 1 search + 1 fetch(bulk 1 次 exchange)。
  - 同一組篩選(plan key = realm + 聯盟 + 查詢內容)30 分鐘記憶體快取(重啟失效;另有交易層原本的快取);已排隊 / 查詢中 / 快取內的列重複出現不重排;
    非限流的失敗 5 分鐘內不再自動排入。
  - **不影響一般查價**:送出前用限流器預估(`runeTradeWaitMs`:search 看 SEARCH + FETCH、bulk 看 EXCHANGE;限流器上已有人排隊也算要等),
    要等就延後「預估 + 300 ms」再試 —— 不丟錯、不呼叫 `waitMulti` 排進限流器的佇列;search 完、fetch 前再預估一次,要等就把該筆放回隊首
    (search 結果在交易層快取,重試不會再 search)。
  - 查價面板 / 設定開著(App.vue 寫 `runeshapeTradeHold`)→ 暫停,關掉立刻繼續。
  - 429:佇列自己的請求走原始 http(`Host.proxy`,不經 `withRetryAfter` 的背景等待)包 `withRuneTrade429` → 整個佇列暫停到 Retry-After 期滿(沒給 = 60 秒);
    一般查價收到 429(`Host.rateLimitWait`)也 `pauseFor` 同樣秒數。
  - 面板消失(空結果 / 暫停)→ `clearPending` 清掉尚未送出的項目(查詢中那筆照跑);快取保留,面板再出現時直接顯示。換區服 / 聯盟也清。
- 錄製回應:`poe2/test/runeshape/fixtures/trade/`(2026-09-30 intl、Runes of Aldur,search / fetch / exchange 各打一次,UA = `exile-appraiser/0.1.0`,
  已剝帳號 / 角色名 / 密語 / 倉庫)。實測:`Powered by Verisium` 等級 20 + 未汙染 + 品質 max 0 → 共 379 筆,前 10 筆全是等級 20、無品質、未汙染,
  30~199 ex,中位數 80 ex(`quality` max 0 會命中沒有品質屬性的寶石)。

## 是不是符文面板(`findRunePanel`,2026-12-19)

使用者回報沒開面板也出現徽章、只有兩列時第一列一直是「?」。記錄對照:舊判定「區域裡有一行像 `1x 某物`」就算面板,
地上物品標籤、聊天、交易售出訊息、物品說明的「堆疊數量」都會中;兩列時的「?」是**面板標題「符形組合」**(列少、面板窄,標題右緣剛好跟列對齊)。

| 條件 | 結果 |
|---|---|
| 讀到標題「符形組合」/ `Runeshape Combinations`(容錯一個字 / 0.8,英文另收第一個字像 `Runeshape` ≥ 0.65 且第二個字 C 開頭),底下有面板列 | 一列也算 |
| 沒讀到標題,但 ≥ 3 列(含「未發現」列,只有這個面板有)右緣對齊(≤ 1.2 行高)、列距 ≥ 2.1 行高、列的上下沒有緊貼別的文字 | 算 |
| 書本(符形密典)分頁:列正上方 6 行高內是分頁名(寶石 / 通貨 / 傳奇 / 符文) | 一列也算;英文標題是手寫字體常讀錯,認不得就看列數 |
| 其他(1–2 列、沒有標題) | 到第一列上方 14 行高內多讀一次(×3、×1)找標題(`PanelClassify.confirm`),讀到才算;同一份內容不重複確認 |

- 英文標題是手寫字體,整句每次讀法都不同(2026-12-24 使用者截圖 `runeshape-two-rows-en-08`,只有兩列、認不出標題就整個不顯示:
  `Ruweshape C00iwat10b6`、`RGoeshape C00iwat10}'ß`、`Rwtæshape …`)→ 只比第一個字(`EN_TITLE_WORD_MIN_SIM` 0.65)。量法:同一標題換 44 種裁切 / 倍率,
  讀得到第一個字的多半 ≥ 0.67;遊戲英文字串(物品、詞綴)一萬多句最高 0.60(`Waveshaper`)。
  介面字串有更像的(`Runestone`、`Reshape`、`Unshare Weapon Set`、`Runeshape Tome Unlocked.`)→ 第二個字還要是 C 開頭。
- 英文自動定位:整張 ×1 常漏讀 `1x`(同一張截圖兩列只剩一列有前綴)→ 有前綴的那列旁邊接得到右緣對齊、列距夠開的列就框起來;
  是不是面板仍由上表判定。這種框證據不足(`weak`):放大後不是面板就立刻放掉並計入定位退避(不等 5 次);已有框時的定期重新定位也不採用它。
  實測 1080p / 1440p / 4K 抓得到,1600×900 ×1 讀不出 → 抓不到,要手動框區域。
- 找標題的範圍可以超出手動框選的區域(很多人只框列、不框標題);只用來確認,不從那裡收列。
- 找不到標題時,區域沒變也會再試(間隔 1、2、4…最長 10 秒,`unsureGapMs`):標題在區域外時差分看不到它出現。
- 列從有前綴的那一段沿右緣往上下逐列接(`chainRows`),中間連續幾列泛稱 / 未發現不會把面板切斷;右緣被別的工具數字撐寬的有前綴列也收。
- ×3 偶爾漏讀整列(使用者截圖:「3x 完美混沌石」只讀到「完」;錄影:「3x 高階富豪石」拆成「富」「豪」)→ 範圍內有碎字、列與標題之間空太大、或只剩一列又沒標題時,同一區域 ×1、還缺再 ×2、×1.5 讀一次補列(`missedRuneRows` / `mergeRuneRows`)。
- 徽章顯示中,畫面與送出列時相比 ≥ 50% 變了(`PANEL_GONE_RATIO`)→ 辨識前先收徽章,不等連續兩次沒有列;失焦回來也比(褻瀆同一套)。
- 送給 renderer 的只有面板上的列:標題、標題以上、右緣不對齊的行(左邊的聊天 / 好友名)都不送。
- renderer 再擋一層:沒有前綴又對不上任何名稱的行不畫「?」;有前綴而認不得的仍畫「?」。
- 穩定讀錯的字(`崇咼石`、`畐豪石`、`局階`、`虚空`)與尾端筆畫(`決心符文刁`)折疊後完全相同且唯一才採用,標「≈」(`foldedLookup`)。

## 區域:手動框選 / 自動定位(`runeshape-scan.ts`)

- **手動**(`runeshapeRegion` 有值):優先用它;區域內沒找到面板列**不**改掃全畫面(持續掃描的成本),
  設定頁顯示「區域內沒找到面板」(`runeshape-stats` 的 `panel: 'not-found'`)。
  2026-10-01 第 6 步:送出空結果之後,區域「有變化但不大」的 OCR 間隔指數拉長(掃描間隔 × 2、× 4…,上限 2.5 秒),大幅變化(面板出現 / 換頁)立即 OCR 並歸零;
  找到面板後回到原行為。規則與門檻見 `docs/reveal-ocr.md`「排程與退避」。
- **自動**(沒框):
  - 沒有快取時,最多每 `LOCATE_INTERVAL_MS`(3 秒)擷取一次 → 整個 client ×1 OCR → `locateRunePanel`;這段期間的 tick 連擷取都不做(`locate-wait`)。
    2026-10-01 第 6 步:擷取後整個 client 縮圖與上次定位時幾乎一樣 → 不定位;連續沒找到 → 定位間隔 3 → 6 → 12 → 15 秒;大幅變化立刻定位並歸零;
    距上次定位 ≥ 15 秒必跑(`locate-skip`)。與褻瀆共用 `SharedLocateOcr`:1 秒內同一 client 的整個 client ×1 只 OCR 一次。
  - 判準:面板列依 y 排序,**右緣對齊**(與簇中位右緣差 ≤ 2.5 行高)且相鄰中心距 ≤ 6.5 行高的歸成一簇,取列數最多的一簇(≥ 2 列)。
  - 外擴:左 max(框寬 × 0.5, 6 行高)(較長名稱往左延伸)、右 0.6 行高(右緣外常有別的東西)、上下各半個列距(中位數)。夾進 client。
    樣本:skills-01 → (257,109 303×540),不含上方英文紅框殘留;rewards-02 → (237,40 343×405),不含右緣 x ≥ 585 的數字。
  - 快取在記憶體,鍵 = client 大小 + 擷取偏移;找到後同一個 tick 直接對框 ×3,之後照常每 `interval` 只掃框、畫面沒變不 OCR。
  - 失效:連續 `AUTO_MISS_LIMIT`(5)次在框內找不到面板列(OCR 沒列、或畫面沒變但上次就沒列)→ 清快取、回到低頻定位;
    client 大小 / 擷取偏移變了 → 立刻作廢重定位;框內有變化且距上次定位 ≥ `AUTO_REFRESH_MS`(30 秒)→ 順便重新定位(面板變高 / 移位)。
- **直書防護**(兩種模式都有):WinRT OCR 偶爾把整塊面板當成直書(實測 skills-01 整張 ×2 / ×3、以及手動區域 (31,109 550×545) ×3 時,
  每「欄」字變成一行、行高數百像素)。`looksVertical` 判到 → 同一塊 ×1 找面板列 → 只裁面板列 ×3 重辨識;成功後記住那塊(鍵 = 區域鍵),
  之後同一區域直接 OCR 那塊,那塊找不到面板列 / 又變直書才回到整個區域。
  **#98(2026-12-11)字大時的退路**:直書與字的大小有關(行高約 30 px 以上容易判成直書;2K / 4K、大介面縮放),這時 ×1 也是直書 →
  `VERTICAL_FALLBACK_SCALES`(×1、×0.5)都試、取找到最多面板列的那次;裁切塊同樣由 `ocrScale` 往下縮到不是直書為止,記住那塊**連同倍率**。
  自動定位的整張 ×1 是直書時也改用 ×0.5(原本字大的畫面自動定位一律失敗)。fixture 放大 2 / 3 倍的實測:改前自動定位 skills-01 失敗,改後找到 10 列。
  同次:繁中 OCR 會把 `1x` 的 x 讀成注音「ㄨ」(`1 ㄨ 遠古控制符文`),數量前綴改收 `ㄨ` / `乂`。

## 暫停 / 繼續熱鍵(`hotkeyRuneshapeToggle`)

- 動作 `runeshape-toggle`(overlay + PoE2 + `runeshapeEnabled`,預設空 = 不註冊);只切換掃描狀態,不送任何按鍵。
- 第 16 步:按下後右下角提示「符文辨識:已啟動 / 已暫停」(英文 `Rune detection: on / paused`;切換後的實際狀態,沿用啟動提示視窗,連按更新同一個)。
- 第 16 步:與褻瀆的 `hotkeyOcrReveal` 設成同一個鍵(兩者都符合註冊條件)→ 合併成 `scan-toggle-both`:任一個在執行 → 全部暫停,全部暫停 → 全部繼續,
  提示兩行;設定頁兩欄顯示「與褻瀆辨識 / 符文辨識共用,一次切換兩者」,不標重複。只有一個符合條件(例如符文沒啟用)→ 等同單一切換。細節見 `docs/reveal-ocr.md`。

## 耗時(`--runeshape-selftest`,本機,PNG 當 client)

| 路徑 | skills-01(611×727) | rewards-02(591×445) |
|---|---|---|
| 自動:整張 ×1 定位 + 框 ×3(第一次) | 定位 308 ms + OCR 139 ms = 448 ms | 定位 192 ms + OCR 98 ms = 291 ms |
| 自動:畫面沒變 | 1 ms | 1 ms |
| 自動:框內有變化 | OCR 103 ms | OCR 79 ms |
| 手動整張:第一次(直書重試) | 546–687 ms | 189 ms(沒直書) |
| 手動整張:之後有變化(直接用記住的那塊) | 118 ms | 181 ms |

擷取(desktopCapturer)不在 selftest 內,由使用者在遊戲中親測;真實 client(2560×1440 等)的整張 ×1 定位會比樣本慢,但只在沒快取時最多每 3 秒一次(連續沒找到退避到 15 秒)。
2026-10-01 第 6 步起 selftest 的「B③ 區域有變化」OCR 結果與 B① 完全相同 → 不重送事件(印「事件 —」、不列每列比對;OCR 列數與面板列數照印)。
2026-10-01 第 7 步(影像改走暫存檔、runtime 不要 words、PowerShell 小修;送進 OCR 的影像位元組不變,見 `docs/reveal-ocr.md`「擷取與 OCR 傳輸」):
兩張樣本 × 自動定位 / 整張 / 指定區域的每列文字、座標、比對與價格改前改後相同;整張 ×1 定位 skills-01 400–416 → 265–296 ms、rewards-02 250–271 → 199–212 ms,
定位框 ×3 OCR 135–219 → 96–111 ms。上表是第 6 步前量的,留作對照。

## 驗證指令

```bash
node scripts/ocr-fixture.mjs --set runeshape        # 兩張樣本 → *.ocr.json(整張 ×3、定位段 ×1、定位框 ×3 三份)
npx electron main/dist/main.js --runeshape-selftest <png> [--runeshape-selftest-region=x,y,w,h]   # 先 build main、清 ELECTRON_RUN_AS_NODE;樣本要先轉 PNG
```

## 徽章外觀(第 11 步,2026-10-02)

設定 › 自動辨識 › 兩張辨識卡片之後的「徽章外觀」卡片(第 39 步起符文價格門檻也在這張)(`renderer/src/web/settings/BadgeStyleSection.vue`),符文價格徽章與褻瀆徽章共用 `config.ocrBadgeStyle`
(`renderer/src/web/overlay/badge-style.ts`;只影響 overlay 顯示,不送 main;舊設定檔沒有 → 預設 = 改版前外觀):

| 欄位 | 值 | 符文 | 褻瀆 |
|---|---|---|---|
| `fontFamily` | 系統已安裝字體名(main IPC `list-fonts`)/ `''` = 跟隨介面 `--font-ui` | ✓ | ✓ |
| `fontSize` | 10–32 px / `null` = 跟隨(符文主字 `--fs-sm`、褻瀆 `--fs-base`);小字 = 主 − 1(符文)/ 主 − 2(褻瀆),與原本 `--fs-xs` 的差相同 | ✓ | ✓ |
| `bold` | 一般字 700、原本就粗的(總價、≈)800 | ✓ | ✓ |
| `tierColors.{low,mid,high}` | `#rrggbb` / `null` = 主題預設(低 `--ink-2` + `--ink-4` 條、中 `--ink-0` + `--accent` 條、高 `--gold`);字色 + 左條 | ✓(只有 `kind-price`) | ✗(語意色保留) |
| `outline` | `none` / `shadow`(黑色模糊陰影)/ `outline`(8 方向 1 px 黑);`text-shadow`,不影響點擊穿透 | ✓ | ✓ |

- 套用:徽章層根元素 `:style` = `badgeStyleVars(style, 'rune' | 'reveal')`(`--badge-font` / `--badge-fs` / `--badge-fs-xs` / `--badge-weight(-strong)` / `--badge-low|mid|high` / `--badge-halo`),
  樣式寫 `var(--badge-x, 原值)`;**全部預設時不輸出任何變數**。`font-weight` / `text-shadow` 沒有後援:變數不存在時 `var()` 無效 → 照舊繼承(與改版前相同)。
  三段色寫在 `.rs-badge.kind-price.tier-*`(ninja 價)與 `.rs-badge.market.mt-*`(市集價,第 20 步:只有已換算崇高石的「有價格」狀態,見「自動查市集」價格分段);對不上「?」/ 無價格 / 載入中 / 市集的原幣與非價格狀態也帶 `tier-*` class,但不是價格分段,維持原樣。toast / 「?」說明不吃字級。
- 系統字體(`main/src/system-fonts.ts`):一次性 PowerShell 5.1 `InstalledFontCollection`,名稱以 UTF-8 → base64 輸出(避開 5.1 的 ANSI 碼頁),去重排序、記憶體快取(成功才快取;
  失敗 / 空結果 5 分鐘負快取 `FONT_NEGATIVE_CACHE_MS`,期間直接回 `[]` 不再 spawn —— 2026-10-02 code review 第 B 批);
  失敗 / 非 Windows → `[]`,下拉只剩「跟隨介面」與內建 Noto Sans TC。本機實測 314 項、約 0.35–1.4 秒。名稱是目前 UI 語系的(繁中 Windows =「微軟正黑體」),Chromium 認得。
- 驗證:預設設定下改前 / 改後 overlay 截圖逐位元組相同、徽章所有元素計算樣式相同(無頭頁面 + 假 `window.host` + 真實 OCR 快照事件);`renderer/test/badge-style.test.ts`、`main/test/system-fonts.test.ts`。
- 限制:符文徽章沒有防碰撞(每列置中於該列),字級很大(約 > 列高)時相鄰兩列的徽章可能上下重疊。

## 徽章不被自己擷取(效能修正第 18 步,2026-10-02)

擷取(overlay `screenshot()` / desktopCapturer)會截到 overlay 自己。符文徽章畫在每列右側(左緣 = 面板共用右緣 + 14 px、垂直置中;共用右緣 = 要畫的列右緣的上中位數,兩列時取較右那條,2026-12-16 起,原本各列跟自己的行框走,行框少讀尾字 / 多帶花紋時一列一個位置):
- **手動框**:框通常比面板寬,徽章落在區域內 → WinRT 把徽章文字讀成多餘的列(合成實驗 skills-01:多出 `6崇高(0`、`丨市80`、`市益` 等被判成面板外的「?」列;
  rewards-02 dpr 1.5:列尾多雜字)。
- **自動定位框**:右側只外擴 0.6 行高,徽章幾乎都在框外(實驗 4 個情境 OCR 行與無徽章相同);徽章字級很大或面板右緣不齊時仍可能壓進框內。
與褻瀆共用同一套遮罩(`docs/reveal-ocr.md`「遮掉自己畫的東西」):`RuneshapePrices.vue` 回報徽章與提示外框(`source: 'rune'`,每個事件帶 seq ack),
main 擷取後填掉、差分不比那幾格,送出 rows 後等 ack 才擷取下一張。實驗(`scripts/ocr-mask-check.mjs`,兩張樣本 × dpr 1 / 1.5 × 自動 / 手動 = 8 個情境):
遮罩後每列名稱比對(`matchRunesRowsWith`)與無徽章原圖 8 / 8 相同。掃描兩邊共用遮罩:褻瀆徽章落在符文區域內也會被遮,反之亦然。

## 已知限制

- 英文客戶端(第 22 步)只驗過五張使用者截圖(四張 1 倍縮放的局部截圖、一張 1920×1080 整個畫面);`Skill Level N:` / `Support:` 英文列只依 GGPK 字串、沒有截圖。
- 整頁沒有任何前綴列的分頁(英文 Uniques 分頁:全是 `Unique Ring` 這類泛稱)main 判定沒有面板列 → 不送列、不出徽章(手動框選也一樣;繁中同一個限制)。泛稱本來就不查價,影響只是不顯示「無固定價格」。
- 配方泛稱(`維里西姆堆`、傳奇某部位、隨機通貨)只標「無固定價格」,不估價、不查市集;poe.ninja 沒有的等級 / 新物品自動查市集。
- 自動查市集:真實遊戲中的交易站實際價格、與一般查價同時進行時的限流表現待使用者親測(自動驗證只在無頭頁面 + 錄製回應 + 假時鐘);
  `skill` / `support` 列面板沒寫等級,只能等級不限查詢;bulk 的神聖石 / 崇高石混合掛單在少量掛單時中位數波動大;
  面板列很多時,交易站 1 次 / 5 秒的限流下全部查完要一段時間(每筆約 5 秒)。
- 「未發現」列:繁中精確比對「未發現」;英文 `Undiscovered`(GGPK `RemnantRecipeUndiscovered`)因手寫字體改容錯比對(相似度 ≥ 0.7),長得很像的名稱會被當成未發現(不畫)。
- 配方表只收 GGPK `expedition2recipes` 的 Description;面板若出現不在表裡的泛稱寫法仍會對不上(「?」),新賽季要重抽 GGPK + 重跑同步。
- 只有兩張 1 倍縮放的截圖;4K / 其他 UI 縮放、面板捲動、列數很多時的定位與 OCR 準確度待使用者親測。

## 畫面穩定後複查(2026-12-20,使用者回報最上面兩列沒有價格)

面板剛展開那一刻讀壞(漏一列、一列變「?」)時,之後的畫面變化不到差分門檻,原本就不會再讀,徽章一直停在壞的結果。現在送出列之後:

- 畫面沒再變 → 下一個 tick 換 ×1 複查一次(`RECHECK_SCALES`),漏掉的列補上。
- renderer 隨 ack 回報對不到名稱的列(`ScanMaskReport.unread`,不含「未發現」與重名)→ main 再依 ×2、×1.5、×3 各試一次,只換那幾列的字。四次後停,畫面有變化才重來。
- 同一高度已有完整的列時,旁邊的碎字(記錄裡的「宀一」)不當成另一列。
- 自動定位讀到標題時,框的上緣到標題為止(最上面的列整張 ×1 沒讀到時仍在框內)。

記錄有一行 `複查 ×N(對不到名稱 n 列):…` 代表複查改了結果。

## 補讀與收徽章的兩個保護(2026-12-20)

- 漏列補讀(×1、×2、×1.5)全部沒有改善 → 同一份文字 5 秒內不再補讀(`REREAD_DRY_MS`);分頁標題(Gems、通貨…)不算漏讀的碎字。
- 畫面大半改變先收徽章時,差分基準一起清掉:那個 tick 若被查價熱鍵 / 別的辨識擋下,面板恢復原樣時才會重讀。
