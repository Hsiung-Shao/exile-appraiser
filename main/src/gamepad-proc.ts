import { utilityProcess } from 'electron'
import path from 'node:path'
import type { CtrlProc } from './ctrl-watch'

/** 啟動手把輪詢子行程(`gamepad-worker.js`),包成 `GamepadWatcher` 用的樣子 */
export function spawnGamepadProc (): CtrlProc {
  const p = utilityProcess.fork(path.join(__dirname, 'gamepad-worker.js'), [], { stdio: 'pipe', serviceName: 'ExileAppraiser Gamepad' })
  let err = ''
  p.stdout?.resume()
  p.stderr?.on('data', (d: Buffer) => { if (err.length < 400) err += d.toString() })
  return {
    write: (line) => { p.postMessage(line) },
    kill: () => { p.kill() },
    onLine: (fn) => { p.on('message', fn) },
    onExit: (fn) => { p.on('exit', (code) => { fn(`exit ${code}${err ? `: ${err.trim().slice(0, 300)}` : ''}`) }) }
  }
}
