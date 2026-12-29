/**
 * 設定頁的熱鍵衝突表(純函式;`renderer/test/chat-commands.test.ts` 測)。
 * 與 main `shortcut-actions.ts` 同一套規則:依註冊順序先到先得(查價 → 鎖定 → overlay → 褻瀆暫停 / 褻瀆框選 / 符文暫停 / 符文框選(PoE2)
 * 或倉庫價格暫停 / 倉庫框選(PoE1,2026-10-14)→ 聊天指令 → 倉庫搜尋),
 * 重複的後者不註冊;遊戲保留鍵(`ipc/reserved-hotkeys.ts`)一律不註冊。熱鍵總表、倉庫 / 聊天指令分頁、正則書籤共用。
 * 例外(第 16 步):褻瀆暫停(`ocr`)與符文暫停(`runeshape`)相同 → main 合併成一個 `scan-toggle-both`,
 * 兩欄都標 `shared`(不是重複,設定頁顯示「與…共用,一次切換兩者」);只有兩欄都會註冊時才成立(條件同 `hotkeySlots`)。
 * 第 33 步:倉庫搜尋之後是正則書籤快速面板(`regexQuick`)與書籤個別熱鍵(`rxbm:<書籤索引>`,只列目前遊戲的;順序同 main)。
 * 相對路徑匯入(renderer vitest 不載別名)。
 */
import { hotkeyToString, mergeTwoHotkeys } from '../../../../ipc/KeyToCode'
import { isGameReservedHotkey } from '../../../../ipc/reserved-hotkeys'

/** 同 main 的 normalizeHotkey(`Ctrl+D` / `ctrl + d` → `Ctrl + D`) */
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

export interface HotkeySlot {
  /** `quick` / `locked` / `overlay` / `ocr` / `region` / `runeshape` / `runeRegion` / `stashToggle` / `stashRegion` / `cmd:<i>` / `stash:<i>` / `regexQuick` / `rxbm:<書籤索引>` */
  id: string
  hotkey: string
}

export interface HotkeyConfigLike {
  hotkey: string
  hotkeyHold: string
  hotkeyLocked: string
  overlayKey: string
  game: 'poe1' | 'poe2'
  hotkeyOcrReveal: string
  hotkeyOcrRegion: string
  hotkeyRuneshapeToggle: string
  hotkeyRuneshapeRegion?: string
  /** 2026-12-28:PoE2 祭祀面板重新辨識(功能開著才註冊) */
  hotkeyRitualRefresh?: string
  ritualPricesEnabled?: boolean
  revealAutoEnabled?: boolean
  runeshapeEnabled?: boolean
  /** 2026-10-14:PoE1 倉庫價格暫停 / 繼續、框選倉庫 OCR 區域(預設空) */
  hotkeyStashToggle?: string
  hotkeyStashRegion?: string
  /** 倉庫價格開著(省略 = 開;熱鍵不看這個:關著時按下 = 啟動) */
  stashPricesEnabled?: boolean
  commands: Array<{ text: string, hotkey: string }>
  stashSearch: Array<{ text: string, hotkey: string }>
  /** 第 33 步:正則書籤快速面板熱鍵 */
  hotkeyRegexQuick?: string
  /** 第 33 步:書籤個別熱鍵(全部遊戲;這裡只取 `game` = 目前遊戲的) */
  regexBookmarkHotkeys?: Array<{ index: number, name: string, game: string, hotkey: string }>
  /** 2026-11-09:物品開 poedb、計時器(計時器在 `timerDisplay` off 時 main 不註冊) */
  hotkeyPoedb?: string
  hotkeyWiki?: string
  /** 2026-11-18:PoE1 地圖詞綴檢查(只在 overlay + PoE1) */
  hotkeyMapCheck?: string
  hotkeyTimerToggle?: string
  hotkeyTimerReset?: string
  hotkeyTimerPause?: string
  hotkeyTimerUndo?: string
  hotkeyTimerSkip?: string
  timerDisplay?: string
  /** 2026-12-06 章節助手(只 PoE1;開著才註冊) */
  campaignGuide?: { enabled: boolean }
  hotkeyGuidePrev?: string
  hotkeyGuideNext?: string
  hotkeyGuideToggle?: string
}

/**
 * 依 main 的註冊順序列出會註冊的熱鍵欄位(條件同 `buildShortcutActions`:PoE1 沒有 OCR / 符文那四個、改為倉庫價格兩個;
 * 褻瀆暫停鍵要自動辨識開著、符文暫停鍵要符文塑形開著;文字空白的指令不註冊,不列入)
 */
export function hotkeySlots (c: HotkeyConfigLike): HotkeySlot[] {
  const slots: HotkeySlot[] = [
    { id: 'quick', hotkey: mergeTwoHotkeys(normalizeHotkey(c.hotkeyHold), normalizeHotkey(c.hotkey)) },
    { id: 'locked', hotkey: c.hotkeyLocked },
    { id: 'poedb', hotkey: c.hotkeyPoedb ?? '' },
    { id: 'wiki', hotkey: c.hotkeyWiki ?? '' },
    { id: 'overlay', hotkey: c.overlayKey }
  ]
  if (c.game === 'poe2') {
    if (c.revealAutoEnabled !== false) slots.push({ id: 'ocr', hotkey: c.hotkeyOcrReveal })
    slots.push({ id: 'region', hotkey: c.hotkeyOcrRegion })
    if (c.runeshapeEnabled) slots.push({ id: 'runeshape', hotkey: c.hotkeyRuneshapeToggle })
    slots.push({ id: 'runeRegion', hotkey: c.hotkeyRuneshapeRegion ?? '' })
    if (c.ritualPricesEnabled !== false) slots.push({ id: 'ritualRefresh', hotkey: c.hotkeyRitualRefresh ?? '' })
  } else {
    slots.push({ id: 'map-check', hotkey: c.hotkeyMapCheck ?? '' })
    slots.push({ id: 'stashToggle', hotkey: c.hotkeyStashToggle ?? '' })
    slots.push({ id: 'stashRegion', hotkey: c.hotkeyStashRegion ?? '' })
  }
  c.commands.forEach((x, i) => { if (x.text.trim()) slots.push({ id: `cmd:${i}`, hotkey: x.hotkey }) })
  c.stashSearch.forEach((x, i) => { if (x.text.trim()) slots.push({ id: `stash:${i}`, hotkey: x.hotkey }) })
  slots.push({ id: 'regexQuick', hotkey: c.hotkeyRegexQuick ?? '' })
  for (const b of c.regexBookmarkHotkeys ?? []) {
    if (b.game === c.game && b.hotkey.trim()) slots.push({ id: `rxbm:${b.index}`, hotkey: b.hotkey })
  }
  if (c.timerDisplay !== 'off') {
    slots.push({ id: 'timerToggle', hotkey: c.hotkeyTimerToggle ?? '' })
    slots.push({ id: 'timerReset', hotkey: c.hotkeyTimerReset ?? '' })
    slots.push({ id: 'timerPause', hotkey: c.hotkeyTimerPause ?? '' })
    slots.push({ id: 'timerUndo', hotkey: c.hotkeyTimerUndo ?? '' })
    slots.push({ id: 'timerSkip', hotkey: c.hotkeyTimerSkip ?? '' })
  }
  if (c.campaignGuide?.enabled) {
    slots.push({ id: 'guidePrev', hotkey: c.hotkeyGuidePrev ?? '' })
    slots.push({ id: 'guideNext', hotkey: c.hotkeyGuideNext ?? '' })
    slots.push({ id: 'guideToggle', hotkey: c.hotkeyGuideToggle ?? '' })
  }
  return slots.map(s => ({ id: s.id, hotkey: s.hotkey ? normalizeHotkey(s.hotkey) : '' }))
}

export type HotkeyIssue = { kind: 'reserved', key: string } | { kind: 'duplicate', key: string, with: string } |
  /** 第 16 步:褻瀆 / 符文暫停鍵相同 → 合併(不是問題,只是提示) */
  { kind: 'shared', key: string, with: string }

/** 可以共用同一個熱鍵、合併成一個動作的一對欄位(main `scan-toggle-both`) */
const SHARED_PAIR: Readonly<Record<string, string>> = { ocr: 'runeshape', runeshape: 'ocr' }

/** 每個欄位的問題(沒有問題不在表裡) */
export function hotkeyIssues (slots: HotkeySlot[]): Map<string, HotkeyIssue> {
  const out = new Map<string, HotkeyIssue>()
  const owner = new Map<string, string>()
  for (const s of slots) {
    if (!s.hotkey) continue
    if (isGameReservedHotkey(s.hotkey)) { out.set(s.id, { kind: 'reserved', key: s.hotkey }); continue }
    const first = owner.get(s.hotkey)
    if (first && SHARED_PAIR[first] === s.id) {
      out.set(first, { kind: 'shared', key: s.hotkey, with: s.id })
      out.set(s.id, { kind: 'shared', key: s.hotkey, with: first })
    } else if (first) out.set(s.id, { kind: 'duplicate', key: s.hotkey, with: first })
    else owner.set(s.hotkey, s.id)
  }
  return out
}

/**
 * 衝突對象的顯示名稱(i18n 鍵;`useHotkeyIssues` 的「與「X」重複」)。每個固定 slot id 都要有(守門 `renderer/test/hotkey-slot-labels.test.ts`);
 * 動態列(`cmd:` / `stash:` / `rxbm:`)顯示指令 / 書籤文字。文字與熱鍵總表(`hotkey-table.ts`)同一組鍵。
 */
export const SLOT_LABEL: Readonly<Record<string, string>> = {
  quick: 'ppz.hotkey',
  locked: 'ppz.hotkey_locked',
  overlay: 'ppz.overlay_key',
  ocr: 'ppz.scan.slot_reveal_pause',
  region: 'ppz.scan.slot_reveal_region',
  runeshape: 'ppz.scan.slot_rune_pause',
  runeRegion: 'ppz.scan.slot_rune_region',
  ritualRefresh: 'ppz.scan.slot_ritual_refresh',
  stashToggle: 'ppz.scan.slot_stash_pause',
  stashRegion: 'ppz.scan.slot_stash_region',
  regexQuick: 'ppz.regex.quick_hotkey',
  poedb: 'ppz.hk.poedb',
  wiki: 'ppz.hk.wiki',
  'map-check': 'ppz.hk.map_check',
  timerToggle: 'ppz.hk.timer_toggle',
  timerReset: 'ppz.hk.timer_reset',
  timerPause: 'ppz.hk.timer_pause',
  timerUndo: 'ppz.hk.timer_undo',
  timerSkip: 'ppz.hk.timer_skip'
}
