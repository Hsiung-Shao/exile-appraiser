/**
 * 「登入交易站 / 開啟驗證視窗」的內建視窗(IPC `open-captcha`)。
 *
 * 交易站整頁由 `web.poecdn.com` 的程式檔畫出來,那個主機連不到時頁面是全白的、沒有任何訊息(issue #248,2026-12-31 擋掉該主機重現)。
 * → 頁面空白時先清快取重新載入一次(快取裡的壞檔);還是空白或整頁載入失敗,就在視窗裡說明是哪個主機、給重新載入。
 */
import { BrowserWindow, type Session, type WebContents } from 'electron'
import type { ToastLang } from './startup-toast'
import { markWindow } from './linux/gamescope-overlay'
import { isGamescope } from './linux/session'

const POLL_MS = 1000
/** 還在載入、也沒有檔案失敗 → 最多等這麼久才當成空白 */
export const BLANK_WAIT_MS = 25_000
/** 已經有檔案失敗或載入完成 → 給頁面這麼久畫出來 */
export const BLANK_SETTLE_MS = 4000

export interface PageState { blank: boolean, loading: boolean, failed: number, sinceNavMs: number, sinceIdleMs: number, reloaded: boolean }
/** 這一刻要做什麼(純函式) */
export function blankAction (s: PageState): 'ok' | 'wait' | 'reload' | 'explain' {
  if (!s.blank) return 'ok'
  const settled = !s.loading && s.sinceIdleMs >= BLANK_SETTLE_MS
  if (!settled && s.sinceNavMs < BLANK_WAIT_MS) return 'wait'
  return s.reloaded ? 'explain' : 'reload'
}

const esc = (s: string): string => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

/** 說明頁(data: 網址;沒有程式碼,重新載入是一般連結) */
export function problemPage (lang: ToastLang, url: string, hosts: readonly string[], detail: string): string {
  const en = lang === 'en'
  const list = hosts.length ? hosts : [new URL(url).host]
  const t = en
    ? {
        title: 'The trade site did not load',
        why: 'The page came back empty because these addresses could not be reached:',
        tips: ['Turn your VPN, proxy or game accelerator on or off, then reload', 'If you use an ad blocker, DNS filter or firewall, allow the addresses above', 'Try another network, such as a phone hotspot'],
        retry: 'Reload'
      }
    : {
        title: '交易站沒有載入成功',
        why: '網頁是空白的,因為連不到這些位址:',
        tips: ['開啟或關閉 VPN、代理或遊戲加速器後,重新載入', '有用廣告阻擋、DNS 過濾或防火牆的話,放行上面的位址', '換一個網路試試,例如手機熱點'],
        retry: '重新載入'
      }
  const html = `<!doctype html><html lang="${en ? 'en' : 'zh-Hant'}"><meta charset="utf-8"><title>${t.title}</title>
<style>body{background:#16181d;color:#e6e3da;font:16px/1.7 system-ui,"Microsoft JhengHei",sans-serif;max-width:620px;margin:12vh auto;padding:0 24px}h1{font-size:24px}code{color:#e8c56a}a{display:inline-block;margin-top:12px;padding:8px 22px;background:#c8a24a;color:#16181d;border-radius:6px;text-decoration:none;font-weight:600}small{display:block;margin-top:20px;color:#9a978e}</style>
<h1>${t.title}</h1><p>${t.why}</p><ul>${list.map(h => `<li><code>${esc(h)}</code></li>`).join('')}</ul>
<ul>${t.tips.map(s => `<li>${s}</li>`).join('')}</ul><a href="${esc(url)}">${t.retry}</a>${detail ? `<small>${esc(detail)}</small>` : ''}</html>`
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`
}

/** 看得到的文字或圖都沒有(空白頁裡仍有看不見的 iframe) */
const BLANK_JS = '!document.body || (!document.body.innerText.trim() && ![...document.querySelectorAll("iframe,img,canvas,input")].some(e => e.offsetWidth > 20 && e.offsetHeight > 20))'

export interface TradeWindowDeps {
  lang: () => ToastLang
  denyNewWindows: (wc: WebContents) => void
  log?: (m: string) => void
}

export function createTradeWindow (deps: TradeWindowDeps): (url: string) => void {
  const log = deps.log ?? ((m: string) => { console.warn(m) })
  let win: BrowserWindow | null = null

  const open = (url: string): BrowserWindow => {
    const w = new BrowserWindow({ width: 1000, height: 760, title: 'ExileAppraiser — trade site', autoHideMenuBar: true })
    if (isGamescope()) {
      // SteamOS 遊戲模式只畫有標記的視窗,而且沒有標題列可以關 → Esc 關閉
      markWindow(w, true)
      w.webContents.on('before-input-event', (_e, i) => { if (i.type === 'keyDown' && i.code === 'Escape') w.close() })
    }
    const wc = w.webContents
    const ses: Session = wc.session
    /** 這次導覽裡載入失敗的主機 → 原因 */
    const failed = new Map<string, string>()
    let navAt = Date.now()
    let idleAt = Date.now()
    let reloaded = false
    let watching = false
    let target = url
    const note = (id: number | undefined, type: string, link: string, why: string): void => {
      if (id !== wc.id || (type !== 'script' && type !== 'stylesheet') || why === 'net::ERR_ABORTED') return
      const { host } = new URL(link)
      if (!failed.has(host)) log(`[trade-window] 載入失敗 ${host}:${why}`)
      failed.set(host, why)
    }
    // 每種事件整個 session 只能掛一個;視窗關掉就拿掉
    ses.webRequest.onErrorOccurred((d) => { note(d.webContentsId, d.resourceType, d.url, d.error) })
    ses.webRequest.onCompleted((d) => { if (d.statusCode >= 400) note(d.webContentsId, d.resourceType, d.url, `HTTP ${d.statusCode}`) })

    const explain = (detail: string): void => {
      watching = false
      log(`[trade-window] 說明頁:${target}(${[...failed].map(([h, r]) => `${h} ${r}`).join('、') || detail})`)
      void wc.loadURL(problemPage(deps.lang(), target, [...failed.keys()], detail || [...failed.values()][0] || '')).catch(() => {})
    }
    wc.on('did-start-navigation', (d) => {
      if (!d.isMainFrame || d.isSameDocument) return
      failed.clear()
      watching = false
    })
    wc.on('did-navigate', (_e, link) => {
      if (!/^https?:/.test(link)) return
      target = link
      navAt = idleAt = Date.now()
      watching = true
    })
    wc.on('did-stop-loading', () => { idleAt = Date.now() })
    wc.on('did-fail-load', (_e, code, desc, link, isMain) => {
      // -3 = 被新的導覽取代
      if (!isMain || code === -3 || !/^https?:/.test(link)) return
      target = link
      failed.set(new URL(link).host, desc)
      explain('')
    })
    const timer = setInterval(() => {
      if (!watching || w.isDestroyed()) return
      const nav = navAt
      void wc.executeJavaScript(BLANK_JS).then((blank: boolean) => {
        if (!watching || nav !== navAt || w.isDestroyed()) return
        const now = Date.now()
        const act = blankAction({ blank, loading: wc.isLoading(), failed: failed.size, sinceNavMs: now - navAt, sinceIdleMs: now - idleAt, reloaded })
        if (act === 'wait') return
        watching = false
        if (act === 'ok') { reloaded = false; return }
        if (act === 'explain') { explain(''); return }
        reloaded = true
        log(`[trade-window] 頁面空白,清快取重新載入:${target}`)
        void ses.clearCache().catch(() => {}).then(() => { if (!w.isDestroyed()) wc.reloadIgnoringCache() })
      }).catch(() => {}) // 導覽途中執行環境會消失,下一輪再看
    }, POLL_MS)
    w.on('closed', () => {
      clearInterval(timer)
      ses.webRequest.onErrorOccurred(null)
      ses.webRequest.onCompleted(null)
      if (win === w) win = null
    })
    // 交易站開的新視窗(物品連結…)也不在 Electron 裡開
    deps.denyNewWindows(wc)
    return w
  }

  return (url) => {
    if (win && !win.isDestroyed()) win.focus()
    else win = open(url)
    // 失敗由 did-fail-load 處理
    void win.loadURL(url).catch(() => {})
  }
}
