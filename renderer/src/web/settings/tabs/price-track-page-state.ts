/** 設定 › 物價追蹤的頁面狀態;模組層級 = 換分頁再回來維持(只在這次執行內,不寫設定) */
import { shallowRef } from 'vue'

export const trackPageView = shallowRef<'all' | 'pinned'>('all')
/** 分類('all' = 全部分類) */
export const trackPageGroup = shallowRef('all')
