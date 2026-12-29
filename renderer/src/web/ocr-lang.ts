// exile-appraiser(2026-10-02 第 22 步):英文客戶端 OCR 的 renderer 端小工具(純函式,renderer/test/ocr-lang.test.ts)。

/**
 * 第 25 步:有效辨識語言(與 main `effectiveOcrLang` 同規則,renderer/test/ocr-lang.test.ts 兩邊對照):
 * 手動指定(`cmn-Hant` / `en`)優先;`follow` / 缺 / 壞值 → 客戶端語言(`en` → `en`,其他 → `cmn-Hant`)。
 */
export function effectiveOcrLang (ocrLang: unknown, language: string): 'cmn-Hant' | 'en' {
  if (ocrLang === 'en' || ocrLang === 'cmn-Hant') return ocrLang
  return language === 'en' ? 'en' : 'cmn-Hant'
}

/** 有效辨識語言 → 比對用的文字語言(`@poe2-entry` 的 `zh` / `en`) */
export function ocrTextLangOf (effective: 'cmn-Hant' | 'en'): 'zh' | 'en' {
  return effective === 'en' ? 'en' : 'zh'
}

const CJK_RE = /[㐀-鿿]/

/**
 * 徽章上顯示的 OCR 原文(對不上的列 / 行):繁中刪掉 辨識插在字間的空白(改版前的寫法,`增 加 25 %` → `增加25%`);
 * 沒有 CJK 的(英文客戶端)只把連續空白縮成一個,保留字界(`UNIQUE  RING` → `UNIQUE RING`)。
 */
export function displayOcrText (text: string): string {
  return CJK_RE.test(text) ? text.replace(/\s+/g, '') : text.replace(/\s+/g, ' ').trim()
}
