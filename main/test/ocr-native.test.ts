/** Windows 的 OCR 只用內建模型(子行程 `ocr-worker.ts`),起不來就回報原因,不換成 Windows OCR / PowerShell(使用者 2026-12-29 裁定)。行程都是假的。 */
import { EventEmitter } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { PassThrough, Writable } from 'node:stream'
import { beforeEach, expect, it, vi } from 'vitest'

const spawnMock = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ spawn: spawnMock }))

import { NATIVE_MAX_CRASHES, WinOcr, type OcrProc } from '../src/ocr/WinOcr'
import { serveOcr, type OcrEngine } from '../src/ocr/ocr-serve'
import { ocrThreads, tighten, toTraditional } from '../src/ocr/rust-ocr'

const READY = { ready: true, lang: 'zh-Hant-TW', langs: ['zh-Hant-TW', 'en-US'], maxDim: 10000, maxScale: 1 }
class Proc extends EventEmitter {
  stdout = new PassThrough()
  stderr = new PassThrough()
  pid = 1
  kill = vi.fn(() => true)
  crash = false
  stdin = new Writable({ write: (c: Buffer, _e, cb) => {
    cb()
    const { id } = JSON.parse(c.toString())
    setImmediate(() => { if (this.crash) this.emit('exit', 5); else this.out({ id, ms: 1, w: 1, h: 1, lines: [] }) })
  } })

  out (o: object) { this.stdout.write(JSON.stringify(o) + '\n') }
}
const make = (first: (p: Proc) => void) => () => { const p = new Proc(); setImmediate(() => { first(p) }); return p as unknown as OcrProc }
const IMG = Buffer.from('x')
beforeEach(() => { spawnMock.mockReset() })
const create = (native: () => OcrProc) => new WinOcr('# s', { native, log: () => {} })

it('正常:用內建模型,放大上限由它回報', async () => {
  const ocr = create(make(p => { p.out(READY) }))
  expect(ocr.maxScale).toBe(Infinity)
  expect(await ocr.available()).toMatchObject({ ok: true, lang: 'zh-Hant-TW' })
  await ocr.recognize(IMG)
  expect(ocr.maxScale).toBe(1)
  expect(spawnMock).not.toHaveBeenCalled()
  ocr.close()
})

it.each([
  ['行程結束', make(p => { p.emit('exit', 1) })],
  ['回報錯誤', make(p => { p.out({ error: '找不到 exile-ocr.node' }) })],
  ['當場拋出', () => { throw new Error('fork') }]
])('起不來(%s)→ 說明原因、拉長重試間隔、絕不啟動 PowerShell;按重新檢查才馬上再試', async (_n, native) => {
  const n = vi.fn(native)
  const ocr = create(n)
  const fail = { ok: false, error: expect.stringMatching(/spawn-failed|crashed/), reason: 'model-load' }
  for (let i = 0; i < 4; i++) expect(await ocr.available()).toMatchObject(fail)
  expect(n).toHaveBeenCalledTimes(2)
  expect(await ocr.available({ fresh: true })).toMatchObject(fail)
  expect(n).toHaveBeenCalledTimes(3)
  expect(spawnMock).not.toHaveBeenCalled()
})

it('辨識中連續當掉 → 停下來並說明,不會每秒重開;中間成功過就重新計次', async () => {
  let crash = true
  const n = vi.fn(make(p => { p.crash = crash; p.out(READY) }))
  const ocr = create(n)
  const one = () => ocr.recognize(IMG).then(() => 'ok', e => e.reason ?? e.kind)
  for (let i = 0; i < NATIVE_MAX_CRASHES - 1; i++) expect(await one()).toBe('crashed')
  crash = false
  expect(await one()).toBe('ok')
  ocr.close()
  crash = true
  for (let i = 0; i < NATIVE_MAX_CRASHES; i++) expect(await one()).toBe('crashed')
  const calls = n.mock.calls.length
  expect(await one()).toBe('model-load')
  expect(n).toHaveBeenCalledTimes(calls)
  expect(spawnMock).not.toHaveBeenCalled()
})

it('子行程協定:就緒 / 檔案與 base64 / 錯誤 / 照順序', async () => {
  const out: any[] = []
  const rec = vi.fn(async (b: Buffer) => { if (b.toString() === 'bad') throw new Error('壞圖'); return { w: 1, h: 2, lines: [] } })
  const engine: OcrEngine = { lang: 'en-US', recognize: rec }
  const h = serveOcr('en-US', () => ({ langs: ['en-US'], maxDim: 10, maxScale: 1, engine }), m => out.push(m))
  expect(out).toEqual([{ ready: true, lang: 'en-US', langs: ['en-US'], maxDim: 10, maxScale: 1 }])
  await Promise.all([
    h!({ id: '1', image: Buffer.from('a').toString('base64') }),
    h!({ id: '2', image: Buffer.from('bad').toString('base64') }),
    h!({ id: '3', path: __filename })
  ])
  expect(out.slice(1)).toMatchObject([{ id: '1', w: 1, h: 2, lines: [] }, { id: '2', error: '壞圖' }, { id: '3', lines: [] }])
  expect(rec.mock.calls[2][0].equals(readFileSync(__filename))).toBe(true)
  const bad: any[] = []
  expect(serveOcr('x', () => { throw new Error('載不到') }, m => bad.push(m))).toBeNull()
  expect(bad).toEqual([{ error: '載不到' }])
})

it('模型輸出整理:簡體字換回繁體、文字框收緊、執行緒不超過四分之一核心', () => {
  expect(toTraditional('减少49%你身上的中毒持續時間')).toBe('減少49%你身上的中毒持續時間')
  expect(toTraditional('辅助:震盪符文')).toBe('輔助:震盪符文')
  expect(toTraditional('斗篷 占卜 游俠')).toBe('斗篷 占卜 游俠')
  expect(toTraditional('1x Orb of Chance')).toBe('1x Orb of Chance')
  expect(tighten({ x: 100, y: 100, w: 200, h: 100 })).toEqual({ x: 111.5, y: 111.5, w: 177, h: 77 })
  expect([1, 4, 8, 16, 32].map(ocrThreads)).toEqual([1, 1, 2, 4, 4])
})

it('接線:子行程檔與模型有放進安裝檔;正式掃描與自我測試都走同一個建立函式;沒有 Windows OCR 的路', () => {
  const file = (f: string) => path.resolve(__dirname, '..', f)
  const read = (f: string) => readFileSync(file(f), 'utf8')
  expect(read('build/script.mjs')).toContain("entryPoints: ['src/ocr/ocr-worker.ts']")
  expect(read('electron-builder.yml')).toMatch(/filter: \[.*"ocr-worker\.js"/)
  expect(read('electron-builder.yml')).toMatch(/extraResources:\s+- from: "dist\/ocr"\s+to: "ocr"/)
  for (const f of ['src/main.ts', 'src/ocr/selftest.ts', 'src/ocr/runeshape-selftest.ts', 'src/ocr/capture-bench.ts']) {
    expect(read(f), f).toContain('createOcr(')
    expect(read(f), f).not.toContain('new WinOcr(')
  }
  for (const f of ['src/ocr/create-ocr.ts', 'src/ocr/ocr-worker.ts', 'src/ocr/script.ts']) expect(read(f), f).not.toMatch(/WIN_OCR_SCRIPT|winrt/i)
  expect(existsSync(file('src/ocr/winrt-ocr.ts'))).toBe(false)
})
