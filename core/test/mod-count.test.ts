import { describe, expect, it } from 'vitest'
import { countAffixes, countRoll, selectModCount, type ModCountFilter } from '../src/games/mod-count'

const mods = (...g: Array<string | undefined>) => g.map(generation => ({ info: { generation, type: generation ? 'x' : 'explicit' } }))
const random = (i: { type: string }) => i.type === 'explicit'

describe('詞綴數量', () => {
  it('只數前後綴;汙染 / 固定不算;沒有標示的隨機詞綴 → 不猜', () => {
    expect(countAffixes(mods('prefix', 'suffix', 'suffix', 'corrupted'), random)).toEqual({ all: 3, prefix: 1, suffix: 2 })
    expect(countAffixes([...mods('prefix'), { info: { generation: undefined, type: 'implicit' } }], random)).toEqual({ all: 1, prefix: 1, suffix: 0 })
    expect(countAffixes(mods('prefix', undefined), random)).toBeNull()
    expect(countAffixes(mods('corrupted'), random)).toBeNull()
  })
  it('切換:換 id、數字換成這件的條數、勾選', () => {
    const f: ModCountFilter = {
      tradeId: ['a'], disabled: true, roll: countRoll(5),
      modCount: { kind: 'all', counts: { all: 5, prefix: 3, suffix: 2 }, ids: { all: ['a'], prefix: ['p'], suffix: ['s'] } }
    }
    selectModCount(f, 'suffix')
    expect(f).toMatchObject({ tradeId: ['s'], disabled: false, modCount: { kind: 'suffix' }, roll: { value: 2, min: 2, max: undefined, default: { min: 2, max: 2 } } })
  })
})
