/** 建立這台電腦要用的 OCR:Windows = 內建模型(子行程;起不來就說明原因,不換成 Windows OCR;沒有 AVX2 的 CPU 用 `compat-engine.ts`);macOS = Vision */
import { app, net, utilityProcess } from 'electron'
import path from 'node:path'
import { PassThrough, Writable } from 'node:stream'
import compatManifest from '../../../native/ocr/compat.json'
import { hasAvx2 } from '../win-native'
import { CompatEngine } from './compat-engine'
import { MacOcr } from './MacOcr'
import { MAC_OCR_SCRIPT } from './script'
import { WinOcr, type OcrProc, type WinOcrOptions } from './WinOcr'

/** utilityProcess 沒有 stdin、訊息走 postMessage → 包成與一般子行程相同的樣子(一行一個 JSON) */
function forkWorker (env: NodeJS.ProcessEnv): OcrProc {
  const p = utilityProcess.fork(path.join(__dirname, 'ocr-worker.js'), [], { env: env as Record<string, string>, stdio: 'pipe', serviceName: 'ExileAppraiser OCR' })
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  p.stderr?.on('data', (d: Buffer) => { stderr.write(d) })
  p.stdout?.resume()
  p.on('message', (m) => { stdout.write(JSON.stringify(m) + '\n') })
  const stdin = new Writable({ decodeStrings: false, write: (line: string, _enc, cb) => { p.postMessage(JSON.parse(line)); cb() } })
  return {
    stdout,
    stderr,
    stdin,
    get pid () { return p.pid },
    kill: () => p.kill(),
    on: (event, fn) => { if (event === 'exit') p.on('exit', fn as (code: number) => void) }
  }
}

export function createOcr (opts: WinOcrOptions): WinOcr {
  if (process.platform === 'darwin') return new MacOcr(MAC_OCR_SCRIPT, opts)
  const dir = path.join(app.isPackaged ? process.resourcesPath : __dirname, 'ocr')
  // Linux:微軟官方的 ONNX Runtime 自己挑 CPU 指令集,新舊電腦同一份
  if (process.platform === 'linux') return new WinOcr('', { ...opts, native: env => forkWorker({ ...env, EXILE_OCR_DIR: dir, ORT_DYLIB_PATH: path.join(dir, 'libonnxruntime.so') }) })
  // 開發版可用環境變數模擬舊 CPU、改用本機的下載來源
  const dev = app.isPackaged ? {} : process.env
  if (hasAvx2() && !dev.EXILE_OCR_FORCE_COMPAT) return new WinOcr('', { ...opts, native: env => forkWorker({ ...env, EXILE_OCR_DIR: dir }) })
  const compat = new CompatEngine({
    manifest: { ...compatManifest, base: dev.EXILE_OCR_COMPAT_BASE ?? compatManifest.base },
    root: path.join(app.getPath('userData'), 'ocr-compat'),
    bundled: dir,
    fetch: async (url) => {
      const r = await net.fetch(url, { signal: AbortSignal.timeout(5 * 60_000) })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return Buffer.from(await r.arrayBuffer())
    },
    onReady: () => { ocr.retryNow() }
  })
  const ocr: WinOcr = new WinOcr('', {
    ...opts,
    native: (env) => {
      const engine = compat.require()
      return forkWorker({ ...env, EXILE_OCR_DIR: dir, EXILE_OCR_ENGINE_DIR: engine, ORT_DYLIB_PATH: path.join(engine, 'onnxruntime.dll') })
    }
  })
  compat.resume()
  return ocr
}
