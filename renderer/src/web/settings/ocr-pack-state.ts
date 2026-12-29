import { shallowRef } from 'vue'

/** 內建辨識起不來(共用卡片檢查後寫入):辨識卡片顯示「OCR 無法使用」,不可顯示綠色「尋找中」 */
export const ocrUnavailable = shallowRef(false)
