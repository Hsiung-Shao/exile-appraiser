/**
 * 查價熱鍵優先(2026-12-12):查價熱鍵處理期間,背景掃描(褻瀆 / 符文 / 倉庫)讓出 main 執行緒。
 *
 * 掃描一輪的擷取(`screenshot()` 約 20–35 ms)+ 裁切放大 + JPEG 編碼都在 main 同步做,一段可達 60 ms 以上;
 * 期間全域熱鍵的回呼、剪貼簿讀寫、overlay 取得焦點全部要排隊(實機記錄:掃描在按鍵後 4 ms 開始 → 送出複製鍵晚了 62 ms)。
 *
 * `held()` 為真時掃描不開始新的擷取 / OCR(`panel-scan.ts`、`stash-scan.ts` 的 `hotkeyHold`,之後 `HOTKEY_HOLD_RETRY_MS` 再看):
 * - 按住 Ctrl 的前 `CTRL_HOLD_MAX_MS`(查價熱鍵預設都含 Ctrl;狀態來自 ctrl-watch,沒有來源就略過)。有上限:
 *   Ctrl + 點擊搬東西可能按很久,不能讓徽章一直停在舊狀態;
 * - 查價進行中(按下熱鍵 → 讀到物品文字或逾時);
 * - 讀到物品文字後 `AFTER_ITEM_MS`(面板正在畫、第一個交易站請求要經 main 送出)。
 */
import type { CtrlState } from './ctrl-watch'

export const CTRL_HOLD_MAX_MS = 1500
export const AFTER_ITEM_MS = 300
/** 讓出之後多久再看一次(不等完整的掃描間隔,最長 3 秒) */
export const HOTKEY_HOLD_RETRY_MS = 200

export class HotkeyPriority {
  private ctrlDownAt: number | null = null
  private itemAt: number | null = null

  constructor (private readonly deps: {
    /** 查價熱鍵正在等物品文字(`HostClipboard.isPolling`) */
    reading: () => boolean
    now?: () => number
  }) {}

  private now (): number { return (this.deps.now ?? Date.now)() }

  setCtrl (s: CtrlState): void {
    this.ctrlDownAt = s === 'down' ? this.now() : null
  }

  noteItem (): void { this.itemAt = this.now() }

  held (): boolean {
    if (this.deps.reading()) return true
    const t = this.now()
    return (this.ctrlDownAt != null && t - this.ctrlDownAt < CTRL_HOLD_MAX_MS) ||
      (this.itemAt != null && t - this.itemAt < AFTER_ITEM_MS)
  }
}

/** 把執行緒還給事件迴圈一次:同步工作的兩段之間呼叫,排隊中的熱鍵回呼才有機會先跑 */
export const yieldToEvents = (): Promise<void> => new Promise((resolve) => { setImmediate(resolve) })
