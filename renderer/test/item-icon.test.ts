// 2026-12-21:未鑑定候選物品破圖 / 空白、符文選單破圖(使用者回報)
import * as fs from 'node:fs'
import * as path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { ITEM_ICON_FALLBACK, itemIconSrc, onItemIconError } from '../src/web/ui/item-icon'

const ROOT = path.resolve(__dirname, '../..')

describe('物品圖示替代圖', () => {
  it('沒有圖示(空字串 / null / %NOT_FOUND%)用替代圖,網址照用', () => {
    for (const v of ['', null, undefined, '%NOT_FOUND%']) expect(itemIconSrc(v)).toBe(ITEM_ICON_FALLBACK)
    expect(itemIconSrc('https://web.poecdn.com/a.png')).toBe('https://web.poecdn.com/a.png')
    expect(fs.existsSync(path.join(ROOT, 'renderer/public', ITEM_ICON_FALLBACK))).toBe(true)
  })
  it('下載失敗換成替代圖,只換一次', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const img = { src: 'https://web.poecdn.com/x.png', dataset: {} as Record<string, string> }
    onItemIconError({ target: img } as unknown as Event)
    expect(img.src).toBe(ITEM_ICON_FALLBACK)
    img.src = 'broken'
    onItemIconError({ target: img } as unknown as Event)
    expect(img.src).toBe('broken')
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })
  it('會顯示物品圖示的移植元件都經過替代圖', () => {
    for (const f of ['poe1/src/web/price-check/unidentified-resolver/UnidentifiedResolver.vue', 'poe2/src/web/price-check/unidentified-resolver/UnidentifiedResolver.vue',
      'poe2/src/web/price-check/item-editor/ItemEditorItem.vue', 'poe2/src/web/price-check/item-editor/AugmentEditor.vue']) {
      const s = fs.readFileSync(path.join(ROOT, f), 'utf8')
      expect([f, s.includes('itemIconSrc(') && s.includes('@error="onItemIconError"')]).toEqual([f, true])
    }
  })
})

