// 回報前先確認是不是最新版(2026-12-27,使用者要求):舊版先請更新,不開回報頁;查不到不擋。
import * as fs from 'node:fs'
import * as path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { UpdaterInfo } from '@ipc/types'
import { checkReportVersion, FRESH_MS, type VersionSource } from '../src/web/report-version'
import { buildReport } from '../src/web/feedback'

const NOW = 1_000_000_000
const info = (p: Partial<UpdaterInfo>): UpdaterInfo => ({ state: 'initial', reason: 'unsigned-build', currentVersion: '0.9.3', ...p })
function source (first: UpdaterInfo, after: UpdaterInfo = first) {
  let cur = first
  const subs = new Set<(i: UpdaterInfo) => void>()
  const check = vi.fn(async () => { cur = after })
  const src: VersionSource = { get: async () => cur, check, subscribe: (cb) => { subs.add(cb); return () => { subs.delete(cb) } } }
  return { src, check, subs, push: (i: UpdaterInfo) => { cur = i; for (const s of subs) s(i) } }
}
const run = (s: VersionSource, onWait = () => {}) => checkReportVersion(s, { now: () => NOW, timeoutMs: 50, onWait })

describe('checkReportVersion', () => {
  it('已知有新版(可下載 / 下載中 / 已下載 / 更新失敗)→ outdated,不再連網', async () => {
    for (const i of [info({ state: 'available', version: '0.9.6' }), info({ state: 'downloading', version: '0.9.6' }), info({ state: 'downloaded', version: '0.9.6' }), info({ state: 'error', version: '0.9.6', errorKind: 'disk-space' })]) {
      const s = source(i)
      expect((await run(s.src)).kind).toBe('outdated')
      expect(s.check).not.toHaveBeenCalled()
    }
  })
  it('剛檢查過是最新版 → 直接回報;超過時間 → 重新檢查,發現新版就擋', async () => {
    const fresh = source(info({ state: 'not-available', checkedAt: NOW - 1000 }))
    expect(await run(fresh.src)).toEqual({ kind: 'latest' })
    expect(fresh.check).not.toHaveBeenCalled()
    const wait = vi.fn()
    const old = source(info({ state: 'not-available', checkedAt: NOW - FRESH_MS }), info({ state: 'available', version: '0.9.6' }))
    expect((await run(old.src, wait)).kind).toBe('outdated')
    expect(wait).toHaveBeenCalledTimes(1)
  })
  it('更新器正在檢查中 → 等推播的結果,結束後取消訂閱', async () => {
    const s = source(info({ state: 'checking' }))
    const p = run(s.src)
    await new Promise(r => setTimeout(r, 5))
    s.push(info({ state: 'downloading', version: '0.9.6' }))
    expect((await p).kind).toBe('outdated')
    expect(s.subs.size).toBe(0)
  })
  it('查不到(斷網 / 開發模式 / 逾時 / 丟例外)→ unknown,不擋回報', async () => {
    expect(await run(source(info({}), info({ state: 'error', errorKind: 'network' })).src)).toEqual({ kind: 'unknown' })
    expect(await run(source(info({})).src)).toEqual({ kind: 'unknown' })
    expect(await run(source(info({ state: 'checking' })).src)).toEqual({ kind: 'unknown' })
    expect(await run({ get: async () => { throw new Error('x') }, check: async () => {}, subscribe: () => () => {} })).toEqual({ kind: 'unknown' })
  })
  it('報告的版本行註明檢查結果', () => {
    const body = (versionCheck?: 'latest' | 'unknown') => buildReport({ game: 'poe2', realm: 'intl', language: 'en', uiLanguage: 'en', version: '0.9.6', versionCheck }).body
    expect(body('latest')).toContain('- Version: 0.9.6 (latest)\n')
    expect(body('unknown')).toContain('- Version: 0.9.6 (could not check for updates)\n')
    expect(body()).toContain('- Version: 0.9.6\n')
  })
})

it('App.vue 模板用到的自家元件都有登記(漏登記時畫面靜默不出現;本對話框第一版就是這樣)', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '../src/web/App.vue'), 'utf8')
  const template = src.slice(0, src.indexOf('<script')).replace(/<!--[\s\S]*?-->/g, '')
  const registered = /components: \{([^}]*)\}/.exec(src)![1].split(',').map(s => s.trim().split(':')[0])
  const used = [...new Set([...template.matchAll(/<([a-z]+(?:-[a-z]+)+)[\s>]/g)].map(m => m[1].replace(/(^|-)([a-z])/g, (_, __, c: string) => c.toUpperCase())))]
  expect(used).toContain('ReportUpdateDialog')
  expect(used.filter(u => !registered.includes(u))).toEqual([])
})
