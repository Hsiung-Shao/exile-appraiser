/**
 * 2026-12-13(Discord 回報:聊天框有輸入游標時,對聊天裡連結的物品按查價熱鍵沒反應):
 * 聊天輸入框有游標時,遊戲不會複製游標下的物品(送了複製鍵,剪貼簿不變)。
 * 遊戲視窗失去焦點再回來,聊天輸入框的游標就會消失、聊天視窗仍開著,這時複製鍵才有效(回報者與實機記錄)。
 * 不送 Esc:那會關掉聊天視窗,物品浮窗跟著不見。
 *
 * 程式讀不到「聊天框有沒有游標」,所以只在沒讀到物品時補救:送出複製鍵後 `MISS_MS` 還沒有物品文字 →
 * overlay 取得焦點 → 焦點還給遊戲 → 重送複製鍵;還是沒有就再做一輪(`BLUR_MS`)。
 *
 * 純邏輯:不 import electron / uiohook,焦點、送鍵、計時全部注入(測試 `main/test/copy-refocus.test.ts`,不送任何真實輸入)。
 */

/** 送出複製鍵後多久沒有物品文字就補救(實機 71 次成功查價:中位 18 ms、最慢 123 ms) */
export const MISS_MS = 150
/** 等焦點切換完成的上限(切到 overlay、還給遊戲各一次) */
export const FOCUS_WAIT_MS = 300
export const FOCUS_POLL_MS = 10
/**
 * 每一輪遊戲失去焦點後停留多久才還回去(讓遊戲處理完失焦)。
 * 只停 50 ms 時實機約一成失敗(游標沒消失,使用者再按一次才成功)→ 第二輪停久一點。
 */
export const BLUR_MS = [50, 150]
/** 遊戲取得焦點後等多久才送鍵(同 regex-paste.ts `SETTLE_MS`) */
export const SETTLE_MS = 80
/** 重送後等多久沒有物品文字才進下一輪(實機重送後約 50–150 ms 讀到) */
export const RESEND_WAIT_MS = 250

export interface CopyRefocusDeps {
  /** 遊戲視窗在前景(`GameWindow.targetHasFocus`,原生 focus / blur 事件更新) */
  gameFocused: () => boolean
  /** overlay 視窗本身有鍵盤焦點 */
  overlayFocused: () => boolean
  /** `OverlayWindow.assertOverlayActive` */
  focusOverlay: () => void
  /** `OverlayWindow.assertGameActive` */
  focusGame: () => void
  /** 重送複製鍵(所有修飾鍵都要自己按下再放開:遊戲失焦時已清掉按鍵狀態) */
  resend: () => void
  /** 物品文字已讀到或已逾時(不可 reject)。等複製結果的期間一完成就立刻結束,正常查價不會被拖慢 */
  settled: Promise<void>
  /** 延長讀剪貼簿的期限 */
  extend: () => void
  sleep?: (ms: number) => Promise<void>
  log?: (msg: string) => void
}

/** 回傳是否重送過複製鍵 */
export async function refocusAndResend (deps: CopyRefocusDeps): Promise<boolean> {
  const sleep = deps.sleep ?? (async (ms: number) => { await new Promise<void>(resolve => setTimeout(resolve, ms)) })
  const log = deps.log ?? (() => {})
  const waitFor = async (cond: () => boolean) => {
    for (let waited = 0; !cond() && waited < FOCUS_WAIT_MS; waited += FOCUS_POLL_MS) await sleep(FOCUS_POLL_MS)
    return cond()
  }
  let settled = false
  const onSettled = deps.settled.then(() => { settled = true })
  /** 等複製結果:最多 ms,物品文字一讀到就回來 */
  const waitCopy = async (ms: number) => { await Promise.race([sleep(ms), onSettled]) }
  const gameReady = () => deps.gameFocused() && !deps.overlayFocused()

  await waitCopy(MISS_MS)
  if (settled || !gameReady()) return false

  let sent = false
  for (const [round, blurMs] of BLUR_MS.entries()) {
    log(round === 0 ? '沒讀到物品(聊天輸入框可能有游標),切換一次焦點後重送複製鍵' : '重送後仍沒讀到物品,再切換一次焦點')
    deps.extend()
    deps.focusOverlay()
    const left = await waitFor(() => deps.overlayFocused() && !deps.gameFocused())
    if (left) await sleep(blurMs)
    if (!deps.overlayFocused() && !deps.gameFocused()) {
      // 這段期間使用者切到別的程式:不把遊戲拉回前景
      log('焦點已在別的視窗,放棄重送')
      return sent
    }
    deps.focusGame()
    if (!left || !(await waitFor(gameReady))) {
      log(left ? '焦點沒有回到遊戲,放棄重送' : 'overlay 沒有取得焦點,放棄重送')
      return sent
    }
    deps.extend()
    await sleep(SETTLE_MS)
    if (settled || !gameReady()) return sent
    deps.extend()
    deps.resend()
    sent = true
    await waitCopy(RESEND_WAIT_MS)
    if (settled || !gameReady()) return sent
  }
  return sent
}
