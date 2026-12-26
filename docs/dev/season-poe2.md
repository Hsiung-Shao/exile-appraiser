# PoE2 賽季資料

> `scripts/poe2-season/` 的規則 P1–P38、1.0 各版開季與歷次修正(規則 1 全文的 PoE2 部分)。新規則與修正紀錄寫在這裡。
> 2026-12-26 自 CLAUDE.md 原文搬出;精簡版守則與索引在 [../../CLAUDE.md](../../CLAUDE.md)。

**PoE2 資料**(使用者 2026-11-18:PoE2 沒有新改版,以現有資料調整)跑 `node scripts/poe2-season/update.mjs [--write]`:目前沒有新 GGPK 快照可比,規則只依實機樣本與資料本身(`scripts/poe2-season/lib.mjs`:「全部X技能等級#」補數字在前的「#全部X技能等級」(GitHub issue #24 #25)、`EXTRA_ZH_MATCHERS` 逐條列依據(#3 舉盾));規則 P3 `dropStaleUniqueSpellings`:同名同底材的傳奇有交易站沒有的舊拼法列(Brynabas / Splinter of Loratta)→ 兩語刪掉,交易站快照 `data/poe2/trade/intl/items.json`,2026-11-27);新寫法標 superseded;只重寫有變動的列(PoE2 檔是 Python `json.dumps` 格式,上游手補的列格式不一致,items 有 `4.0` 浮點,腳本不改 items);寫入後重建 `--game poe2` 索引與 MANIFEST。

**不要再 `sync-data --game poe2` 從 ee2-patched 同步**(會蓋掉這些修改)。**規則 P4 `planTradeIds`(2026-12-06,1.0 開季準備)**:交易站 id 跟著國際服快照 `data/poe2/trade/intl/stats.json`(失效 id 同類型同文唯一 → 替換、否則移除;沒有 id 的詞綴補同文字的 id;PoE2 交易站把選項型列成 `id|N`,只要有 `id|N` 就算還在 —— PoE1 `planDeadIds` 不認這種寫法);開季順序 = `fetch-poe2-trade-data.mjs` 換快照 → `update.mjs --write` 跑到摘要全 0;交易站有、資料沒有的 id 鎖在 `poe2/test/docs/trade-id-gaps.json`(只能變少)。

**規則 P5 `APP_I18N_FIXES`(2026-12-08,GitHub issue #96)**:繁中介面字串 `data/poe2/cmn-Hant/app_i18n.json` 的譯文修正逐條列依據(ee2-patched 帶進來的錯字:固定詞綴標籤、長杖 / 法器類別名、每秒攻擊次數…),只在值 = 舊譯文時換、逐行改(上游檔縮排混用,不整檔重新序列化);測試鎖住已修正、交易類別名不重複。

**交易類別名(查價面板「類別：X」)以台服交易站 `/api/trade2/data/filters` 的類別篩選為準**(2026-12-08 另修胸甲 / 盾 / 細杖 / 護符;長鋒 / 釣竿 / 頭盔與 GGPK 物品種類(長矛 / 魚竿 / 頭部)不同,但與台服交易站相同 → 不改);簡中 `renderer/src/i18n/cmn-Hans.poe2.json` 手動同步,同一支測試也鎖。PoE2 交易站快照:`node scripts/fetch-poe2-trade-data.mjs`(新賽季重跑)。

**PoE2 1.0 開季(2026-12-11,GGPK 0.5.5.10 → 1.0.0.1)**:① 抽取前先重驗 `tools-local/ggpk-engine/tools/ggpk2_zh/layout_poe2.py`(1.0 有 13 張表的 TABLES 列寬、7 張表的 FULL_LAYOUT 欄位位移變了;備份在同目錄 `backup/pre-1.0.0.1/`,改法逐表記在該檔 FULL_LAYOUT 上方註解)→ `snapshot.py --game-version <版> --skip-extract`(版本庫 v4 = 1.0.0.1)。② `fetch-poe2-trade-data.mjs` → `update.mjs --from tools-local/ggpk-engine --write` 跑到摘要全 0(「撞名不換 2」會一直在:Fire Penetration I / Lightning Penetration 都改名 Elemental Penetration)。

新規則(`scripts/poe2-season/lib.mjs`,測試 `poe2/test/season-1.0-rules.test.ts`;GGPK 物品名由 `scripts/poe2-season/dump_items.py` 匯出):**P6 `planItemNames`** 底材 / 寶石跟著 GGPK 同一個 Metadata Id 改名(兩語;已是新版名字 = 不動,避免名字互換來回翻;改名撞到既有列不換)、傳奇跟 words 表、`unique.base` 只在交易站「名稱|新底材」有而「名稱|舊底材」沒有時換;**P7 `planNewItems`** 交易站有、資料沒有的底材 / 寶石 / 傳奇補列(category 由同物品種類的既有列投票,圖示 `%NOT_FOUND%`,`poe2/test/zhTW/dataset-invariants` 的缺圖示基準跟著加);**P8 `planAllocates`**「Allocates X」新天賦選項(交易站 `stat_2954116742|<圖 id>`)兩語補帶 `value` 的 matcher,繁中「配置<GGPK passiveskills 名>」;P4 另補「同雜湊另一種類型」的 id(`planSameHashIds`:破裂藥劑每秒充能、符文標記技能等級);物品改名同時改 `data/poe2/item-drop.json` 的 id(`renameItemDropIds`)。

**1.0 起 GGPK 句子帶關鍵字標記**(`[Sprint]`、`[Projectile|投射物]`、字面 `\n`)→ 通用規則比對前先 `stripGgpkMarkup`(之前沒去標記,這類改字全部漏掉);英文換句改成「新句放前面、舊句標 superseded」(原本直接換掉,舊版英文樣本會解析不到)。⚠ **同一個英文名可以有兩個繁中譯名的底材**(1.0:FourBootsDex4 鉚釘長靴、FourBootsDex4Cruel 鑲釘長靴都叫 Studded Boots,台服交易站兩個都有)→ `make-index-files.mjs` 的 PoE2 名稱索引改用 `namespace::refName::name` 為鍵(同 PoE1),否則第二個譯名查不到;**同名的列要相鄰才會一起讀到**,開季把新底材列加在檔尾 → 索引每一段相鄰同名列各記一筆(2026-12-13,午夜護鏈等 12 件傳奇原本只查得到舊底材,測試 `poe2/test/same-name-items.test.ts`);`magic-name.ts` 交易站後援略過資料裡是寶石的名稱(輔助寶石 Bounty I → Bounty 後,詞綴名「Bounty of the Hunt」被當成底材)。

符文詞綴沒有 rune id(1.0 交易站拿掉羈絆詞綴)時 `Parser.ts` `determineAugments` 略過而不是整件物品解析失敗。

**1.0 開季第二批(同日,使用者:交易市集可能還沒開放,先顧解析)**:① P4 移除失效 id 時**某類型清空就留空清單**(不再刪鍵:解析器看鍵在不在決定認不認得,刪鍵 = 詞綴變未解析;同 PoE1 規則 34),`create-stat-filters.ts` `hasTradeIds` 不產生篩選列、`pathofexile-trade.ts` 空 `tradeId` 不送(測試 `poe2/test/web/price-check/filters/season-1.0-parse.test.ts`);② `update.mjs --from` 另跑 PoE1 的規則 A `planStatText`(GGPK 同鍵改字)與 B `planTradeText`(交易站另一句、GGPK 新版有):PoE2 自己的 `planGeneric` 拿含 `{0}` 的 GGPK 原文逐字比 matcher,帶數值的句子一句都比不到 —— 1.0 第一次跑兩語 +207 個 matcher(舊句 superseded);③ **P9 `planPrefixedTexts`**:組合句 `Bonded: <子句>` / `Grants Skill: Level # <技能>` 交易站改字(GGPK 沒有整句)→ 子句繁中取 GGPK 新版、技能名取寶石列或 activeskills(Mirage Archer → Projected Mirage 等 +6)。遊戲兩種寫法並存的改列正則 multi_form(+18,鎖定數字已更新)。
**1.0 交易站重新調查(同日,使用者要求)**:重抓交易站快照(新 id 8 個)→ ④ **P10 `planNewTradeStats`**:交易站有、資料完全沒有的詞綴新增一列(先跑 PoE1 規則 4 `planNewStats` 且不分新舊 stat,再補它擋掉的:英文撞到別列的固定值寫法 → 新列並刪舊固定值(Hrimnor「Slam Skills you use yourself cause an additional Aftershock」原是機率詞綴的 100% 寫法)、只差寫死數字的同形句、「Small Passive Skills in Radius also grant <子句>」組合句;選項 id 不收,第一次 +12:植物 / 風暴 / 戰吼 / 先鋒 / 危險技能寶石等級符文、每件汙染裝備加精魂、暈眩與異常門檻等);⑤ `ZH_STAT_FIXES` 逐條修繁中寫錯的詞綴(打擊技能寶石等級原本寫成「風暴」,1.0 開 Storm 符文 id 後會認錯)。剩下沒收的只有試煉獻祭的選項 id(`explicit.stat_3076483222|*`)。

**1.0.0.2(2026-12-12 開季)**:`snapshot.py --game-version 1.0.0.2`(含抽取;版面不用改,版本庫 v5,備份 `ggpk2_zh/backup/pre-1.0.0.2/`)→ 重抓交易站(國際服新 id 40)→ `update.mjs` 補 id 6、P10 新增 20 條;P10 組合句另收 `Bonded: <子句>`(→「命定: 」)與 `Grants Skill: Level # <技能>`(技能名:資料寶石列 + GGPK activeskills),同一句的其他類型 id(explicit / fractured / desecrated)併進同一列,不再一種類型一列。

**2026-12-12 同日再查交易站(GitHub issue #101–#103)**:國際服又多 254 條 → 補 id 16、P10 新增 230 條、P7 補物品 103 列(含 1.0.0.2 新武器種類「陷阱」13 種:GGPK 物品種類 `TrapTool` → `CATEGORY_FALLBACK` → parser `ItemCategory.Trap`、交易站 `weapon.trap`);P10 英文逐字等於既有詞綴、雜湊不同的 id 掛到同一列(`twins`,暴擊率 `stat_2375316951`);**規則 P11 `planTrapGrants`**:陷阱底材固定的「賦予技能: <陷阱技能>」(不帶等級,交易站沒有 id)每個技能一列 `ids: null` 只解析(同盾牌舉盾);`create-stat-filters.ts` `hasTradeIds` 在 ids 為 null 時不產生篩選列(原本會拋錯)。

仍沒收:`explicit.forgemarked|16–18`(1.0 新機制、GGPK 沒有字串)、`stat_4290456298` 風暴技能上限(繁中與技能上限同字)、`skill.poison_coating`(DNT),鎖在 trade-id-gaps.json。

**同日第三次(GitHub issue #104–#110,國際服市集已開放)**:補 id 27、P10 新增 184、P7 補物品 145 列(陷阱另 9 種底材、傳奇 25);普洛斯彼羅之幣 = GGPK 物品種類 `AssassinCoin` → parser `ItemCategory.AssassinCoin`(交易站沒有類別 → 以底材名查、exact preset;魔法名的後綴是「 - 背刺」→ `magic-name.ts` `anchorRank` 認「底材緊接在 - 之前」)。P10 繁中撞句不再一律拒收:那一列 id 已失效 → 繁中句讓給新列(帶 value 100 查 0 筆,實測);還活著 = 遊戲繁中本身同字(「風暴技能上限」)→ 併 id、兩個都送;繁中空的用英文;小型天賦之外另收「Notable Passive …」組合句。

**拿真實掛單逐條比對才發現的新規則**:P12 `planCondForms`(PoE1 規則 21:同一條詞綴的其他寫法,「100% 時另一句」「…# 次」「更少」)、P13 `planZhForms`(PoE1 規則 20:繁中資料缺的寫法,含永恆珠寶新譯文)、P14 `planUntranslated`(沒翻譯的句子、改字後與別列同字的 id);GGPK 列先經 `ggpkForSharedRules`。`--verbose` 印逐條。⚠ 國際服搜尋的限流是每個 IP 5 次 / 10 秒、15 次 / 60 秒、30 次 / 5 分、600 次 / 6 小時(回應標頭 `X-Rate-Limit-Ip`);但腳本連抓掛單時,每 16 秒才搜一次、約 30 個請求就收到不帶這些標頭的 429(`Retry-After: 600`,連 `/data/*` 都擋),等於使用者自己也查不了價,**不要大量抓掛單**;台服 PoE2 收到清單裡沒有的 stat id 不會拒絕(實測,與 PoE1 不同)。

**同日第四次(沒有新 issue,離線找缺口)**:① **規則 P15 `planTradeStatic`**:`tradeTag`(大宗兌換代碼)與通貨圖示跟著 `/api/trade2/data/static` 快照(`trade/{intl,tw}/static.json`,fetch-poe2-trade-data.mjs 一起抓)—— 代碼不在清單裡,`/exchange` 回 400「No valid exchange `want` tags were found.」、整件查不到;1.0 拿掉 138 種(傳承輔助寶石 75、傳承符文 63)→ 移除代碼改走一般搜尋,補代碼 18(換界石除外)、補整列 21(熔爐標記材料、瑟薇拉圖印、澤洛克寶庫鑰匙、遠古符文);守門在 `issues-0.5.test.ts`(每個 tradeTag 都在清單、清單每個物品都認得)。② **規則 P16 `planParseOnly`**:GGPK mods 表裡骰得出來 / 掛在底材上、交易站沒有 id 的詞綴(`PARSE_ONLY_STATS`:硬幣、探險日誌、底材固定詞綴)只解析不送查詢;熔爐標記五種(`FORGEMARK_ROWS`,繁中取 GGPK keywordpopups,沒有實機樣本;交易站有 id 的掛上)。

③ `poe2/test/stat-roundtrip.test.ts`:每條詞綴的每個寫法往返,0 缺口。**同日第五次(使用者要求主動找查不了價的物品)**:交易站再多 101 件 → P7 補 94 列、P4 補 id 29、P10 +58、P8 +43;**規則 P17 `forgedBases`**:符鍛 / 符煉底材(`Runeforged` / `Runemastered`)GGPK 有就補,不等交易站列出(交易站要有人掛才會出現),同英文兩個繁中名各一列(+67 列);其他沒上架的底材(爪、`Four*Unique*`、Demigods)不收。P8 同名天賦以圖 id 分辨繁中(passiveskills offset 48,`passiveIds`);P10 新列接手時英文 superseded 舊寫法也讓出、獨立基石詞綴(Ancestral Bond)從隨機基石列拿回一般句。

找缺口的方法:國際服 `/data/items` 的名稱 − 資料 refName;繁中「凋零存在」是傳奇附帶技能的內部項目,不是「凋零光環」改名。**2026-12-13(使用者回報歪曲護身符「配置薩恩冠軍」未解析)**:重抓交易站;P8 補另一半 `applyAllocates`——1.0 有 58 個天賦圖 id 換了名字,原本只看「圖 id 有沒有」所以留著舊名(新名未解析、「乘勝追擊」查成 6229 細劍)→ 名字一律跟 GGPK passiveskills、舊名 superseded(舊名現在屬於別的選項就拿掉),已失效的同名舊圖 id 拿掉;塗油配方取 GGPK `blightcraftingrecipes`(`dump_items.py` `anoints`,與資料既有 856 個逐一相同),有配方的天賦不等交易站列出就補(兩區實測收清單外的選項)。遊戲本身同名的天賦(繁中復仇 ×3、惡化、刺激戰鬥、毀滅、掠奪、暢通無阻、縱火者、戰鬥狂熱;英文 Devastation、Strike True)目前只認成其中一個。

P7 GGPK 還沒有繁中名 → 用英文名。親和詞綴見規則 P19。**規則 P18 `planTwTexts`**(同日,GitHub issue #114):台服交易站同一個 id 的繁中寫法資料沒有 → 補上(GGPK 還沒翻譯的列換成現行寫法,其餘標 superseded;沒有 #、寫死數字、只差「+」、帶 sanctum id 的列不收),「有 #% 機率會使融合技能的投射物數量變為兩倍」等 8 句;#115 是 0.6.4 的舊問題,只補樣本測試。

**1.0.0.3(2026-12-14,GitHub issue #122 #123)**:GGPK build 1.0.0.3.3(版本庫 v6)、重抓交易站 → P4 +25、P7 +26 列、P10 +45。#123:譯文引用不存在的關鍵字時遊戲把標記原樣印出來(「混沌[Resistance|抗性]為0」)→ `Parser.ts` `itemTextToSections` 整份先把 `[關鍵字|顯示文字]` 換成顯示文字(`[關鍵字]` 只留裡面的字),**這類回報不必逐條補 matcher**;#122「照亮範圍增加#%」GGPK 各版都沒有這種寫法,依實機樣本列 `EXTRA_ZH_MATCHERS`。

**規則 P19 `applyAffinities`**:「Grants Lesser / Moderate / Greater X Affinity」每個等階一列選項型(同 `Allocates #`),繁中名稱用台服交易站的字(目前仍是英文「賦予Moderate Flow Affinity」,GGPK `affinities` 表沒有繁中檔);交易站還沒列的選項用 `dump_items.py` `affinities` 補,該等階有選項對不上就不補。

**已知未修**:增加 / 減少同一個 stat 而「減少」落在沒有 id 的列(彈藥技能裝填弩箭、圖騰消耗效能、裝備戒指與項鍊加成、小型天賦效果)→ 認得但不能篩選。

**`promoteTranslated`**:繁中資料暫放的英文句,遊戲有譯文後譯文排第一、英文標 superseded(第一個 matcher = 現行寫法,褻瀆表看它);GGPK 換版後要重產褻瀆表。

**規則 P20 `applyHomonyms`**(同日,重查 issue #120 的同類物品):繁中同名的不同物品(瀆神、元素匯流、絕望、目眩、衰敗、釘身、詛咒之刃、緊繃十字弓共 8 組)原本只認得第一筆、另一件查成別的物品 → 填 `disc`(`sectionText` = 種類 / GGPK 寶石說明;十字弓用 `minStr` / `maxStr` 力量需求),`pickCorrectVariant` 依剪貼簿挑;分不出來的列在摘要。`poe2/test/homonyms.test.ts` 另把兩語全部物品逐一組成剪貼簿文字,要認回自己且組得出查詢。

**「(...)」容錯(issue #124)**:1.0 進階複製也在帶入的名稱後加「(...)」→ `stat-translations.ts` 逐字比不到時去掉再比,先查索引的 `\0` 鍵(`make-index-files.mjs` `stripNameMarkersPoe2`,隨機基石不會落到獨立基石),同 PoE1;**不必逐條補寫法**,全量守門在 `poe2/test/stat-roundtrip.test.ts`。

**2026-12-16 issue #131–#144**:剪貼簿夾零寬空白(#132)→ `itemTextToSections` 整份去掉 U+200B–U+200D / U+FEFF;名牌區名稱後的「‹3.6C›」(#136)去掉;**規則 P21 `applyRandomKeystones`**:隨機基石珠寶 `#(Ancestral Bond-Zealot's Oath)` 的繁中基石名取 GGPK passiveskills(遊戲印「荒野湧浪咒(...)」,#134);`EXTRA_ITEM_ZH` 逐條列 GGPK 還沒譯名、遊戲已印繁中的物品名(囚籠猛獸,#139 #140 #143 #144);P2 補滿溢穿透新寫法(#131 #133 #141)、戰士之血(#138)。

**1.0.0.4(2026-12-16,建置 1.0.0.4.2,版本庫 v7;版面不用改,備份 `ggpk2_zh/backup/pre-1.0.0.4/`)**:Content.ggpk 是**原地更新**(大小、mtime 都沒變,只有 sha256 變)→ 判斷要不要重抽看 `logs/Client.txt` 的 `Web root: …/<建置號>/`,不要看檔案時間;版本標籤照前例只寫到第四段(`--game-version 1.0.0.4`,建置號另存)。

**規則 P22 `applyUniqueStatSkills`**:「全部 X 技能等級」(`explicit.stat_448592698|N`)的選項 = GGPK `skillgemsforuniquestat` 的 Id(1.0.0.3.3 的 244 筆與交易站 1–244 逐一相同;1.0.0.4.2 增為 301 筆),交易站還沒列的兩語補帶 value 的寫法(#135 潛影撤離 = 278;交易站目前查 245 以後都是 0 筆)。GGPK 1.0.0.4.2「Grants Skill: Sigil of Power」繁中是「賦予技能：」(遊戲譯文漏技能名,照收)。

**1.0.0.5(2026-12-17,建置號 1.0.0.5,版本庫 v8;版面不用改,備份 `ggpk2_zh/backup/pre-1.0.0.5/`)**:P6 改名 3(英文 Crimson Leather / Silver / Copper → Sanguar Thread / Oil / Resin,繁中不變,國際服 static 同新名)、P10 +9、P4 補 id 4;**P4 後援**:失效 id 找不到同文新 id 時,收「交易站把 # 寫成數字」的同類型 id(唯一、沒被別列用掉;`explicit.stat_175767143` →「Recover 4 Life for every 0.5 …」`explicit.stat_2262081212`);物品種類 / 浮窗字串第一次跟到 1.0(原本停在 0.5.5e:Shield 拆成 Targe / Tower Shield / Crest Shield、多 Coin),符文塑形配方 29 → 30(傳奇劍)。

正則 PoE2 資料仍沒重產(`gen_regex_data2.py` 在 1.0 碑牌資料停下:no TowerAdd*ToMapsImplicit rows in Domain 34)。Supabase 的 PoE2 版本停在 1.0.0.3.2,`season.mjs --game poe2` 前置檢查不過,照手動流程跑。

**1.0.1.1(2026-12-24,建置號 1.0.1.1.2,本機版本庫 v9、副機正式庫 `poe` 的 `poe2.ggpk_version` id 5)**:重抓交易站(國際服詞綴 +158、物品 +62)→ P7 +61 列、P10 +38、P4 補 id 11、親和 97 個繁中名、兌換代碼 +13。

**規則 P8 改名互換**:圖 id 27417 改叫爆破專家、舊名「普洛斯彼羅的協議」換到 9609 → 舊名原本留在 27417(superseded)而 9609 補不進去,護身符會查成另一個天賦;`planAllocates` 判斷「同一句已被用掉」時不算已改名的舊句,`applyAllocates` 把舊名現在屬於別的圖 id 的舊句拿掉。守門:`trade-text-coverage.test.ts` 多驗選項型 `id|N` 認出的就是 N(遊戲本身兩個選項同字的列在缺口)。

**規則 A `planStatText`(兩代共用)**:英文同句的另一個鍵(技能說明檔)繁中沒改時,舊繁中只要資料裡有、GGPK 新版哪裡都沒有,一樣標 superseded(原本留成兩種寫法並存,正則物品詞綴數值頁會排除)。

**褻瀆階級表 `VALUE_FIXES`**:PoB2 還沒匯出 1.0.1 的數值(法術 / 元素 / 混沌傷害 22 條)→ `build-desecration-tiers.mjs` 逐條改用 GGPK 範圍,PoB2 跟上後會提示可刪(`docs/desecration-tiers.md`)。

**2026-12-24 issue #184–#197**(測試 `poe2/test/issues-1.0.test.ts`、規則 `season-1.0-rules.test.ts`;多數是 1.0.1.1 新句 / 新傳奇,更新資料就認得):**規則 P30 `planRuneOverrides`**:元素轉換符文嵌入後物品印的是 clientstrings2 `ItemDescriptionRuneConvert<元素>EnhancementTextOverride`(「由阿德爾的熱情所鍛造」等 4 句)→ 掛到同一個 rune stat、標 superseded;**規則 P31 `uniqueNamesText`**:交易站要有人掛才列出新傳奇(破門者 GGPK 早就有),在那之前整件「無法解析」→ GGPK `words`(Wordlist = 6)裡物品資料沒有的傳奇名寫成 `data/poe2/unique-names.json`,解析器 `Parser.ts` `unlistedUnique` 配上物品文字的底材就認得(名稱不在表裡、底材不明的照舊 `item.unknown`;交易站收清單外的傳奇名、回 200 / 0 筆,2026-12-24 以 `npm run check -- … --online` 實測);**規則 P37 `applyAugments`**(2026-12-24,取代同日的 P32 / P33):符文 / 靈魂核心 / 魔偶的效果**整張由 GGPK 重建**(兩語;`dump_items.py` `augments` 讀 `soulcorestats` + 詞綴描述,句子與印出來的數值都在那裡換算;沒有 `--from` 就不動)—— ee2-patched 帶來的停在 1.0 以前:效果句、數值(低階沙漠符文放法杖 6% → 12%)、部位、每分鐘 / 每秒單位都有舊的,不只選單顯示錯,**插槽裡的符文也認不出來、空插槽套用符文查成錯的數值**。

存法:`string` = 帶 # 的正向寫法、數值帶正負、同一個部位的效果共用一份 `values`(依效果順序,沒有 # 的句子佔一格,取用一律走 `augment-builder.ts` `augmentEffectValues`);對不到交易站 rune id 的效果不收、列在摘要(目前 5 條);解析器分不出圓盾(Targe)與塔盾 → 「小圓盾或圓盾」的效果只列小圓盾。選單句子用 `augmentText` 照物品上印的寫法(負值 =「減少…」)。插槽辨識 `Parser.ts` `determineAugments`(取代上游的 `modifiedBfs` 逐條湊數):只看該部位的效果,在插槽數以內找「效果加總剛好等於物品上那幾條」的組合(遊戲把每顆符文的同一條效果加總成一行;「附加#至#」連下限 `augmentFrom` 一起對);**物品本來就有符文詞綴時一律不自動套用已儲存的符文**(認不出是哪顆、例如「增加#%鑲嵌的物品效果」放大過,套用會把真正的詞綴換掉)。

全量守門(每顆 × 每個部位 × 兩語,選單句子放回剪貼簿要認回同一顆;任兩顆有共同效果的組合)`poe2/test/augment-effects.test.ts`;**P34 `applyMissingZhStats`**:繁中整列缺的詞綴(「汙染的結果總會是改變」)由英文列 + 交易站 id 補齊(要 GGPK 有逐字相同的句子佐證,只有台服交易站寫的不補)。規則 P12 `planCondForms` 同日起也收只有符文 id 的詞綴(+2)。

**#198(同日):解析由 1.0.1.1 資料更新修好(GGPK 改字「全部技能寶石等級」→「全部技能等級」),另修顯示(兩代)**:條件列**照物品上印的那句**顯示(`translateStatWithRoll`:來源的寫法 → 現行 → `superseded`),懸停浮窗用填得進數值的現行寫法(`display-zh.ts` `candidatesForPair`)。⚠ **`superseded` 有兩種意思**:過時的舊句,以及「別的數值才印的句子」(「…#次」對「…一次」、減少、100% 時的「必定」),不能只靠它挑顯示的字。

**規則 P35 `applyCurrentMarks`**:標記反了的校正 —— 沒標的句子在 GGPK 新版物品描述檔找不到、標了的在且等於交易站同 id 文字 → 對調(繁中 39、英文 1;技能名的佐證另取 activeskills:「賦予技能: 等級 # 法術回音」;「全部法術技能等級#」早就是「#全部法術技能等級」,正則物品詞綴數值頁原本產生的正則對不到遊戲文字);**規則 P36 `applyFixedValues`**:繁中寫死數字的現行句漏標 `value` → 照英文補。同一條詞綴兩個來源、只有一個有數值時 PoE2 會拋錯(`roll!.dp`,`translateStatWithRoll` 與 `calculatedStatToFilter` 兩處),照 PoE1 改 `?.`。全量守門 `poe2/test/stat-display-current.test.ts`(每個寫法 × 兩語 + 全部實機樣本逐行)、`poe1/test/stat-display-printed.test.ts`、`regex/test/item-mods.test.ts`「PoE2 實機寫法」。

**已知傳奇 + 交易站還沒列的底材版本**(符鍛 / 符煉):`findInDatabase` 底材照物品身上的,不沿用第一筆(原本靜默查成普通版價格;同 PoE1 issue #93,交易站實測收這種 type、回 200 / 0 筆);繁中同名的兩件傳奇(死亡之聲)依底材種類挑。⚠ `data/poe2/*/{items,stats}.ndjson` 是 CRLF:規則改寫行時要用檔案自己的行尾(少了 `\r` 下一條規則會把兩筆黏成一筆,有行尾一致的測試)。poe.ninja 聯盟網址 = 小寫去空白、專家模式 `Hardcore X` / `HC X` → `xhc`(#185,2026-12-24 對 index-state 兩代逐一核對)。

**1.0.1.2(2026-12-26,建置號 1.0.1.2.2,版本庫 v10;版面不用改,備份 `ggpk2_zh/backup/pre-1.0.1.2/`)**:詞綴文字與 1.0.1.1 完全相同;重抓交易站 → P7 +2 列、P10 +7。GitHub issue #212–#214:#212 舊版回報只補樣本;#213「召喚物的號令技能增加#%造成的傷害」GGPK 與台服交易站都沒有 → P2;**規則 P38 `planSlotForms`**(#214 元素之章):一條詞綴由好幾個 stat 組成、GGPK 依「哪幾個有數值」印不同句子,交易站只有一個 id → 其餘句子掛到同一列;P12 對這種一律拒收,所以只收 `SLOT_FORM_STATS` 列出、**實測過數值怎麼比**的組。

**三個以上數值的詞綴一律取平均**(`getRollOrMinmaxAvg`,上游三個只取第一個):匿名實測元素之章 min 47 max 48 回的 10 件平均都在區間內、奧爾羅斯決心(50 / 200 / 10)max 60 = 0 筆而 85–88 = 1167 筆。

**2026-12-26 issue #215 #216**:碑牌實機繁中與 GGPK / 台服交易站只差數字旁的空白與「地圖中 / 地圖內」→ 解析器 `stat-translations.ts` `looseChineseForms` 換成另一種再比(其他方法都認不出才用,**這類回報不必再逐條補 matcher**;正則仍要逐字,物品詞綴數值頁有收的那條才加 `printed`)。條件列三個以上數值各 # 顯示自己的數值(`roll.parts`,查詢仍是平均)。碑牌正則頁三句過時 → `regex/src/data.ts` `TABLET_LINES`,守門 `tablet-variants.test.ts` 自動檢查 `poe2/test/docs` 的碑牌樣本。

**2026-12-18 issue #150–#160**(測試 `poe2/test/issues-1.0.test.ts`):技能等級被加過時賦予技能行多印「 (最大等級 N)」(GGPK clientstrings2 `ItemDisplayGrantsSkillModified`)→ `itemTextToSections` 去掉(#150 #152 #160);繁中客戶端未翻譯句的英文「— Unscalable Value」換成客戶端寫法(#156);**啟用中的多 id count 群組(局部 / 全域兩個 id,`# to Armour (Local)` 與 `# to Armour`)併成一組、min = 組數**(`pathofexile-trade.ts` `mergeMultiIdGroups`:**交易站算的是全部啟用中的 count 群組**(空詞綴等也算,not 群組與沒勾的不算),≥ 3 組且有兩組以上多 id 可併才併;匿名查詢實測:多 id 三組 400、兩組 200、兩組多 id + 空詞綴 count 400、兩組多 id + not 200;#153);**規則 P23 `planRadiusForms`**:「範圍內核心 / 小型天賦也會賦予 X」跟著 X 那一列的其他寫法(減少等),同方向已有現行寫法的標 superseded(否則正則物品詞綴數值頁當成多種寫法排除;#154);

1.0.0.5 碑牌三句實機寫法在 GGPK 描述檔都找不到 → `EXTRA_ZH_MATCHERS`(#151 #158);**規則 P27 `applyInverted` / `applySignFixes`(2026-12-20,GitHub issue #171)**:交易站把「減少 / 更少 …」類詞綴存成**正數**,資料要標 `trade.inverted`;P24 補了負號卻沒標 → v0.8.1–v0.8.3 有 22 條(冰緩 / 感電 / 詛咒效果、更少最大生命…)送負數、0 筆。判斷 = 國際服那個 id 的英文句子對到的 matcher 帶 `negate` 就要 `inverted`;負號本身寫錯的(對照 GGPK `stat.handlers` 的 negate)列 `NEGATE_FIXES`、好壞方向寫錯的列 `LOWER_IS_BETTER`。全量守門(交易站**每一句**代入數值 → 解析 → 同一個 id、同正負):`poe2/test/trade-text-coverage.test.ts`(缺口鎖 `docs/trade-text-gaps.json`,只能變少)、`poe1/test/trade-sign.test.ts`。

**規則 P29 `applyMonsterMods`**(2026-12-23,GitHub issue #179 獵首):附魔「When stealing #…」的 # 是怪物詞綴編號,物品上印名稱 → 名稱取 GGPK `indexablemonstermods` → `archnemesismods`,每個名稱一個帶 `value` 的寫法、`better: 0`(送 min = max);同名兩個編號(迷霧之體)只送 id。P2 `EXTRA_ZH_MATCHERS` 可帶 `negate`(#180)。

**規則 P28 `applyPassiveOptions`**(2026-12-21,GitHub issue #172 從無到有):選項名是天賦名的選項型詞綴(「範圍 X 內的天賦可以在沒有連結…」)交易站有、資料沒有的選項 → 英文照交易站原文、繁中依同一列既有句型代入 GGPK passiveskills 譯名(至少兩個既有選項推出同一句型才補;第一次 +6 個基石);同次解析器的「(...)」容錯也認空括號「()」(遊戲在這句印「範圍緊急援助()內」)。

**規則 P24 `applyMissingNegate`**:「減少 / 更少 / reduced / less」寫法有只差「增加 / 更多 / increased / more」的對應句、自己卻沒負號 → 補 negate(EE2 帶來的怪物群大小 / 怪物效用,原本讀成正值);正則物品詞綴數值頁 `templateOf` 改成**有仲裁就以仲裁為準**(不再先取被包含的短寫法,否則整行片段中不了「… in Map」);#155 族裔輔助寶石只是「可直接購買」0 筆(線上 87 筆,同 #120),#159 是交易站 502,#157 已認得。

**2026-12-19 issue #161–#170**:**規則 P25「賦予技能」改認名稱表**——不再靠「每個技能一列」:`grantedSkills` 由 GGPK `activeskills`(`dump_items.py` `activeSkills`)產生 `data/poe2/granted-skills.json`(935 個技能 Id + 中英名),解析器 `stat-translations.ts` `grantedSkillStat` 在逐字比對都不中時依句型「賦予技能: 等級 N X」認,**交易站 id = `skill.<activeskills Id>`**(國際服 220 個對上 219 個;清單外但 GGPK 有的 id 交易站照收、回 0 筆,亂編的 id 回 400);名稱不在表裡照舊未解析,所以新技能只要重跑 `update.mjs --from … --write`、不必補 matcher。

同次修正:Cloak of Darkness(影蔽防護,#161 #163 #164)的「賦予技能」列繁中停在暫放英文(寶石表沒譯名時用英文蓋掉了 activeskills 的譯名),`planGrantedSkillZh` 補既有列、P22 選項有譯名時補上並把英文標 superseded。#162 #165 是舊版回報(目前版本已認得,只補樣本);#166–#169 交易站 502、#170 限流 → 見「查價失敗的外部狀況」。測試 `poe2/test/granted-skills.test.ts`、`issues-1.0.test.ts`。

**規則 P26 `exchangeOnlyItems`**(同日):官方通貨交易所清單(`exchange-ids.json`)有、交易站還沒列的物品也當 P7 候選(賽拉斯之印、奇術熔劑 5–7 級;帶等級的沿用同系列圖示)。

**2026-12-15 換界石與靜默略過的段落**:1.0 換界石屬性段第一行改成「怪物等級: N」,`parseWaystone` 原本只看第一行是不是「可用的復活數」→ 整段沒讀到(階級空白、屬性卡「未找到相關屬性」,沒有任何錯誤)→ 改成整段找;同次查出陷阱沒有符文插槽上限、不算武器(`getMaxSockets` / `isArmourOrWeaponOrCaster` 補 `Trap`)、#129「融合技能有#%機率…」另一種實機寫法(`EXTRA_ZH_MATCHERS`)。`Parser.ts` `unparsedSections` 列出沒被任何解析函式認領的段落,`poe2/test/unparsed-sections.test.ts` 鎖全部實機樣本不能有「名稱: 值」屬性行被略過(**新收的實機樣本放 `poe2/test/docs/` 就自動受檢**)。

**2026-12-14「技能石搜不到」(毒蛇噬咬)**:v0.6.4 以前不認得、v0.6.5 起正常,台服查 0 筆是實測真的沒人掛(只用名稱查也是 0);同類掃描重抓交易站補 5 顆輔助寶石等 7 列,守門「國際服清單每顆技能石都認得」在 `issues-0.5.test.ts`;`planSameHashIds` 另收選項型詞綴的另一種類型 id(破裂的「Legacy of X」)。#120 本身:沃拉娜的圍攻查詢正確,全聯盟只有 3 筆、可直接購買 0 筆(實測;`gem_level: {}` 與 `corrupted` 條件不影響)。
