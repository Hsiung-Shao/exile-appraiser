/**
 * exile-appraiser(WP-S2):熱鍵 → 動作表(純函式,不 import electron / uiohook;`main/test/shortcut-actions.test.ts` 測)。
 * 原本在 `Shortcuts.ts` 的 `updateActions` 內;`Shortcuts` 仍負責 globalShortcut 註冊與觸發。
 */
import { hotkeyToString, isModKey, mergeTwoHotkeys } from '@ipc/KeyToCode'
import { isGameReservedHotkey } from '@ipc/reserved-hotkeys'
import type { GameId, HostConfigForMain, ItemTextTarget, WindowMode } from '@ipc/types'

export interface ShortcutAction {
  shortcut: string
  keepModKeys: boolean
  action:
  | { type: 'copy-item', focusOverlay: boolean, target?: ItemTextTarget } | { type: 'toggle-overlay' } | { type: 'ocr-reveal' } | { type: 'ocr-region' } | { type: 'runeshape-toggle' }
  /** 2026-10-01:框選符文塑形面板區域(renderer 開同一個框選層,target = runeshape) */
  | { type: 'runeshape-region' }
  /** 2026-10-14:PoE1 倉庫價格暫停 / 繼續、框選倉庫 OCR 區域(renderer 開框選層,target = stash);兩者都不送按鍵 */
  | { type: 'stash-toggle' } | { type: 'stash-region' }
  /** 2026-10-01(移植 APT):聊天指令 / 倉庫搜尋 —— 會對遊戲送出按鍵(main/src/text-box.ts) */
  | { type: 'paste-in-chat', text: string, send: boolean } | { type: 'stash-search', text: string }
  /** 第 16 步:`hotkeyOcrReveal` 與 `hotkeyRuneshapeToggle` 相同且兩者都會註冊 → 合併成一個動作,一次切換兩個辨識(`nextScanPaused`) */
  | { type: 'scan-toggle-both' }
  /** 第 33 步:叫出正則書籤快速面板(overlay 取得焦點;不送按鍵) */
  | { type: 'regex-quick' }
  /** 第 33 步:正則書籤個別熱鍵(renderer 算出字串後經 `regex-paste` 送 Ctrl+F → 貼上 → Enter) */
  | { type: 'regex-bookmark', index: number, name: string, game: GameId }
  /** 2026-11-09(移植 APT 碼表):計時器開始 / 暫停、歸零(renderer `timer-action`;不送按鍵) */
  | { type: 'timer-toggle' } | { type: 'timer-reset' }
  /** 2026-11-10 speedrun:暫停 / 撤銷分段 / 跳過分段 */
  | { type: 'timer-pause' } | { type: 'timer-undo' } | { type: 'timer-skip' }
  /** 2026-12-06 章節助手:上一區 / 下一區 / 縮小或展開小卡(renderer `guide-action`;不送按鍵) */
  | { type: 'guide-prev' } | { type: 'guide-next' } | { type: 'guide-toggle' }
}

/**
 * 2026-12-21 手把熱鍵(gamepad.ts):手把動作對應到哪一個已註冊的動作。手把觸發時鍵盤沒有按著任何鍵 →
 * 回傳的動作清掉 `shortcut` 與 `keepModKeys`(複製鍵完整按下再放開,不沿用「按住的修飾鍵」)。找不到(例如視窗模式沒有懸浮選單)= null。
 */
export function gamepadEntry (actions: ShortcutAction[], action: 'price' | 'priceLocked' | 'menu'): ShortcutAction | null {
  const hit = actions.find(a => action === 'menu'
    ? a.action.type === 'toggle-overlay'
    : a.action.type === 'copy-item' && a.action.target == null && a.action.focusOverlay === (action === 'priceLocked'))
  return hit ? { ...hit, shortcut: '', keepModKeys: false } : null
}

/** 聊天指令 / 倉庫搜尋最多各幾條(設定檔被手改成超大陣列時不註冊一大堆熱鍵) */
export const MAX_TEXT_ACTIONS = 50

/** 設定檔可能寫 `Ctrl+D` / `ctrl + d`;統一成 APT 的 `Ctrl + D`。 */
export function normalizeHotkey (hotkey: string): string {
  const keys = hotkey.split('+').map(s => s.trim()).filter(Boolean)
    .map(k => {
      const lower = k.toLowerCase()
      if (lower === 'ctrl' || lower === 'control') return 'Ctrl'
      if (lower === 'alt') return 'Alt'
      if (lower === 'shift') return 'Shift'
      return k.length === 1 ? k.toUpperCase() : k
    })
  return hotkeyToString(keys)
}

type ActionCfg = Pick<HostConfigForMain, 'hotkey' | 'hotkeyHold' | 'hotkeyLocked' | 'overlayKey' | 'game' | 'hotkeyOcrReveal' | 'hotkeyOcrRegion'> &
  Partial<Pick<HostConfigForMain, 'runeshapeEnabled' | 'hotkeyRuneshapeToggle' | 'hotkeyRuneshapeRegion' | 'revealAutoEnabled' | 'commands' | 'stashSearch' |
  'hotkeyRegexQuick' | 'regexBookmarkHotkeys' | 'hotkeyStashToggle' | 'hotkeyStashRegion' | 'stashPricesEnabled' |
  'hotkeyPoedb' | 'hotkeyWiki' | 'hotkeyMapCheck' | 'hotkeyTimerToggle' | 'hotkeyTimerReset' | 'timerDisplay' | 'hotkeyTimerPause' | 'hotkeyTimerUndo' | 'hotkeyTimerSkip' |
  'campaignGuide' | 'hotkeyGuidePrev' | 'hotkeyGuideNext' | 'hotkeyGuideToggle'>>

/**
 * 依設定組出要註冊的熱鍵(先到先得;空字串 / 重複 / 遊戲保留的不註冊)。
 * - 遊戲保留鍵(`ipc/reserved-hotkeys.ts`:Ctrl+C/V/A/F、Ctrl+Enter、Home、Delete、Enter、方向鍵、PoE2 的 Ctrl+Alt+C)一律不註冊
 *   (APT 同規則;聊天指令會送出這些鍵,註冊了會觸發自己)。
 * - 聊天指令(`paste-in-chat`)與倉庫搜尋(`stash-search`):兩個遊戲都有,**只在 overlay 模式**(熱鍵只在遊戲前景時註冊;
 *   window 模式熱鍵一律註冊,會把字打進別的程式)。文字空白的不註冊。
 * - 查價兩個動作一律有;overlay 模式多 `toggle-overlay`。
 * - WP-S / WP-S2:`ocr-reveal`、`ocr-region` 只在 overlay + PoE2、熱鍵非空時註冊(要 overlay 才有地方疊徽章 / 框選層)。
 *   2026-10-01 起 `ocr-reveal` = 暫停 / 繼續褻瀆自動辨識,另外要 `revealAutoEnabled`(省略 = 開)。
 * - WP-R2:`runeshape-toggle`(符文塑形自動查價暫停 / 繼續)另外要 `runeshapeEnabled`。
 *   2026-10-01:`runeshape-region`(框選符文塑形面板,`hotkeyRuneshapeRegion` 預設空)註冊條件同 `ocr-region`(不看是否啟用,
 *   關著時也能先框好區域)。
 * - 第 16 步:`ocr-reveal` 與 `runeshape-toggle` 兩者都成立且熱鍵正規化後相同 → 合併成一個 `scan-toggle-both`(放在 `ocr-reveal` 的位置,
 *   不算重複);只有一個成立時照舊是單一動作。與其他熱鍵重複的規則不變(先到先得)。
 *   「遊戲在前景才註冊」由 `Shortcuts` 的 active-change 處理(對所有動作一樣)。
 * - 2026-10-14:PoE1 `stash-toggle`(倉庫價格啟動 / 暫停,`hotkeyStashToggle` 預設空;**不看 `stashPricesEnabled`**:關著時按下 = 啟動,見 `stashHotkeyAction`)、
 *   `stash-region`(框選倉庫 OCR 區域,`hotkeyStashRegion` 預設空;不看是否啟用)只在 overlay + PoE1 註冊,位置同 PoE2 的辨識熱鍵。
 * - 第 33 步:倉庫搜尋之後是正則書籤快速面板(`hotkeyRegexQuick`,預設空)與書籤個別熱鍵(`regexBookmarkHotkeys`,只取 `game` = 目前遊戲的,
 *   依書籤順序);兩者**只在 overlay 模式**(同聊天指令:會對遊戲送鍵 / 要 overlay 才有面板可畫)。
 */
/**
 * 倉庫價格熱鍵按下:功能關著(`stashPricesEnabled === false`)= 啟動(通知 renderer 開啟設定;熱鍵顯示模式另外 arm);
 * 開著:`auto`(省略)= 暫停 / 繼續切換,`hotkey`(2026-10-15 熱鍵顯示模式)= 顯示 / 收起(`StashScan.hotkeyPress`)
 */
export function stashHotkeyAction (enabled: boolean | undefined, mode: 'auto' | 'hotkey' = 'auto'): 'enable' | 'toggle' | 'show-hide' {
  if (enabled === false) return 'enable'
  return mode === 'hotkey' ? 'show-hide' : 'toggle'
}

export function buildShortcutActions (cfg: ActionCfg, mode: WindowMode): ShortcutAction[] {
  const quick = mergeTwoHotkeys(normalizeHotkey(cfg.hotkeyHold), normalizeHotkey(cfg.hotkey))
  const locked = normalizeHotkey(cfg.hotkeyLocked)
  const overlayKey = normalizeHotkey(cfg.overlayKey)
  const actions: ShortcutAction[] = [
    { shortcut: quick, keepModKeys: true, action: { type: 'copy-item', focusOverlay: false } },
    { shortcut: locked, keepModKeys: false, action: { type: 'copy-item', focusOverlay: true } }
  ]
  // 2026-11-09:物品開 poedb(走查價同一條複製路徑,renderer 依 target 改開網頁)
  if (cfg.hotkeyPoedb) {
    actions.push({ shortcut: normalizeHotkey(cfg.hotkeyPoedb), keepModKeys: false, action: { type: 'copy-item', focusOverlay: false, target: 'poedb' } })
  }
  // 2026-11-13:物品開 wiki(同一條路,target 不同)
  if (cfg.hotkeyWiki) {
    actions.push({ shortcut: normalizeHotkey(cfg.hotkeyWiki), keepModKeys: false, action: { type: 'copy-item', focusOverlay: false, target: 'wiki' } })
  }
  if (mode === 'overlay') {
    actions.push({ shortcut: overlayKey, keepModKeys: false, action: { type: 'toggle-overlay' } })
    // 2026-11-18(移植 APT map-check):PoE1 地圖詞綴檢查;overlay 取得焦點(要點詞綴改標記)
    if (cfg.game === 'poe1' && cfg.hotkeyMapCheck) {
      actions.push({ shortcut: normalizeHotkey(cfg.hotkeyMapCheck), keepModKeys: false, action: { type: 'copy-item', focusOverlay: true, target: 'map-check' } })
    }
    if (cfg.game === 'poe2') {
      const revealOn = Boolean(cfg.hotkeyOcrReveal) && cfg.revealAutoEnabled !== false
      const runeOn = Boolean(cfg.runeshapeEnabled && cfg.hotkeyRuneshapeToggle)
      const merged = revealOn && runeOn && normalizeHotkey(cfg.hotkeyOcrReveal) === normalizeHotkey(cfg.hotkeyRuneshapeToggle ?? '')
      if (revealOn) {
        actions.push({ shortcut: normalizeHotkey(cfg.hotkeyOcrReveal), keepModKeys: false, action: { type: merged ? 'scan-toggle-both' : 'ocr-reveal' } })
      }
      if (cfg.hotkeyOcrRegion) {
        actions.push({ shortcut: normalizeHotkey(cfg.hotkeyOcrRegion), keepModKeys: false, action: { type: 'ocr-region' } })
      }
      // WP-R2:符文塑形自動查價「暫停 / 繼續」只在功能開著時註冊(預設空 = 不註冊)
      if (runeOn && !merged) {
        actions.push({ shortcut: normalizeHotkey(cfg.hotkeyRuneshapeToggle ?? ''), keepModKeys: false, action: { type: 'runeshape-toggle' } })
      }
      if (cfg.hotkeyRuneshapeRegion) {
        actions.push({ shortcut: normalizeHotkey(cfg.hotkeyRuneshapeRegion), keepModKeys: false, action: { type: 'runeshape-region' } })
      }
    } else {
      // 2026-10-14:PoE1 倉庫價格(暫停熱鍵只在功能開著時註冊;框選不看)
      if (cfg.hotkeyStashToggle) {
        actions.push({ shortcut: normalizeHotkey(cfg.hotkeyStashToggle), keepModKeys: false, action: { type: 'stash-toggle' } })
      }
      if (cfg.hotkeyStashRegion) {
        actions.push({ shortcut: normalizeHotkey(cfg.hotkeyStashRegion), keepModKeys: false, action: { type: 'stash-region' } })
      }
    }
    for (const c of (cfg.commands ?? []).slice(0, MAX_TEXT_ACTIONS)) {
      if (c && typeof c.hotkey === 'string' && c.hotkey && typeof c.text === 'string' && c.text.trim()) {
        actions.push({ shortcut: normalizeHotkey(c.hotkey), keepModKeys: false, action: { type: 'paste-in-chat', text: c.text.trim(), send: c.send !== false } })
      }
    }
    for (const s of (cfg.stashSearch ?? []).slice(0, MAX_TEXT_ACTIONS)) {
      if (s && typeof s.hotkey === 'string' && s.hotkey && typeof s.text === 'string' && s.text.trim()) {
        actions.push({ shortcut: normalizeHotkey(s.hotkey), keepModKeys: false, action: { type: 'stash-search', text: s.text.trim() } })
      }
    }
    if (cfg.hotkeyRegexQuick) {
      actions.push({ shortcut: normalizeHotkey(cfg.hotkeyRegexQuick), keepModKeys: false, action: { type: 'regex-quick' } })
    }
    for (const b of regexBookmarkHotkeysFor(cfg)) {
      actions.push({ shortcut: normalizeHotkey(b.hotkey), keepModKeys: false, action: { type: 'regex-bookmark', index: b.index, name: b.name, game: b.game } })
    }
    if (cfg.timerDisplay !== 'off') {
      if (cfg.hotkeyTimerToggle) actions.push({ shortcut: normalizeHotkey(cfg.hotkeyTimerToggle), keepModKeys: false, action: { type: 'timer-toggle' } })
      if (cfg.hotkeyTimerReset) actions.push({ shortcut: normalizeHotkey(cfg.hotkeyTimerReset), keepModKeys: false, action: { type: 'timer-reset' } })
      if (cfg.hotkeyTimerPause) actions.push({ shortcut: normalizeHotkey(cfg.hotkeyTimerPause), keepModKeys: false, action: { type: 'timer-pause' } })
      if (cfg.hotkeyTimerUndo) actions.push({ shortcut: normalizeHotkey(cfg.hotkeyTimerUndo), keepModKeys: false, action: { type: 'timer-undo' } })
      if (cfg.hotkeyTimerSkip) actions.push({ shortcut: normalizeHotkey(cfg.hotkeyTimerSkip), keepModKeys: false, action: { type: 'timer-skip' } })
    }
    // 2026-12-06 章節助手(PoE1 / PoE2)
    if (cfg.campaignGuide === true) {
      if (cfg.hotkeyGuidePrev) actions.push({ shortcut: normalizeHotkey(cfg.hotkeyGuidePrev), keepModKeys: false, action: { type: 'guide-prev' } })
      if (cfg.hotkeyGuideNext) actions.push({ shortcut: normalizeHotkey(cfg.hotkeyGuideNext), keepModKeys: false, action: { type: 'guide-next' } })
      if (cfg.hotkeyGuideToggle) actions.push({ shortcut: normalizeHotkey(cfg.hotkeyGuideToggle), keepModKeys: false, action: { type: 'guide-toggle' } })
    }
  }
  const seen = new Set<string>()
  return actions.filter(a => {
    if (!a.shortcut || seen.has(a.shortcut) || isGameReservedHotkey(a.shortcut)) return false
    seen.add(a.shortcut)
    return true
  })
}

/** 第 33 步:目前遊戲的書籤熱鍵(形狀不對 / 空白 / 另一遊戲的不算;最多 `MAX_TEXT_ACTIONS` 筆) */
export function regexBookmarkHotkeysFor (cfg: Pick<ActionCfg, 'game' | 'regexBookmarkHotkeys'>): Array<{ index: number, name: string, game: GameId, hotkey: string }> {
  const out: Array<{ index: number, name: string, game: GameId, hotkey: string }> = []
  for (const b of (cfg.regexBookmarkHotkeys ?? [])) {
    if (!b || typeof b.hotkey !== 'string' || !b.hotkey.trim() || b.game !== cfg.game) continue
    if (typeof b.index !== 'number' || !Number.isInteger(b.index) || b.index < 0 || typeof b.name !== 'string') continue
    out.push({ index: b.index, name: b.name, game: b.game, hotkey: b.hotkey })
    if (out.length >= MAX_TEXT_ACTIONS) break
  }
  return out
}

/** 設定裡被當成遊戲保留鍵而不註冊的熱鍵(log / 設定頁提示用) */
export function reservedShortcuts (cfg: ActionCfg): string[] {
  const all = [
    mergeTwoHotkeys(normalizeHotkey(cfg.hotkeyHold), normalizeHotkey(cfg.hotkey)), cfg.hotkeyLocked, cfg.overlayKey, cfg.hotkeyOcrReveal, cfg.hotkeyOcrRegion,
    cfg.hotkeyRuneshapeToggle ?? '', cfg.hotkeyRuneshapeRegion ?? '', cfg.hotkeyStashToggle ?? '', cfg.hotkeyStashRegion ?? '', ...(cfg.commands ?? []).map(c => c?.hotkey ?? ''), ...(cfg.stashSearch ?? []).map(s => s?.hotkey ?? ''),
    cfg.hotkeyRegexQuick ?? '', ...regexBookmarkHotkeysFor(cfg).map(b => b.hotkey),
    cfg.hotkeyPoedb ?? '', cfg.hotkeyWiki ?? '', cfg.hotkeyMapCheck ?? '', cfg.hotkeyTimerToggle ?? '', cfg.hotkeyTimerReset ?? '',
    cfg.hotkeyTimerPause ?? '', cfg.hotkeyTimerUndo ?? '', cfg.hotkeyTimerSkip ?? '', cfg.hotkeyGuidePrev ?? '', cfg.hotkeyGuideNext ?? '', cfg.hotkeyGuideToggle ?? ''
  ]
  return [...new Set(all.filter(Boolean).map(k => normalizeHotkey(k)).filter(isGameReservedHotkey))]
}

/**
 * 依序按下複製鍵 `combo` 時會不會湊成已註冊的熱鍵(`heldMods` = 使用者仍按著的修飾鍵)。回傳被湊成的熱鍵,沒有 → null。
 * 例:遊戲的顯示進階詞綴鍵設成 F8,而 Ctrl + F8 是本程式的熱鍵。
 */
export function ownShortcutHitBy (combo: string, heldMods: string[], actions: ShortcutAction[]): string | null {
  const keys = combo.split(' + ')
  const mods = [...heldMods, ...keys.filter(isModKey)]
  for (const key of keys.filter(k => !isModKey(k))) {
    const pressed = hotkeyToString([...mods, key])
    if (actions.some(a => a.shortcut === pressed)) return pressed
  }
  return null
}

/** 兩份動作清單(熱鍵字串 + 動作內容 + keepModKeys)完全相同 → true。設定頁每打一個字都會送 host-config,相同就不必重註冊全域熱鍵。 */
export function sameShortcutActions (a: ShortcutAction[], b: ShortcutAction[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * 第 16 步:合併熱鍵(`scan-toggle-both`)按下後,參與的辨識要變成的暫停狀態。
 * `paused` = 參與的各功能目前是否被使用者暫停;任一個在執行 → 全部暫停(true);全部暫停 → 全部繼續(false)。
 * 空陣列 → 不動作(null)。
 */
export function nextScanPaused (paused: boolean[]): boolean | null {
  if (paused.length === 0) return null
  return !paused.every(Boolean)
}

/** uiohook 鍵盤事件裡診斷用得到的欄位 */
export interface HookKeyState { keycode: number, ctrlKey: boolean, altKey: boolean, shiftKey: boolean, metaKey: boolean }

/**
 * 診斷(2026-11-16,使用者回報「有時按了熱鍵沒有彈出查價視窗」):全域掛鉤看到的按鍵是不是某個查價熱鍵的主鍵。
 * 是 → 回那個熱鍵與「多按 / 少按」的修飾鍵(全域熱鍵要修飾鍵完全相符才會觸發;多出來的多半是卡住的修飾鍵)。
 * 少按修飾鍵的不算(那只是打字 / 移動時按到主鍵);修飾鍵相符的優先,否則回多按最少的那個。`codeOf` = 鍵名 → uiohook keycode。
 */
export function matchCopyHotkey (actions: ShortcutAction[], e: HookKeyState, codeOf: (key: string) => number | undefined): { shortcut: string, extra: string[], missing: string[] } | null {
  const held = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta'].filter(Boolean) as string[]
  let best: { shortcut: string, extra: string[], missing: string[] } | null = null
  for (const a of actions) {
    if (a.action.type !== 'copy-item') continue
    const keys = a.shortcut.split(' + ')
    const mods: string[] = keys.filter(isModKey)
    const main = keys.find(k => !mods.includes(k))
    if (main == null || codeOf(main) !== e.keycode || mods.some(k => !held.includes(k))) continue
    const hit = { shortcut: a.shortcut, extra: held.filter(k => !mods.includes(k)), missing: [] }
    if (!best || hit.extra.length < best.extra.length) best = hit
  }
  return best
}
