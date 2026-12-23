/**
 * 全域熱鍵 → 送 Ctrl+C 給遊戲 → 讀剪貼簿 → `item-text`。
 *
 * 移植自 Awakened PoE Trade `main/src/shortcuts/Shortcuts.ts`(MIT)的 `copy-item` / `toggle-overlay` 分支。
 * exile-appraiser:
 * - 只有兩個查價動作(快速 = hotkeyHold + hotkey、keepModKeys;鎖定 = hotkeyLocked、focusOverlay)加 overlayKey。
 * - overlay 模式:**只在遊戲視窗前景時註冊**(GameWindow active-change);失焦就 unregister。
 * - window(備援)模式:沒有遊戲視窗可追,一律註冊;收到物品由 main.ts 把視窗移到游標旁。
 * - PoE1:3.29 起遊戲複製一律是進階格式,固定 Ctrl+C,不讀 production_Config.ini。
 * - PoE2(WP-R):Ctrl+C 只給一般格式(沒有 `{ 前綴 …(階層：N) }` 標頭),進階格式要多按「顯示進階詞綴」鍵,
 *   遊戲預設 Alt → 送 Ctrl+Alt+C。照 Exiled Exchange 2 `main/src/shortcuts/Shortcuts.ts` 的 pressKeysToCopyItemText
 *   (`mergeTwoHotkeys("Ctrl + C", showModsKey)`)。showModsKey 讀遊戲設定檔的 `show_advanced_item_descriptions`
 *   (`game-config.ts`,2026-12-13),預設 Alt。
 * - WP-S:`ocr-reveal`(`hotkeyOcrReveal`,預設 Ctrl+Shift+R)只在 overlay + PoE2 + 褻瀆自動辨識開著時註冊;觸發時只呼叫 `onOcrReveal`
 *   (2026-10-01 起 = 暫停 / 繼續褻瀆自動辨識),**不送也不放開任何按鍵**(見 docs/reveal-ocr.md)。
 * - WP-S2:`ocr-region`(`hotkeyOcrRegion`,預設空 = 不註冊)註冊條件同 `ocr-reveal`;觸發時只呼叫 `onOcrRegionPick`
 *   (renderer 開框選層),同樣不送也不放開任何按鍵。動作表抽到 `shortcut-actions.ts`(純函式,有測試)。
 * - WP-R2:`runeshape-toggle`(`hotkeyRuneshapeToggle`,預設空)= 符文塑形自動查價暫停 / 繼續;只呼叫 `onRuneshapeToggle`。
 *   第 16 步:兩個暫停熱鍵相同 → `scan-toggle-both`,呼叫 `onScanToggleBoth`(一次切換兩者;同樣不送按鍵)。
 *   2026-10-01:`runeshape-region`(`hotkeyRuneshapeRegion`,預設空)= 框選符文塑形面板,呼叫 `onOcrRegionPick('runeshape')`。
 * - 2026-10-14:PoE1 `stash-toggle`(`hotkeyStashToggle`)= 倉庫價格暫停 / 繼續,呼叫 `onStashToggle`;`stash-region`(`hotkeyStashRegion`)
 *   = 框選倉庫 OCR 區域,呼叫 `onOcrRegionPick('stash')`。兩者都不送也不放開任何按鍵。
 * - 2026-10-01(移植 APT `Shortcuts.ts` 的 paste-in-chat / stash-search 分支):聊天指令與倉庫搜尋。照 APT 先放開熱鍵本身的按鍵,
 *   再交給 `text-box.ts`(寫剪貼簿 + 送按鍵序列,包在 `HostClipboard.restoreShortly`);兩個遊戲都可用,只在 overlay 模式註冊。
 *   遊戲保留鍵(`ipc/reserved-hotkeys.ts`,含 PoE2 的 Ctrl+Alt+C)不註冊。
 * - 第 33 步:`regex-quick`(正則書籤快速面板)/ `regex-bookmark`(書籤個別熱鍵):先放開熱鍵本身的按鍵(同聊天指令),再交給 main
 *   (`onRegexQuick` 讓 overlay 取得焦點並叫 renderer 開面板;`onRegexBookmark` 叫 renderer 算字串 → `regex-paste` 送鍵)。只在 overlay 模式註冊。
 * - 2026-12-13:送出複製鍵後沒讀到物品(聊天輸入框有游標時遊戲不複製)→ 切換一次焦點再重送(`copy-refocus.ts`;只在 Windows 的 overlay 模式)。
 */
import { globalShortcut, screen } from 'electron'
import { uIOhook, UiohookKey } from 'uiohook-napi'
import { isModKey, KeyToElectron, mergeTwoHotkeys } from '@ipc/KeyToCode'
import type { GameId, HostConfigForMain, HotkeyRegistration, ItemTextEvent, ItemTextTarget, OcrRegionPickTarget, RegexBookmarkRunEvent, TimerAction, GuideAction } from '@ipc/types'
import { DEFAULT_SHOW_MODS_KEY, type Poe2GameConfig } from './game-config'
import { HostClipboard } from './HostClipboard'
import { refocusAndResend } from './copy-refocus'
import { buildShortcutActions, gamepadEntry, matchCopyHotkey, normalizeHotkey, ownShortcutHitBy, reservedShortcuts, sameShortcutActions, type ShortcutAction } from './shortcut-actions'
import { uiohookGate, type UiohookGate } from './uiohook-gate'
import { stashSearch, typeInChat, type TextBoxDeps } from './text-box'
import type { OverlayWindow } from './windowing/OverlayWindow'
import type { GameWindow } from './windowing/GameWindow'
import type { WidgetAreaTracker } from './windowing/WidgetAreaTracker'

type UiohookKeyT = keyof typeof UiohookKey

export { normalizeHotkey }

function shortcutToElectron (shortcut: string): string | null {
  const parts = shortcut.split(' + ').map(k => KeyToElectron[k as keyof typeof KeyToElectron])
  return parts.every(Boolean) && parts.length ? parts.join('+') : null
}

/** 有熱鍵被別的程式佔用時,多久補註冊一次 */
export const HOTKEY_RETRY_MS = 10_000

export class Shortcuts {
  private actions: ShortcutAction[] = []
  /** 目前遊戲:決定送給遊戲的複製組合鍵(PoE1 Ctrl+C / PoE2 Ctrl+Alt+C) */
  private game: GameId = 'poe1'
  private isRegistered = false
  /** 上一次 updateActions 的回傳(動作清單沒變時直接沿用,熱鍵註冊結果不變) */
  private lastResult: HotkeyRegistration | null = null
  /** 最後一次**真的註冊**時被別的程式佔用的熱鍵。失焦解除註冊後仍留著:設定頁要看得到,不能一離開遊戲就顯示正常 */
  private taken: ShortcutAction[] = []
  private retryTimer: ReturnType<typeof setInterval> | null = null
  readonly clipboard = new HostClipboard()
  /** 診斷:最近一次任何熱鍵觸發的時間、是否已有一筆「按了沒觸發」在等 */
  private lastTriggerAt = 0
  private missPending = false
  /** 正在等 / 正在做「切換焦點後重送複製鍵」(同一時間只有一個;回傳是否重送過) */
  private refocus: Promise<boolean> | null = null

  constructor (
    private opts: {
      mode: 'overlay' | 'window'
      overlay?: OverlayWindow
      poeWindow?: GameWindow
      areaTracker?: WidgetAreaTracker
      /** 全域掛鉤開關(測試注入) */
      gate?: Pick<UiohookGate, 'acquire' | 'release'>
      /** 第五輪 30.4:查價熱鍵按下、讀剪貼簿之前(main:被閒置隱藏的 overlay 先顯示) */
      beforeItemCopy?: () => void
      onItem: (e: ItemTextEvent) => void
      /** PoE2「顯示進階詞綴」鍵(遊戲設定檔);省略 = 遊戲預設 Alt */
      gameConfig?: Pick<Poe2GameConfig, 'showModsKey' | 'refresh'>
      /** WP-S:靈魂之井揭露面板 OCR(只在 overlay + PoE2 註冊;不送任何按鍵) */
      onOcrReveal?: () => void
      /** WP-S2:框選 OCR 區域熱鍵(註冊條件同 onOcrReveal;不送任何按鍵)。2026-10-01:`runeshape` = 符文塑形面板的框選熱鍵 */
      onOcrRegionPick?: (target: OcrRegionPickTarget) => void
      /** WP-R2:符文塑形自動查價暫停 / 繼續(不送任何按鍵) */
      onRuneshapeToggle?: () => void
      /** 2026-10-14:PoE1 倉庫價格暫停 / 繼續(不送任何按鍵) */
      onStashToggle?: () => void
      /** 第 16 步:褻瀆 / 符文暫停熱鍵相同時的合併動作(不送任何按鍵) */
      onScanToggleBoth?: () => void
      /** 第 33 步:正則書籤快速面板熱鍵(熱鍵按鍵已放開) */
      onRegexQuick?: () => void
      /** 2026-11-09:計時器熱鍵(不動鍵盤) */
      onTimer?: (action: TimerAction) => void
      /** 2026-12-06 章節助手熱鍵 */
      onGuide?: (action: GuideAction) => void
      /** 第 33 步:正則書籤個別熱鍵(熱鍵按鍵已放開) */
      onRegexBookmark?: (e: RegexBookmarkRunEvent) => void
      /** 熱鍵註冊結果有變(前景重新註冊、自動補註冊);host-config 觸發的由回傳值帶回,不另外通知 */
      onRegistration?: (r: HotkeyRegistration) => void
    }
  ) {
    const { poeWindow } = opts
    // 診斷(不改行為):全域掛鉤開著時(倉庫頁籤捲動:遊戲前景 + 按住 Ctrl;查價面板追蹤期間)看到查價熱鍵的主鍵被按下,
    // 但 300 ms 內全域熱鍵沒觸發 → 記一行當時的修飾鍵狀態。掛鉤沒開就收不到事件,不另外持有掛鉤。
    if (opts.mode === 'overlay') {
      uIOhook.on('keydown', (e) => {
        if (!this.isRegistered || this.missPending) return
        const hit = matchCopyHotkey(this.actions, e, key => UiohookKey[key as UiohookKeyT])
        if (!hit) return
        const at = Date.now()
        this.missPending = true
        setTimeout(() => {
          this.missPending = false
          if (this.lastTriggerAt >= at - 50 || !this.isRegistered) return
          console.warn(`[shortcuts] 按了 ${hit.shortcut} 的按鍵但全域熱鍵沒觸發:多按 ${hit.extra.join('+') || '無'}、少按 ${hit.missing.join('+') || '無'}(遊戲前景 ${String(poeWindow?.isActive)})`)
        }, 300)
      })
    }
    if (opts.mode === 'overlay' && poeWindow) {
      poeWindow.on('active-change', (isActive) => {
        process.nextTick(() => {
          if (isActive === poeWindow.isActive) {
            if (isActive) {
              this.refreshGameConfig()
              this.lastResult = this.register()
              this.opts.onRegistration?.(this.lastResult)
            } else {
              this.unregister()
              this.lastResult = { ok: true }
            }
          }
        })
      })
    }
  }

  /** 聊天指令 / 倉庫搜尋的真實送鍵(uiohook keyTap)與剪貼簿;純邏輯與按鍵序列在 text-box.ts(測試注入假的) */
  private textBoxDeps (): TextBoxDeps {
    return {
      tap: (key, mods) => { uIOhook.keyTap(UiohookKey[key as UiohookKeyT], mods.map(m => UiohookKey[m as UiohookKeyT])) },
      clipboard: this.clipboard
    }
  }

  /** 遊戲裡可能改過鍵:設定送到時、遊戲回到前景時、每次查價後重讀(檔案沒變就略過) */
  private refreshGameConfig () {
    if (this.game === 'poe2') void this.opts.gameConfig?.refresh()
  }

  /** 這次要送給遊戲的複製鍵;會觸發本程式自己的熱鍵時改送 Ctrl + C(只有一般格式),否則查價會一直觸發自己 */
  private copyCombo (entry: ShortcutAction): string {
    const combo = copyItemHotkey(this.game, this.opts.gameConfig?.showModsKey)
    const own = ownShortcutHitBy(combo, entry.keepModKeys ? entry.shortcut.split(' + ').filter(isModKey) : [], this.actions)
    if (!own) return combo
    console.warn(`[shortcuts] 複製鍵 ${combo} 會觸發本程式的熱鍵 ${own},改送 Ctrl + C(拿不到詞綴階級)`)
    return 'Ctrl + C'
  }

  private get shouldBeRegistered (): boolean {
    return this.opts.mode === 'window' || Boolean(this.opts.poeWindow?.isActive)
  }

  updateActions (cfg: HostConfigForMain): HotkeyRegistration {
    this.clipboard.updateOptions(cfg.restoreClipboard)
    this.game = cfg.game
    this.refreshGameConfig()
    // WP-S / WP-S2:OCR 兩個熱鍵只在 overlay + PoE2 註冊;空字串 / 重複的熱鍵不註冊(shortcut-actions.ts)
    const nextActions = buildShortcutActions(cfg, this.opts.mode)
    // 動作清單(熱鍵 + 動作內容)與目前完全相同,且註冊狀態與「該不該註冊」一致 → 不 unregisterAll / 重註冊(中間空窗熱鍵會失效)。
    // code review 第 B 批:上次註冊失敗(被別的程式佔用)不去重,照常 unregister → register 重試(對方可能已放開)
    if (this.lastResult?.ok === true && this.isRegistered === this.shouldBeRegistered && sameShortcutActions(this.actions, nextActions)) {
      return this.shouldBeRegistered ? this.lastResult : this.resultOf(this.taken)
    }
    if (!sameShortcutActions(this.actions, nextActions)) this.taken = []
    this.actions = nextActions
    const reserved = reservedShortcuts(cfg)
    if (reserved.length) console.warn(`[shortcuts] 遊戲保留的熱鍵不註冊:${reserved.join(', ')}`)
    console.log(`[shortcuts] 複製鍵(${this.game}):${copyItemHotkey(this.game, this.opts.gameConfig?.showModsKey)}`)
    console.log(`[shortcuts] 動作:${this.actions.map(a => `${a.shortcut}=${a.action.type}${a.action.type === 'copy-item' && a.action.focusOverlay ? '(locked)' : ''}`).join(', ')}`)

    if (this.isRegistered) this.unregister()
    if (!this.shouldBeRegistered) console.log('[shortcuts] 遊戲視窗不在前景(或還沒找到遊戲視窗),等遊戲回到前景才註冊熱鍵')
    this.lastResult = this.shouldBeRegistered ? this.register() : { ok: true }
    return this.shouldBeRegistered ? this.lastResult : this.resultOf(this.taken)
  }

  private register (): HotkeyRegistration {
    if (this.isRegistered) return { ok: true }
    this.isRegistered = true
    this.taken = this.actions.filter(entry => !this.registerOne(entry))
    console.log(`[shortcuts] register ${this.actions.map(a => a.shortcut).join(' / ')}${this.taken.length ? `(失敗:${this.taken.map(a => a.shortcut).join(', ')})` : ''}`)
    this.syncRetry()
    return this.resultOf(this.taken)
  }

  private registerOne (entry: ShortcutAction): boolean {
    const accelerator = shortcutToElectron(entry.shortcut)
    return accelerator != null && globalShortcut.register(accelerator, () => { this.trigger(entry) })
  }

  private resultOf (taken: ShortcutAction[]): HotkeyRegistration {
    if (!taken.length) return { ok: true }
    return {
      ok: false,
      error: `hotkey ${taken.map(a => `"${a.shortcut}"`).join(', ')} is already registered by another application`,
      accelerator: shortcutToElectron(taken[0].shortcut) ?? taken[0].shortcut
    }
  }

  private syncRetry () {
    const need = this.isRegistered && this.taken.length > 0
    if (need && !this.retryTimer) {
      this.retryTimer = setInterval(() => { this.retryTaken() }, HOTKEY_RETRY_MS)
      this.retryTimer.unref?.()
    } else if (!need && this.retryTimer) {
      clearInterval(this.retryTimer)
      this.retryTimer = null
    }
  }

  /** 對方可能已經放開:只補被佔用的那幾個(不 unregisterAll,其他熱鍵不會有空窗)。睡眠喚醒 / 解鎖時 main 也會呼叫 */
  retryTaken () {
    if (!this.isRegistered || !this.taken.length) return
    const still = this.taken.filter(entry => !this.registerOne(entry))
    if (still.length === this.taken.length) return
    console.log(`[shortcuts] 補註冊成功:${this.taken.filter(a => !still.includes(a)).map(a => a.shortcut).join(', ')}`)
    this.taken = still
    this.syncRetry()
    this.lastResult = this.resultOf(still)
    this.opts.onRegistration?.(this.lastResult)
  }

  private unregister () {
    if (!this.isRegistered) return
    globalShortcut.unregisterAll()
    this.isRegistered = false
    this.syncRetry()
    console.log('[shortcuts] unregister(遊戲視窗不在前景)')
  }

  /**
   * 2026-12-21 手把熱鍵(gamepad.ts):與鍵盤熱鍵同一個動作;只在鍵盤熱鍵也會生效時(遊戲前景、已註冊)觸發。
   * 鍵盤沒有按著任何鍵 → 不送「放開熱鍵按鍵」。
   */
  triggerGamepad (action: 'price' | 'priceLocked' | 'menu'): void {
    if (!this.isRegistered) return
    const entry = gamepadEntry(this.actions, action)
    if (!entry) return
    console.log(`[shortcuts] 手把觸發 ${action}`)
    this.trigger(entry, true)
  }

  private trigger (entry: ShortcutAction, fromGamepad = false) {
    this.lastTriggerAt = Date.now()
    if (!fromGamepad) console.log(`[shortcuts] 觸發 ${entry.shortcut} (${entry.action.type})`)
    if (entry.action.type === 'ocr-reveal') {
      // WP-S:只截圖 + OCR,不動鍵盤(不放開修飾鍵、不送複製鍵)
      this.opts.onOcrReveal?.()
      return
    }
    if (entry.action.type === 'ocr-region' || entry.action.type === 'runeshape-region' || entry.action.type === 'stash-region') {
      // WP-S2:只請 renderer 開框選層(overlay 焦點由 renderer 的 overlay-activate 取得),不動鍵盤
      this.opts.onOcrRegionPick?.(entry.action.type === 'runeshape-region' ? 'runeshape' : entry.action.type === 'stash-region' ? 'stash' : 'reveal')
      return
    }
    if (entry.action.type === 'stash-toggle') {
      // 2026-10-14:只切換倉庫掃描狀態,不動鍵盤
      this.opts.onStashToggle?.()
      return
    }
    if (entry.action.type === 'runeshape-toggle') {
      // WP-R2:只切換掃描狀態,不動鍵盤
      this.opts.onRuneshapeToggle?.()
      return
    }
    if (entry.action.type === 'timer-toggle' || entry.action.type === 'timer-reset' || entry.action.type === 'timer-pause' ||
      entry.action.type === 'timer-undo' || entry.action.type === 'timer-skip') {
      // 2026-11-09:只通知 renderer,不動鍵盤(2026-11-10 起含 pause / undo / skip)
      this.opts.onTimer?.(entry.action.type.slice('timer-'.length) as TimerAction)
      return
    }
    if (entry.action.type === 'guide-prev' || entry.action.type === 'guide-next' || entry.action.type === 'guide-toggle') {
      // 2026-12-06 章節助手:只通知 renderer,不動鍵盤
      this.opts.onGuide?.(entry.action.type.slice('guide-'.length) as GuideAction)
      return
    }
    if (entry.action.type === 'scan-toggle-both') {
      // 第 16 步:只切換兩個掃描的狀態,不動鍵盤
      this.opts.onScanToggleBoth?.()
      return
    }
    const combo = entry.action.type === 'copy-item' ? this.copyCombo(entry) : ''
    if (fromGamepad) {
      // 手把:鍵盤上沒有要放開的鍵
    } else if (entry.keepModKeys || heldCopyMods(entry, combo).length) {
      const nonModKey = entry.shortcut.split(' + ').filter(key => !isModKey(key))[0]
      uIOhook.keyToggle(UiohookKey[nonModKey as UiohookKeyT], 'up')
    } else {
      entry.shortcut.split(' + ').reverse().forEach(key => { uIOhook.keyToggle(UiohookKey[key as UiohookKeyT], 'up') })
    }

    const { action } = entry
    if (action.type === 'regex-quick') {
      this.opts.onRegexQuick?.()
      return
    }
    if (action.type === 'regex-bookmark') {
      console.log(`[shortcuts] 正則書籤「${action.name}」`)
      this.opts.onRegexBookmark?.({ index: action.index, name: action.name, game: action.game })
      return
    }
    if (action.type === 'toggle-overlay') {
      this.opts.areaTracker?.removeListeners()
      // 手把:只拿焦點、維持點擊穿透(OverlayWindow.assertOverlayActive 註解:否則 PoE2 會切回鍵盤介面)
      this.opts.overlay?.toggleActiveState(fromGamepad ? { mouse: false } : undefined)
      return
    }
    if (action.type === 'paste-in-chat') {
      // 只記指令是第幾類,不記內容(可能含玩家名)
      console.log(`[shortcuts] 聊天指令(${action.text.startsWith('@last') ? '@last 前綴' : action.text.endsWith('@last') ? '@last 後綴' : action.text[0] ?? ''}${action.send ? ',送出' : ''})`)
      // Electron 44 起剪貼簿是 Promise:main 沒有 unhandledRejection 處理,一律自己 catch
      void typeInChat(action.text, action.send, this.textBoxDeps()).catch((e: unknown) => { console.warn('[shortcuts] 聊天指令失敗', e) })
      return
    }
    if (action.type === 'stash-search') {
      console.log('[shortcuts] 倉庫搜尋')
      void stashSearch(action.text, { ...this.textBoxDeps(), assertGameActive: () => { this.opts.overlay?.assertGameActive() } })
        .catch((e: unknown) => { console.warn('[shortcuts] 倉庫搜尋失敗', e) })
      return
    }

    const pressPosition = screen.getCursorScreenPoint()
    this.opts.beforeItemCopy?.()
    void this.copyAndReadItem(action.focusOverlay, entry, combo, pressPosition, action.target, fromGamepad).catch((e: unknown) => { console.warn('[shortcuts] 查價熱鍵失敗', e) })
  }

  /** 沒讀到物品 → 切換一次焦點後重送複製鍵(copy-refocus.ts)。回傳是否重送過 */
  private refocusOnMiss (poll: Promise<string>, combo: string, heldMods: string[], entry: ShortcutAction): Promise<boolean> {
    const { overlay, poeWindow } = this.opts
    if (process.platform !== 'win32' || !overlay || !poeWindow) return Promise.resolve(false)
    if (this.refocus) return this.refocus
    const keys = trackHeldKeys(this.opts.gate ?? uiohookGate, entry)
    this.refocus = refocusAndResend({
      gameFocused: () => poeWindow.targetHasFocus,
      overlayFocused: () => !overlay.window.isDestroyed() && overlay.window.isFocused(),
      focusOverlay: () => { releaseKeys(heldMods); keys.start(); overlay.assertOverlayActive() },
      focusGame: () => { overlay.assertGameActive() },
      resend: () => { pressKeysToCopyItemText(combo, [], keys.held()) },
      settled: poll.then(() => {}, () => {}),
      extend: () => { this.clipboard.extendRead() },
      log: (msg) => { console.log(`[shortcuts] ${msg}`) }
    }).catch((e: unknown) => {
      console.warn('[shortcuts] 切換焦點重送失敗', e)
      return false
    }).finally(() => { keys.stop(); this.refocus = null })
    return this.refocus
  }

  /**
   * 查價熱鍵:先 arm(讀剪貼簿 before 並清空)**完成**,才送複製鍵,最後輪詢物品文字。
   * Electron 44 起清空是非同步,若先送鍵再清空,晚到的清空會蓋掉遊戲剛複製的物品文字。
   */
  private async copyAndReadItem (focusOverlay: boolean, entry: ShortcutAction, combo: string, pressPosition: { x: number, y: number }, target?: ItemTextTarget, fromGamepad = false): Promise<void> {
    const armStart = Date.now()
    try {
      await this.clipboard.armItemRead()
    } catch (e) {
      // 準備失敗就放棄這次查價:剪貼簿可能還是舊物品(會被當成新複製),before 未知也無法還原
      console.warn('[shortcuts] 剪貼簿準備失敗,放棄這次查價', e)
      return
    }
    // 準備期間(讀 / 清空剪貼簿)使用者若放開 hold 鍵,keepModKeys 送出的會只剩單獨的複製鍵;延遲偏大時留下紀錄供實機判斷
    const armMs = Date.now() - armStart
    if (armMs >= 20) console.warn(`[shortcuts] 剪貼簿準備花了 ${armMs} ms`)

    const heldMods = heldCopyMods(entry, combo)
    console.log(`[shortcuts] 送出複製鍵 ${combo}(${this.game})`)
    // heldMods 照樣補一次 down:使用者可能在準備剪貼簿期間就放開,少了它遊戲會收到單獨的 C;還按著時等於按鍵重複,浮窗不會閃。
    // 之後一律由 releaseKeys(heldMods) 放開
    if (heldMods.length) pressKeysToCopyItemText(combo, [], heldMods)
    else pressKeysToCopyItemText(combo, entry.keepModKeys ? entry.shortcut.split(' + ').filter(key => isModKey(key)) : [])

    const poll = this.clipboard.pollItemText()
    this.refreshGameConfig() // 給下一次查價用:遊戲一直在前景時也能跟上改鍵
    // 手把觸發不切換焦點重送(2026-12-21 使用者回報:沒開背包時查價會跳回鍵盤介面 —— 游標下沒有物品 → 走到焦點切換,
    // activateOverlay 取消點擊穿透讓 PoE2 切回鍵盤介面;聊天輸入框的游標問題只有鍵盤會遇到)
    const refocus = fromGamepad ? Promise.resolve(false) : this.refocusOnMiss(poll, combo, heldMods, entry)
    let clipboard: string
    try {
      clipboard = await poll
      // 焦點切換到一半才讀到:等它把焦點還給遊戲,否則剛打開的面板會跟著收起
      // 重送時修飾鍵已全部放開,「按住鍵」的追蹤會失效 → 改用鎖定面板(不會一移動滑鼠就消失)
      if (await refocus) focusOverlay = true
      else releaseKeys(heldMods) // 面板要拿走焦點:先讓遊戲收到放開,免得 Alt / Ctrl 卡住
    } catch (e) {
      if (!(await refocus)) releaseKeys(heldMods)
      // 逾時 = 游標下沒有物品,靜默;其他錯誤(讀剪貼簿失敗)才記 log
      if (!(e instanceof Error && e.message.includes('timed out'))) console.warn('[shortcuts] 讀剪貼簿失敗', e)
      return
    }
    this.opts.areaTracker?.removeListeners()
    console.log(`[shortcuts] 讀到物品文字 ${clipboard.length} 字元,focusOverlay=${focusOverlay},游標 ${pressPosition.x},${pressPosition.y}`)
    this.opts.onItem(target ? { clipboard, position: pressPosition, focusOverlay, target } : { clipboard, position: pressPosition, focusOverlay })
    const { overlay } = this.opts
    if (focusOverlay && overlay?.wasUsedRecently) {
      overlay.assertOverlayActive(fromGamepad ? { mouse: false } : undefined)
    }
  }
}

/**
 * 送給遊戲的「複製物品文字」組合鍵。
 * - PoE1(3.29):Ctrl+C 一律是進階格式。
 * - PoE2:進階格式(含褻瀆詞綴的遊戲階層)要 Ctrl + 顯示進階詞綴鍵(預設 Alt)+ C,與 EE2 相同;空字串 = 遊戲裡沒有可用的鍵。
 * `C` 一律放最後(顯示進階詞綴鍵要先按住)。
 */
export function copyItemHotkey (game: GameId, showModsKey = DEFAULT_SHOW_MODS_KEY): string {
  if (game !== 'poe2' || !showModsKey) return 'Ctrl + C'
  const keys = mergeTwoHotkeys('Ctrl + C', showModsKey).split(' + ').filter(key => key !== 'C')
  return [...keys, 'C'].join(' + ')
}

/**
 * 鎖定熱鍵的修飾鍵都是複製鍵要用的(PoE2:Ctrl+Alt+D → Ctrl+Alt+C)→ 沿用使用者按住的,不放開重按:
 * Alt 放開又按下會讓遊戲的物品浮窗在一般 / 進階格式之間閃(2026-12-13 使用者實測)。
 * 回傳沿用的修飾鍵;空陣列 = 照舊先全部放開。
 */
function heldCopyMods (entry: ShortcutAction, combo: string): string[] {
  if (process.platform === 'darwin' || entry.keepModKeys || entry.action.type !== 'copy-item') return []
  const comboKeys = combo.split(' + ')
  const mods = entry.shortcut.split(' + ').filter(key => isModKey(key))
  return mods.every(key => comboKeys.includes(key)) ? mods : []
}

function releaseKeys (keys: string[]) {
  for (const key of [...keys].reverse()) uIOhook.keyToggle(UiohookKey[key as UiohookKeyT], 'up')
}

/**
 * 「按住 Ctrl 查價」(keepModKeys)重送複製鍵時,使用者的手是否還按著修飾鍵。還按著就不能送出放開,
 * 否則系統認為 Ctrl 已放開,同一次按住期間的下一次查價、Ctrl + 點擊都會失效。
 * 掛鉤啟動時會讀真實的按鍵狀態,之後每個鍵盤事件都帶目前的修飾鍵;啟動後補送一次主鍵放開(熱鍵觸發時已放開)取得第一個事件。
 * 沒收到事件(掛鉤開不起來)= 當作沒按著,照舊全部放開。
 */
function trackHeldKeys (gate: Pick<UiohookGate, 'acquire' | 'release'>, entry: ShortcutAction) {
  const keys = entry.shortcut.split(' + ')
  const mods = entry.keepModKeys ? keys.filter(key => isModKey(key)) : []
  let held: string[] = []
  let started = false
  const onKey = (e: { ctrlKey: boolean, altKey: boolean, shiftKey: boolean }) => {
    held = mods.filter(key => key === 'Ctrl' ? e.ctrlKey : key === 'Alt' ? e.altKey : key === 'Shift' && e.shiftKey)
  }
  return {
    start: () => {
      if (started || !mods.length) return
      started = true
      uIOhook.on('keydown', onKey)
      uIOhook.on('keyup', onKey)
      gate.acquire()
      releaseKeys(keys.filter(key => !isModKey(key)))
    },
    held: () => held,
    stop: () => {
      if (!started) return
      started = false
      uIOhook.off('keydown', onKey)
      uIOhook.off('keyup', onKey)
      gate.release()
    }
  }
}

/** `pressedModKeys`:已按著、不必再按;`keepDown`:照樣按下但不放開 */
function pressKeysToCopyItemText (combo: string, pressedModKeys: string[] = [], keepDown: string[] = []) {
  let keys = combo.split(' + ')
  keys = keys.filter(key => key !== 'C')
  if (process.platform !== 'darwin') {
    // On non-Mac platforms, don't toggle keys that are already being pressed.
    keys = keys.filter(key => !pressedModKeys.includes(key))
  }

  for (const key of keys) {
    uIOhook.keyToggle(UiohookKey[key as UiohookKeyT], 'down')
  }

  // finally press `C` to copy text
  uIOhook.keyTap(UiohookKey.C)

  keys.reverse()
  for (const key of keys) {
    if (keepDown.includes(key)) continue
    uIOhook.keyToggle(UiohookKey[key as UiohookKeyT], 'up')
  }
}
