import { shallowRef } from 'vue'
import type { UpdaterInfo } from '@ipc/types'

/** 不是最新版 → 開「請先更新」對話框(ui/ReportUpdateDialog.vue);`anyway` = 更新失敗時照常回報 */
export const reportGate = shallowRef<{ info: UpdaterInfo, anyway: () => void } | null>(null)
