/** OCR 依序試:內建模型(Rust)→ 直接呼叫 Windows(都在子行程 `ocr-worker.ts`)→ PowerShell。行程都是假的;真的辨識用 scripts/ocr-native-check.mjs 比對。 */
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { PassThrough, Writable } from 'node:stream'
import { beforeEach, expect, it, vi } from 'vitest'

const spawnMock = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ spawn: spawnMock }))

import { NATIVE_MAX_CRASHES, WinOcr, type OcrProc } from '../src/ocr/WinOcr'
import { serveOcr, type OcrEngine } from '../src/ocr/ocr-serve'

const READY = { ready: true, lang: 'zh-Hant-TW', langs: ['zh-Hant-TW'], maxDim: 10000 }
class Proc extends EventEmitter {
  stdout = new PassThrough()
  stderr = new PassThrough()
  pid = 1
  kill = vi.fn(() => true)
  mode: 'ok' | 'crash' = 'ok'
  stdin = new Writable({ write: (c: Buffer, _e, cb) => {
    cb()
    const { id } = JSON.parse(c.toString())
    setImmediate(() => { if (this.mode === 'crash') this.emit('exit', 5); else this.out({ id, ms: 1, w: 1, h: 1, lines: [] }) })
  } })

  out (o: object) { this.stdout.write(JSON.stringify(o) + '\n') }
}
const make = (first: (p: Proc) => void) => () => { const p = new Proc(); setImmediate(() => { first(p) }); return p as unknown as OcrProc }
const IMG = Buffer.from('x')

beforeEach(() => { spawnMock.mockReset(); spawnMock.mockImplementation(make(p => { p.out(READY) })) })
const create = (...starts: Array<() => OcrProc>) => { const logs: string[] = []; return { logs, ocr: new WinOcr('# s', { natives: starts.map((start, i) => ({ name: `方式${i + 1}`, start })), log: m => logs.push(m) }) } }

it('能直接呼叫 → 完全不啟動 PowerShell', async () => {
  const { ocr } = create(make(p => { p.out(READY) }))
  expect(await ocr.available()).toMatchObject({ ok: true, lang: 'zh-Hant-TW' })
  await ocr.recognize(IMG)
  expect(spawnMock).not.toHaveBeenCalled()
  ocr.close()
})

it.each([
  ['行程結束', make(p => { p.emit('exit', 1) })],
  ['回報錯誤', make(p => { p.out({ error: 'koffi 載不到' }) })],
  ['當場拋出', () => { throw new Error('fork') }]
])('起不來(%s)→ 同一次呼叫就退回 PowerShell,之後不再試;按重新檢查才再試', async (_n, native) => {
  const n = vi.fn(native)
  const { ocr, logs } = create(n)
  expect(await ocr.available()).toMatchObject({ ok: true })
  await ocr.recognize(IMG)
  expect([n.mock.calls.length, spawnMock.mock.calls.length]).toEqual([1, 1])
  expect(logs.some(l => l.includes('改用 PowerShell'))).toBe(true)
  ocr.close()
  await ocr.recognize(IMG)
  expect(n).toHaveBeenCalledTimes(1)
  ocr.close()
  await ocr.available({ fresh: true })
  expect(n).toHaveBeenCalledTimes(2)
  ocr.close()
})

it('第一種起不來 → 用第二種,不碰 PowerShell;重新檢查會從第一種再試', async () => {
  const one = vi.fn(make(p => { p.emit('exit', 1) }))
  const two = vi.fn(make(p => { p.out(READY) }))
  const { ocr, logs } = create(one, two)
  expect(await ocr.available()).toMatchObject({ ok: true })
  await ocr.recognize(IMG)
  expect([one.mock.calls.length, two.mock.calls.length, spawnMock.mock.calls.length]).toEqual([1, 1, 0])
  expect(logs.some(l => l.includes('方式1 不能用') && l.includes('改用 方式2'))).toBe(true)
  await ocr.available({ fresh: true })
  expect(one).toHaveBeenCalledTimes(2)
  ocr.close()
})

it('第一種連續當掉 → 第二種從頭計次', async () => {
  const crash = () => vi.fn(make(p => { p.mode = 'crash'; p.out(READY) }))
  const [one, two] = [crash(), crash()]
  const { ocr } = create(one, two)
  for (let i = 0; i < NATIVE_MAX_CRASHES * 2; i++) await expect(ocr.recognize(IMG)).rejects.toMatchObject({ kind: 'crashed' })
  expect([one.mock.calls.length, two.mock.calls.length]).toEqual([NATIVE_MAX_CRASHES, NATIVE_MAX_CRASHES])
  await ocr.recognize(IMG)
  expect(spawnMock).toHaveBeenCalledTimes(1)
  ocr.close()
})

it('放大上限由辨識方式回報;沒回報 = 不限', async () => {
  const { ocr } = create(make(p => { p.out({ ...READY, maxScale: 1 }) }))
  expect(ocr.maxScale).toBe(Infinity)
  await ocr.start()
  expect(ocr.maxScale).toBe(1)
  ocr.close()
})

it('同時兩個呼叫遇到退回 → 只啟動一個 PowerShell', async () => {
  const { ocr } = create(make(p => { p.emit('exit', 1) }))
  await Promise.all([ocr.available(), ocr.available(), ocr.recognize(IMG)])
  expect(spawnMock).toHaveBeenCalledTimes(1)
  ocr.close()
})

it('缺語言包就是缺語言包,不用再問 PowerShell', async () => {
  const { ocr } = create(make(p => { p.out({ error: 'lang-missing', lang: 'zh-Hant-TW', langs: ['en-GB'] }) }))
  expect(await ocr.available()).toMatchObject({ ok: false, error: 'lang-missing', langs: ['en-GB'] })
  expect(spawnMock).not.toHaveBeenCalled()
})

it('兩種都起不來 → 回報 PowerShell 的原因', async () => {
  spawnMock.mockImplementation(() => { throw Object.assign(new Error('spawn EPERM'), { code: 'EPERM' }) })
  const { ocr } = create(make(p => { p.emit('exit', 1) }))
  expect(await ocr.available()).toMatchObject({ ok: false, reason: 'ps-blocked' })
})

it('辨識中連續當掉 → 換 PowerShell', async () => {
  const n = vi.fn(make(p => { p.mode = 'crash'; p.out(READY) }))
  const { ocr } = create(n)
  for (let i = 0; i < NATIVE_MAX_CRASHES; i++) await expect(ocr.recognize(IMG)).rejects.toMatchObject({ kind: 'crashed' })
  expect(spawnMock).not.toHaveBeenCalled()
  await ocr.recognize(IMG)
  expect(n).toHaveBeenCalledTimes(NATIVE_MAX_CRASHES)
  expect(spawnMock).toHaveBeenCalledTimes(1)
  ocr.close()
})

it('子行程協定與 win-ocr.ps1 相同:就緒 / 缺語言包 / 檔案與 base64 / 錯誤 / 照順序', async () => {
  const out: any[] = []
  const rec = vi.fn(async (b: Buffer, words: boolean) => { if (b.toString() === 'bad') throw new Error('壞圖'); return { w: 1, h: 2, lines: words ? [{ text: 'w', x: 0, y: 0, w: 1, h: 1, words: [] }] : [] } })
  const engine: OcrEngine = { lang: 'en-GB', recognize: rec }
  const h = serveOcr('en-US', () => ({ langs: ['en-GB'], maxDim: 10, engine }), m => out.push(m))
  expect(out).toEqual([{ ready: true, lang: 'en-GB', langs: ['en-GB'], maxDim: 10 }])
  await Promise.all([
    h!({ id: '1', image: Buffer.from('a').toString('base64'), words: false }),
    h!({ id: '2', image: Buffer.from('bad').toString('base64') }),
    h!({ id: '3', path: __filename })
  ])
  expect(out.slice(1)).toMatchObject([{ id: '1', w: 1, h: 2, lines: [] }, { id: '2', error: '壞圖' }, { id: '3', lines: [{ text: 'w' }] }])
  expect(rec.mock.calls[2][0].equals(readFileSync(__filename))).toBe(true)

  const miss: any[] = []
  expect(serveOcr('zh-Hant-TW', () => ({ langs: ['en-GB'], maxDim: 1, engine: null }), m => miss.push(m))).toBeNull()
  expect(miss).toEqual([{ error: 'lang-missing', lang: 'zh-Hant-TW', langs: ['en-GB'] }])
  const bad: any[] = []
  expect(serveOcr('x', () => { throw new Error('載不到') }, m => bad.push(m))).toBeNull()
  expect(bad).toEqual([{ error: '載不到' }])
})

it('接線:子行程檔有建置、有放進安裝檔;正式掃描與自我測試都走同一個建立函式', () => {
  const read = (f: string) => readFileSync(path.resolve(__dirname, '..', f), 'utf8')
  expect(read('build/script.mjs')).toContain("entryPoints: ['src/ocr/ocr-worker.ts']")
  expect(read('electron-builder.yml')).toMatch(/filter: \[.*"ocr-worker\.js"/)
  // 內建模型(.node 與模型檔)放 asar 外面
  expect(read('electron-builder.yml')).toMatch(/extraResources:\s+- from: "dist\/ocr"\s+to: "ocr"/)
  for (const f of ['src/main.ts', 'src/ocr/selftest.ts', 'src/ocr/runeshape-selftest.ts']) {
    expect(read(f), f).toContain('createOcr(')
    expect(read(f), f).not.toContain('new WinOcr(')
  }
})
