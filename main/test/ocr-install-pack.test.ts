// 一鍵安裝 OCR 語言包:結束碼對照、同時只跑一個、指令寫死。不真的安裝、不叫出 UAC。
import { EventEmitter } from 'node:events'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { COPY_OCR_DATA, copyScript, createOcrPackInstaller, elevateScript, findOcrData, installResultOf, installScript, ocrPackFacts } from '../src/ocr/install-pack'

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
    expect(inner.endsWith(installScript('zh-TW'))).toBe(true) // 前面是模組路徑那一行(ps-modules.ts)
    expect(inner).toContain('Language.OCR~~~zh-TW~0.0.1.0')
  })
  it('IPC 不收 renderer 的參數、預覽端不開放', () => {
    const m = /'ocr-install-pack': \{[\s\S]*?\n    \},/.exec(readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8'))?.[0] ?? ''
    expect(m).toContain('preview: false')
    expect(m).toContain('fn: async () =>')
    // 確定缺少才動 Windows
    const guard = m.indexOf("now.error !== 'lang-missing'")
    expect(guard).toBeGreaterThan(0)
    expect(m.indexOf('await installOcrPack(')).toBeGreaterThan(guard)
  })
})

// 2026-12-27 使用者回報:「已安裝:—」、重開機仍偵測不到。Windows OCR 寫死讀 C:\Windows\OCR,系統槽不是 C: 就讀不到
describe('Windows 不在 C: → 語言資料複製到 C:\\Windows\\OCR', () => {
  const run = (root: string) => {
    // 真的跑 PowerShell,只把兩個位置換成暫存資料夾
    const s = COPY_OCR_DATA.replace('$env:SystemRoot', `'${root}\\sys'`).replaceAll('C:\\Windows\\OCR', `${root}\\c`)
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference='Stop'; $tag='zh-TW'; ${s}`], { encoding: 'utf8' })
    expect(r.stderr).toBe('')
    expect(r.status).toBe(0)
  }
  it.runIf(process.platform === 'win32')('沒有就複製、已經有的不覆蓋、來源不存在不動作', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'ppz-ocr-'))
    const dst = path.join(root, 'c', 'zh-TW', 'MsOcrRes.orp')
    try {
      run(root)
      expect(existsSync(dst)).toBe(false)
      mkdirSync(path.join(root, 'sys/OCR/zh-tw'), { recursive: true })
      writeFileSync(path.join(root, 'sys/OCR/zh-tw/MsOcrRes.orp'), 'new')
      run(root)
      expect(readFileSync(dst, 'utf8')).toBe('new')
      writeFileSync(dst, 'old')
      run(root)
      expect(readFileSync(dst, 'utf8')).toBe('old')
    } finally { rmSync(root, { recursive: true, force: true }) }
  }, 30000)
  it('安裝時會做,在回報「要重開機」之前', () => {
    const s = installScript('zh-TW')
    expect(s.indexOf(COPY_OCR_DATA)).toBeGreaterThan(s.indexOf('Add-WindowsCapability'))
    expect(s.indexOf(COPY_OCR_DATA)).toBeLessThan(s.indexOf('RestartNeeded'))
  })
  it('仍偵測不到時的記錄:系統槽與兩個位置的內容', () => {
    const readdir = (p: string) => { if (p.startsWith('D:')) return ['zh-tw']; throw Object.assign(new Error('x'), { code: 'ENOENT' }) }
    expect(ocrPackFacts({ SystemRoot: 'D:\\Windows' }, readdir)).toBe('Windows 在 D:\\Windows;D:\\Windows\\OCR(zh-tw);C:\\Windows\\OCR(ENOENT)')
    expect(ocrPackFacts({ SystemRoot: 'C:\\WINDOWS' }, () => ['en-us'])).toBe('Windows 在 C:\\WINDOWS;C:\\Windows\\OCR(en-us)')
  })
})

// 2026-12-27 使用者要求:偵測不到時可以自己選語言包資料夾
describe('使用者選語言包資料夾', () => {
  const at = (...files: string[]) => (p: string) => files.some(f => f.toLowerCase() === p.toLowerCase())
  const file = 'D:\\Windows\\OCR\\zh-tw\\MsOcrRes.orp'
  it('選 Windows 槽、Windows、OCR 或語言資料夾本身都找得到', () => {
    for (const dir of ['D:\\', 'D:\\Windows', 'D:\\Windows\\OCR', 'D:\\Windows\\OCR\\zh-tw']) {
      expect(findOcrData(dir, 'zh-TW', at(file))?.toLowerCase(), dir).toBe(file.toLowerCase())
    }
  })
  it('選錯語言 / 沒有資料檔 → 找不到', () => {
    expect(findOcrData('D:\\Windows\\OCR\\en-us', 'zh-TW', at('D:\\Windows\\OCR\\en-us\\MsOcrRes.orp'))).toBeNull()
    expect(findOcrData('D:\\Games', 'zh-TW', at(file))).toBeNull()
  })
  it.runIf(process.platform === 'win32')('真的複製:路徑含單引號 / 中文 / $() 也只當成路徑', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'ppz-ocr-'))
    try {
      const dir = path.join(root, "it's 語言 $(exit 7) ’;exit 8;’", 'zh-TW')
      mkdirSync(dir, { recursive: true })
      const src = path.join(dir, 'MsOcrRes.orp')
      writeFileSync(src, 'data')
      const s = copyScript('zh-TW', src).replace('C:\\Windows\\OCR', path.join(root, 'c'))
      const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(s, 'utf16le').toString('base64')], { encoding: 'utf8' })
      expect(r.status).toBe(0)
      expect(readFileSync(path.join(root, 'c', 'zh-TW', 'MsOcrRes.orp'), 'utf8')).toBe('data')
    } finally { rmSync(root, { recursive: true, force: true }) }
  }, 30000)
  it('IPC:預覽端不開放、不收 renderer 傳來的路徑', () => {
    const m = /'ocr-pick-folder': \{[\s\S]*?\n    \},/.exec(readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8'))?.[0] ?? ''
    expect(m).toContain('preview: false')
    expect(m).toContain('fn: async () =>')
  })
})
