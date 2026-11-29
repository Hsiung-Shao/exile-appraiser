/**
 * macOS 原生 OCR(Vision;JXA 腳本 `mac-ocr.jxa`)。
 * 通訊協定與 win-ocr.ps1 相同 → 行程管理 / 暫存檔 / 逾時 / 換語言全部沿用 `WinOcr`,只換啟動指令:
 * `osascript -l JavaScript -e <腳本>`(stdin 留給資料)。
 */
import { WinOcr } from './WinOcr'

export class MacOcr extends WinOcr {
  protected override launch (): { command: string, args: string[] } | null {
    if (process.platform !== 'darwin') return null
    return { command: '/usr/bin/osascript', args: ['-l', 'JavaScript', '-e', this.script] }
  }
}
