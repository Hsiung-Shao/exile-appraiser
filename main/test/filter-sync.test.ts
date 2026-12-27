// 過濾器同步(2026-12-15,分支開發中;main/src/filter-sync/):狀態碼、檔名清理、雜湊驗證、只覆蓋自己寫的檔案、
// 備份輪替、檢查排程(啟動 / 遊戲啟動 / 6 小時 / 立即檢查 / 429 重試)。用暫存資料夾 + 假 fetch + 假時鐘,不連網、不開 Electron。
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { createHash } from 'crypto'
import {
  CHECK_INTERVAL_MS, FILTER_SYNC_BASE, FILTER_SYNC_DEV_BASE, MAX_FILTER_BYTES, backupsToPrune, classifyFilterResponse,
  defaultFilterFolder, filterSyncBaseFrom, isFilterSyncUrl, isOnlineFiltersPath, normalizePairCode, parseRetryAfterMs,
  sanitizeFilterFileName
} from '../src/filter-sync/core'
import { SyncScheduler, type CheckTrigger } from '../src/filter-sync/scheduler'
import { FilterSyncService, atomicWrite, type SyncFetch, type SyncFetchResponse, type SyncNotice } from '../src/filter-sync/service'
import { filterSyncToast } from '../src/filter-sync/notice'

const read = (rel: string) => fs.readFileSync(path.join(__dirname, rel), 'utf8')
const sha = (s: string | Buffer) => createHash('sha256').update(s).digest('hex')
const hdr = (h: Record<string, string>) => ({ get: (n: string) => h[n.toLowerCase()] ?? null })
const TOKEN = 'tok_' + 'A'.repeat(39)

// ---------------- 純函式 ----------------

describe('檔名清理', () => {
  it('解碼、去掉路徑與 Windows 不允許的字元、結尾的點與空白,副檔名一定是 .filter', () => {
    expect(sanitizeFilterFileName(encodeURIComponent('我的過濾器.filter'))).toBe('我的過濾器.filter')
    expect(sanitizeFilterFileName(encodeURIComponent('a<b>c:d"e|f?g*h.filter'))).toBe('abcdefgh.filter')
    expect(sanitizeFilterFileName(encodeURIComponent('..\\..\\Windows\\evil.filter'))).toBe('evil.filter')
    expect(sanitizeFilterFileName(encodeURIComponent('../x/y.FILTER'))).toBe('y.filter')
    expect(sanitizeFilterFileName(encodeURIComponent('name. . '))).toBe('name.filter')
    expect(sanitizeFilterFileName(encodeURIComponent('loot.txt'))).toBe('loot.txt.filter')
    expect(sanitizeFilterFileName(encodeURIComponent('CON.filter'))).toBe('_CON.filter')
    expect(sanitizeFilterFileName(encodeURIComponent('tab\there\u0001.filter'))).toBe('tabhere.filter')
  })
  it('清不出名字 / 編碼壞掉 → null', () => {
    expect(sanitizeFilterFileName(null)).toBeNull()
    expect(sanitizeFilterFileName('')).toBeNull()
    expect(sanitizeFilterFileName(encodeURIComponent('...'))).toBeNull()
    expect(sanitizeFilterFileName(encodeURIComponent('.filter'))).toBeNull()
    expect(sanitizeFilterFileName('%E0%A4%A')).toBeNull()
  })
})

describe('主機與資料夾', () => {
  it('正式版只准 https 正式主機;開發版另外允許 http://localhost:5198', () => {
    expect(isFilterSyncUrl(new URL(`${FILTER_SYNC_BASE}/api/sync/filter`), true)).toBe(true)
    expect(isFilterSyncUrl(new URL(FILTER_SYNC_BASE.replace('https:', 'http:') + '/x'), true)).toBe(false)
    expect(isFilterSyncUrl(new URL(`${FILTER_SYNC_DEV_BASE}/api/sync/filter`), true)).toBe(false)
    expect(isFilterSyncUrl(new URL(`${FILTER_SYNC_DEV_BASE}/api/sync/filter`), false)).toBe(true)
    expect(isFilterSyncUrl(new URL('http://localhost:5199/x'), false)).toBe(false)
    expect(isFilterSyncUrl(new URL('https://evil.example/x'), false)).toBe(false)
  })
  it('--filter-sync-base 只在開發版、只接受允許的主機', () => {
    expect(filterSyncBaseFrom([`--filter-sync-base=${FILTER_SYNC_DEV_BASE}`], false)).toBe(FILTER_SYNC_DEV_BASE)
    expect(filterSyncBaseFrom([`--filter-sync-base=${FILTER_SYNC_DEV_BASE}`], true)).toBe(FILTER_SYNC_BASE)
    expect(filterSyncBaseFrom(['--filter-sync-base=https://evil.example'], false)).toBe(FILTER_SYNC_BASE)
    expect(filterSyncBaseFrom([], false)).toBe(FILTER_SYNC_BASE)
  })
  it('http.ts 的白名單含過濾器主機,且用同一個判斷', () => {
    const src = read('../src/http.ts')
    expect(src).toMatch(/ALLOWED_HOSTS = new Set\(\[[^\]]*FILTER_SYNC_HOST\]\)/)
    expect(src).toContain('if (!isAllowedFetchUrl(parsed, app.isPackaged))')
  })
  it('預設資料夾與 onlinefilters', () => {
    expect(defaultFilterFolder('C:\\Docs', 'poe2')).toBe(path.join('C:\\Docs', 'My Games', 'Path of Exile 2'))
    expect(defaultFilterFolder('C:\\Docs', 'poe1')).toBe(path.join('C:\\Docs', 'My Games', 'Path of Exile'))
    expect(isOnlineFiltersPath('C:\\Docs\\My Games\\Path of Exile\\OnlineFilters')).toBe(true)
    expect(isOnlineFiltersPath('C:\\Docs\\My Games\\Path of Exile')).toBe(false)
  })
  it('配對碼大小寫與 - 不拘', () => {
    expect(normalizePairCode('k7qm2xpd')).toBe('K7QM-2XPD')
    expect(normalizePairCode(' K7QM-2XPD ')).toBe('K7QM-2XPD')
    expect(normalizePairCode('K7QM-2XP')).toBeNull()
  })
  it('Retry-After', () => {
    expect(parseRetryAfterMs('30', 0)).toBe(30_000)
    expect(parseRetryAfterMs(null, 0)).toBe(60_000)
    expect(parseRetryAfterMs('0', 0)).toBe(5_000)
    expect(parseRetryAfterMs('999999', 0)).toBe(3_600_000)
    expect(parseRetryAfterMs(new Date(120_000).toUTCString(), 0)).toBe(120_000)
  })
  it('備份輪替:只留最近 3 份', () => {
    expect(backupsToPrune(['1000000000001.filter', '1000000000004.filter', '1000000000002.filter', '1000000000003.filter', 'x.txt']))
      .toEqual(['1000000000001.filter'])
    expect(backupsToPrune(['1000000000001.filter'])).toEqual([])
  })
})

describe('回應分類與驗證', () => {
  const body = Buffer.from('Show\n  BaseType "Mirror"\n')
  const good = { 'x-content-sha256': sha(body), 'x-filter-game': 'poe2', etag: '"v2"', 'x-filter-file': encodeURIComponent('我的.filter'), 'x-filter-reason': 'prices', 'x-filter-updated': '2026-12-15T00:00:00Z' }
  it('200 驗證通過', () => {
    const r = classifyFilterResponse(200, hdr(good), body, 'poe2', 0)
    expect(r).toMatchObject({ kind: 'new', etag: '"v2"', file: '我的.filter', game: 'poe2', reason: 'prices' })
  })
  it('X-Filter-Reason:settings / prices / author 照收,其他值當 null', () => {
    expect(classifyFilterResponse(200, hdr({ ...good, 'x-filter-reason': 'author' }), body, 'poe2', 0)).toMatchObject({ kind: 'new', reason: 'author' })
    expect(classifyFilterResponse(200, hdr({ ...good, 'x-filter-reason': 'whatever' }), body, 'poe2', 0)).toMatchObject({ kind: 'new', reason: null })
    expect(filterSyncToast('cmn-Hant', { kind: 'updated', name: 'X', reason: 'author' }).title).toContain('作者更新了')
  })
  it('SHA-256 不符 / 大寫雜湊也比對 / 沒有標頭', () => {
    expect(classifyFilterResponse(200, hdr({ ...good, 'x-content-sha256': sha('other') }), body, 'poe2', 0)).toMatchObject({ kind: 'invalid', problem: 'sha256' })
    expect(classifyFilterResponse(200, hdr({ ...good, 'x-content-sha256': sha(body).toUpperCase() }), body, 'poe2', 0).kind).toBe('new')
    const { 'x-content-sha256': _drop, ...noSha } = good
    expect(classifyFilterResponse(200, hdr(noSha), body, 'poe2', 0)).toMatchObject({ kind: 'invalid', problem: 'sha256' })
  })
  it('遊戲代別與配對時不同 / 太大 / 空的', () => {
    expect(classifyFilterResponse(200, hdr(good), body, 'poe1', 0)).toMatchObject({ kind: 'invalid', problem: 'game' })
    const big = Buffer.alloc(MAX_FILTER_BYTES)
    expect(classifyFilterResponse(200, hdr({ ...good, 'x-content-sha256': sha(big) }), big, 'poe2', 0)).toMatchObject({ kind: 'invalid', problem: 'size' })
    expect(classifyFilterResponse(200, hdr(good), Buffer.alloc(0), 'poe2', 0)).toMatchObject({ kind: 'invalid', problem: 'empty' })
  })
  it('304 / 401 / 402 / 429 / 503 / 其他', () => {
    const err = Buffer.from(JSON.stringify({ error: '測試碼已過期' }))
    expect(classifyFilterResponse(304, hdr({}), Buffer.alloc(0), 'poe2', 0)).toEqual({ kind: 'unchanged' })
    expect(classifyFilterResponse(401, hdr({}), err, 'poe2', 0)).toMatchObject({ kind: 'unlinked' })
    expect(classifyFilterResponse(402, hdr({}), err, 'poe2', 0)).toEqual({ kind: 'payment', message: '測試碼已過期' })
    expect(classifyFilterResponse(429, hdr({ 'retry-after': '20' }), err, 'poe2', 0)).toMatchObject({ kind: 'retry', retryAfterMs: 20_000 })
    expect(classifyFilterResponse(503, hdr({}), Buffer.from('<html>'), 'poe2', 0)).toMatchObject({ kind: 'retry', retryAfterMs: 60_000, message: null })
    expect(classifyFilterResponse(500, hdr({}), err, 'poe2', 0)).toMatchObject({ kind: 'error', status: 500, message: '測試碼已過期' })
  })
})

// ---------------- 排程 ----------------

function fakeClock () {
  let t = 1_765_000_000_000
  const timers: Array<{ at: number, fn: () => void, id: number }> = []
  let id = 0
  return {
    now: () => t,
    setTimer: (fn: () => void, ms: number) => { const h = ++id; timers.push({ at: t + ms, fn, id: h }); return h },
    clearTimer: (h: unknown) => { const i = timers.findIndex(x => x.id === h); if (i >= 0) timers.splice(i, 1) },
    /** 時間往前推,依序觸發到期的計時器(等每個非同步檢查跑完) */
    async advance (ms: number) {
      const end = t + ms
      for (;;) {
        timers.sort((a, b) => a.at - b.at)
        const next = timers[0]
        if (!next || next.at > end) break
        timers.shift()
        t = next.at
        next.fn()
        await flush()
      }
      t = end
    },
    get pending () { return timers.length }
  }
}
/** 等非同步檢查(含真的檔案 IO)跑完 */
const busyProbes: Array<() => boolean> = []
const flush = async () => {
  for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve))
  // 服務的檢查有真的檔案 IO(執行緒池),等到不忙為止
  const until = Date.now() + 3000
  while (busyProbes.some(b => b()) && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 2))
  for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve))
}

describe('檢查排程', () => {
  function setup (outcome: () => { retryAfterMs?: number } = () => ({})) {
    const clock = fakeClock()
    const runs: CheckTrigger[] = []
    let enabled = true
    const s = new SyncScheduler({
      ...clock,
      enabled: () => enabled,
      run: async (tr) => { runs.push(tr); return outcome() }
    })
    return { clock, runs, s, setEnabled: (v: boolean) => { enabled = v } }
  }

  it('啟動時檢查一次,之後每 6 小時', async () => {
    const { clock, runs, s } = setup()
    expect(s.onStartup()).toEqual({ ok: true })
    await flush()
    expect(runs).toEqual(['startup'])
    expect(s.nextAt).toBe(clock.now() + CHECK_INTERVAL_MS)
    await clock.advance(CHECK_INTERVAL_MS - 1)
    expect(runs).toEqual(['startup'])
    await clock.advance(1)
    expect(runs).toEqual(['startup', 'interval'])
    await clock.advance(CHECK_INTERVAL_MS * 2)
    expect(runs).toEqual(['startup', 'interval', 'interval', 'interval'])
  })

  it('遊戲啟動時檢查,並把 6 小時重新起算', async () => {
    const { clock, runs, s } = setup()
    s.onStartup(); await flush()
    await clock.advance(2 * 60 * 60 * 1000)
    expect(s.onGameStart()).toEqual({ ok: true })
    await flush()
    expect(runs).toEqual(['startup', 'game-start'])
    await clock.advance(CHECK_INTERVAL_MS - 1)
    expect(runs.length).toBe(2)
    await clock.advance(1)
    expect(runs).toEqual(['startup', 'game-start', 'interval'])
  })

  it('兩次檢查至少隔 60 秒(啟動與遊戲附著不連發;立即檢查回剩幾毫秒)', async () => {
    const { clock, runs, s } = setup()
    s.onStartup(); await flush()
    expect(s.onGameStart()).toMatchObject({ ok: false, reason: 'too-soon' })
    await clock.advance(30_000)
    expect(s.manual()).toEqual({ ok: false, reason: 'too-soon', waitMs: 30_000 })
    await clock.advance(30_000)
    expect(s.manual()).toEqual({ ok: true })
    await flush()
    expect(runs).toEqual(['startup', 'manual'])
  })

  it('沒配對:不跑、不排', async () => {
    const { clock, runs, s, setEnabled } = setup()
    setEnabled(false)
    expect(s.onStartup()).toEqual({ ok: false, reason: 'disabled' })
    expect(s.onGameStart()).toEqual({ ok: false, reason: 'disabled' })
    await clock.advance(CHECK_INTERVAL_MS * 3)
    expect(runs).toEqual([])
    expect(clock.pending).toBe(0)
  })

  it('429 / 503 依 Retry-After 重試,最多 3 次,之後回到 6 小時', async () => {
    const { clock, runs, s } = setup(() => ({ retryAfterMs: 10_000 }))
    s.onStartup(); await flush()
    expect(s.pendingKind).toBe('retry')
    await clock.advance(10_000); await clock.advance(10_000); await clock.advance(10_000)
    expect(runs).toEqual(['startup', 'retry', 'retry', 'retry'])
    expect(s.pendingKind).toBe('interval')
    await clock.advance(10_000)
    expect(runs.length).toBe(4)
  })

  it('解除連結後停止所有計時器', async () => {
    const { clock, s, setEnabled } = setup()
    s.onStartup(); await flush()
    setEnabled(false); s.stop()
    expect(clock.pending).toBe(0)
    expect(s.nextAt).toBeNull()
  })
})

// ---------------- 服務(暫存資料夾 + 假 fetch) ----------------

interface FakeServer {
  responses: SyncFetchResponse[]
  calls: Array<{ url: string, method: string, headers: Record<string, string>, body?: string }>
}

function filterResponse (text: string | Buffer, extra: Record<string, string> = {}): SyncFetchResponse {
  const body = Buffer.isBuffer(text) ? text : Buffer.from(text)
  return {
    status: 200,
    headers: hdr({ 'x-content-sha256': sha(body), 'x-filter-game': 'poe2', etag: `"${sha(body).slice(0, 8)}"`, 'x-filter-file': encodeURIComponent('我的過濾器.filter'), 'x-filter-reason': 'settings', 'x-filter-updated': '2026-12-15T01:00:00Z', ...extra }),
    body
  }
}
const status = (code: number, h: Record<string, string> = {}, error?: string): SyncFetchResponse =>
  ({ status: code, headers: hdr(h), body: Buffer.from(error ? JSON.stringify({ error }) : '') })

describe('FilterSyncService', () => {
  let tmp: string
  let docs: string
  let folder: string
  let server: FakeServer
  let notices: SyncNotice[]
  let logs: string[]
  let clock: ReturnType<typeof fakeClock>
  let cryptOk: boolean
  let docsReads: number

  const fetch: SyncFetch = async (url, init) => {
    server.calls.push({ url, method: init.method, headers: init.headers, body: init.body })
    const r = server.responses.shift()
    if (!r) throw new Error('no response queued')
    return r
  }
  const make = () => track(new FilterSyncService({
    baseUrl: 'http://localhost:5198',
    dataDir: path.join(tmp, 'userData', 'filter-sync'),
    documentsDir: () => { docsReads += 1; return docs },
    fetch,
    crypt: {
      available: () => cryptOk,
      encrypt: (s) => Buffer.from(`enc:${Buffer.from(s).toString('base64')}`),
      decrypt: (b) => Buffer.from(b.toString().slice(4), 'base64').toString()
    },
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    notify: (n) => { notices.push(n) },
    log: (l) => { logs.push(l) }
  }))
  const track = (svc: FilterSyncService) => { busyProbes.push(() => svc.scheduler.busy); return svc }
  const pairOk = () => status(200, {}, undefined)
  const pairBody = (game = 'poe2'): SyncFetchResponse => ({ ...pairOk(), body: Buffer.from(JSON.stringify({ token: TOKEN, game, file: '我的過濾器.filter', name: '我的過濾器' })) })
  const target = () => path.join(folder, '我的過濾器.filter')

  async function paired (svc: FilterSyncService, first: SyncFetchResponse = filterResponse('v1')) {
    await svc.load()
    server.responses.push(pairBody(), first)
    const r = await svc.pair('k7qm-2xpd')
    expect(r.ok).toBe(true)
    await flush()
  }

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ea-filter-sync-'))
    docs = path.join(tmp, 'Documents')
    folder = path.join(docs, 'My Games', 'Path of Exile 2')
    fs.mkdirSync(folder, { recursive: true })
    server = { responses: [], calls: [] }
    notices = []
    logs = []
    clock = fakeClock()
    cryptOk = true
    docsReads = 0
  })
  afterEach(() => { busyProbes.length = 0; fs.rmSync(tmp, { recursive: true, force: true }) })

  it('沒配對不發任何請求', async () => {
    const svc = make()
    await svc.load()
    svc.scheduler.onStartup()
    svc.scheduler.onGameStart()
    await clock.advance(CHECK_INTERVAL_MS * 2)
    expect((await svc.checkNow()).ok).toBe(false)
    expect(server.calls).toEqual([])
  })

  it('沒配對完全不讀「文件」資料夾;配對後才讀,解除連結後又不讀(2026-12-26 使用者裁定)', async () => {
    const svc = make()
    await svc.load()
    svc.scheduler.onStartup()
    svc.scheduler.onGameStart()
    await clock.advance(CHECK_INTERVAL_MS * 2)
    await svc.checkNow()
    expect((await svc.view()).folder).toBeNull()
    expect(docsReads).toBe(0)
    server.responses.push(pairBody(), filterResponse('v1'))
    expect((await svc.pair('k7qm-2xpd')).ok).toBe(true)
    await flush()
    expect(docsReads).toBeGreaterThan(0)
    server.responses.push(status(204))
    await svc.unlink()
    docsReads = 0
    await svc.view()
    expect(docsReads).toBe(0)
  })

  it('配對 → 下載寫入 → 304 → 新版覆蓋並備份 → 還原 → 解除連結', async () => {
    const svc = make()
    await paired(svc)
    expect(server.calls[0]).toMatchObject({ url: 'http://localhost:5198/api/sync/pair', method: 'POST', body: JSON.stringify({ code: 'K7QM-2XPD' }) })
    expect(server.calls[1].headers).toEqual({ Authorization: `Bearer ${TOKEN}` })
    expect(fs.readFileSync(target(), 'utf8')).toBe('v1')
    expect(notices).toEqual([{ kind: 'updated', name: '我的過濾器', reason: 'settings' }])
    let v = await svc.view()
    expect(v).toMatchObject({ linked: true, persisted: true, game: 'poe2', file: '我的過濾器.filter', lastCheckOutcome: 'updated', lastCheckTrigger: 'paired', backups: [] })

    // 304:帶上次的 ETag,檔案不動
    await clock.advance(60_000)
    server.responses.push(status(304))
    expect((await svc.checkNow()).ok).toBe(true)
    await flush()
    expect(server.calls[2].headers['If-None-Match']).toBe(`"${sha('v1').slice(0, 8)}"`)
    expect((await svc.view()).lastCheckOutcome).toBe('unchanged')

    // 玩家把檔案刪了:不帶 ETag → 伺服器給完整內容,補回來
    fs.rmSync(target())
    await clock.advance(60_000)
    server.responses.push(filterResponse('v1'))
    await svc.checkNow(); await flush()
    expect(server.calls[3].headers['If-None-Match']).toBeUndefined()
    expect(fs.readFileSync(target(), 'utf8')).toBe('v1')

    // 新版:舊檔先備份再覆蓋
    await clock.advance(60_000)
    server.responses.push(filterResponse('v2', { 'x-filter-reason': 'prices' }))
    await svc.checkNow(); await flush()
    expect(fs.readFileSync(target(), 'utf8')).toBe('v2')
    v = await svc.view()
    expect(v.backups.length).toBe(1)
    expect(v.lastReason).toBe('prices')

    // 還原 v1:目前的 v2 也先備份
    const res = await svc.restore(v.backups[0].id)
    expect(res.ok).toBe(true)
    expect(fs.readFileSync(target(), 'utf8')).toBe('v1')
    v = await svc.view()
    expect(v.lastReason).toBe('restore')
    expect(v.backups.length).toBe(2)

    // 還原後下一版照常覆蓋(還原的檔當成自己寫的,不問)
    await clock.advance(60_000)
    server.responses.push(filterResponse('v3'))
    await svc.checkNow(); await flush()
    expect(fs.readFileSync(target(), 'utf8')).toBe('v3')
    expect((await svc.view()).conflict).toBeNull()

    // 解除連結:DELETE /api/sync/device,刪憑證,檔案留著
    server.responses.push(status(204))
    await svc.unlink()
    expect(server.calls.at(-1)).toMatchObject({ url: 'http://localhost:5198/api/sync/device', method: 'DELETE' })
    expect(fs.existsSync(path.join(tmp, 'userData', 'filter-sync', 'token.bin'))).toBe(false)
    expect(fs.readFileSync(target(), 'utf8')).toBe('v3')
    expect((await svc.view()).linked).toBe(false)
    const n = server.calls.length
    await clock.advance(CHECK_INTERVAL_MS * 2)
    expect(server.calls.length).toBe(n)
  })

  it('憑證加密存檔、重新啟動後還在;不寫進記錄', async () => {
    const svc = make()
    await paired(svc)
    const enc = fs.readFileSync(path.join(tmp, 'userData', 'filter-sync', 'token.bin'), 'utf8')
    expect(enc).not.toContain(TOKEN)
    expect(fs.readFileSync(path.join(tmp, 'userData', 'filter-sync', 'state.json'), 'utf8')).not.toContain(TOKEN)
    const again = make()
    await again.load()
    expect(again.linked).toBe(true)
    expect(logs.join('\n')).not.toContain(TOKEN)
    expect(JSON.stringify(await again.view())).not.toContain(TOKEN)
  })

  it('safeStorage 不可用:不存檔,下次啟動要重新配對', async () => {
    cryptOk = false
    const svc = make()
    await paired(svc)
    expect(svc.linked).toBe(true)
    expect((await svc.view()).persisted).toBe(false)
    expect(fs.existsSync(path.join(tmp, 'userData', 'filter-sync', 'token.bin'))).toBe(false)
    const again = make()
    await again.load()
    expect(again.linked).toBe(false)
  })

  it('雜湊不符 / 代別不符:丟棄,檔案不動', async () => {
    const svc = make()
    await paired(svc)
    await clock.advance(60_000)
    server.responses.push({ ...filterResponse('v2'), headers: hdr({ ...Object.fromEntries(['etag', 'x-filter-file', 'x-filter-game'].map(k => [k, filterResponse('v2').headers.get(k)!])), 'x-content-sha256': sha('v-other') }) })
    await svc.checkNow(); await flush()
    expect(fs.readFileSync(target(), 'utf8')).toBe('v1')
    expect((await svc.view()).lastCheckOutcome).toBe('error')

    await clock.advance(60_000)
    server.responses.push(filterResponse('v2', { 'x-filter-game': 'poe1' }))
    await svc.checkNow(); await flush()
    expect(fs.readFileSync(target(), 'utf8')).toBe('v1')
    expect(logs.some(l => l.includes('驗證失敗(game)'))).toBe(true)
  })

  it('只覆蓋自己寫的檔案:玩家原檔 → 先問;同意 → 備份後覆蓋', async () => {
    fs.writeFileSync(target(), 'player own filter')
    const svc = make()
    await paired(svc)
    expect(fs.readFileSync(target(), 'utf8')).toBe('player own filter')
    let v = await svc.view()
    expect(v.conflict?.file).toBe('我的過濾器.filter')
    expect(v.lastCheckOutcome).toBe('conflict')
    expect(notices).toEqual([{ kind: 'conflict', file: '我的過濾器.filter' }])

    const r = await svc.resolveConflict(true)
    expect(r.ok).toBe(true)
    expect(fs.readFileSync(target(), 'utf8')).toBe('v1')
    v = await svc.view()
    expect(v.conflict).toBeNull()
    expect(v.backups.length).toBe(1)
    const dir = path.join(tmp, 'userData', 'filter-sync', 'backups', '我的過濾器.filter')
    expect(fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]), 'utf8')).toBe('player own filter')
  })

  it('玩家手動改過 EA 寫的檔 → 先問;不同意 → 檔案不動,同一版不再問', async () => {
    const svc = make()
    await paired(svc)
    fs.writeFileSync(target(), 'v1 edited by hand')
    await clock.advance(60_000)
    server.responses.push(filterResponse('v2'))
    await svc.checkNow(); await flush()
    expect((await svc.view()).conflict).not.toBeNull()
    await svc.resolveConflict(false)
    expect(fs.readFileSync(target(), 'utf8')).toBe('v1 edited by hand')
    // 同一版:伺服器回 304(ETag 已記住),不再問
    await clock.advance(60_000)
    server.responses.push(status(304))
    await svc.checkNow(); await flush()
    expect(server.calls.at(-1)!.headers['If-None-Match']).toBe(`"${sha('v2').slice(0, 8)}"`)
    expect((await svc.view()).conflict).toBeNull()
  })

  it('上次寫的是另一份過濾器:對目前這份選「不覆蓋」後照樣帶 ETag,不會每次檢查都再問', async () => {
    const svc = make()
    await paired(svc)
    fs.writeFileSync(path.join(path.dirname(target()), '另一份.filter'), 'player own filter')
    fs.rmSync(target())
    await clock.advance(60_000)
    server.responses.push(filterResponse('v2', { 'x-filter-file': encodeURIComponent('另一份.filter') }))
    await svc.checkNow(); await flush()
    expect((await svc.view()).conflict).not.toBeNull()
    await svc.resolveConflict(false)
    await clock.advance(60_000)
    server.responses.push(status(304))
    await svc.checkNow(); await flush()
    expect(server.calls.at(-1)!.headers['If-None-Match']).toBe(`"${sha('v2').slice(0, 8)}"`)
  })

  it('備份輪替:每份過濾器只留最近 3 版', async () => {
    const svc = make()
    await paired(svc)
    for (const ver of ['v2', 'v3', 'v4', 'v5', 'v6']) {
      await clock.advance(60_000)
      server.responses.push(filterResponse(ver))
      await svc.checkNow(); await flush()
    }
    const v = await svc.view()
    expect(v.backups.length).toBe(3)
    const dir = path.join(tmp, 'userData', 'filter-sync', 'backups', '我的過濾器.filter')
    const contents = fs.readdirSync(dir).sort().map(n => fs.readFileSync(path.join(dir, n), 'utf8'))
    expect(contents).toEqual(['v3', 'v4', 'v5'])
  })

  it('401:刪除憑證、顯示已解除連結、之後不再發請求', async () => {
    const svc = make()
    await paired(svc)
    await clock.advance(60_000)
    server.responses.push(status(401, {}, 'unauthorized'))
    await svc.checkNow(); await flush()
    const v = await svc.view()
    expect(v.linked).toBe(false)
    expect(v.message?.text).toBe('已解除連結。')
    expect(notices.at(-1)).toEqual({ kind: 'unlinked' })
    expect(fs.existsSync(path.join(tmp, 'userData', 'filter-sync', 'token.bin'))).toBe(false)
    const n = server.calls.length
    await clock.advance(CHECK_INTERVAL_MS * 2)
    svc.scheduler.onGameStart()
    await flush()
    expect(server.calls.length).toBe(n)
  })

  it('402:顯示伺服器的訊息、不重試,等下次檢查時機', async () => {
    const svc = make()
    await paired(svc)
    await clock.advance(60_000)
    server.responses.push(status(402, {}, '測試碼已過期,請到網站續期'))
    await svc.checkNow(); await flush()
    const v = await svc.view()
    expect(v.message).toEqual({ kind: 'error', text: '測試碼已過期,請到網站續期' })
    expect(svc.scheduler.pendingKind).toBe('interval')
    expect(v.linked).toBe(true)
  })

  it('429 / 503:依 Retry-After 再試最多 3 次', async () => {
    const svc = make()
    await paired(svc)
    await clock.advance(60_000)
    server.responses.push(status(503, { 'retry-after': '30' }, '物價暫時無法取得'), status(429, { 'retry-after': '30' }), status(503), status(503))
    await svc.checkNow(); await flush()
    expect(svc.scheduler.pendingKind).toBe('retry')
    expect((await svc.view()).message?.text).toContain('物價暫時無法取得')
    await clock.advance(30_000)
    await clock.advance(30_000)
    await clock.advance(60_000)
    expect(server.calls.filter(c => c.url.endsWith('/api/sync/filter')).length).toBe(1 + 1 + 3)
    expect(svc.scheduler.pendingKind).toBe('interval')
  })

  it('配對失敗:404 / 429 顯示伺服器的訊息,沒有憑證', async () => {
    const svc = make()
    await svc.load()
    expect((await svc.pair('abc')).ok).toBe(false)
    expect(server.calls).toEqual([])
    server.responses.push(status(404, {}, '配對碼錯誤或已過期'))
    expect(await svc.pair('K7QM2XPD')).toMatchObject({ ok: false, error: '配對碼錯誤或已過期' })
    server.responses.push(status(429, { 'retry-after': '40' }, '太頻繁'))
    expect(await svc.pair('K7QM2XPD')).toMatchObject({ ok: false, error: '太頻繁(40 秒後再試)' })
    expect(svc.linked).toBe(false)
  })

  it('資料夾不存在就報錯、不自己建立;不能選 onlinefilters', async () => {
    fs.rmSync(folder, { recursive: true })
    const svc = make()
    await paired(svc)
    expect(fs.existsSync(folder)).toBe(false)
    expect((await svc.view()).message?.text).toContain('找不到遊戲資料夾')
    const online = path.join(docs, 'onlinefilters')
    fs.mkdirSync(online, { recursive: true })
    expect((await svc.setFolder(online)).ok).toBe(false)
    const custom = path.join(tmp, 'Custom')
    fs.mkdirSync(custom)
    expect((await svc.setFolder(custom)).ok).toBe(true)
    await clock.advance(60_000)
    server.responses.push(filterResponse('v1'))
    await svc.checkNow(); await flush()
    expect(server.calls.at(-1)!.headers['If-None-Match']).toBeUndefined()
    expect(fs.readFileSync(path.join(custom, '我的過濾器.filter'), 'utf8')).toBe('v1')
  })

  it('剛配對(60 秒內)找不到資料夾,選好就立刻寫入;同一個資料夾不重抓;伺服器要求稍後再試時照舊等', async () => {
    fs.rmSync(folder, { recursive: true })
    const svc = make()
    await paired(svc)
    const custom = path.join(tmp, 'Custom')
    fs.mkdirSync(custom)
    server.responses.push(filterResponse('v1'))
    expect((await svc.changeFolder(custom)).ok).toBe(true)
    await flush()
    expect(fs.readFileSync(path.join(custom, '我的過濾器.filter'), 'utf8')).toBe('v1')
    const n = server.calls.length
    await svc.changeFolder(custom); await flush()
    expect(server.calls).toHaveLength(n)
    await clock.advance(60_000)
    server.responses.push(status(429, { 'retry-after': '40' }, '太頻繁'))
    await svc.checkNow(); await flush()
    fs.mkdirSync(folder, { recursive: true })
    await svc.changeFolder(folder); await flush()
    expect(server.calls).toHaveLength(n + 1)
  })

  it('本文位元組原樣寫入(含 BOM)', async () => {
    const bytes = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('Show # 中文\r\n')])
    const svc = make()
    await paired(svc, filterResponse(bytes))
    expect(fs.readFileSync(target()).equals(bytes)).toBe(true)
  })

  it('安全寫入:失敗時原檔不動、暫存檔不留', async () => {
    fs.writeFileSync(target(), 'original')
    const dirAsTarget = path.join(folder, 'isdir.filter')
    fs.mkdirSync(dirAsTarget)
    await expect(atomicWrite(dirAsTarget, Buffer.from('x'))).rejects.toThrow()
    expect(fs.readdirSync(folder).filter(n => n.endsWith('.ea-tmp'))).toEqual([])
    await atomicWrite(target(), Buffer.from('new'))
    expect(fs.readFileSync(target(), 'utf8')).toBe('new')
    expect(fs.readdirSync(folder).filter(n => n.endsWith('.ea-tmp'))).toEqual([])
  })
})

describe('接線守門', () => {
  const main = read('../src/main.ts')
  it('IPC 全部 invoke + preview: false;事件不進預覽', async () => {
    for (const ch of ['filter-sync-get', 'filter-sync-pair', 'filter-sync-check', 'filter-sync-unlink', 'filter-sync-restore', 'filter-sync-resolve', 'filter-sync-pick-folder']) {
      const m = new RegExp(`'${ch}': \\{ kind: 'invoke', preview: false|'${ch}': \\{\\s*kind: 'invoke',\\s*preview: false`).exec(main)
      expect(m, ch).not.toBeNull()
    }
    const { PREVIEW_EVENTS } = await import('../src/host-handlers')
    expect(PREVIEW_EVENTS.has('filter-sync-state')).toBe(false)
  })
  it('檢查時機:啟動、遊戲附著', () => {
    expect(main).toContain('filterSync.scheduler.onStartup()')
    expect(main).toContain('poeWindow?.onAttach(() => { filterSync.scheduler.onGameStart() })')
  })
  it('不模擬按鍵:同步模組不碰 keyTap / uiohook / SendInput', () => {
    for (const f of ['core.ts', 'scheduler.ts', 'service.ts', 'notice.ts']) {
      expect(read(`../src/filter-sync/${f}`)).not.toMatch(/keyTap|uiohook|SendInput|sendInputEvent/i)
    }
  })
  it('通知只提示在遊戲按重新載入(兩語)', () => {
    expect(filterSyncToast('cmn-Hant', { kind: 'updated', name: 'X', reason: 'prices' }).hint).toContain('重新載入')
    expect(filterSyncToast('en', { kind: 'updated', name: 'X', reason: null }).hint).toContain('Reload')
    expect(filterSyncToast('cmn-Hant', { kind: 'conflict', file: 'a.filter' }).hint).toContain('a.filter')
  })
})
