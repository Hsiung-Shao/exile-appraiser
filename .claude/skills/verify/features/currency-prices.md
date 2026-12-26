# 通貨價格卡(poe.ninja 與通貨交易所並排)

假 host = `../harness/exchange-tw-host.html`(`realm=intl&ninja=1`),資料事先抓好,不打交易站。

## 準備
1. `renderer/zz-verify/`(**不 commit**;`<H>` = 上一個整點的 unix 秒):`https://web.poecdn.com/api/currency-exchange/<H>` → `cx1.json`、`…/poe2/<H>` → `cx2.json`、
   `https://www.pathofexile.com/api/leagues?type=main&realm=pc` → `leagues1.json`、`https://www.pathofexile.com/api/trade2/data/leagues` → `leagues2.json`、
   本機 `%APPDATA%/exile-appraiser/cache/ninja/poe{1,2}_<目前聯盟>.json` → `ninja1.json` / `ninja2.json`。
2. 假宿主頁複製成 `renderer/zz-verify.html`,`preview_start { name: "renderer" }`,視窗 1100×900。

## 旅程(每頁載入後等 9 秒,第一次編譯較久)
`window.__send(名稱, 庫存, 上限)` → 等 4 秒 → 貼 `dump-currency-prices.js` 存檔 + 截圖:
1. `?realm=intl&ninja=1&game=poe2` 送「高階混沌石」→ `state-poe2.json`
2. `?realm=intl&ninja=1&game=poe1` 送「崇高石」→ `state-poe1.json`
3. `?realm=intl&game=poe2&theme=light` 送「高階混沌石」(沒有 poe.ninja)→ `state-single.json`
4. `node .claude/skills/verify/check-currency-prices.mjs <證據目錄>`

## 收尾
刪 `renderer/zz-verify.html` 與 `renderer/zz-verify/`;`preview_stop`。

## 破壞對照
`price-panel.css` 加 `[data-price-row] td:nth-child(2) .cp-num { font-size: 2em }` → 「兩邊字級相同」必須失敗。
