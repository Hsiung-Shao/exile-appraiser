// 2026-12-11 計時器 / 章節助手縮放:拖曳量 → 數值、設定往返與夾值、接線。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { scaleByDrag } from '../src/web/overlay/overlay-scale'
import { _roundTripForTest } from '../src/web/Config'
import { TIMER_SCALE_DEFAULT, TIMER_SCALE_MAX, TIMER_SCALE_MIN } from '../src/web/overlay/timer-display'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8')

describe('縮放', () => {
  const R = { min: 50, max: 300, step: 5 }
  it('Z1 拖曳量 → 寬高倍率平均 × 原值,依 step 取整、夾在範圍', () => {
    expect(scaleByDrag({ w: 200, h: 100 }, { dx: 0, dy: 0 }, 100, R)).toBe(100)
    expect(scaleByDrag({ w: 200, h: 100 }, { dx: 200, dy: 100 }, 100, R)).toBe(200) // 兩邊都 ×2
    expect(scaleByDrag({ w: 200, h: 100 }, { dx: 200, dy: 0 }, 100, R)).toBe(150) // 平均 ×1.5
    expect(scaleByDrag({ w: 200, h: 100 }, { dx: -150, dy: -75 }, 100, R)).toBe(50) // 夾在最小
    expect(scaleByDrag({ w: 200, h: 100 }, { dx: 2000, dy: 2000 }, 100, R)).toBe(300) // 夾在最大
    expect(scaleByDrag({ w: 200, h: 100 }, { dx: 7, dy: 3 }, 100, R)).toBe(105) // 3.25% → 取整到 5
    expect(scaleByDrag({ w: 0, h: 0 }, { dx: 50, dy: 50 }, 120, R)).toBe(120) // 量不到大小 = 原值
    expect(scaleByDrag({ w: 300, h: 300 }, { dx: 300, dy: 300 }, 16, { min: 10, max: 40, step: 1 })).toBe(32) // 章節助手字級
  })
  it('Z2 timerScale 預設 100、往返、壞值回預設、超出夾值', () => {
    expect(TIMER_SCALE_DEFAULT).toBe(100)
    expect(_roundTripForTest('{}').config.timerScale).toBe(100)
    expect(_roundTripForTest(JSON.stringify({ timerScale: 150 })).config.timerScale).toBe(150)
    expect(_roundTripForTest(JSON.stringify({ timerScale: 'x' })).config.timerScale).toBe(100)
    expect(_roundTripForTest(JSON.stringify({ timerScale: 9999 })).config.timerScale).toBe(TIMER_SCALE_MAX)
    expect(_roundTripForTest(JSON.stringify({ timerScale: 1 })).config.timerScale).toBe(TIMER_SCALE_MIN)
  })
  it('Z3 接線:兩個小視窗都有把手(只在可互動時)、放開才寫、選單收起中止;設定頁滑桿;字串兩語', () => {
    for (const [f, key] of [['renderer/src/web/overlay/TimerWidget.vue', 'config.timerScale = v'], ['renderer/src/web/overlay/GuideCard.vue', 'config.campaignGuide.fontSize = v']] as const) {
      const src = read(f)
      expect(src, f).toMatch(/<div v-if="interactive(?: && !collapsed)?" class="ov-resize"/)
      expect(src, f).toContain('useScaleHandle(')
      expect(src, f).toContain(key)
      expect(src, f).toContain('rs.cancel()')
    }
    expect(read('renderer/src/web/settings/tabs/Timer.vue')).toContain('data-setting="timer-scale"')
    for (const f of ['cmn-Hant', 'en']) {
      const j = JSON.parse(read(`renderer/src/i18n/${f}.json`)).ppz
      expect(j.overlay_resize, f).toBeTruthy()
      expect(j.timer.scale, f).toBeTruthy()
    }
  })
})
