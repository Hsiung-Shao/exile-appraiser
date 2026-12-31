/**
 * Linux 各功能的目前狀態:回報問題時一眼看出哪一項壞了、為什麼。
 * 狀態有變才記一行(`[linux] ✗ 送鍵:…`),不會洗版;匯出記錄檔時整份列在最前面。
 * 不得放剪貼簿內容或不相干的視窗標題。這個檔不可 import electron(手把子行程也會載入)。
 */
export const ITEMS = ['X 畫面', '遊戲視窗', '遊戲前景', '疊加層', '操作面板', '熱鍵', '送鍵', '複製物品', '擷取', '手把', '遊戲檔案'] as const
export type Item = typeof ITEMS[number]
/** `wait` = 還沒輪到或目前不需要,不算失敗 */
export type State = 'ok' | 'fail' | 'wait'
const MARK: Record<State, string> = { ok: '✓', fail: '✗', wait: '…' }

export class StatusBoard {
  private readonly now = new Map<Item, { state: State, text: string, at: Date }>()
  constructor (private readonly log: (line: string, failed: boolean) => void) {}

  /** `every`:內容相同也要記(每次都是獨立事件,例如一次查價) */
  note (item: Item, state: State, text: string, every = false): void {
    const old = this.now.get(item)
    this.now.set(item, { state, text, at: new Date() })
    if (every || old?.state !== state || old.text !== text) this.log(`[linux] ${MARK[state]} ${item}:${text}`, state === 'fail')
  }

  lines (): string[] {
    return ITEMS.map((i) => {
      const s = this.now.get(i)
      return s ? `${MARK[s.state]} ${i}:${s.text}(${s.at.toLocaleTimeString('en-GB')})` : `… ${i}:還沒發生`
    })
  }
}

export const board = new StatusBoard((line, failed) => { if (failed) console.warn(line); else console.log(line) })
/** 記一項狀態;Linux 以外不做事 */
export const note: StatusBoard['note'] = (...args) => { if (process.platform === 'linux') board.note(...args) }
