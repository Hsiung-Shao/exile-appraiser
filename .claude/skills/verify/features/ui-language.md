# 旅程:介面語言(繁體中文 / 简体中文 / English,2026-12-08 PR #95)

設定 › 一般 › 介面語言三顆按鈕;切換後左選單、頁首、`<html lang>`、存檔跟著變;選簡中時語言列下方說明「查價仍只支援繁中 / 英文客戶端」(使用者 2026-12-08:介面支援簡中、查價不支援);簡中缺的鍵退回繁中(不是英文)。

1. `preview_start renderer`(5173 被佔用時用 `renderer-5174`),點「設定」(標題列齒輪;簡中介面下按鈕文字是「设置」)。
2. `javascript_tool` 貼 `dump-ui-language.js` 的內容(依序切 简体中文 → 繁體中文 → English → 简体中文,每次看一般頁與章節助手頁,約 15 秒,最後切回一開始的語言),回傳值用 Write 原樣存成 `<證據目錄>/state-ui-language.json`。
3. `node .claude/skills/verify/check-ui-language.mjs <證據目錄>`。
4. 截圖留證:簡中介面的一般頁一張。

收尾:腳本最後切回一開始的介面語言;截圖時另外切過的話手動切回。設定只存在內建瀏覽器分頁的 localStorage。
破壞點建議:`renderer/src/web/i18n.ts` 的 `FALLBACK` 把 `'cmn-Hans': ['cmn-Hant', 'en']` 改成 `['en']` → 斷言「簡中缺鍵(章節助手)退回繁中」必須 FAIL(章節助手的字串簡中檔還沒有)。簡中檔補齊章節助手後,這條要改看別的缺鍵或改用暫時刪鍵的方式。
不涵蓋:托盤選單(main,純瀏覽器沒有)、查價面板裡上游字串(`cmn-Hans.<game>.json`)的實際顯示 —— 只由網路請求看得到 `src/i18n/cmn-Hans.poe1.json` 有載入。
