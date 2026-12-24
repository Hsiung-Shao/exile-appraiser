# 符文面板:辨識語言改成英文後再辨識

使用者 2026-12-24 回報英文遊戲的面板認不出來:辨識語言還停在繁體中文,而且舊版切成英文也認不得只有兩列的面板。
改到 OCR、面板判定或辨識語言時,**中英都要測,而且要測「先繁中、再切成英文」**,不能只用英文語言包直接讀。

## 準備
- Windows 要裝繁中與英文兩個 OCR 語言包(`--runeshape-selftest` 會印 `langs=…`)。
- `( cd main && node build/script.mjs --prod )`。不開視窗、不送輸入、不連網。

## 旅程(真的 Windows OCR,約一分鐘,多半是等 OCR 行程啟動)
```bash
env -u ELECTRON_RUN_AS_NODE npx electron main/dist/main.js --user-data-dir=<暫存目錄> \
  --runeshape-selftest poe2/test/runeshape/fixtures/ocr/runeshape-two-rows-en-08.png \
  --ocr-lang=zh-Hant-TW --runeshape-selftest-switch=en-US > <證據目錄>/switch.txt 2>&1
node .claude/skills/verify/check-rune-ocr-language.mjs <證據目錄>
```
自動定位與手動區域各跑一次:先用繁中語言包看這張圖(0 列)→ 照主程式換設定的步驟切成英文 → 同一張圖要送出兩列。
其他截圖放同一目錄存成 `switch-<名稱>.txt` 會一起檢查(內容必須是同樣兩列)。

## 使用者在遊戲裡的測試項目
1. 遊戲語言 English、設定 › 自動辨識 ›「辨識語言」先留在繁體中文:打開 Runeshape Combinations → 不應該出現亂的價格。
2. 「辨識語言」改成 English,回遊戲(面板開著不用重開):3 秒內每一列右邊出現價格。
3. 1600×900 自動定位可能找不到面板 → 用「框選」框住面板再試一次。

## 破壞對照
`main/src/ocr/panel-scan.ts` `rescan()` 的 `this.baseline = null` 拿掉 → 單元測試(`runeshape-scan.test.ts`「切成英文,畫面沒變也重新辨識」)變紅;
`poe2/src/runeshape/row-format.ts` 的英文標題判斷改成一律不認 → 本旅程斷言非 0。
