// 2026-12-31 使用者裁定:祭祀價格預設關,更新後所有人先關一次,需要的自己再開(Config.ts configVersion 5)
import { describe, expect, it } from 'vitest'
import { _roundTripForTest } from '../src/web/Config'

const on = (raw: string | null) => _roundTripForTest(raw).config.ritualPricesEnabled

describe('祭祀價格預設關', () => {
  it('全新安裝、舊設定檔(沒有這欄 / 存著 true)→ 關,而且會寫進檔', () => {
    for (const raw of [null, '{"game":"poe2"}', '{"configVersion":4,"ritualPricesEnabled":true}', '{"ritualPricesEnabled":true}']) {
      expect(on(raw), String(raw)).toBe(false)
      expect(JSON.parse(_roundTripForTest(raw).serialized)).toMatchObject({ configVersion: 5, ritualPricesEnabled: false })
    }
  })
  it('更新後自己打開 → 存檔、重新載入仍是開,不會每次啟動又被關掉', () => {
    const saved = JSON.stringify({ ...JSON.parse(_roundTripForTest('{"configVersion":4,"ritualPricesEnabled":true}').serialized), ritualPricesEnabled: true })
    expect(on(saved)).toBe(true)
    expect(on(_roundTripForTest(saved).serialized)).toBe(true)
  })
  it('只動開關:框選區域、清單位置、最低顯示價值都保留', () => {
    const { config } = _roundTripForTest('{"configVersion":4,"ritualPricesEnabled":true,"ritualRegion":{"x":0.1,"y":0.2,"w":0.3,"h":0.4},"ritualListPos":{"x":0.5,"y":0.5},"ritualMin":{"value":3,"unit":"div"}}')
    expect(config.ritualRegion).toEqual({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 })
    expect(config.ritualListPos).toEqual({ x: 0.5, y: 0.5 })
    expect(config.ritualMin).toEqual({ value: 3, unit: 'div' })
  })
})
