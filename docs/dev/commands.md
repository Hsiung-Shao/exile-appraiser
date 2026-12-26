# 指令(完整)

> 含量測、OCR、資料同步等少用指令。
> 2026-12-26 自 CLAUDE.md 原文搬出;精簡版守則與索引在 [../../CLAUDE.md](../../CLAUDE.md)。

```bash
npm install                      # 一次裝完四個 workspace(含 Electron)
npm test                         # verify-data + poe1 vitest + poe2 vitest(parser 回歸網 + realm golden query + 離線交易層)
npm run typecheck                # core / poe1 / poe2(tsc + vue-tsc)/ renderer(vue-tsc)/ main
npm run check -- <物品.txt> [--game poe2] --realm both [--online]   # 無頭驗證:兩區 payload / 端點 / 網頁網址;--online 真的打(可能被 CF 擋)
npm run cli --workspace regex -- --game poe1 --page map_mods --lang zh --mode any --random 7,5   # Regex 無頭產生 + Verify(--list 列頁面)
node scripts/gen-regex-data.mjs --from ../Pob2/pob-zh-engine   # Regex 資料產生(regex/gen/*.py 讀 pob-zh-engine/tools 的本機 GGPK 抽取)→ data/regex/regex_poe{1,2}.json + MANIFEST;在 worktree 裡 --from 要給絕對路徑
node scripts/sync-runeshape-data.mjs --from ../Pob2/pob-zh-engine   # 符文塑形配方結果 → data/poe2/runeshape/recipes.json + MANIFEST(來源 tools/ggpk2_zh/out/poe2/tables/expedition2recipes.json;新賽季重抽 GGPK 後重跑)
node regex/scripts/gen-labels.mjs --from ../Pob2/pob-zh-engine  # Regex 暫代標籤 data/regex/labels.poe*.json(clientstrings,以鍵取值)
node scripts/sync-dust-data.mjs --from <poe-disenchant-tool clone>   # 拆粉資料 data/dust/poe-dust.json + LICENSE + MANIFEST
node scripts/dust-crosscheck.mjs                            # APT vs poe-dust 交叉比對 → docs/dust-crosscheck.md
npm run build-icons              # brand/*.svg → icon.png/ico、tray-*.png(冪等,重跑 hash 不變)
npm run dev:renderer             # Vite 5173(純瀏覽器只能看 UI)
npm run dev:main                 # esbuild watch + 啟動 Electron(需先起 dev:renderer)
npm run dev:main -- --window --preview --no-updates --user-data-dir=<暫存目錄>   # 另開瀏覽器預覽,log 印 `[preview] --preview:<網址>`(預覽供應已 build 的 renderer/dist)。⚠ 驗證時務必帶 `--user-data-dir`(隔離真實設定),並先看 log 的 `[main] 視窗模式 window(--window)` 與 config 路徑再開網址;2026-10-24 前根目錄 `dev:main` 結尾沒有 `--`,npm 11 會把 `--window` 等參數當自己的旗標吞掉,實際以 overlay 模式、真實 `%APPDATA%\exile-appraiser` 啟動
node scripts/build-desecration-tiers.mjs --git <PoB2 commit 或 dev>   # (或 --from <portable>/Data) 褻瀆 Tier 資料表 → data/poe2/desecration + MANIFEST
node scripts/ocr-fixture.mjs     # WP-S:fixtures/ocr/*.{webp,png} → *.ocr.json 快照(需 Windows + zh-Hant-TW OCR 語言包;第 22 步 `--lang en-US`,省略 = 依檔名 `-en-` → en-US)
node scripts/ocr-fixture.mjs --set runeshape   # WP-R2:poe2/test/runeshape/fixtures/ocr(整張 ×3 + 定位段 ×1 + 定位框 ×3);--set all 兩組都跑
npx electron main/dist/main.js --runeshape-selftest <png>   # WP-R2:自動定位 + 手動區域兩條路的耗時、定位框、每列比對與錄製檔價格
npx electron main/dist/main.js --ocr-selftest <png>   # WP-S:無視窗跑 prepare + WinOcr,印行與耗時(先 build main、清 ELECTRON_RUN_AS_NODE)
node scripts/ocr-mask-check.mjs [--fill feather,ring-median,dark] [--control] [--keep <dir>]   # 第 18 步:正樣本畫上徽章 → 不遮(必須重現掉組)/ 遮罩後(比對須與原圖相同)走真 WinOcr;不開視窗、不送輸入
npx electron main/dist/main.js --capture-bench --bench-title=<前景視窗標題> --bench-blt=scripts/capture-bench-bitblt.ps1 --bench-fixture=<圖,...> --bench-out=<json>   # 第 17 步:overlay screenshot() vs getSources 耗時 + 像素 / OCR 一致性(量測視窗只開在副螢幕;不送輸入、不存影格);只在非 packaged 接受(`cli-flags.ts`),正式版忽略
node scripts/uiohook-hookcheck.mjs [--exe <win-unpacked\ExileAppraiser.exe>] [--user-data-dir <dir>]   # uiohook 全域掛鉤能否註冊(`--uiohook-selftest`;只 start / stop、不送輸入、不拿單一實例鎖);結束碼 0 = PASS
npm run package                  # 先 build(renderer/dist + main/dist)再 electron-builder(nsis + portable),-p never;產物見 docs/release-flow.md
UPDATE_FIXTURES=1 npm test       # 改寫 parser / golden-query 快照;產出必人工 review
node scripts/perf-scenario.mjs --game <遊戲行程名> --hwaccel off --label <版本>   # 第 29 步:逐情境量 CPU / GPU / WS(+ 遊戲 / FPS);手動擺情境按 Enter,不送輸入(docs/perf/README.md)
```
