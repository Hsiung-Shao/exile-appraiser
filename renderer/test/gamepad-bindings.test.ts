// 2026-12-21 手把熱鍵:設定值正規化、重複組合、三語字串、設定與設定頁接線
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { GAMEPAD_ACTIONS, defaultGamepad, gamepadDuplicates, gamepadLabel, normGamepad } from '../src/web/gamepad-bindings'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')

describe('gamepad-bindings', () => {
  it('舊設定檔沒有 / 壞值 → 逐欄空字串', () => {
    expect(normGamepad(undefined)).toEqual(defaultGamepad())
    expect(normGamepad({ price: 'LB + A', menu: 3, priceLocked: 'x'.repeat(200) })).toEqual({ price: 'LB + A', priceLocked: '', menu: '', style: 'xbox' })
    expect(normGamepad({ style: 'ps' }).style).toBe('ps')
  })
  it('PS 顯示名稱', () => {
    expect(gamepadLabel('LB + RB + A', 'ps')).toBe('L1 + R1 + ✕')
    expect(gamepadLabel('LB + RB + A', 'xbox')).toBe('LB + RB + A')
  })
  it('同一組按鍵(不分順序 / 大小寫)標成重複', () => {
    expect(gamepadDuplicates({ price: 'LB + A', priceLocked: 'a+lb', menu: 'Y', style: 'xbox' })).toEqual(['price', 'priceLocked'])
    expect(gamepadDuplicates({ price: '', priceLocked: '', menu: 'Y', style: 'xbox' })).toEqual([])
  })
  it('三語都有字串', () => {
    for (const lang of ['cmn-Hant', 'cmn-Hans', 'en']) {
      const g = JSON.parse(read(`../src/i18n/${lang}.json`)).ppz.gamepad
      for (const k of ['title', 'help', 'lead', 'record', 'cancel', 'clear', 'press', 'duplicate', 'no_record', 'unavailable', 'overlay_only', 'nav']) expect(g[k], `${lang} ${k}`).toBeTruthy()
      for (const a of GAMEPAD_ACTIONS) expect(g.action[a], `${lang} ${a}`).toBeTruthy()
    }
  })
  it('設定讀寫與 host-config 都帶 gamepad;設定頁熱鍵總表下方有手把卡片', () => {
    const cfg = read('../src/web/Config.ts')
    expect(cfg).toContain('config.gamepad = normGamepad(loaded.gamepad)')
    expect(cfg).toContain('gamepad: { ...c.gamepad }')
    expect(read('../src/web/settings/tabs/Hotkeys.vue')).toContain('<gamepad-card />')
    const card = read('../src/web/settings/GamepadCard.vue')
    expect(card).toContain('Host.gamepadRecord(true)')
    expect(card).toMatch(/onBeforeUnmount[\s\S]{0,120}Host\.gamepadRecord\(false\)/)
  })
})
