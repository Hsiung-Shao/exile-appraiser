// 2026-12-06 設定 > 計時器「目前」:timer-state 記住最後一次進入的區域(每個遊戲一個)、設定頁接線、i18n 兩語。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { AppConfig } from '../src/web/Config'
import { lastAreas, timerArea } from '../src/web/overlay/timer-state'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8')

describe('目前區域', () => {
  it('C1 進入區域 → 記在目前遊戲;基塔弗訊息(level 0)不記;非 speedrun 模式也記', () => {
    const c = AppConfig()
    c.game = 'poe1'
    timerArea('1_3_7', 27)
    expect(lastAreas.poe1).toBe('1_3_7')
    timerArea('2_6_town', 0)
    expect(lastAreas.poe1).toBe('1_3_7')
    c.timerMode = 'stopwatch'
    timerArea('1_3_8_1', 27)
    expect(lastAreas.poe1).toBe('1_3_8_1')
    c.timerMode = 'speedrun'
    c.game = 'poe2'
    timerArea('G1_2', 2)
    expect(lastAreas.poe2).toBe('G1_2')
    expect(lastAreas.poe1).toBe('1_3_8_1')
    c.game = 'poe1'
  })

  it('C2 接線:App.vue 傳 level、設定頁用劇情區域清單與「目前」按鈕', () => {
    expect(read('renderer/src/web/App.vue')).toContain('timerArea(e.area, e.level)')
    const vue = read('renderer/src/web/settings/SpeedrunSection.vue')
    expect(vue).toContain('CAMPAIGN_AREAS')
    expect(vue).toContain('lastAreas')
    expect(vue).toMatch(/data-action="`split-use-current-\$\{i\}`"/)
    expect(vue).not.toContain('PRESET_TOWN_AREAS')
  })

  it('C3 字串兩語都有', () => {
    const keys = ['use_current_short', 'use_current_area', 'use_current_area_to', 'current_area', 'current_area_none', 'area_town', 'area_group_act', 'area_group_interlude', 'area_group_end']
    for (const lang of ['cmn-Hant', 'en']) {
      const j = JSON.parse(read(`renderer/src/i18n/${lang}.json`))
      for (const k of keys) expect(j.ppz.timer[k], `${lang} ${k}`).toBeTruthy()
    }
  })
})
