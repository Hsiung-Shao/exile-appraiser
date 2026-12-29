/** 建立這台電腦要用的 OCR:Windows = 內建模型 → 直接呼叫系統 OCR → PowerShell,前一種起不來才用下一種;macOS = Vision */
import { app, utilityProcess } from 'electron'
import path from 'node:path'
import { PassThrough, Writable } from 'node:stream'
import { MacOcr } from './MacOcr'
import { MAC_OCR_SCRIPT, WIN_OCR_SCRIPT } from './script'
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
  return process.platform === 'darwin' ? new MacOcr(MAC_OCR_SCRIPT, opts) : new WinOcr(WIN_OCR_SCRIPT, {
    ...opts,
    natives: [
      { name: '內建模型', start: env => forkWorker({ ...env, EXILE_OCR_DIR: path.join(app.isPackaged ? process.resourcesPath : __dirname, 'ocr') }) },
      { name: '直接呼叫 Windows OCR', start: forkWorker }
    ]
  })
}
