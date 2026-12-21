// 2026-12-21 使用者回報符文選單:「選了符文 DPS 沒變」「點 Save 沒有反應」
import * as fs from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { firstEmptySocket } from '@/web/price-check/item-editor/item-editor'

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/web/price-check/item-editor/AugmentEditor.vue')

describe('符文選單', () => {
  it('選了符文放進第一個空插槽;沒有空插槽 = -1(只選取)', () => {
    expect(firstEmptySocket([{}, null, null])).toBe(1)
    expect(firstEmptySocket([{}, {}])).toBe(-1)
    expect(firstEmptySocket(undefined)).toBe(-1)
  })
  it('接線:清單選取走 pickAugment、存檔 / 清除有回饋、字串走 ppz.augment', () => {
    const s = fs.readFileSync(SRC, 'utf8')
    expect(s).not.toContain('v-model:selectedAugment')
    expect(s.match(/@update:selectedAugment="pickAugment"/g)?.length).toBe(10)
    expect(s).toContain('flash("saved")')
    expect(s).toContain('flash("cleared")')
    expect(s).not.toMatch(/t\(":(save|clear|confirm|all|armour)/)
    expect(s).not.toContain('no augments available')
  })
})
