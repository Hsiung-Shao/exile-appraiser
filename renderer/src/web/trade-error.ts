/**
 * 查價失敗的原因分類(2026-12-19 使用者要求;GitHub issue #159 #166–#170 都是限流 / HTTP 502)。
 * 限流、Cloudflare 驗證、交易站故障、網路不通都不是程式問題:錯誤框改用一般說明(TradeErrorText.vue),
 * 而且不放「回報問題」(ReportInline.vue mode="trade")。回 null = 其他錯誤(查詢被拒、回應格式不對…)→ 照舊顯示原文並可回報。
 * login(2026-12-30):國際服調低未登入查詢的複雜度上限,幾個條件就回 400「Query is too complex … Logging in will increase this limit.」;
 * 在驗證視窗登入後恢復。2026-12-31 使用者裁定:凡是 too complex 都算這一類(不管有沒有提到登入),一律提醒登入、不顯示任何回報按鈕
 * (錯誤框的與查價面板最下方的「回報這件 / 複製報告」,後者看 `tooComplexShown`)。
 * `error` 是交易層丟出的訊息字串:core/src/http(429、沒有結果清單)、host-fetch.ts(HTML)、兩代 common.ts(Retry after)、main/src/http.ts(逾時)。
 */
import { computed, shallowRef } from 'vue'

export type TradeErrorKind = 'rate_limit' | 'login' | 'cloudflare' | 'service_down' | 'network'

export interface TradeErrorInfo {
  kind: TradeErrorKind
  /** 還要等幾秒(rate_limit;交易站沒說就沒有)。 */
  seconds?: number
  /** 約幾點解除(rate_limit,交易站回 429 時)。 */
  until?: string
  /** HTTP 狀態(cloudflare / service_down)。 */
  status?: number
}

const NETWORK_RE = /net::ERR_(?:INTERNET_DISCONNECTED|NETWORK_|NAME_NOT_RESOLVED|NAME_RESOLUTION_FAILED|CONNECTION_|TIMED_OUT|ADDRESS_UNREACHABLE|PROXY_|TUNNEL_|SOCKS_|SOCKET_NOT_CONNECTED|SSL_|CERT_|EMPTY_RESPONSE|INCOMPLETE_CHUNKED_ENCODING|CONTENT_LENGTH_MISMATCH|HTTP2_|QUIC_)|request timed out after \d+ ms|^Failed to fetch$/

export function classifyTradeError (error: string | null | undefined): TradeErrorInfo | null {
  if (!error) return null
  const queue = /^Retry after (\d+) seconds$/.exec(error)
  if (queue) return { kind: 'rate_limit', seconds: Number(queue[1]) }
  if (error.startsWith('交易站目前限制查詢次數')) {
    const wait = /請等 (?:(\d+) 分鐘?)? ?(?:(\d+) 秒)?/.exec(error)
    return {
      kind: 'rate_limit',
      seconds: wait ? Number(wait[1] ?? 0) * 60 + Number(wait[2] ?? 0) : undefined,
      until: /約 (\d\d:\d\d) 解除/.exec(error)?.[1]
    }
  }
  if (/^Rate limit exceeded/i.test(error)) return { kind: 'rate_limit' }
  if (/Query is too complex/i.test(error)) return { kind: 'login' }
  if (NETWORK_RE.test(error)) return { kind: 'network' }
  if (/^(?:Service|Temporarily) Unavailable/i.test(error)) return { kind: 'service_down' }

  const status = Number(/\(HTTP (\d{3})/.exec(error)?.[1])
  if (error.startsWith('交易站要求 Cloudflare 驗證')) return { kind: 'cloudflare', status }
  if (error.startsWith('交易站回傳網頁而不是資料')) {
    if (status === 403) return { kind: 'cloudflare', status }
    // 其他狀態(404、轉址後的 200 網頁…)是網址或請求有問題 → 可回報
    return status >= 500 ? { kind: 'service_down', status } : null
  }
  if (error.startsWith('交易站回應格式不對') && status >= 500) return { kind: 'service_down', status }
  return null
}

const tooComplexBoxes = shallowRef(0)
/** 畫面上正顯示「查詢超過上限」的錯誤框(TradeErrorText.vue 掛上 / 換錯誤 / 卸載時回報)→ App.vue 藏起最下方的回報按鈕。 */
export const tooComplexShown = computed(() => tooComplexBoxes.value > 0)
export function trackTooComplex (delta: 1 | -1): void { tooComplexBoxes.value += delta }
