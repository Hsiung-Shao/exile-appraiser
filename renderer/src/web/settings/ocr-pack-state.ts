import { shallowRef } from 'vue'

/** 缺 Windows OCR 語言包(共用卡片檢查後寫入;褻瀆 / 符文卡片據此顯示「缺少語言包」,不再顯示「尋找中」) */
export const ocrPackMissing = shallowRef(false)
/** OCR 因其他原因不能用(PowerShell 被擋 / 壞掉…):卡片顯示「OCR 無法使用」,不可顯示綠色「尋找中」 */
export const ocrUnavailable = shallowRef(false)
