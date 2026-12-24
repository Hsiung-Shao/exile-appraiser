/**
 * 遊戲保留的熱鍵(main 不註冊、設定頁標紅)。
 * 移植自 Awakened PoE Trade `main/src/shortcuts/Shortcuts.ts` 的 `allShortcuts` 初始集合(MIT;`LICENSES/awakened-poe-trade.MIT`):
 * 聊天指令 / 倉庫搜尋會對遊戲送出這些鍵(Ctrl+C/V/A/F、Ctrl+Enter、Home、Delete、Enter、方向鍵),
 * 若被註冊成全域熱鍵,送出時會觸發自己。
 * exile-appraiser:另加 `Ctrl + Alt + C`:快速查價的按住鍵選 Alt 時,送 Ctrl + C 的當下 Alt 還按著(`Shortcuts.ts`)。
 * 零依賴(main 與 renderer 共用;renderer vitest 以相對路徑匯入)。
 */
export const GAME_RESERVED_HOTKEYS: readonly string[] = [
  'Ctrl + C', 'Ctrl + V', 'Ctrl + A',
  'Ctrl + F',
  'Ctrl + Enter',
  'Home', 'Delete', 'Enter',
  'ArrowUp', 'ArrowRight', 'ArrowLeft',
  // 按住鍵選 Alt 時實際送出的複製鍵
  'Ctrl + Alt + C'
]

export function isGameReservedHotkey (shortcut: string): boolean {
  return GAME_RESERVED_HOTKEYS.includes(shortcut)
}
