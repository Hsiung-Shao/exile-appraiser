import { describe, expect, it, vi } from 'vitest'
import { cleanFontNames, createFontLister, FONT_NEGATIVE_CACHE_MS } from '../src/system-fonts'

describe('cleanFontNames', () => {
  it('中文字體名、去重(不分大小寫)、去空白、排序', () => {
    expect(cleanFontNames(['微軟正黑體', 'Arial', ' Segoe UI ', 'arial', '', 'Noto Sans TC', '微軟正黑體'])).toEqual(['Arial', 'Noto Sans TC', 'Segoe UI', '微軟正黑體'])
  })
  it('含引號 / 反斜線 / `;{}` / 控制字元 / 亂碼的名稱略過(與 renderer normFontFamily 同一套規則)', () => {
    expect(cleanFontNames(['Ok', 'Bad"Name', 'Bad\\Name', 'Bad\tName', 'Bad�Name', 'Bad;Name', 'Bad{Name', 'Bad}Name'])).toEqual(['Ok'])
  })
})

describe('createFontLister', () => {
  it('成功後快取:只查一次', async () => {
    const run = vi.fn(() => ['B', 'A'])
    const l = createFontLister({ run, platform: 'win32', log: () => {} })
    const [a, b] = await Promise.all([l.list(), l.list()])
    expect(a).toEqual(['A', 'B'])
    expect(b).toEqual(['A', 'B'])
    expect(await l.list()).toEqual(['A', 'B'])
    expect(run).toHaveBeenCalledTimes(1)
  })
  it('失敗 → 空陣列、5 分鐘負快取(期間不查),期滿再試', async () => {
    const run = vi.fn()
      .mockImplementationOnce(() => { throw new Error('gdi32') })
      .mockReturnValueOnce(['Arial'])
    const logs: string[] = []
    const clock = { t: 1_000_000 }
    const l = createFontLister({ run, platform: 'win32', log: m => logs.push(m), now: () => clock.t })
    expect(await l.list()).toEqual([])
    expect(logs[0]).toContain('列字體失敗')
    clock.t += FONT_NEGATIVE_CACHE_MS - 1
    expect(await l.list()).toEqual([])
    expect(run).toHaveBeenCalledTimes(1)
    clock.t += 1
    expect(await l.list()).toEqual(['Arial'])
    expect(run).toHaveBeenCalledTimes(2)
    // 成功後正快取
    clock.t += FONT_NEGATIVE_CACHE_MS * 10
    expect(await l.list()).toEqual(['Arial'])
    expect(run).toHaveBeenCalledTimes(2)
  })
  it('空輸出 → 空陣列、同樣負快取 5 分鐘', async () => {
    const run = vi.fn(() => [])
    const clock = { t: 0 }
    const l = createFontLister({ run, platform: 'win32', log: () => {}, now: () => clock.t })
    expect(await l.list()).toEqual([])
    expect(await l.list()).toEqual([])
    expect(run).toHaveBeenCalledTimes(1)
    clock.t += FONT_NEGATIVE_CACHE_MS
    expect(await l.list()).toEqual([])
    expect(run).toHaveBeenCalledTimes(2)
  })
  it('非 Windows → 空陣列、不查', async () => {
    const run = vi.fn(() => ['Arial'])
    expect(await createFontLister({ run, platform: 'linux', log: () => {} }).list()).toEqual([])
    expect(run).not.toHaveBeenCalled()
  })
})
