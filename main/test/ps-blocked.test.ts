/**
 * Windows 拒絕啟動 PowerShell(防毒 / 管理原則;使用者 2026-12-29 截圖「無法使用:spawn EPERM」)。
 * Node 的 `spawn` 遇到 EPERM 是**當場拋出**,不是 `error` 事件(只有 ENOENT / EACCES 等少數走事件)。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

const calls = vi.hoisted(() => ({ n: 0, code: 'EPERM' }))
vi.mock('node:child_process', async (orig) => {
  const deny = () => { calls.n++; throw Object.assign(new Error(`spawn ${calls.code}`), { code: calls.code }) }
  return { ...await orig<typeof import('node:child_process')>(), spawn: deny, execFile: deny }
})

import { START_RETRY_MS, WinOcr } from '../src/ocr/WinOcr'
import { createOcrPackInstaller } from '../src/ocr/install-pack'
import { createFontLister } from '../src/system-fonts'
import { processWindowTitles } from '../src/windowing/GameDetector'

class Ocr extends WinOcr {
  protected override launch () { return { command: 'powershell.exe', args: [] } }
}

afterEach(() => { vi.useRealTimers(); calls.n = 0; calls.code = 'EPERM' })

describe('PowerShell 被拒絕啟動', () => {
  it.each(['EPERM', 'EACCES'])('%s → 回報被擋,不是原始錯誤碼;記錄一行', async (code) => {
    calls.code = code
    const logs: string[] = []
    const ocr = new Ocr('x', { log: m => logs.push(m) })
    expect(await ocr.available()).toMatchObject({ ok: false, error: 'spawn-failed', reason: 'ps-blocked' })
    expect(logs.filter(l => l.includes(code))).toHaveLength(1)
  })
  it('其他啟動錯誤不說成被擋', async () => {
    calls.code = 'UNKNOWN'
    const r = await new Ocr('x', { log: () => {} }).available()
    expect(r).toMatchObject({ ok: false, message: 'spawn UNKNOWN' })
    expect(r).not.toHaveProperty('reason')
  })
  it('掃描不會每秒重試:越失敗隔越久;按「重新檢查」馬上再試', async () => {
    vi.useFakeTimers()
    const ocr = new Ocr('x', { log: () => {} })
    for (let i = 0; i < 60; i++) { await ocr.recognize(Buffer.from('a')).catch(() => {}); vi.advanceTimersByTime(1000) }
    expect(calls.n).toBeLessThanOrEqual(START_RETRY_MS.length + 1)
    const n = calls.n
    await ocr.available({ fresh: true })
    expect(calls.n).toBe(n + 1)
  })
  it('其他用到 PowerShell 的地方也不會拋出去', async () => {
    expect(await createOcrPackInstaller({ log: () => {} })('zh-TW')).toEqual({ kind: 'failed' })
    expect(await createFontLister({ platform: 'win32', log: () => {} }).list()).toEqual([])
    expect(await processWindowTitles()).toBeNull()
  })
})
