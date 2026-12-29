/**
 * 第 39 步:設定 › 熱鍵(總表)的列(純函式;`renderer/test/settings-ia.test.ts` 測涵蓋 `hotkey-conflicts.ts` 的全部欄位)。
 * - 依功能分組:查價 / 設定選單 / 自動辨識(PoE1 倉庫價格、PoE2 褻瀆 / 符文)/ 倉庫搜尋 / 正則。
 * - `edit` 列在總表直接編輯(綁 `field` 設定鍵);`ref` 列唯讀,點了跳到 `tab` 那一頁編輯
 *   (倉庫搜尋、個別正則書籤的熱鍵與項目綁在一起,留在各自頁面)。
 * - 聊天指令熱鍵**不列在總表**(2026-10-14 使用者裁定,推翻 2026-10-05 的 `cmd` 列):只在「聊天指令」頁編輯;
 *   衝突檢查(`hotkey-conflicts.ts` `hotkeySlots`)仍涵蓋聊天指令。
 * - 條件同 main `buildShortcutActions`:只有查價兩個熱鍵在 window 模式也會註冊;其餘只在 overlay 模式,
 *   自動辨識組:PoE2 = 褻瀆 / 符文四個,PoE1 = 倉庫價格暫停 / 框選兩個(2026-10-14)。
 * - 列 id 與 `hotkey-conflicts.ts` 的 slot id 相同,衝突 / 保留鍵 / 被佔用提示直接用 `useHotkeyIssues().issueText(id, hotkey)`。
 * - 2026-11-18 設定重整:組的 `tab` = 該功能頁(總表組標題旁「到 … ›」;功能頁頂端另有唯讀的「這頁的熱鍵」,PageHotkeys.vue)。
 * 相對路徑匯入(renderer vitest 不載別名)。
 */
import type { SettingsTabId } from '../../../../ipc/types'
import type { HotkeyConfigLike } from './hotkey-conflicts'

/** 總表直接編輯的設定鍵 */
export type HotkeyField = 'hotkey' | 'hotkeyLocked' | 'overlayKey' | 'hotkeyOcrReveal' | 'hotkeyOcrRegion' |
  'hotkeyRuneshapeToggle' | 'hotkeyRuneshapeRegion' | 'hotkeyRitualRefresh' | 'hotkeyRegexQuick' | 'hotkeyStashToggle' | 'hotkeyStashRegion' |
  'hotkeyPoedb' | 'hotkeyWiki' | 'hotkeyMapCheck' | 'hotkeyTimerToggle' | 'hotkeyTimerReset' | 'hotkeyTimerPause' | 'hotkeyTimerUndo' | 'hotkeyTimerSkip' |
  'hotkeyGuidePrev' | 'hotkeyGuideNext' | 'hotkeyGuideToggle'

export type HotkeyRow =
  /** `optional` = 選填(預設不綁;第 36 步:空值「未設定」用灰字,不用錯誤紅字) */
  | { kind: 'edit', id: string, label: string, field: HotkeyField, hold?: boolean, needs?: 'revealAutoEnabled' | 'runeshapeEnabled' | 'ritualPricesEnabled' | 'stashPricesEnabled' | 'timerDisplay' | 'campaignGuide', optional?: boolean }
  /** `folder` = 第 36 步正則書籤所在資料夾(未分類 / 不是書籤 = 沒有) */
  | { kind: 'ref', id: string, label: string, text: string, hotkey: string, tab: SettingsTabId, folder?: string }

export interface HotkeyGroup {
  id: 'price' | 'menu' | 'scan' | 'regex' | 'stash' | 'tools' | 'timer' | 'guide'
  /** 組標題(i18n 鍵) */
  title: string
  /** 「到 … 編輯」連結目標(唯讀列在那一頁改;沒有 → 無) */
  tab?: SettingsTabId
  rows: HotkeyRow[]
}

export interface HotkeyTableOpts {
  /** overlay 模式(設定 `overlayMode`):false 時只列查價 */
  overlay: boolean
  /** 第 36 步:書籤(`ui.bookmarks` 索引)所在資料夾('' = 未分類);沒給 = 不標 */
  bookmarkFolders?: readonly string[]
}

/** 選填熱鍵(Config 預設空 = 預設不綁;守門測試對照 Config 預設值) */
export const OPTIONAL_HOTKEY_FIELDS: readonly HotkeyField[] = ['hotkeyOcrRegion', 'hotkeyRuneshapeToggle', 'hotkeyRuneshapeRegion', 'hotkeyRitualRefresh', 'hotkeyRegexQuick', 'hotkeyStashToggle', 'hotkeyStashRegion',
  'hotkeyPoedb', 'hotkeyWiki', 'hotkeyMapCheck', 'hotkeyTimerToggle', 'hotkeyTimerReset', 'hotkeyTimerPause', 'hotkeyTimerUndo', 'hotkeyTimerSkip',
  'hotkeyGuidePrev', 'hotkeyGuideNext', 'hotkeyGuideToggle']

/** 總表的組與列(順序 = main 的註冊順序,先到先得) */
export function hotkeyTable (c: HotkeyConfigLike, opts: HotkeyTableOpts): HotkeyGroup[] {
  const groups: HotkeyGroup[] = [{
    id: 'price',
    title: 'ppz.hk_group.price',
    rows: [
      { kind: 'edit', id: 'quick', label: 'ppz.hotkey', field: 'hotkey', hold: true },
      { kind: 'edit', id: 'locked', label: 'ppz.hotkey_locked', field: 'hotkeyLocked' }
    ]
  }]
  // 2026-11-09:物品開 poedb(兩種模式都有)、計時器(只 overlay)
  const poedbRow: HotkeyRow = { kind: 'edit', id: 'poedb', label: 'ppz.hk.poedb', field: 'hotkeyPoedb', optional: true }
  const wikiRow: HotkeyRow = { kind: 'edit', id: 'wiki', label: 'ppz.hk.wiki', field: 'hotkeyWiki', optional: true }
  if (!opts.overlay) {
    groups.push({ id: 'tools', title: 'ppz.hk_group.tools', rows: [poedbRow, wikiRow] })
    return groups
  }
  groups.push({
    id: 'menu',
    title: 'ppz.hk_group.menu',
    rows: [{ kind: 'edit', id: 'overlay', label: 'ppz.hk.menu_toggle', field: 'overlayKey' }]
  })
  if (c.game === 'poe2') {
    groups.push({
      id: 'scan',
      title: 'ppz.hk_group.scan',
      tab: 'recognition',
      rows: [
        { kind: 'edit', id: 'ocr', label: 'ppz.scan.slot_reveal_pause', field: 'hotkeyOcrReveal', needs: 'revealAutoEnabled' },
        { kind: 'edit', id: 'region', label: 'ppz.scan.slot_reveal_region', field: 'hotkeyOcrRegion', optional: true },
        { kind: 'edit', id: 'runeshape', label: 'ppz.scan.slot_rune_pause', field: 'hotkeyRuneshapeToggle', needs: 'runeshapeEnabled', optional: true },
        { kind: 'edit', id: 'runeRegion', label: 'ppz.scan.slot_rune_region', field: 'hotkeyRuneshapeRegion', optional: true },
        { kind: 'edit', id: 'ritualRefresh', label: 'ppz.scan.slot_ritual_refresh', field: 'hotkeyRitualRefresh', needs: 'ritualPricesEnabled', optional: true }
      ]
    })
  } else {
    groups.push({
      id: 'scan',
      title: 'ppz.hk_group.stash_prices',
      tab: 'stash',
      rows: [
        { kind: 'edit', id: 'stashToggle', label: 'ppz.scan.slot_stash_pause', field: 'hotkeyStashToggle', optional: true },
        { kind: 'edit', id: 'stashRegion', label: 'ppz.scan.slot_stash_region', field: 'hotkeyStashRegion', optional: true }
      ]
    })
  }
  const chatRows: HotkeyRow[] = []
  c.stashSearch.forEach((x, i) => {
    if (x.text.trim()) chatRows.push({ kind: 'ref', id: `stash:${i}`, label: 'ppz.hk_group.stash_search', text: x.text.trim(), hotkey: x.hotkey, tab: 'stash' })
  })
  groups.push({ id: 'stash', title: 'ppz.hk_group.stash_search', tab: 'stash', rows: chatRows })
  const regexRows: HotkeyRow[] = [{ kind: 'edit', id: 'regexQuick', label: 'ppz.regex.quick_hotkey', field: 'hotkeyRegexQuick', optional: true }]
  // 書籤列順序 = 書籤順序(第 36 步起同遊戲書籤永遠依資料夾排好 → 同資料夾的列相鄰)= main 註冊順序
  for (const b of c.regexBookmarkHotkeys ?? []) {
    if (b.game !== c.game || !b.hotkey.trim()) continue
    const folder = opts.bookmarkFolders?.[b.index] ?? ''
    regexRows.push({ kind: 'ref', id: `rxbm:${b.index}`, label: 'ppz.hk_group.regex_bookmark', text: b.name, hotkey: b.hotkey, tab: 'regex', ...(folder ? { folder } : {}) })
  }
  groups.push({ id: 'regex', title: 'ppz.hk_group.regex', tab: 'regex', rows: regexRows })
  groups.push({
    id: 'tools',
    title: 'ppz.hk_group.tools',
    rows: [
      poedbRow,
      wikiRow,
      // 2026-11-18:PoE1 地圖詞綴檢查(main 只在 overlay + PoE1 註冊)
      ...(c.game === 'poe1' ? [{ kind: 'edit', id: 'map-check', label: 'ppz.hk.map_check', field: 'hotkeyMapCheck', optional: true } as HotkeyRow] : [])
    ]
  })
  // 2026-11-18 設定重整:計時器自成一組(順序不變 = main 註冊順序)
  groups.push({
    id: 'timer',
    title: 'ppz.hk_group.timer',
    tab: 'timer',
    rows: [
      { kind: 'edit', id: 'timerToggle', label: 'ppz.hk.timer_toggle', field: 'hotkeyTimerToggle', needs: 'timerDisplay', optional: true },
      { kind: 'edit', id: 'timerReset', label: 'ppz.hk.timer_reset', field: 'hotkeyTimerReset', needs: 'timerDisplay', optional: true },
      { kind: 'edit', id: 'timerPause', label: 'ppz.hk.timer_pause', field: 'hotkeyTimerPause', needs: 'timerDisplay', optional: true },
      { kind: 'edit', id: 'timerUndo', label: 'ppz.hk.timer_undo', field: 'hotkeyTimerUndo', needs: 'timerDisplay', optional: true },
      { kind: 'edit', id: 'timerSkip', label: 'ppz.hk.timer_skip', field: 'hotkeyTimerSkip', needs: 'timerDisplay', optional: true }
    ]
  })
  // 2026-12-06 章節助手(PoE1 / PoE2;main 在章節助手開著時才註冊)
  groups.push({
    id: 'guide',
    title: 'ppz.hk_group.guide',
    tab: 'guide',
    rows: [
      { kind: 'edit', id: 'guidePrev', label: 'ppz.hk.guide_prev', field: 'hotkeyGuidePrev', needs: 'campaignGuide', optional: true },
      { kind: 'edit', id: 'guideNext', label: 'ppz.hk.guide_next', field: 'hotkeyGuideNext', needs: 'campaignGuide', optional: true },
      { kind: 'edit', id: 'guideToggle', label: 'ppz.hk.guide_toggle', field: 'hotkeyGuideToggle', needs: 'campaignGuide', optional: true }
    ]
  })
  return groups
}

/** 總表上所有列的 id(守門測試用) */
export function hotkeyTableIds (c: HotkeyConfigLike, opts: HotkeyTableOpts): string[] {
  return hotkeyTable(c, opts).flatMap(g => g.rows.map(r => r.id))
}
