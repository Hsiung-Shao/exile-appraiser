# 台服通貨交易所均價(查價面板卡片、PoE2 符文徽章)

純瀏覽器連不到交易站(CORS)→ 用 `../harness/exchange-tw-host.html`(假 host)+ 事先抓好的真實回應。

## 準備
1. 抓四個檔到 `renderer/zz-verify/`(**不 commit**;`<H>` = 上一個整點的 unix 秒):
   `https://webtw.poecdn.com/api/currency-exchange/<H>` → `cx1.json`、`…/currency-exchange/poe2/<H>` → `cx2.json`、
   `https://pathofexile.tw/api/leagues?type=main&realm=pc` → `leagues1.json`、`https://pathofexile.tw/api/trade2/data/leagues` → `leagues2.json`。
2. 假宿主頁複製成 `renderer/zz-verify.html`,`preview_start { name: "renderer" }`。

## 旅程
1. `/zz-verify.html?game=poe2`:`javascript_tool` 呼叫 `window.__cbs.onItemText(...)` 送「高階混沌石」剪貼簿 → 等 3 秒,
   存 `state-card-poe2.json`:`{ card, rows, urls }`(卡片文字、`data-exchange-row` 清單、`__urls`),截圖。
2. 同頁 `__cbs.onRuneshapeScanResult(...)` 送幾列(含「2x 高階混沌石」「1x 神聖石」)→ `state-rune.json`:`{ badges, note, toast, urls }`,截圖。
3. `?game=poe1` 送「神聖石」→ `state-card-poe1.json`。
4. `node .claude/skills/verify/check-exchange-tw.mjs <證據目錄>`。

## 收尾
刪 `renderer/zz-verify.html` 與 `renderer/zz-verify/`;`preview_stop`。

## 破壞對照
`core/src/exchange/index.ts` 的 `CX_HOST.tw` 改成國際服網域 → 卡片「暫時拿不到」、斷言非 0。
