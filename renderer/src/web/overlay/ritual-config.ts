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
/** 最低顯示價值:標籤價格到這個數字才顯示(2026-12-29 使用者要求);0 = 全部顯示 */
export interface RitualMin { value: number, unit: 'ex' | 'div' }
export const RITUAL_MIN_UNITS: ReadonlyArray<RitualMin['unit']> = ['ex', 'div']
export function normRitualMin (v: unknown): RitualMin {
  const o = (v ?? {}) as Partial<RitualMin>
  return { value: typeof o.value === 'number' && o.value > 0 && o.value <= 1e6 ? o.value : 0, unit: o.unit === 'div' ? 'div' : 'ex' }
}
