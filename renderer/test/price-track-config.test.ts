// 2026-11-30 懸浮選單物價追蹤設定 `priceTrack`(Config.ts:介面、預設、serialize、applyLoaded;不進 host-config)
import { describe, expect, it } from 'vitest'
import { _roundTripForTest } from '../src/web/Config'

describe('priceTrack 設定檔往返', () => {
  it('全新 / 舊設定檔沒有這欄 → 開關預設關,且會寫進檔', () => {
    for (const raw of [null, '{"game":"poe1"}', '{"priceTrack":{"poe2":[{"key":"currency|A"}]}}']) {
      const { config, serialized } = _roundTripForTest(raw)
      expect(config.priceTrack.enabled).toBe(false)
      expect(JSON.parse(serialized).priceTrack.enabled).toBe(false)
    }
  })
  it('使用者打開 → 存檔 → 重新載入仍是開(不重置);釘選與單位一起保留', () => {
    const first = _roundTripForTest('{"priceTrack":{"enabled":true,"unit":"div","poe2":[{"key":"currency|Divine Orb"}]}}')
    expect(first.config.priceTrack.enabled).toBe(true)
    const again = _roundTripForTest(first.serialized)
    expect(again.config.priceTrack).toMatchObject({ enabled: true, unit: 'div', poe2: [{ key: 'currency|Divine Orb' }] })
    expect(_roundTripForTest(again.serialized).config.priceTrack.enabled).toBe(true)
    // 關掉也照存檔
    expect(_roundTripForTest('{"priceTrack":{"enabled":false}}').config.priceTrack.enabled).toBe(false)
  })
})
