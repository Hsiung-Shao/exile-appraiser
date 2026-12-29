/** 祭祀面板價格的設定值(`Config.ts` 用;獨立一檔 = 設定不會連帶匯入 OCR 顯示邏輯)。 */
import type { RuneSource } from './rune-price'

/** 面板上的標籤只顯示一個來源(預設通貨交易所;那一邊沒有才用另一邊) */
export const normRitualLabelSource = (v: unknown): RuneSource => v === 'ninja' ? 'ninja' : 'exchange'
/** 設定值;`auto` = 跟著介面語言(與符文徽章一致,2026-12-29) */
export type RitualUnitLang = 'auto' | LabelLang
export type LabelLang = 'en' | 'zh'
export const RITUAL_UNIT_LANGS: readonly RitualUnitLang[] = ['auto', 'en', 'zh']
export const normRitualUnitLang = (v: unknown): RitualUnitLang => v === 'zh' || v === 'en' ? v : 'auto'
export const ritualLabelLang = (v: RitualUnitLang, uiLanguage: string): LabelLang => v === 'auto' ? (uiLanguage === 'en' ? 'en' : 'zh') : v
