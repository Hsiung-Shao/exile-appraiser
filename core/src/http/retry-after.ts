import type { HttpFetch, HttpResponse } from './HttpClient'

/**
 * 429 處理(借自 poenavi):讀 `Retry-After` 等待後**重試一次**;沒給就等 60 秒;上限可調。
 * 上游 APT 的限流器已會對齊 `X-Rate-Limit-*`,正常情況下不會撞 429;
 * 會撞到的典型情境是使用者同時開著 APT / EE2 共用同一個 IP 額度。
 *
 * 做成 HttpFetch 的裝飾器,交易層與測試都不必知道它的存在。
 */
export interface RetryAfterOptions {
  /** 最多等待幾秒;超過就不等、直接把 429 回應丟回去。預設 60。 */
  maxWaitSeconds?: number
  /** 等待實作(測試可注入假的)。 */
  sleep?: (ms: number) => Promise<void>
  /** 每次等待前通知(UI 顯示「限流中,x 秒後重試」)。 */
  onWait?: (seconds: number) => void
}

export function parseRetryAfter (headers: Headers, fallbackSeconds = 60): number {
  const raw = headers.get('retry-after')
  if (!raw) return fallbackSeconds
  const n = Number(raw)
  if (Number.isFinite(n) && n >= 0) return n
  const at = Date.parse(raw)
  if (!Number.isNaN(at)) return Math.max(0, Math.ceil((at - Date.now()) / 1000))
  return fallbackSeconds
}

/** 秒數 → 「45 秒」「10 分鐘」「1 分 30 秒」/「45 s」「10 min」「1 min 30 s」 */
export function formatWait (seconds: number): { zh: string, en: string } {
  const s = Math.max(1, Math.ceil(seconds))
  if (s < 60) return { zh: `${s} 秒`, en: `${s} s` }
  const m = Math.floor(s / 60); const r = s % 60
  return r ? { zh: `${m} 分 ${r} 秒`, en: `${m} min ${r} s` } : { zh: `${m} 分鐘`, en: `${m} min` }
}

/**
 * 交易站限流的說明(GitHub issue #142:原本只顯示伺服器的「Rate limit exceeded」,使用者看不懂、也不知道要等多久)。
 * `now` 給解除時間用(測試可注入)。
 */
export function rateLimitMessage (seconds: number, now = new Date()): string {
  const w = formatWait(seconds)
  const until = new Date(now.getTime() + Math.max(1, Math.ceil(seconds)) * 1000)
  const hhmm = `${String(until.getHours()).padStart(2, '0')}:${String(until.getMinutes()).padStart(2, '0')}`
  return `交易站目前限制查詢次數(限流),請等 ${w.zh}(約 ${hhmm} 解除)後再查價 / The trade site is rate limiting requests; try again in ${w.en} (around ${hhmm})`
}

/** 還是 429 的回應:`json()` 改成丟出中文說明(交易層讀到 `error.message` 前就會丟) */
function explainRateLimited (res: HttpResponse, seconds: number): HttpResponse {
  const message = rateLimitMessage(seconds)
  return {
    ok: res.ok,
    status: res.status,
    headers: res.headers,
    text: async () => await res.text(),
    json: async () => { throw new Error(message) }
  }
}

export function withRetryAfter (http: HttpFetch, opts: RetryAfterOptions = {}): HttpFetch {
  const maxWait = opts.maxWaitSeconds ?? 60
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)))
  return async (url, init) => {
    const first = await http(url, init)
    if (first.status !== 429) return first
    const seconds = parseRetryAfter(first.headers)
    if (seconds > maxWait) return explainRateLimited(first, seconds)
    opts.onWait?.(seconds)
    await sleep(seconds * 1000)
    const second = await http(url, init)
    return second.status === 429 ? explainRateLimited(second, parseRetryAfter(second.headers)) : second
  }
}
