import { afterEach, describe, expect, it } from 'vitest'
import { RateLimiter } from '../src/http/RateLimiter'
import { canSearchNow, findCheapest, firstCap, type SearchLike } from '../src/price/cheapest'

const p = (priceAmount: number, priceCurrency: string) => ({ priceAmount, priceCurrency })

describe('firstCap:目前最低價換成價格上限', () => {
  it.each([
    ['poe2 崇高石', [p(4, 'exalted')], 'poe2', undefined, 342, 4],
    ['poe1 混沌石', [p(3, 'chaos')], 'poe1', null, 200, 3],
    ['神聖石照匯率換算', [p(2, 'divine')], 'poe2', undefined, 342, 684],
    ['只查神聖石 → 單位就是神聖石', [p(2, 'divine')], 'poe2', 'divine', undefined, 2],
    ['沒有匯率換不出來', [p(2, 'divine')], 'poe2', undefined, undefined, null],
    ['其他通貨:用後面第一筆基準通貨', [p(1, 'regal'), p(2, 'exalted')], 'poe2', undefined, 342, 2],
    ['其他通貨而且沒有基準通貨 → 1', [p(1, 'regal')], 'poe2', undefined, 342, 1],
    ['沒標價的略過', [p(0, 'no price'), p(5, 'exalted')], 'poe2', undefined, 342, 5],
    ['一筆都沒有', [], 'poe2', undefined, 342, null]
  ] as const)('%s', (_n, prices, game, option, rate, want) => {
    expect(firstCap(prices, game, option, rate)).toBe(want)
  })
})

describe('findCheapest', () => {
  const first: SearchLike = { id: 'A', result: ['a', 'b'], total: 10000, inexact: true }
  const run = async (answers: Array<SearchLike | Error>, canSearch = () => true) => {
    const caps: number[] = []
    const out = await findCheapest(first, {
      cap: 4,
      canSearch,
      search: async (max) => {
        caps.push(max)
        const r = answers.shift()!
        if (r instanceof Error) throw r
        return r
      }
    })
    return { ...out, caps }
  }
  it('一次就壓到 1 萬筆內:便宜的在前、原本的接後面不重複,總筆數維持原本條件', async () => {
    expect(await run([{ id: 'B', result: ['x', 'a'], total: 700 }])).toEqual({
      caps: [4], state: 'found', result: { id: 'B', result: ['x', 'a', 'b'], total: 10000, inexact: true }
    })
  })
  it('還是超過 → 再壓低', async () => {
    const r = await run([{ id: 'B', result: ['x'], total: 10000, inexact: true }, { id: 'C', result: ['y'], total: 20 }])
    expect([r.caps, r.state, r.result.id, r.result.result]).toEqual([[4, 2], 'found', 'C', ['y', 'x', 'a', 'b']])
  })
  it('壓低後 0 筆 → 用上一次的', async () => {
    const r = await run([{ id: 'B', result: ['x'], total: 10000, inexact: true }, { id: 'C', result: [], total: 0 }])
    expect([r.state, r.result.id, r.result.result]).toEqual(['found', 'B', ['x', 'a', 'b']])
  })
  it('最多多查 3 次,仍超過就說可能不準', async () => {
    const big = () => ({ id: 'B', result: ['x'], total: 10000, inexact: true })
    const r = await run([big(), big(), big(), big()])
    expect([r.caps, r.state]).toEqual([[4, 2, 0.5], 'unsure'])
  })
  it('要等限流就不多查;多查失敗也保留原本的結果', async () => {
    expect(await run([], () => false)).toEqual({ caps: [], state: 'unsure', result: first })
    expect(await run([new Error('429')])).toEqual({ caps: [4], state: 'unsure', result: first })
  })
})

describe('canSearchNow', () => {
  const made: RateLimiter[] = []
  afterEach(() => { made.splice(0).forEach(l => { l.stack.slice().forEach(h => { h.promise.catch(() => {}); h.cancel() }) }) })
  it('有空位才查', async () => {
    const l = new RateLimiter(2, 5); made.push(l)
    await l.wait()
    expect(canSearchNow([l])).toBe(true)
    await l.wait()
    expect(canSearchNow([l])).toBe(false)
  })
})
