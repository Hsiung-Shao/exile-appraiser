// PoE2「顯示進階詞綴」鍵:讀遊戲設定檔 → 查價送出的複製鍵(不送任何真實輸入)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ globalShortcut: {}, screen: {}, clipboard: {}, app: {} }))
vi.mock('uiohook-napi', () => ({ uIOhook: { on: () => {} }, UiohookKey: {} }))

import { parseShowModsKey, Poe2GameConfig } from '../src/game-config'
import { copyItemHotkey } from '../src/Shortcuts'
import { ownShortcutHitBy, type ShortcutAction } from '../src/shortcut-actions'

const ini = (o: { mode?: string, normal?: string, wasd?: string }) => '﻿' + [
  '[DISPLAY]', 'x=1',
  '[ACTION_KEYS]', 'highlight=90', ...(o.normal == null ? [] : [`show_advanced_item_descriptions=${o.normal}`]),
  '[WASD_ACTION_KEYS]', ...(o.wasd == null ? [] : [`show_advanced_item_descriptions=${o.wasd}`]),
  '[GENERAL]', ...(o.mode == null ? [] : [`last_selected_KBM_input_mode=${o.mode}`])
].join('\r\n')

describe('parseShowModsKey', () => {
  it('依移動方式取對應段落', () => {
    expect(parseShowModsKey(ini({ mode: 'wasd', normal: '18', wasd: '119' }))).toBe('F8')
    expect(parseShowModsKey(ini({ mode: 'mouse', normal: '18', wasd: '119' }))).toBe('Alt')
    expect(parseShowModsKey(ini({ normal: '16', wasd: '119' }))).toBe('Shift')
    expect(parseShowModsKey(ini({ mode: 'wasd', normal: '16' }))).toBe('Shift')
  })
  it('附修飾鍵、沒綁、滑鼠鍵、沒有這一項', () => {
    expect(parseShowModsKey(ini({ normal: '119 1' }))).toBe('Shift + F8')
    expect(parseShowModsKey(ini({ normal: '0' }))).toBe('')
    expect(parseShowModsKey(ini({ normal: '4' }))).toBe('')
    expect(parseShowModsKey(ini({}))).toBe('Alt')
    expect(parseShowModsKey('')).toBe('Alt')
  })
})

describe('copyItemHotkey', () => {
  it('Ctrl + 顯示進階詞綴鍵 + C,C 在最後;PoE1 不受影響', () => {
    expect(copyItemHotkey('poe2')).toBe('Ctrl + Alt + C')
    expect(copyItemHotkey('poe2', 'F8')).toBe('Ctrl + F8 + C')
    expect(copyItemHotkey('poe2', 'Shift + F8')).toBe('Ctrl + Shift + F8 + C')
    expect(copyItemHotkey('poe2', 'Ctrl')).toBe('Ctrl + C')
    expect(copyItemHotkey('poe2', '')).toBe('Ctrl + C')
    expect(copyItemHotkey('poe1', 'F8')).toBe('Ctrl + C')
  })
})

describe('ownShortcutHitBy', () => {
  const actions = (...shortcuts: string[]) => shortcuts.map((shortcut): ShortcutAction => ({ shortcut, keepModKeys: false, action: { type: 'toggle-overlay' } }))
  it('複製鍵途中會湊成本程式的熱鍵', () => {
    expect(ownShortcutHitBy('Ctrl + D + C', [], actions('Ctrl + D'))).toBe('Ctrl + D')
    expect(ownShortcutHitBy('Ctrl + Shift + C', [], actions('Ctrl + Shift + C'))).toBe('Ctrl + Shift + C')
    expect(ownShortcutHitBy('Ctrl + F8 + C', ['Alt'], actions('Ctrl + Alt + F8'))).toBe('Ctrl + Alt + F8')
  })
  it('預設設定不會', () => {
    expect(ownShortcutHitBy('Ctrl + Alt + C', ['Ctrl'], actions('Ctrl + D', 'Ctrl + Alt + D', 'Shift + Space'))).toBeNull()
    expect(ownShortcutHitBy('Ctrl + F8 + C', [], actions('F8', 'Ctrl + D'))).toBeNull()
  })
})

describe('Poe2GameConfig', () => {
  let dir = ''
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppz-game-config-')) })
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }) })

  it('找不到檔案用 Alt;檔案出現 / 改變後重讀,相同訊息只記一次', async () => {
    const file = path.join(dir, 'a.ini')
    const logs: string[] = []
    const c = new Poe2GameConfig([path.join(dir, 'none.ini'), file], m => { logs.push(m) })
    await c.refresh()
    await c.refresh()
    expect(c.showModsKey).toBe('Alt')
    expect(logs).toHaveLength(1)
    fs.writeFileSync(file, ini({ normal: '119' }))
    await c.refresh()
    expect(c.showModsKey).toBe('F8')
    fs.writeFileSync(file, ini({ normal: '18 ' }) + '\r\n;')
    await c.refresh()
    expect(c.showModsKey).toBe('Alt')
    fs.rmSync(file)
    await c.refresh()
    expect(c.showModsKey).toBe('Alt')
  })
})
