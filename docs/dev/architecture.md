# 架構與佈局

> 專案各目錄的內容與規則、PoE1 / PoE2 切換、資料目錄、腳本與文件索引。
> 2026-12-26 自 CLAUDE.md 原文搬出;精簡版守則與索引在 [../../CLAUDE.md](../../CLAUDE.md)。

> 2026-09-28 由 `poe-price-zh` 改名:英文 ExileAppraiser、slug `exile-appraiser`、中文顯示名「流亡鑑價」。
> main 啟動時若新 userData 沒有 `config.json` 而舊的 `%APPDATA%\poe-price-zh\config.json` 存在,會複製過來(`migrateLegacyConfig`)。

## `core/`

純 TS 共用層:`http/`(HttpFetch 介面、RateLimiter 去 Vue 版、Cache、429 Retry-After)、`realm/`(intl/tw 模型、聯盟純函式)、`realm/config.ts` 的 `TRADE_PATHS` / `tradeApiBase(realm, game)`(PoE1 `/api/trade`、PoE2 `/api/trade2`)、`games/adapter.ts`(GameAdapter 介面) | 不得 import Vue / Electron / DOM API

## `core/src/ninja/`

poe.ninja 價格源(WP-A):`client.ts`(item overview + exchange 端點、300ms 間隔、AbortController)、`keys.ts`(`unique|name|baseType[|6L]`、`currency|name`…)、`cache.ts`(快照 schema、15 分鐘 TTL、30 天清除)、`lookup.ts` | 只 intl;renderer 殼 `web/background/Prices.ts` 呼叫(WP-R2 起 PoE2 也抓,`priceOf(refName, level?)` 給符文塑形自動查價;快照 schema 2 多存 `exaltedRate`,格式見 `docs/ninja-poe2.md`);第 24 步起快照 schema 3 多存走勢 / 每小時成交量(chaos)/ 成交量最大通貨(2026-11-18 起 schema 4:PoE1 多抓 `Thread` 綢帶),查價面板「通貨價格區」兩代都用;PoE2 查價元件的 `poe2/src/web/background/Prices.ts` 是轉接殼,由 renderer `poe2-price-source.ts` 注入(`docs/poe2-port-notes.md`「通貨價格區」);單位規則在 `units.ts`

## `core/src/dust/`

拆粉純函式(WP-A/B):`formula.ts`(`dustAt` = APT `calcDisenchantDust` 逐字)、`data.ts`(poe-dust / items.ndjson 解析、`inherentInfluencesFromPoeDust`)、`crosscheck.ts`、`rank.ts`(`rankUniques` 四種效率、催化劑、固有勢力)、`trade.ts`、`ui-state.ts` | 對接一律英文 `name + baseType`;說明見 `docs/dust-tool.md`

## `poe1/`

PoE1 adapter。`src/{parser,assets/data,web/price-check/{filters,trade}}` **與 apt-patched `renderer/src` 同路徑、同 `@/…` 匯入**;`src/index.ts` 是對外入口;`src/cli.ts` 無頭驗證;`test/` 回歸網 | 移植檔逐字不改,只切耦合點(見下)

## `poe2/`

PoE2 adapter。`src/{parser,assets,web/price-check/{filters,trade,item-editor},web/{background,ui}}` 與 ee2-patched `renderer/src` 同路徑、同 `@/…` 匯入(含 .vue);`src/index.ts` 對外入口、`src/renderer-entry.ts` 給 renderer(`@poe2-entry`)、`src/cli.ts`;`test/` = E 的 `renderer/specs` + golden-query / trade-client / src-coupling | 同 poe1;耦合點清單在 `docs/poe2-port-notes.md`。型別檢查兩段:`tsconfig.json`(.ts)+ `tsconfig.vue.json`(.vue,`@/*` → poe2/src 再退回 renderer/src)

## `renderer/`

Vite + Vue 3 殼:`App.vue`、`settings/`、`web/{Config,i18n}.ts`、`web/background/{IPC,Leagues,Prices}.ts`(取代上游同名模組)、`web/ui/*.vue` | `@/…` 由 `vite.config.mts` 的 `gameAwareAtAlias()` 依 importer 解析:poe2/src 的檔先找 poe2/src 再退回本目錄;其餘把 `@/parser*`、`@/assets/data*`、`@/web/price-check/*` 指到 poe1、其餘 `@/web/*` 指本目錄。renderer 引用遊戲元件用 `@poe1/…`、`@poe2/…`、`@poe2-entry`(tsconfig 不讀 poe2 原始碼,只認 `src/web/games/poe2-entry.d.ts`)。

設定 `game` 切換 → main.ts 重載資料與 app_i18n、`web/games/active.ts` 的 `loadedGame` 決定 parser 與元件

## `main/src/host-handlers.ts`

IPC handler 登錄表(`kind: invoke|send|sync`、`preview: false` 不開放給預覽);`registerIpc(table)` 給 ipcMain、`previewHandlers(table)` 給預覽伺服器;事件走 `Broadcaster.broadcast` | 新增 IPC 一律加在登錄表,並決定預覽能不能用

## `data/poe2/item-classes/`

`item-classes.json`:PoE2 物品種類 Id / 英文 / 繁中(GGPK `itemclasses`,93 筆)+ 2026-10-30 起 `strings` 浮窗屬性名(GGPK `clientstrings` 白名單 + `alternatequalitytypes` 品質類型,已剝顯示標記,31 筆);查價浮窗類別行與預設分支屬性名用(`display-zh.ts`;類別 Id / 英文名 / 英文複數去 s 對接,屬性名英文全字比對;不唯一保留英文,`docs/poe2-port-notes.md`「物品浮窗繁中」) | 不手改;`node scripts/sync-poe2-item-classes.mjs --from ../Pob2/pob-zh-engine`,MANIFEST 記 fetchedAt + 三張來源表 sha256

## `renderer/public/brand/{icon,tray}.svg`

app 圖示來源 → `npm run build-icons`(sharp,冪等)產生 `renderer/public/icon.{png,ico}`、`tray-*.png`;`electron-builder.yml` `win.icon` 指向 `icon.ico` | 改圖只改 SVG 再重跑,不手改 png/ico

## `data/dust/`

`poe-dust.json`(poe-disenchant-tool `data/dust/poe-dust.js` 逐筆轉 JSON,`scripts/sync-dust-data.mjs`) | 不手改;goldCost / slots / 固有勢力只從這裡取

## `data/poe1/`、`data/poe2/`

資料檔。**`data/poe1` 2026-11-14 起由本專案維護**(底 = apt-patched 384d1c5,之後以 `scripts/poe1-season/update.mjs` 更新,見規則 1;3.30 的變更清單在 `docs/poe1-season/3.30-report.md`);**`data/poe2` 2026-11-18 起也由本專案維護**(底 = ee2-patched fc7de73,之後以 `scripts/poe2-season/update.mjs` 更新,見規則 1;poe2 的 `*.index.bin` 由 `make-index-files --game poe2` 產生);`data/poe2/trade/` 是 GGG `/api/trade2/data/{stats,items}` 兩區快照(parser 後援用 intl);`data/MANIFEST.json` 每個前綴一個來源(commit 或 fetchedAt)+ sha256 | 不在這裡改資料

## `scripts/`

`poe1-season/{update.mjs,lib.mjs,dump_ggpk.py}`(PoE1 賽季資料更新,規則 1;測試 `poe1/test/season-update.test.ts`、`season-data.test.ts`,交易站 stats 快照 `poe1/test/docs/trade-stats.json`(stat id 由它推出:`poe1/test/trade-snapshot.ts`))、`sync-data-from-apt.mjs`(只剩 `--game poe2`)、`gen-regex-data.mjs`(跑 `regex/gen/` 產生器 → `data/regex/regex_poe*.json` + MANIFEST)、`sync-runeshape-data.mjs`、`sync-poe2-item-classes.mjs`(PoE2 物品種類 + 浮窗屬性名英繁 ← pob-zh-engine GGPK `itemclasses` / `clientstrings` / `alternatequalitytypes` 抽取表,給查價浮窗類別行與屬性名)、`fetch-poe2-currency-icons.mjs`(PoE2 通貨圖示 → `renderer/public/images/poe2/` + SOURCE.json)、`sync-dust-data.mjs`、`sync-stash-layouts.mjs`(PoE1 倉庫版面 ← Exile-UI,`data/poe1/stash/` 不手改)、`fetch-poe1-trade-data.mjs`(PoE1 台服交易站詞綴快照 → `data/poe1/trade/tw/`)、`sync-poe1-item-classes.mjs`(PoE1 GGPK 物品種類 + 浮窗字串 → `data/poe1/item-classes/`)、`record-poe1-fetch.mjs`(一次性錄製 PoE1 fetch 回應 → `poe1/test/docs/fetchResponses.json`)、`dust-crosscheck.mjs`(→ `docs/dust-crosscheck.md`)、`fetch-poe2-trade-data.mjs`、`check.mjs`(CLI 依 `--game` 轉 workspace)、`verify-data-manifest.mjs`、`make-index-files.mjs`、`verify-datasets.mjs`、`check-user-agent.mjs`、`build-icons.mjs`、`make-fake-update-feed.mjs`(更新器離線驗證)、`make-local-update-test.mjs`(兩個真安裝檔 + 本機 feed 的端到端更新實測,產物在 gitignored `.local-update-test/`) |

## `docs/`

`poe2-port-notes.md`(PoE2 移植紀錄)、`game-auto-switch.md`(PoE1/PoE2 自動切換)、`regex-port.md`(Poe Regex 移植、資料同步、WP-C 演算法頁/合併/分享碼/範本)、`dust-tool.md`(拆粉公式/資料/排行)、`dust-crosscheck.md`(產生的交叉比對報告,勿手改)、`release-flow.md`(發版 + 自動更新)、`browser-preview.md`(瀏覽器預覽:用法、同步、安全模型、協定)、`desecration-tiers.md`(褻瀆 Tier 資料表與推定、PoE2 複製鍵)、`reveal-ocr.md`(靈魂之井揭露面板 OCR;2026-10-01 起自動持續辨識)、`chat-commands.md`(聊天指令與倉庫搜尋熱鍵:按鍵序列、保留鍵、註冊條件;倉庫頁籤捲動 Ctrl + 滾輪與 uiohook 掛鉤折衷)、`ninja-poe2.md`(poe.ninja PoE2 exchange 回應格式、exalted 匯率、快照 schema 2)、`runeshape.md`(符文塑形面板:列格式、名稱比對、價格對應、手動 / 自動定位與快取、耗時)、`item-language.md`(第 27 步查價依物品文字自動判斷語言:判斷規則、每語系一套資料繫結與快取、連帶流程)、`phase5-summary.md`、`phase2-summary.md`、`phase3-summary.md`、`phase4-summary.md`(各工作包摘要與已知限制) |

---

**PoE1 / PoE2 切換 = 寫 config.json 的 `game` + 自我重新啟動,不是換綁**:`electron-overlay-window` 原生碼 `windows.c:176`
用 `strcmp` 精確比對單一視窗標題,`attachByTitle` 每行程只能呼叫一次。`GameDetector` 每 2 秒看視窗清單,
目前遊戲不在、另一款在連續 2 次才切(「只是最小化」的否決 10 秒內一律沿用、之後清單不變沿用到 60 秒,遊戲 detach 立即作廢);overlay 模式下手動切 game / 改該遊戲標題 / 改 overlayMode 也立即重新啟動。詳見 `docs/game-auto-switch.md`。
