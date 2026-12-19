// 拆粉列位置守門(2026-12-06 使用者裁定):PoE1 傳奇的拆粉列與神聖石匯率畫在同一列(App.vue `.rate-row`),
// 不再畫在 CheckedItem 最底。
import * as fs from 'node:fs'
import * as path from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(__dirname, '../..')
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8')

describe('拆粉列位置', () => {
  it('App.vue 把拆粉列畫在匯率列裡', () => {
    const app = read('renderer/src/web/App.vue')
    const row = app.match(/<div v-if="ratePair\.snap\.value \|\| dustItem" class="rate-row">[\s\S]*?<\/div><dust-value[^>]*\/><rate-picker[^>]*\/><\/div>/)
    expect(row).not.toBeNull()
    expect(row![0]).toContain('data-divine-rate')
    expect(app).toMatch(/dustItem: computed\(\(\) => loadedGame\.value === 'poe1'/)
    expect(app).toMatch(/\.rate-row \{[^}]*display: flex;[^}]*flex-wrap: wrap;/)
  })

  it('CheckedItem 不再自己畫拆粉列', () => {
    const ci = read('poe1/src/web/price-check/CheckedItem.vue')
    expect(ci).not.toContain('<dust-value')
    expect(ci).not.toContain("import DustValue")
  })

  it('DustValue 不帶上方外距(間距由 .rate-row 管)', () => {
    const dv = read('poe1/src/web/price-check/expected-value/DustValue.vue')
    expect(dv).toMatch(/data-dust-value/)
    expect(dv).not.toMatch(/\bmt-2\b/)
  })
})
