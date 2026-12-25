// 一鍵安裝 OCR 語言包:結束碼對照、同時只跑一個、指令寫死。不真的安裝、不叫出 UAC。
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { createOcrPackInstaller, elevateScript, installResultOf, installScript } from '../src/ocr/install-pack'

describe('結束碼 → 結果', () => {
  it('裝好 / 要重開機 / 使用者按否 / 失敗帶錯誤碼', () => {
    expect(installResultOf(0)).toEqual({ kind: 'done' })
    expect(installResultOf(11)).toEqual({ kind: 'restart' })
    expect(installResultOf(10)).toEqual({ kind: 'cancelled' })
    // Node 回報的是無號 32 位元,PowerShell 的 HResult 是負數 → 同一個碼
    expect(installResultOf(-2146498220)).toEqual({ kind: 'failed', code: '0x800f0954' })
    expect(installResultOf(0x800f0954)).toEqual({ kind: 'failed', code: '0x800f0954' })
    expect(installResultOf(null)).toEqual({ kind: 'failed', code: undefined })
  })
})

describe('createOcrPackInstaller', () => {
  it('連按只叫出一次權限視窗,結束後可再試', async () => {
    const procs: EventEmitter[] = []
    const spawn = vi.fn((..._a: unknown[]) => { const p = new EventEmitter(); procs.push(p); return p })
    const install = createOcrPackInstaller({ spawn: spawn as never, log: () => {} })
    const a = install('zh-TW')
    const b = install('zh-TW')
    expect(spawn).toHaveBeenCalledTimes(1)
    procs[0].emit('exit', 10)
    expect([await a, await b]).toEqual([{ kind: 'cancelled' }, { kind: 'cancelled' }])
    const c = install('en-US')
    procs[1].emit('error', new Error('x'))
    expect(await c).toEqual({ kind: 'failed' })
    expect(spawn).toHaveBeenCalledTimes(2)
  })
  it('提權的內容 = 該語言的安裝指令(外層帶的就是內層那一段)', () => {
    const outer = elevateScript(installScript('zh-TW'))
    const inner = Buffer.from(/'-EncodedCommand','([^']+)'/.exec(outer)![1], 'base64').toString('utf16le')
    expect(inner).toBe(installScript('zh-TW'))
    expect(inner).toContain('Language.OCR~~~zh-TW~0.0.1.0')
  })
  it('IPC 不收 renderer 的參數、預覽端不開放', () => {
    const m = /'ocr-install-pack': \{[\s\S]*?\n    \},/.exec(readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8'))?.[0] ?? ''
    expect(m).toContain('preview: false')
    expect(m).toContain('fn: async () =>')
  })
})
