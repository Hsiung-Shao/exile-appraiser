import { shallowRef } from 'vue'

/** 缺 Windows OCR 語言包(共用卡片檢查後寫入;褻瀆 / 符文卡片據此顯示「缺少語言包」,不再顯示「尋找中」) */
export const ocrPackMissing = shallowRef(false)
