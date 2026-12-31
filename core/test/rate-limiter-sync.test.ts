/** 與伺服器次數對齊(2026-12-31 玩家回報:官網封鎖 3600 秒,查價器自己鎖 21600 秒,重開才能查)。 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RateLimiter } from '../src/http/RateLimiter'

const HOUR = 3600
const waitSeconds = (rl: RateLimiter) => Math.round(RateLimiter.estimateTime(1, [rl]) / 1000)

beforeEach(() => { vi.useFakeTimers({ now: Date.UTC(2026, 11, 31, 13, 50, 15) }) })
afterEach(() => { vi.useRealTimers() })

describe('RateLimiter.syncServer', () => {
  it('封鎖中只等伺服器給的秒數,到期就放行', () => {
    const rl = new RateLimiter(300, 6 * HOUR)
    rl.syncServer(305, 3600)
    expect(waitSeconds(rl)).toBe(3600)
    vi.advanceTimersByTime(1263 * 1000) // 玩家記錄 22:11:18,當時寫 20340 秒
    expect(waitSeconds(rl)).toBe(3600 - 1263)
    vi.advanceTimersByTime((3600 - 1263) * 1000)
    expect(waitSeconds(rl)).toBe(0)
  })

  it('封鎖解除後次數仍高:逐步釋放,不會用完剩下的額度就再鎖 6 小時', () => {
    const rl = new RateLimiter(300, 6 * HOUR)
    rl.syncServer(305, 3600)
    vi.advanceTimersByTime(3600 * 1000)
    rl.syncServer(280)
    expect(rl.stack.length).toBe(280)
    for (let i = 0; i < 20; i++) void rl.wait()
    expect(rl.isFullyUtilized).toBe(true)
    expect(waitSeconds(rl)).toBeLessThan(120)
  })

  it('長視窗:伺服器的次數變少就跟著減(換 IP、別的工具用掉的已過期)', () => {
    const rl = new RateLimiter(300, 6 * HOUR)
    rl.syncServer(300)
    rl.syncServer(1)
    expect(rl.stack.length).toBe(1)
    expect(waitSeconds(rl)).toBe(0)
  })

  it('對齊過之後多出來的次數只可能是這段時間用的,不會太早釋放', () => {
    const rl = new RateLimiter(3, 6 * HOUR)
    rl.syncServer(0)
    vi.advanceTimersByTime(60 * 1000)
    rl.syncServer(3)
    expect(waitSeconds(rl)).toBeGreaterThanOrEqual(6 * HOUR - 60)
  })

  it('短視窗維持保守:當成剛用掉,也不因為伺服器次數較少而減', () => {
    const rl = new RateLimiter(5, 10)
    rl.syncServer(5)
    expect(waitSeconds(rl)).toBe(10)
    rl.syncServer(2)
    expect(rl.stack.length).toBe(5)
  })

  it('短視窗的封鎖比視窗長:照封鎖秒數等,不會提早送出', () => {
    const rl = new RateLimiter(15, 60)
    rl.syncServer(16, 300)
    vi.advanceTimersByTime(61 * 1000)
    expect(waitSeconds(rl)).toBe(239)
  })

  it('封鎖前送出的請求晚回來,不會解除封鎖', () => {
    const rl = new RateLimiter(300, 6 * HOUR)
    rl.syncServer(301, 3600)
    rl.syncServer(299, 0)
    expect(waitSeconds(rl)).toBe(3600)
  })

  it('排隊中遇到封鎖:等到封鎖結束才放行', async () => {
    const rl = new RateLimiter(1, 10)
    rl.syncServer(1)
    let done = false
    void rl.wait().then(() => { done = true })
    rl.syncServer(2, 60)
    await vi.advanceTimersByTimeAsync(59 * 1000)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1000)
    expect(done).toBe(true)
  })
})
