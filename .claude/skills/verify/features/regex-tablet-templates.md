# 正則 › 高價碑牌範本、單條就亮、碑牌種類

1. 起 `renderer`,進設定 →「正則」,切 PoE2。
2. 把 `../drive-tablet-templates.js` 貼進 `javascript_tool`,回傳值存成 `state-tablet.json`(每次先切到換界石頁再套範本,八組 × 中英)。
3. 重新載入頁面、再進「正則」,把 `{"query": 輸出框的值}` 存成 `state-reload.json`。
4. `node .claude/skills/verify/check-tablet-templates.mjs <證據目錄>`。

破壞點:`regex/src/at-least.ts` `soloGroups` 的 `[...solo, ...g]` 改成 `[...g]`(「單條就亮」不見)。
收尾:清單頁按「全部清除」。
