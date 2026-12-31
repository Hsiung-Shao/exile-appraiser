// exile-appraiser(WP-S2):熱鍵動作表(`src/shortcut-actions.ts`)的註冊條件。不啟動 Electron、不送任何按鍵。
import { describe, expect, it } from 'vitest'
import { GAME_RESERVED_HOTKEYS } from '@ipc/reserved-hotkeys'
import { buildShortcutActions, matchCopyHotkey, nextScanPaused, normalizeHotkey, reservedShortcuts, sameShortcutActions, stashHotkeyAction } from '../src/shortcut-actions'

const base = {
  hotkey: 'D',
  hotkeyHold: 'Ctrl',
  hotkeyLocked: 'Ctrl + Alt + D',
  overlayKey: 'Shift + Space',
  game: 'poe2' as const,
  hotkeyOcrReveal: 'Ctrl + Shift + R',
  hotkeyOcrRegion: ''
}
const types = (a: ReturnType<typeof buildShortcutActions>) => a.map(x => `${x.shortcut}=${x.action.type}`)

describe('buildShortcutActions', () => {
  it('預設(框選熱鍵空字串)→ 不註冊 ocr-region', () => {
    expect(types(buildShortcutActions(base, 'overlay'))).toEqual([
      'Ctrl + D=copy-item', 'Ctrl + Alt + D=copy-item', 'Shift + Space=toggle-overlay', 'Ctrl + Shift + R=ocr-reveal'
    ])
  })
  it('設了框選熱鍵 + PoE2 + overlay → 註冊(設定檔寫法正規化)', () => {
    const a = buildShortcutActions({ ...base, hotkeyOcrRegion: 'ctrl+shift+t' }, 'overlay')
    expect(types(a)).toContain('Ctrl + Shift + T=ocr-region')
    expect(a.find(x => x.action.type === 'ocr-region')?.keepModKeys).toBe(false)
  })
  it('PoE1 / window 模式 → 兩個 OCR 熱鍵都不註冊', () => {
    for (const a of [
      buildShortcutActions({ ...base, game: 'poe1', hotkeyOcrRegion: 'Ctrl + Shift + T' }, 'overlay'),
      buildShortcutActions({ ...base, hotkeyOcrRegion: 'Ctrl + Shift + T' }, 'window')
    ]) {
      expect(a.some(x => x.action.type === 'ocr-region' || x.action.type === 'ocr-reveal')).toBe(false)
    }
  })
  it('與其他熱鍵重複 → 先到先得,框選不註冊', () => {
    const a = buildShortcutActions({ ...base, hotkeyOcrRegion: 'Ctrl + Shift + R' }, 'overlay')
    expect(a.filter(x => x.shortcut === 'Ctrl + Shift + R').map(x => x.action.type)).toEqual(['ocr-reveal'])
  })
  // 2026-12-06 章節助手
  it('章節助手上一區 / 下一區:overlay + campaignGuide 開著才註冊(2026-12-06 起兩代都有)', () => {
    const cfg = { ...base, game: 'poe1' as const, campaignGuide: true, hotkeyGuidePrev: 'ctrl+[', hotkeyGuideNext: 'Ctrl + ]' }
    const on = buildShortcutActions(cfg, 'overlay')
    expect(types(on)).toEqual(expect.arrayContaining(['Ctrl + [=guide-prev', 'Ctrl + ]=guide-next']))
    expect(on.find(x => x.action.type === 'guide-next')?.keepModKeys).toBe(false)
    expect(types(buildShortcutActions({ ...cfg, game: 'poe2' }, 'overlay'))).toEqual(expect.arrayContaining(['Ctrl + [=guide-prev', 'Ctrl + ]=guide-next']))
    for (const a of [
      buildShortcutActions({ ...cfg, campaignGuide: false }, 'overlay'),
      buildShortcutActions(cfg, 'window'),
      buildShortcutActions({ ...cfg, hotkeyGuidePrev: '', hotkeyGuideNext: '' }, 'overlay')
    ]) expect(a.some(x => x.action.type === 'guide-prev' || x.action.type === 'guide-next')).toBe(false)
  })
  // WP-R2:符文塑形自動查價「暫停 / 繼續」
  it('暫停熱鍵:預設空 → 不註冊;要 PoE2 + overlay + runeshapeEnabled 才註冊', () => {
    expect(buildShortcutActions({ ...base, runeshapeEnabled: true, hotkeyRuneshapeToggle: '' }, 'overlay').some(x => x.action.type === 'runeshape-toggle')).toBe(false)
    const on = buildShortcutActions({ ...base, runeshapeEnabled: true, hotkeyRuneshapeToggle: 'ctrl+shift+p' }, 'overlay')
    expect(types(on)).toContain('Ctrl + Shift + P=runeshape-toggle')
    expect(on.find(x => x.action.type === 'runeshape-toggle')?.keepModKeys).toBe(false)
    for (const a of [
      buildShortcutActions({ ...base, runeshapeEnabled: false, hotkeyRuneshapeToggle: 'Ctrl + Shift + P' }, 'overlay'),
      buildShortcutActions({ ...base, game: 'poe1', runeshapeEnabled: true, hotkeyRuneshapeToggle: 'Ctrl + Shift + P' }, 'overlay'),
      buildShortcutActions({ ...base, runeshapeEnabled: true, hotkeyRuneshapeToggle: 'Ctrl + Shift + P' }, 'window')
    ]) {
      expect(a.some(x => x.action.type === 'runeshape-toggle')).toBe(false)
    }
  })
  // 2026-10-01:符文塑形框選熱鍵(hotkeyRuneshapeRegion)
  it('符文框選熱鍵:預設空 / 省略 → 不註冊;設了 + PoE2 + overlay → 註冊(不看 runeshapeEnabled)', () => {
    expect(buildShortcutActions(base, 'overlay').some(x => x.action.type === 'runeshape-region')).toBe(false)
    expect(buildShortcutActions({ ...base, hotkeyRuneshapeRegion: '' }, 'overlay').some(x => x.action.type === 'runeshape-region')).toBe(false)
    const a = buildShortcutActions({ ...base, runeshapeEnabled: false, hotkeyRuneshapeRegion: 'ctrl+shift+o' }, 'overlay')
    expect(types(a)).toContain('Ctrl + Shift + O=runeshape-region')
    expect(a.find(x => x.action.type === 'runeshape-region')?.keepModKeys).toBe(false)
    for (const b of [
      buildShortcutActions({ ...base, game: 'poe1', hotkeyRuneshapeRegion: 'Ctrl + Shift + O' }, 'overlay'),
      buildShortcutActions({ ...base, hotkeyRuneshapeRegion: 'Ctrl + Shift + O' }, 'window')
    ]) {
      expect(b.some(x => x.action.type === 'runeshape-region')).toBe(false)
    }
  })
  it('符文框選熱鍵與褻瀆框選熱鍵重複 → 先到先得(褻瀆先);遊戲保留鍵不註冊並列入 reservedShortcuts', () => {
    const a = buildShortcutActions({ ...base, hotkeyOcrRegion: 'Ctrl + Shift + T', hotkeyRuneshapeRegion: 'Ctrl + Shift + T' }, 'overlay')
    expect(a.filter(x => x.shortcut === 'Ctrl + Shift + T').map(x => x.action.type)).toEqual(['ocr-region'])
    const r = { ...base, hotkeyRuneshapeRegion: 'Ctrl + V' }
    expect(buildShortcutActions(r, 'overlay').some(x => x.action.type === 'runeshape-region')).toBe(false)
    expect(reservedShortcuts(r)).toContain('Ctrl + V')
  })
  // 第 16 步:褻瀆暫停與符文暫停熱鍵相同 → 合併成一個 scan-toggle-both(不算重複)
  describe('合併辨識暫停熱鍵(scan-toggle-both)', () => {
    it('相同(正規化後)→ 一個 scan-toggle-both,放在褻瀆暫停的位置', () => {
      const a = buildShortcutActions({ ...base, runeshapeEnabled: true, hotkeyRuneshapeToggle: 'ctrl+shift+r' }, 'overlay')
      expect(a.filter(x => x.shortcut === 'Ctrl + Shift + R').map(x => x.action.type)).toEqual(['scan-toggle-both'])
      expect(a.some(x => x.action.type === 'ocr-reveal' || x.action.type === 'runeshape-toggle')).toBe(false)
      expect(types(a).indexOf('Ctrl + Shift + R=scan-toggle-both')).toBe(3)
      expect(a.find(x => x.action.type === 'scan-toggle-both')?.keepModKeys).toBe(false)
    })
    it('不同 → 各自註冊', () => {
      const a = buildShortcutActions({ ...base, runeshapeEnabled: true, hotkeyRuneshapeToggle: 'Ctrl + Shift + P' }, 'overlay')
      expect(types(a)).toEqual(expect.arrayContaining(['Ctrl + Shift + R=ocr-reveal', 'Ctrl + Shift + P=runeshape-toggle']))
      expect(a.some(x => x.action.type === 'scan-toggle-both')).toBe(false)
    })
    it('其中一個功能關閉 → 等同單一切換', () => {
      const runeOff = buildShortcutActions({ ...base, runeshapeEnabled: false, hotkeyRuneshapeToggle: 'Ctrl + Shift + R' }, 'overlay')
      expect(runeOff.filter(x => x.shortcut === 'Ctrl + Shift + R').map(x => x.action.type)).toEqual(['ocr-reveal'])
      const revealOff = buildShortcutActions({ ...base, revealAutoEnabled: false, runeshapeEnabled: true, hotkeyRuneshapeToggle: 'Ctrl + Shift + R' }, 'overlay')
      expect(revealOff.filter(x => x.shortcut === 'Ctrl + Shift + R').map(x => x.action.type)).toEqual(['runeshape-toggle'])
    })
    it('PoE1 / window 模式 → 都不註冊', () => {
      for (const a of [
        buildShortcutActions({ ...base, game: 'poe1', runeshapeEnabled: true, hotkeyRuneshapeToggle: 'Ctrl + Shift + R' }, 'overlay'),
        buildShortcutActions({ ...base, runeshapeEnabled: true, hotkeyRuneshapeToggle: 'Ctrl + Shift + R' }, 'window')
      ]) {
        expect(a.some(x => ['scan-toggle-both', 'ocr-reveal', 'runeshape-toggle'].includes(x.action.type))).toBe(false)
      }
    })
    it('與其他熱鍵重複的規則不變:撞到查價 → 合併動作也不註冊;框選鍵撞到合併鍵 → 框選不註冊', () => {
      const a = buildShortcutActions({ ...base, hotkeyOcrReveal: 'Ctrl + D', runeshapeEnabled: true, hotkeyRuneshapeToggle: 'Ctrl + D' }, 'overlay')
      expect(a.filter(x => x.shortcut === 'Ctrl + D').map(x => x.action.type)).toEqual(['copy-item'])
      const b = buildShortcutActions({ ...base, hotkeyOcrRegion: 'Ctrl + Shift + R', runeshapeEnabled: true, hotkeyRuneshapeToggle: 'Ctrl + Shift + R' }, 'overlay')
      expect(b.filter(x => x.shortcut === 'Ctrl + Shift + R').map(x => x.action.type)).toEqual(['scan-toggle-both'])
    })
    it('sameShortcutActions 區分合併 / 分開(改成相同熱鍵要重新註冊)', () => {
      const merged = buildShortcutActions({ ...base, runeshapeEnabled: true, hotkeyRuneshapeToggle: 'Ctrl + Shift + R' }, 'overlay')
      const split = buildShortcutActions({ ...base, runeshapeEnabled: true, hotkeyRuneshapeToggle: 'Ctrl + Shift + P' }, 'overlay')
      const revealOnly = buildShortcutActions({ ...base, runeshapeEnabled: false, hotkeyRuneshapeToggle: 'Ctrl + Shift + R' }, 'overlay')
      expect(sameShortcutActions(merged, split)).toBe(false)
      expect(sameShortcutActions(merged, revealOnly)).toBe(false)
      expect(sameShortcutActions(merged, buildShortcutActions({ ...base, runeshapeEnabled: true, hotkeyRuneshapeToggle: 'ctrl+shift+r' }, 'overlay'))).toBe(true)
    })
  })
  describe('nextScanPaused(合併切換規則)', () => {
    it('任一個在執行 → 全部暫停;全部暫停 → 全部繼續', () => {
      expect(nextScanPaused([false, false])).toBe(true)
      expect(nextScanPaused([false, true])).toBe(true)
      expect(nextScanPaused([true, false])).toBe(true)
      expect(nextScanPaused([true, true])).toBe(false)
    })
    it('單一功能 = 一般切換;空 → 不動作', () => {
      expect(nextScanPaused([false])).toBe(true)
      expect(nextScanPaused([true])).toBe(false)
      expect(nextScanPaused([])).toBeNull()
    })
  })
  // 2026-10-01:ocr-reveal = 暫停 / 繼續褻瀆自動辨識;自動辨識關掉就不註冊(省略 = 開,舊設定檔照舊註冊)
  it('褻瀆自動辨識關閉 → 不註冊 ocr-reveal;省略 / 開 → 註冊', () => {
    expect(buildShortcutActions({ ...base, revealAutoEnabled: false }, 'overlay').some(x => x.action.type === 'ocr-reveal')).toBe(false)
    expect(buildShortcutActions({ ...base, revealAutoEnabled: true }, 'overlay').some(x => x.action.type === 'ocr-reveal')).toBe(true)
    expect(buildShortcutActions(base, 'overlay').some(x => x.action.type === 'ocr-reveal')).toBe(true)
  })
  // 2026-10-01(移植 APT):聊天指令 / 倉庫搜尋
  describe('聊天指令與倉庫搜尋', () => {
    const commands = [
      { text: '/hideout', hotkey: 'F5', send: true },
      { text: '/exit', hotkey: 'F9', send: true },
      { text: '@last ty', hotkey: '', send: true },
      { text: '  ', hotkey: 'F6', send: true },
      { text: '/invite @last', hotkey: 'F7', send: false }
    ]
    const stashSearch = [{ text: '"rarity: rare"', hotkey: 'ctrl+shift+1' }, { text: '', hotkey: 'F8' }]
    it('兩個遊戲都註冊(overlay);熱鍵正規化、空熱鍵 / 空白文字不註冊、send 帶過去', () => {
      for (const game of ['poe1', 'poe2'] as const) {
        const a = buildShortcutActions({ ...base, game, commands, stashSearch }, 'overlay')
        expect(a.filter(x => x.action.type === 'paste-in-chat').map(x => `${x.shortcut}=${JSON.stringify(x.action)}`)).toEqual([
          'F5={"type":"paste-in-chat","text":"/hideout","send":true}',
          'F9={"type":"paste-in-chat","text":"/exit","send":true}',
          'F7={"type":"paste-in-chat","text":"/invite @last","send":false}'
        ])
        expect(a.filter(x => x.action.type === 'stash-search').map(x => `${x.shortcut}=${JSON.stringify(x.action)}`)).toEqual([
          'Ctrl + Shift + 1={"type":"stash-search","text":"\\"rarity: rare\\""}'
        ])
        expect(a.filter(x => x.action.type === 'paste-in-chat' || x.action.type === 'stash-search').every(x => !x.keepModKeys)).toBe(true)
      }
    })
    it('window 模式不註冊(熱鍵不限遊戲前景,會打進別的程式)', () => {
      const a = buildShortcutActions({ ...base, commands, stashSearch }, 'window')
      expect(a.some(x => x.action.type === 'paste-in-chat' || x.action.type === 'stash-search')).toBe(false)
    })
    it('遊戲保留鍵(APT 清單 + PoE2 的 Ctrl + Alt + C)不註冊,任何動作都一樣', () => {
      expect(GAME_RESERVED_HOTKEYS).toEqual(expect.arrayContaining(['Ctrl + C', 'Ctrl + V', 'Ctrl + A', 'Ctrl + F', 'Ctrl + Enter', 'Home', 'Delete', 'Enter', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Ctrl + Alt + C']))
      const cmds = GAME_RESERVED_HOTKEYS.map((k, i) => ({ text: `/c${i}`, hotkey: k, send: true }))
      const a = buildShortcutActions({ ...base, commands: cmds, stashSearch: [{ text: 'x', hotkey: 'ctrl + alt + c' }] }, 'overlay')
      expect(a.some(x => GAME_RESERVED_HOTKEYS.includes(x.shortcut))).toBe(false)
      expect(buildShortcutActions({ ...base, hotkeyLocked: 'Ctrl + Alt + C' }, 'overlay').some(x => x.shortcut === 'Ctrl + Alt + C')).toBe(false)
      expect(reservedShortcuts({ ...base, commands: [{ text: '/x', hotkey: 'Home', send: true }], stashSearch: [{ text: 'y', hotkey: 'Ctrl+Alt+C' }] }))
        .toEqual(['Home', 'Ctrl + Alt + C'])
    })
    it('與查價 / OCR 熱鍵重複 → 先到先得,指令不註冊', () => {
      const a = buildShortcutActions({ ...base, commands: [{ text: '/hideout', hotkey: 'Ctrl + D', send: true }, { text: '/exit', hotkey: 'Ctrl + Shift + R', send: true }] }, 'overlay')
      expect(a.filter(x => x.shortcut === 'Ctrl + D').map(x => x.action.type)).toEqual(['copy-item'])
      expect(a.filter(x => x.shortcut === 'Ctrl + Shift + R').map(x => x.action.type)).toEqual(['ocr-reveal'])
    })
    it('最多 50 條(第 51 條以後不註冊)', () => {
      const mods = ['Alt', 'Ctrl + Alt', 'Shift + Alt', 'Ctrl + Shift + Alt']
      const many = Array.from({ length: 80 }, (_, i) => ({ text: `/c${i}`, hotkey: `${mods[Math.floor(i / 26)]} + ${String.fromCharCode(65 + (i % 26))}`, send: true }))
      const texts = buildShortcutActions({ ...base, commands: many }, 'overlay')
        .flatMap(x => x.action.type === 'paste-in-chat' ? [Number(x.action.text.slice(2))] : [])
      expect(texts.length).toBeGreaterThan(40)
      expect(Math.max(...texts)).toBeLessThan(50)
    })
  })
  it('normalizeHotkey', () => {
    expect(normalizeHotkey('ctrl+shift+t')).toBe('Ctrl + Shift + T')
    expect(normalizeHotkey('')).toBe('')
  })
})

// 第 33 步:正則書籤快速面板 / 書籤個別熱鍵
describe('buildShortcutActions:正則書籤(第 33 步)', () => {
  const rx = [
    { index: 0, name: 'T17', game: 'poe2' as const, hotkey: 'ctrl+shift+1' },
    { index: 1, name: '一代', game: 'poe1' as const, hotkey: 'Ctrl + Shift + 2' },
    { index: 3, name: '空白', game: 'poe2' as const, hotkey: '  ' },
    { index: 4, name: '撞鍵', game: 'poe2' as const, hotkey: 'Ctrl + Shift + R' },
    { index: 5, name: '保留', game: 'poe2' as const, hotkey: 'Ctrl + F' }
  ]
  it('overlay:快速面板 + 目前遊戲的書籤熱鍵,接在倉庫搜尋之後;另一遊戲 / 空白 / 重複 / 保留鍵不註冊', () => {
    const a = buildShortcutActions({ ...base, stashSearch: [{ text: 'x', hotkey: 'F3' }], hotkeyRegexQuick: 'F4', regexBookmarkHotkeys: rx }, 'overlay')
    expect(types(a).slice(-3)).toEqual(['F3=stash-search', 'F4=regex-quick', 'Ctrl + Shift + 1=regex-bookmark'])
    expect(a.find(x => x.action.type === 'regex-bookmark')?.action).toEqual({ type: 'regex-bookmark', index: 0, name: 'T17', game: 'poe2' })
    expect(a.filter(x => x.shortcut === 'Ctrl + Shift + R').map(x => x.action.type)).toEqual(['ocr-reveal'])
    expect(a.some(x => x.shortcut === 'Ctrl + F')).toBe(false)
    expect(a.filter(x => x.action.type.startsWith('regex')).every(x => !x.keepModKeys)).toBe(true)
  })
  it('PoE1 只取 poe1 書籤', () => {
    const a = buildShortcutActions({ ...base, game: 'poe1', regexBookmarkHotkeys: rx }, 'overlay')
    expect(a.filter(x => x.action.type === 'regex-bookmark').map(x => x.shortcut)).toEqual(['Ctrl + Shift + 2'])
  })
  it('window 模式不註冊;快速面板預設空 = 不註冊', () => {
    expect(buildShortcutActions({ ...base, hotkeyRegexQuick: 'F4', regexBookmarkHotkeys: rx }, 'window').some(x => x.action.type.startsWith('regex'))).toBe(false)
    expect(buildShortcutActions({ ...base, hotkeyRegexQuick: '' }, 'overlay').some(x => x.action.type === 'regex-quick')).toBe(false)
  })
  it('快速面板與書籤熱鍵相同 → 快速面板先到先得', () => {
    const a = buildShortcutActions({ ...base, hotkeyRegexQuick: 'Ctrl + Shift + 1', regexBookmarkHotkeys: rx }, 'overlay')
    expect(a.filter(x => x.shortcut === 'Ctrl + Shift + 1').map(x => x.action.type)).toEqual(['regex-quick'])
  })
  it('壞資料(IPC 不可信)略過', () => {
    const bad = [null, { index: -1, name: 'a', game: 'poe2', hotkey: 'F6' }, { index: 1.5, name: 'a', game: 'poe2', hotkey: 'F6' }, { index: 2, name: 5, game: 'poe2', hotkey: 'F6' }, { index: 2, name: 'ok', game: 'poe2', hotkey: 'F7' }]
    const a = buildShortcutActions({ ...base, regexBookmarkHotkeys: bad as never }, 'overlay')
    expect(a.filter(x => x.action.type === 'regex-bookmark').map(x => x.shortcut)).toEqual(['F7'])
  })
  it('保留鍵清單含快速面板 / 書籤熱鍵', () => {
    expect(reservedShortcuts({ ...base, hotkeyRegexQuick: 'Ctrl + V', regexBookmarkHotkeys: rx })).toEqual(expect.arrayContaining(['Ctrl + V', 'Ctrl + F']))
  })
})

// 2026-10-14:PoE1 倉庫價格暫停 / 框選熱鍵(T20)
describe('倉庫價格熱鍵', () => {
  const p1 = { ...base, game: 'poe1' as const, hotkeyStashToggle: 'ctrl+shift+s', hotkeyStashRegion: 'Ctrl + Shift + G' }
  it('overlay + PoE1 → 兩個都註冊(正規化、不保留修飾鍵);預設空 → 不註冊', () => {
    const a = buildShortcutActions(p1, 'overlay')
    // 漏註冊 / 字串沒正規化 → 熱鍵按了沒反應
    expect(types(a)).toEqual(expect.arrayContaining(['Ctrl + Shift + S=stash-toggle', 'Ctrl + Shift + G=stash-region']))
    expect(a.filter(x => x.action.type.startsWith('stash-t') || x.action.type === 'stash-region').every(x => !x.keepModKeys)).toBe(true)
    expect(buildShortcutActions({ ...base, game: 'poe1' }, 'overlay').some(x => x.action.type === 'stash-toggle' || x.action.type === 'stash-region')).toBe(false)
  })
  it('倉庫價格關著 → 兩個仍註冊(按下就能啟動);PoE2 / window 模式 → 都不註冊', () => {
    // 關著就不註冊 → 使用者設了 F6 按了沒反應
    expect(types(buildShortcutActions({ ...p1, stashPricesEnabled: false }, 'overlay')).filter(s => s.includes('=stash-t') || s.includes('=stash-region')))
      .toEqual(['Ctrl + Shift + S=stash-toggle', 'Ctrl + Shift + G=stash-region'])
    for (const a of [buildShortcutActions({ ...p1, game: 'poe2' }, 'overlay'), buildShortcutActions(p1, 'window')]) {
      expect(a.some(x => x.action.type === 'stash-toggle' || x.action.type === 'stash-region')).toBe(false)
    }
  })
  it('熱鍵按下:功能關著 → 啟動(送 stash-enable);開著 / 省略 → 暫停繼續切換', () => {
    expect(stashHotkeyAction(false)).toBe('enable')
    expect(stashHotkeyAction(true)).toBe('toggle')
    expect(stashHotkeyAction(undefined)).toBe('toggle')
  })
  it('接線:main 關著時送 stash-enable 並提示 on;preload 對應;不進預覽事件', () => {
    const fs = require('node:fs') as typeof import('node:fs')
    const main = fs.readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
    const i = main.indexOf('onStashToggle:')
    const block = main.slice(i, main.indexOf('onScanToggleBoth', i))
    expect(block).toContain("stashHotkeyAction(hostCfg?.stashPricesEnabled, stashTriggerMode())")
    expect(block).toContain("send('stash-enable')")
    expect(block).toContain('setUserPause(false)')
    expect(block).toContain("kind: 'stash', paused: false")
    expect(fs.readFileSync(new URL('../src/preload.ts', import.meta.url), 'utf8')).toContain("subscribe<void>('stash-enable', cb)")
    const h = fs.readFileSync(new URL('../src/host-handlers.ts', import.meta.url), 'utf8')
    expect(/PREVIEW_EVENTS[^=]*=\s*new Set\(\[([^\]]*)\]\)/.exec(h)?.[1]).not.toContain('stash-enable')
  })
  it('遊戲保留鍵不註冊並列入保留清單;與既有熱鍵重複時先到先得', () => {
    const a = buildShortcutActions({ ...p1, hotkeyStashToggle: 'Ctrl + F', hotkeyStashRegion: 'Shift + Space' }, 'overlay')
    expect(a.some(x => x.action.type === 'stash-toggle' || x.action.type === 'stash-region')).toBe(false)
    expect(reservedShortcuts({ ...p1, hotkeyStashToggle: 'Ctrl + F' })).toContain('Ctrl + F')
  })
  it('Shortcuts.ts / main.ts 接線:暫停走 StashScan、框選帶 target stash', () => {
    const fs = require('node:fs') as typeof import('node:fs')
    const sc = fs.readFileSync(new URL('../src/Shortcuts.ts', import.meta.url), 'utf8')
    expect(sc).toContain("this.opts.onStashToggle?.()")
    expect(sc).toContain("entry.action.type === 'stash-region'")
    const m = fs.readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
    expect(m).toContain("notifyScan([{ kind: 'stash', paused: stashScan.toggleUserPause() }])")
    expect(m).toMatch(/onOcrRegionPick: \(target\) => \{[^\n]*target === 'runeshape' \|\| target === 'stash'/)
  })
})

describe('matchCopyHotkey(熱鍵沒觸發的診斷)', () => {
  const actions = [
    { shortcut: 'Ctrl + D', keepModKeys: true, action: { type: 'copy-item' as const, focusOverlay: false } },
    { shortcut: 'Ctrl + Alt + D', keepModKeys: false, action: { type: 'copy-item' as const, focusOverlay: true } },
    { shortcut: 'F5', keepModKeys: false, action: { type: 'paste-in-chat' as const, text: '/hideout', send: true } }
  ]
  const codeOf = (k: string) => ({ D: 32, F5: 63 } as Record<string, number>)[k]
  const ev = (keycode: number, mods: string) => ({ keycode, ctrlKey: mods.includes('C'), altKey: mods.includes('A'), shiftKey: mods.includes('S'), metaKey: mods.includes('M') })

  it('修飾鍵相符時回該熱鍵、沒有多按少按', () => {
    expect(matchCopyHotkey(actions, ev(32, 'C'), codeOf)).toEqual({ shortcut: 'Ctrl + D', extra: [], missing: [] })
    expect(matchCopyHotkey(actions, ev(32, 'CA'), codeOf)).toEqual({ shortcut: 'Ctrl + Alt + D', extra: [], missing: [] })
  })
  it('多了卡住的 Shift 時指出多按 Shift', () => {
    expect(matchCopyHotkey(actions, ev(32, 'CS'), codeOf)).toEqual({ shortcut: 'Ctrl + D', extra: ['Shift'], missing: [] })
  })
  it('少按修飾鍵(只按主鍵打字 / 移動)不算按了熱鍵,回 null', () => {
    expect(matchCopyHotkey(actions, ev(32, ''), codeOf)).toBeNull()
    expect(matchCopyHotkey(actions, ev(32, 'S'), codeOf)).toBeNull()
  })
  it('不是查價熱鍵的主鍵(含聊天指令熱鍵)回 null', () => {
    expect(matchCopyHotkey(actions, ev(63, ''), codeOf)).toBeNull()
    expect(matchCopyHotkey(actions, ev(31, 'C'), codeOf)).toBeNull()
  })
})

describe('祭祀面板重新辨識熱鍵', () => {
  const cfg = { hotkey: 'D', hotkeyHold: 'Ctrl', hotkeyLocked: '', overlayKey: '', game: 'poe2' as const, hotkeyOcrReveal: '', hotkeyOcrRegion: '', hotkeyRitualRefresh: 'ctrl+f8', ritualPricesEnabled: true }
  const has = (c: Parameters<typeof buildShortcutActions>[0], m: 'overlay' | 'window' = 'overlay') => buildShortcutActions(c, m).some(a => a.action.type === 'ritual-refresh')
  it('只在 PoE2 + overlay + 功能開著時註冊', () => {
    expect(has(cfg)).toBe(true)
    expect(has({ ...cfg, ritualPricesEnabled: false })).toBe(false)
    expect(has({ ...cfg, ritualPricesEnabled: undefined })).toBe(false) // 預設關
    expect(has({ ...cfg, hotkeyRitualRefresh: '' })).toBe(false)
    expect(has({ ...cfg, game: 'poe1' })).toBe(false)
    expect(has(cfg, 'window')).toBe(false)
  })
})
