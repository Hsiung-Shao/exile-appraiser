# ExileAppraiser(流亡鑑價)專案守則

> 2026-09-28 由 `poe-price-zh` 改名:英文 ExileAppraiser、slug `exile-appraiser`、中文顯示名「流亡鑑價」。
> main 啟動時若新 userData 沒有 `config.json` 而舊的 `%APPDATA%\poe-price-zh\config.json` 存在,會複製過來(`migrateLegacyConfig`)。

Path of Exile 查價工具(Electron + TypeScript)。把 `apt-patched`(Awakened PoE Trade 繁中 fork,PoE1)與
`ee2-patched`(Exiled Exchange 2 繁中 fork,PoE2)合併成一支 app;設計參考 poenavi(日文客戶端用的 PoE1/PoE2 一體查價)。
**獨立 git repo**,位於 `D:\codeproject\exile-appraiser\`(2026-10-06 從 Pob2 底下搬出;PobTools 在 `../Pob2`,apt-patched / ee2-patched 在 `../過時專案`),不併進 PobTools。

## 這份檔案怎麼用
- 這裡只放**每次都要知道**的守則與索引;細節、裁定經過、測試清單在 `docs/dev/*.md`(2026-12-26 原文搬出)。
- **動到某一塊之前,先讀下表對應的文件**(可用 Grep 找檔名 / 函式名的小節)。那裡寫了使用者裁定與踩過的坑,跟這裡一樣必須遵守。
- **維護**:新的規則細節、修正紀錄、待確認事項寫進對應的 `docs/dev/*.md` 或 `docs/*.md`,不要加回這裡;只有「每次工作都適用」的新守則才寫在這裡,一兩句為限。本檔維持在 15,000 字元以內。規則編號不可改(程式註解與文件有引用)。

## 文件索引
| 要動的東西 | 先讀 |
|---|---|
| 不確定檔案在哪、目錄規則、`@/…` 別名、PoE1 / PoE2 切換、`scripts/`、`docs/` 清單 | `docs/dev/architecture.md` |
| PoE1 詞綴 / 物品資料、`data/poe1`、`scripts/poe1-season`、開季、類型掃描 | `docs/dev/season-poe1.md` + skill `issue-fix-round` |
| PoE2 詞綴 / 物品資料、`data/poe2`、`scripts/poe2-season` | `docs/dev/season-poe2.md` + skill `issue-fix-round` |
| 查價面板、掛單卡、通貨市價、詞綴列、相關物品、懸停浮窗、一鍵回報、開交易站 | `docs/dev/price-panel.md`、`docs/poe2-port-notes.md` |
| 移植檔(`poe1/`、`poe2/` 的 parser / trade / filters)、realm、聯盟、語言、poe.ninja、拆粉 | `docs/dev/port-realm-language.md`、`docs/poe2-port-notes.md`、`docs/item-language.md`、`docs/dust-tool.md` |
| 設定視窗、主題 / Tailwind、背景圖 | `docs/dev/settings-theme.md` |
| 懸浮選單、計時器、章節助手 / 地圖、地圖詞綴檢查、手把、聊天指令、過濾器同步、poedb | `docs/dev/overlay-tools.md` |
| 揭露面板 / 符文塑形 / 倉庫價格 OCR、徽章、褻瀆 Tier | `docs/dev/ocr.md`、`docs/reveal-ocr.md`、`docs/runeshape.md`、`docs/stash-prices.md`、`docs/desecration-tiers.md` |
| 正則 | `docs/dev/regex.md`、`docs/regex-port.md` |
| `main/`:熱鍵、視窗、剪貼簿、更新器、提示視窗、預覽伺服器、記錄、效能 | `docs/dev/main-process.md`、`docs/release-flow.md`、`docs/browser-preview.md`、`docs/perf/README.md` |
| 少用指令(OCR fixture、自測、量測、資料同步) | `docs/dev/commands.md` |
| 寫 / 改測試、鎖定數字、快照 | `docs/dev/testing.md` |
| 還沒做、待使用者實機確認 | `docs/dev/pending.md` |

## 佈局(npm workspaces)
| 目錄 | 內容 |
|---|---|
| `core/` | 純 TS 共用層(http、realm、ninja、交易所、拆粉、倉庫、章節、計時器)。**不得 import Vue / Electron / DOM API** |
| `poe1/`、`poe2/` | 遊戲 adapter:parser、資料、查詢組法、查價元件;與上游(apt-patched / ee2-patched)同路徑、同 `@/…` 匯入。`src/index.ts` 是對外入口 |
| `renderer/` | Vite + Vue 3 殼:設定、overlay、正則、主題。引用遊戲元件用 `@poe1/…`、`@poe2/…`、`@poe2-entry` |
| `regex/` | 正則產生器(純 TS);renderer 不得 import `@exile-appraiser/regex/node` |
| `main/` | Electron main + preload:熱鍵、視窗、OCR、更新器、預覽伺服器 |
| `data/` | 資料檔,全部由腳本產生,`data/MANIFEST.json` 綁 sha256,**不手改** |
| `scripts/` | 開季、資料同步、發版、量測腳本 |

PoE1 / PoE2 切換 = 寫 config.json 的 `game` + 自我重新啟動,不是換綁(`docs/game-auto-switch.md`)。

## 必守規則
1. **資料由本專案的腳本產生,不手改 ndjson**,也不從上游同步(**不要 `sync-data --game poe2`**)。開季 / 小改版:`node scripts/season.mjs --game poe1|poe2 --from <pob-zh-engine 絕對路徑> [--write]`;單獨更新用 `scripts/poe{1,2}-season/update.mjs`,跑到摘要全 0。
   - 修詞綴回報:改產生器規則(`scripts/poe{1,2}-season/lib.mjs`)→ 中英都要解析得到 → 跑類型掃描看同類物品。實機樣本存 `poe{1,2}/test/docs/issue-<號>.cmn-Hant.txt`(CRLF)。
   - 缺口清單(`*-gaps.json`)**只能變少**。改行尾 / 改 ndjson 必重跑 `make-index-files`;**不可用 Git Bash `sed -i` 改 `data/**`**(CRLF 被吃掉、索引位置全錯)。
   - `superseded` 的 matcher 仍可解析;它有兩種意思(過時舊句 / 別的數值才印的句子),不能只靠它挑顯示的字。
   - 交易站有 IP 限流,**不要大量抓掛單**。GGPK 抽取與匯入 Supabase 是 PobTools 的事,本專案只讀。
2. **語言無關鍵對接**:詞綴送 trade stat id、物品名送 `refName`(intl)或 `name`(tw)。`items` 端點沒有 id,**禁止位置對位**。
3. **realm 模型**:`intl` = `www.pathofexile.com` + 英文名;`tw` = `pathofexile.tw`(裸 host)+ 繁中名。`TradeClient` 狀態每個 realm 各一套。網頁網址一律走 core `tradeWebUrl`,元件不要自己拼。聯盟載入走 `pickLeagueOnLoad`。
4. **版號** `0.x.y`,root 與各 workspace 一致(用 `bump-version.mjs`);版號會進 User-Agent,發版前跑 `npm run check-user-agent`。
5. **匿名查詢**:沒有 POESESSID、沒有登入。給使用者看的交易站網頁一律開系統瀏覽器(`openTradeSite`);`openCaptcha` 只給「開啟驗證視窗」。**任何查價都不查以物易物(`/exchange`)**。
6. **移植檔只切耦合點**,每處加 `// exile-appraiser:` 註解。例外:查價面板**呈現層**可直接改寫、Tailwind 4 的 class 改名;資料 / 查詢邏輯仍只切耦合點。
7. **未解析詞綴不丟棄**:`unknownModifiers` 一律顯示。
8. **Windows 環境**:寫含中文的檔案用 Write/Edit,不用 PowerShell 讀改寫;spawn Electron 前移除 `ELECTRON_RUN_AS_NODE`。
9. **介面語言 `uiLanguage` ≠ 客戶端語言 `language` ≠ 辨識語言 `ocrLang`**。新增 UI 字串 `cmn-Hant` 與 `en` 都要補(`ppz.*`),簡中手動維護(只是介面語言,查價不支援)。查價會依物品文字自動判斷語言;背景功能的「客戶端語言」一律取 primary,**不得改回讀 `LOADED_DATA`**。
10. **主題 token** 在 `renderer/src/theme/pobtools.css`;要改色改 token,移植的 `.vue` 不改 class。設定視窗內的尺寸用 `--fs-*` / em,不用 rem。
11. **Regex 資料由 `scripts/gen-regex-data.mjs` 產生,不手改**;要改就改 `regex/gen/` 產生器(CRLF)再重產。
12. **更新器**:背景下載、**下次開啟程式時**提示後套用,**不可改回結束時安裝**。main 上新增同步重工作(> 10 ms)一律先看 `hotkeyHold`。查價沒讀到物品時**不可改送 Esc**。改安裝程式後跑 `installer-guard-test.mjs`(使用者在玩遊戲時不要跑)。
13. **一鍵回報不含 accountName**,只開預填網址,不自動上傳。
14. **派工 / 驗證禁止合成鍵盤 / 滑鼠輸入**(SendInput、uiohook 模擬、SendKeys 等)。會對遊戲送鍵的功能只准用假 keyTap / 假剪貼簿的單元測試驗。
15. **poe.ninja 只有國際服**:只在 `realm === 'intl'` 抓,「有人在查價」的入口一律呼叫 `queuePricesFetch`。自動測試只用錄製檔、不連網。
16. **Regex 資料 schema 2**:`labels` 以資料檔為準;演算法頁 / 合併 / 分享碼自寫,**不參考 poe.re 原始碼**(無 LICENSE)。
17. **拆粉基數以 APT `unique.disenchantValue` 為主**;poe-dust 只補 `goldCost` / `slots` 與固有勢力。
18. **瀏覽器預覽**只綁 `127.0.0.1` + 隨機 token + 驗 `Host`;權限不得多於 Electron renderer。新增 IPC 一律加在 `host-handlers.ts` 登錄表,並決定 `preview` 能不能用。
19. **褻瀆 Tier**:進階複製以遊戲給的為準;一般複製是推定,UI 一律標「推定」。**複製鍵兩個遊戲都只送 `Ctrl + C`,不要再加 Alt**。
20. **PoB2 資料版本鎖** = `--git` 的 commit 或 portable manifest 的 sha1。
21. **OCR 不送任何輸入、不上傳**。框了區域就只看區域,不退回整個畫面。英文比對另走一條路,**不得改動繁中路徑**;測試要連「先繁中、再切成英文」一起測。放寬面板判定前先跑負樣本。
22. **renderer 錯誤一律進 main log**;查價面板空白先搜 log 的 `[renderer-error]`。
23. **記錄**:`captureConsole` 只攔一次,不要另外攔 console;不自動上傳。新增 log tag 要同步 `log-view.ts` 的篩選清單。
24. **效能量測關著必須零成本**。新增會改變 `scanBlock` 的狀態要 `poke()`;新增畫在 overlay 上的東西要接進 `overlayLayers`;新增會藏起 `.bg-host` 的狀態要傳給 `<bg-layer :shown>`。

**使用者對查價面板的裁定**(改之前先看 `docs/dev/price-panel.md`):poe.ninja 與通貨交易所並排、份量完全相同;交易所均價一定標「非即時價格」與時段;外部狀況(限流、Cloudflare、5xx、斷線)不畫「回報問題」。

## 指令
```bash
npm install                      # 一次裝完所有 workspace(含 Electron)
npm test                         # verify-data + 各 workspace vitest
npm run typecheck                # core / poe1 / poe2 / renderer / main
npm run check -- <物品.txt> [--game poe2] --realm both [--online]   # 無頭驗證:兩區 payload / 端點 / 網頁網址
npm run dev:renderer             # Vite 5173(純瀏覽器只能看 UI)
npm run dev:main -- --window --preview --no-updates --user-data-dir=<暫存目錄>   # 驗證時務必帶 --user-data-dir,隔離真實設定
npm run package                  # build + electron-builder(-p never)
UPDATE_FIXTURES=1 npm test       # 改寫快照;產出必人工 review
```
其餘見 `docs/dev/commands.md`。worktree 裡 `--from` 要給絕對路徑。

## 發版 checklist
1. `node scripts/bump-version.mjs <0.x.y>`(root、main 與各 workspace 的 `version` + package-lock 一次改齊)→ `npm run check-user-agent`;更新說明寫在 `docs/release-notes/v<version>.md`。
   確認關於頁「支援遊戲版本」(`renderer/src/web/settings/game-versions.ts`)仍是兩代的最新版本,不是就更新。
2. 遊戲改版後先跑 `node scripts/poe1-season/update.mjs`(規則 1)→ `npm test` 全綠(快照差異逐筆 review)。
3. `npm run typecheck` → `npm run package` → 乾淨機器裝一次:熱鍵 → 列表;intl / tw 各查一件真實物品。
4. 產物內含 `LICENSE.txt`、`NOTICE.md`、`LICENSES/`;`latest.yml` 的 `path` = `ExileAppraiser-Setup-<version>.exe`。GitHub Release 由 `gh release create` 手動建(electron-builder 永遠 `-p never`),四個檔與步驟見 `docs/release-flow.md`。
5. 發版前必先讓使用者確認;`git push` 也算對外動作。

## 測試守則
- 查詢組法的改動看 `golden-query` 快照;stat id 集合兩區相同、intl 名稱全 ASCII。資料同步後鎖定的數字變了,**看過再改**。
- 測試不連網、不送輸入;各測試檔的用途見 `docs/dev/testing.md`。
- 改了 renderer 畫面,宣稱「能用」前用 skill `verify` 實跑。GUI(熱鍵、Cloudflare、真實掛單)由使用者實測;不得宣稱已驗。

commit / push / 發版逐項等使用者指示。待辦與待實機確認見 `docs/dev/pending.md`。
