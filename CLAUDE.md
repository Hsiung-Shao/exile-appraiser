# ExileAppraiser(流亡鑑價)專案守則

PoE1 / PoE2 查價工具(Electron + Vue 3 + TypeScript,npm workspaces)。公開 repo。

**本檔上限 12 KB,只放「不看會做錯」的規則。** 功能說明、修改經過、issue 紀錄、量測數字一律不寫進來:
「為什麼」寫 Obsidian 決策紀錄,實作細節寫在程式註解與測試。要加一條就先刪或合併一條。
2026-12-31 瘦身前的全文:`D:\codeproject\exile-appraiser\tools-local\CLAUDE-full-2026-12-31.md`(不進版控;要查舊細節用 grep,不要整份讀)。

## 佈局
| 目錄 | 內容 |
|---|---|
| `core/` | 純 TS 共用層,不得 import Vue / Electron / DOM |
| `poe1/`、`poe2/` | 兩代 parser、查詢組法、查價元件(移植自 APT / EE2)、`src/cli.ts` 無頭驗證 |
| `renderer/` | Vue 殼、設定視窗、overlay;`@/…` 由 `vite.config.mts` 的 `gameAwareAtAlias()` 依呼叫者解析 |
| `main/` | Electron main:熱鍵、剪貼簿、overlay、OCR、更新、預覽伺服器 |
| `regex/` | 正則產生器(`gen/` 是 Python 資料產生器) |
| `ipc/`、`native/ocr/` | 共用型別;內建 OCR 模組(Rust) |
| `data/` | 出貨資料,全部由腳本產生 |
| `scripts/` | 開季、同步、檢查、發版 |
| `tools-local/` | 只在主資料夾、不進版控:GGPK 抽取工具 |

改某個功能前先讀 `docs/` 裡對應那篇(`poe2-port-notes`、`reveal-ocr`、`runeshape`、`stash-prices`、`ritual-prices`、`regex-port`、`linux`、`release-flow`…)。

## 必守規則
編號被程式註解引用,**不可重新編號**。

1. **資料由本專案維護,不手改 `data/`**,也不從 apt-patched / ee2-patched 同步(不要跑 `sync-data`)。改產生器規則(`scripts/poe{1,2}-season/lib.mjs`)再重產,跑到摘要全 0。開季與修 issue 照 skill `issue-fix-round`;PoE1 / PoE2 同一套流程。缺口清單(`*-gaps.json`)只能變少。ndjson 是 CRLF 加 byte offset 索引,行尾改了索引就壞。
2. **用語言無關的鍵對接**:詞綴送 trade stat id,物品名送 `refName`(intl)或 `name`(tw)。禁止位置對位。
3. **區服**:`intl` = www.pathofexile.com + 英文名;`tw` = pathofexile.tw + 繁中名。限流與快取每區各一套。給人看的交易站網址一律走 core `tradeWebUrl`。
4. 版號 `0.x.y`,所有 workspace 一致(`scripts/bump-version.mjs`)。發版前跑 `npm run check-user-agent`。
5. **匿名查詢**,不碰 POESESSID。給使用者看的交易站網頁開系統瀏覽器(`openTradeSite`);內建視窗只用於 Cloudflare 驗證與登入(`openTradeCheck`)。不要大量抓掛單,會連使用者的 IP 一起被限流。
6. **移植檔**的資料 / 查詢邏輯只切耦合點,加 `// exile-appraiser:` 註解;查價面板呈現層可直接改寫。
7. 未解析的詞綴一律顯示,不丟棄。
8. 含中文的檔案用 Write / Edit 改,不用 PowerShell 或 `sed -i`。啟動 Electron 前移除 `ELECTRON_RUN_AS_NODE`。
9. **三種語言各自獨立**:客戶端 `language`(只有 `cmn-Hant` / `en`)、介面 `uiLanguage`(另有 `cmn-Hans`,查價不支援簡中)、辨識 `ocrLang`。新 UI 字串繁中與英文都要補。背景辨識讀客戶端語言的資料,不讀「目前載入的」那套。
10. 改色改 `renderer/src/theme/pobtools.css` 的 token,不改移植元件的 class。
11. 正則資料用 `scripts/gen-regex-data.mjs` 產生。
12. **更新在下次開啟時安裝,不可改回結束時安裝。** `electron-builder` 永遠 `-p never`。遊戲開著時不跳更新視窗或提醒。改了安裝程式要跑 `scripts/installer-guard-test.mjs`(會跳視窗,先確認沒開遊戲)。
13. 一鍵回報不含帳號,只開預填網址,不自動上傳。入口一律用 `reportIssue` / `copyIssueReport`。
14. **驗證禁止合成鍵盤 / 滑鼠輸入。** 送鍵功能只用假 keyTap / 假剪貼簿測;真實遊戲行為由使用者實測,沒測過不得說已驗證。
15. poe.ninja 只有國際服。測試只用錄製檔,不連網。
16. 正則不參考 poe.re 原始碼(沒有授權)。
17. 拆粉基數以 APT `disenchantValue` 為主,poe-dust 只補金幣、格數、固有勢力。
18. **預覽伺服器**只綁 127.0.0.1,驗 token 與 Host,權限不得多於 renderer。新 IPC 加在登錄表並決定 `preview` 能不能用。
19. 一般複製的褻瀆 Tier 是推定,畫面要標「推定」。**複製鍵只送 `Ctrl + C`,不加 Alt。**
20. 褻瀆資料鎖定 PoB2 commit;profile id 會變,不得存到別處。
21. **不准啟動 PowerShell、不准用 Windows OCR,當退路也不行。** OCR 走 `createOcr()`,問 Windows 走 koffi(`win-native.ts`)。更新器的簽章驗證替身一律拒絕,不可改成放行。辨識不送輸入、不上傳;框了區域就只看區域;沒有面板證據就不顯示。
22. renderer 錯誤一律進記錄。查價面板空白先搜 `[renderer-error]`。
23. console 只由 `app-log.ts` 攔一次,不要另外攔。記錄只存本機,不得寫出剪貼簿內容。
24. **效能**:量測關著時零成本。改變掃描條件的事件要 `poke()`;overlay 新圖層要接進 `overlayLayers`,掃描徽章用 `useScanLayer`;main 的同步重工作先看 `hotkeyHold`;「有人在查價」一律呼叫 `queuePricesFetch`。

## 使用者已裁定,不要改回
- 查價不查以物易物(`/exchange`),預設即刻購買。
- 通貨價格:poe.ninja 與通貨交易所並排、份量相同;交易所均價要標明時段與「非即時」。
- 武器 / 防具 / 飾品預設查物品類型,基底是並排的另一個選項;物品等級條件用物品自己的等級,不封頂。
- 多個 trade id 對到同一條詞綴時全部送出。
- 查詢上限(Query is too complex)用「登入交易站」解決,不精簡條件、不顯示回報按鈕。限流、Cloudflare、交易站故障也不是程式問題。
- 祭祀價格與物價追蹤預設關。物品上不放價格標籤,只放旁邊的清單。
- 章節助手自動打勾為主、手動為輔,每個角色各一份。
- 計時器斷點 = 擊殺王的當下。
- 設定視窗內的尺寸用 `--fs-*` / em,不用 rem。
- 切換 PoE1 / PoE2 = 寫設定後重新啟動(overlay 每個行程只能綁一次視窗)。

## 指令
```bash
npm test                         # verify-data + 全部 workspace
npm run typecheck
npm run check -- <物品.txt> [--game poe2] --realm both    # 無頭查價;--online 才真的連線
npm run dev:renderer             # 只看介面(5173)
npm run dev:main -- --window --preview --no-updates --user-data-dir=<暫存目錄>   # 務必隔離設定
node scripts/season.mjs --game poe1|poe2 --from <tools-local/ggpk-engine 絕對路徑> [--write]
npm run build-ocr                # 內建 OCR(Rust 1.95)
npm run package
```
- `UPDATE_FIXTURES=1` 重寫快照後,差異要逐筆看過。
- 改 renderer 畫面後照 skill `verify` 實跑;改 OCR 要連「先繁中、再切英文」一起測。

## 工作方式
- 新功能:獨立分支 + 測試版給使用者驗,同意才合併。
- 修 issue:先修回報那條 → 中英都解析得到 → 掃同類物品。
- 發版照 `docs/release-flow.md`;push、tag、發版先問使用者。
