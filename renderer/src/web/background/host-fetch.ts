/**
 * `Host.proxy` 的 AbortSignal 轉接(2026-10-01 效能修正第 9 步):AbortSignal 過不了 contextBridge / 預覽 RPC,
 * 所以帶 signal 的請求改帶 `requestId` 給 main,signal 觸發時:
 * - 立即以 `signal.reason` reject(與 WHATWG fetch 相同;呼叫端照舊用 `signal.aborted` 判斷);
 * - 送 `fetchAbort(requestId)`(IPC `http-abort`)讓 main 取消進行中的 session fetch。
 * 沒帶 signal 的請求原樣轉交(參數與以前完全相同)。純函式模組(不 import Vue),renderer 測試直接測。
 */
import type { HostApi, HostFetchInit, HostFetchResult } from '@ipc/types'

export type ProxyInit = HostFetchInit & { signal?: AbortSignal }

let seq = 0
/** 每次呼叫唯一的 id(main 端鍵另含來源 / 預覽 cid)。 */
export function newRequestId (): string {
  seq = (seq + 1) % Number.MAX_SAFE_INTEGER
  return `r${Date.now().toString(36)}-${seq.toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function abortReason (signal: AbortSignal): unknown {
  if (signal.reason !== undefined) return signal.reason
  const e = new Error('This operation was aborted')
  e.name = 'AbortError'
  return e
}

export async function fetchViaHost (host: Pick<HostApi, 'fetch' | 'fetchAbort'>, url: string, init?: ProxyInit): Promise<HostFetchResult> {
  if (!init || !('signal' in init)) return await host.fetch(url, init)
  const { signal, ...rest } = init
  if (!signal) return await host.fetch(url, rest)
  if (signal.aborted) throw abortReason(signal)
  const requestId = newRequestId()
  let onAbort: () => void = () => {}
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      reject(abortReason(signal))
      try { void host.fetchAbort?.(requestId)?.catch(() => {}) } catch {} // 通知 main 中止是盡力而為:舊 host 沒有 fetchAbort 或 IPC 已斷時刻意忽略
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
  try {
    return await Promise.race([host.fetch(url, { ...rest, requestId }), aborted])
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}

export function toResponse (r: HostFetchResult): Response {
  const res = new Response(r.body, { status: r.status, statusText: r.statusText, headers: r.headers })
  // 交易站維護中 / 被 Cloudflare 擋時回 HTML,json() 的「Unexpected token '<'」看不懂(GitHub issue #45)→ 換成說明
  // 403 / 5xx 而且不是 JSON(空的本文、純文字「error code: 1020」「Bad gateway」)、502–504(不管本文)也一樣;
  // 500 的 JSON 留原文:可能是查詢本身觸發的,要能回報
  const notJson = !/^\s*[{[]/.test(r.body)
  if (/^\s*</.test(r.body) || (notJson && (r.status === 403 || r.status >= 500)) || (r.status >= 502 && r.status <= 504)) {
    // 驗證頁的標記(Cloudflare 自己的 502 頁也有「cloudflare」字樣,不能只看那個字);訊息開頭由 trade-error.ts 分類
    // 只信 403 / 429 / 503:Cloudflare 也會把 challenge-platform 腳本插進一般網頁(404 等)
    const challenge = [403, 429, 503].includes(r.status) && /cf-chl|challenge-platform|Just a moment|Attention Required/i.test(r.body)
    res.json = async () => {
      if (challenge) throw new Error(`交易站要求 Cloudflare 驗證(HTTP ${r.status}),請到設定開啟驗證視窗 / The trade site requires a Cloudflare check (HTTP ${r.status}); open the check window in settings`)
      throw new Error(`交易站回傳網頁而不是資料(HTTP ${r.status}),可能正在維護或被 Cloudflare 擋下,請稍後再試 / The trade site returned a web page instead of data (HTTP ${r.status}); it may be under maintenance or blocked by Cloudflare, try again later`)
    }
  }
  return res
}
