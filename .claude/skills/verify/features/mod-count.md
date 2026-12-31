# 詞綴數量(查價面板兩代;正則換界石數值區)

假宿主頁送物品、搜尋回應是假的,不打交易站。

1. `../harness/exchange-tw-host.html` 複製成 `renderer/zz-verify.html`;`renderer/zz-verify/`(**不 commit**)放
   `leagues1.json`、`leagues2.json`(來源見 currency-prices.md)、`item2.txt`(`poe2/test/docs/report-waystone-t15-1.0.cmn-Hant.txt`)、
   `item1.txt`(`poe1/test/fixtures/cmn-Hant/map-blighted-rare-01.txt`)。
2. 起 `renderer`,視窗 1100×900。`/zz-verify.html?realm=intl&game=poe2` 等 5 秒 → 貼 `../drive-mod-count.js` → `state-poe2.json`、截圖;`game=poe1` 同樣 → `state-poe1.json`。
3. `/` 進設定 →「正則」→ 貼 `../drive-affix-regex.js` → `state-regex.json`、截圖。
4. `node .claude/skills/verify/check-mod-count.mjs <證據目錄>`。

破壞點:`core/src/games/mod-count.ts` `selectModCount` 拿掉換 `tradeId` 那行(按前綴仍送總數)。
收尾:刪 `renderer/zz-verify.html`、`renderer/zz-verify/`;正則清單按「清除」。
