/** 沒有 AVX2 的 CPU:下載相容引擎、核對雜湊、失敗與重試(issue #286)。假的下載,不連網。 */
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { brotliCompressSync } from 'node:zlib'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import manifest from '../../native/ocr/compat.json'
import { sourceHash } from '../../scripts/build-ocr-compat.mjs'
import { COMPAT_RETRY_MS, CompatEngine } from '../src/ocr/compat-engine'
import { WinOcr } from '../src/ocr/WinOcr'

const A = Buffer.from('engine'); const B = Buffer.from('runtime')
const entry = (name: string, b: Buffer) => ({ name, size: b.length, sha256: createHash('sha256').update(b).digest('hex') })
const FAKE = { id: 'v1', base: 'https://x.test/v1', files: [entry('exile-ocr.node', A), entry('onnxruntime.dll', B)] }
const CRT = ['vcruntime140.dll', 'vcruntime140_1.dll', 'msvcp140.dll', 'msvcp140_1.dll']
let tmp: string
beforeEach(() => {
  tmp = mkdtempSync(path.join(os.tmpdir(), 'compat-'))
  for (const f of CRT) writeFileSync(path.join(tmp, f), f)
})
afterEach(() => { vi.useRealTimers(); rmSync(tmp, { recursive: true, force: true }) })
const good = async (url: string) => brotliCompressSync(url.endsWith('exile-ocr.node.br') ? A : B)
const make = (fetch: (u: string) => Promise<Buffer>, onReady = vi.fn()) => ({ onReady, e: new CompatEngine({ manifest: FAKE, root: path.join(tmp, 'root'), bundled: tmp, fetch, onReady, log: () => {} }) })
const reason = (e: CompatEngine) => { try { return e.require() } catch (x) { return (x as { reason: string }).reason } }

it('第一次:回報下載中 → 完成後可用,連同 VC++ 執行階段;下次開程式不再下載', async () => {
  const fetch = vi.fn(good)
  const { e, onReady } = make(fetch)
  e.resume() // 沒下載過 → 不主動下載
  expect(fetch).not.toHaveBeenCalled()
  expect(reason(e)).toBe('compat-download')
  expect(reason(e)).toBe('compat-download')
  await e.prepare()
  expect(fetch.mock.calls.map(c => c[0])).toEqual(['https://x.test/v1/exile-ocr.node.br', 'https://x.test/v1/onnxruntime.dll.br'])
  expect(onReady).toHaveBeenCalledTimes(1)
  expect(reason(e)).toBe(e.dir)
  expect(readdirSync(e.dir).sort()).toEqual([...CRT, 'exile-ocr.node', 'onnxruntime.dll'].sort())
  const again = make(fetch).e
  again.resume()
  await again.prepare()
  expect(reason(again)).toBe(again.dir)
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('檔案被改過 → 重新下載那一個', async () => {
  await make(good).e.prepare()
  const fetch = vi.fn(good)
  const { e } = make(fetch)
  writeFileSync(path.join(e.dir, 'onnxruntime.dll'), 'runtimX')
  await e.prepare()
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(readFileSync(path.join(e.dir, 'onnxruntime.dll'))).toEqual(B)
})

it.each([
  ['連不上', async () => { throw new Error('HTTP 404') }],
  ['內容不符', async () => brotliCompressSync(Buffer.from('hacked'))],
  ['內容過大', async () => brotliCompressSync(Buffer.alloc(10_000))]
])('%s → 不留下檔案、回報失敗,過一陣子才再試', async (_n, bad) => {
  const { e, onReady } = make(bad)
  await e.prepare()
  expect(existsSync(path.join(e.dir, 'exile-ocr.node'))).toBe(false)
  expect(onReady).not.toHaveBeenCalled()
  expect(reason(e)).toBe('compat-failed')
  vi.useFakeTimers({ now: Date.now() + COMPAT_RETRY_MS, toFake: ['Date'] })
  expect(reason(e)).toBe('compat-download')
  await e.prepare()
})

it('設定頁看得到原因;準備好之後不等重試間隔', async () => {
  const native = vi.fn(() => { throw Object.assign(new Error('x'), { reason: 'compat-download' }) })
  const ocr = new WinOcr('', { native, log: () => {} })
  for (let i = 0; i < 4; i++) expect(await ocr.available()).toMatchObject({ ok: false, reason: 'compat-download' })
  expect(native).toHaveBeenCalledTimes(2)
  ocr.retryNow()
  await ocr.available()
  expect(native).toHaveBeenCalledTimes(3)
})

it('出貨的清單是用現在的 native/ocr 建的(不符 = 改了引擎要重跑 build-ocr-compat.mjs 並上傳)', () => {
  expect(manifest.source).toBe(sourceHash())
  expect(manifest.files.map(f => f.name)).toEqual(['exile-ocr.node', 'onnxruntime.dll', 'onnxruntime-LICENSES.txt'])
  expect(manifest.base).toBe(`https://github.com/Hsiung-Shao/exile-appraiser/releases/download/${manifest.id}`)
})
