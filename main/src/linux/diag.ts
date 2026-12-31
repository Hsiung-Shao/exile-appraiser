/** Linux 診斷:啟動時記下執行環境、上次有沒有正常結束、子行程當掉;匯出記錄檔時附上環境、各功能狀態與啟動輸出。 */
import { accessSync, constants, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { app, screen } from 'electron'
import { steamLibraries } from './paths'
import { displayInfo, isGamescope } from './session'
import { board, note } from './status'

const read = (file: string): string => { try { return readFileSync(file, 'utf8') } catch { return '' } } // 讀不到就當沒有這項資訊

/** `/etc/os-release` → 發行版名稱與版本 */
export function distro (osRelease: string): string {
  const get = (k: string): string => new RegExp(`^${k}="?([^"\\n]*)"?$`, 'm').exec(osRelease)?.[1] ?? ''
  return [get('PRETTY_NAME') || get('NAME') || '不明', get('VERSION_ID'), get('BUILD_ID')].filter(Boolean).join(' ')
}

const canRead = (file: string): boolean => { try { accessSync(file, constants.R_OK); return true } catch { return false } }

function envLines (): string[] {
  const e = process.env
  const report = process.report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined
  const inputs = existsSync('/dev/input') ? readdirSync('/dev/input').filter(f => f.startsWith('event')) : []
  const d = screen.getAllDisplays().map(s => `${s.size.width}x${s.size.height}@${s.scaleFactor}`).join('、')
  return [
    `系統 ${distro(read('/etc/os-release'))}、核心 ${os.release()}、glibc ${report?.header?.glibcVersionRuntime ?? '不明'}、機型 ${[read('/sys/class/dmi/id/sys_vendor'), read('/sys/class/dmi/id/product_name')].map(s => s.trim()).filter(Boolean).join(' ') || '不明'}`,
    `處理器 ${os.cpus()[0]?.model ?? '不明'}(AVX2 ${/\bavx2\b/.test(read('/proc/cpuinfo')) ? '有' : '沒有'})、記憶體 ${Math.round(os.totalmem() / 2 ** 30)} GB`,
    `模式 ${isGamescope() ? 'SteamOS 遊戲模式' : '桌面'}、工作階段 ${e.XDG_SESSION_TYPE ?? '不明'}、桌面環境 ${e.XDG_CURRENT_DESKTOP ?? '不明'}、DISPLAY ${e.DISPLAY ?? '無'}、WAYLAND_DISPLAY ${e.WAYLAND_DISPLAY ?? '無'}`,
    `Electron 看到的螢幕 ${d || '無'}`,
    ...displayInfo(),
    `輸入裝置 ${inputs.length} 個,可讀取 ${inputs.filter(f => canRead(`/dev/input/${f}`)).length} 個`,
    `執行檔 ${e.APPIMAGE ?? process.execPath}(${e.APPIMAGE ? 'AppImage' : '非 AppImage'})、啟動腳本 ${e.EXILE_LAUNCH_LOG ? '有' : '沒有(看不到當掉時的輸出)'}`
  ]
}

/**
 * Steam 的手把記錄最後幾次配置切換:`app: 遊戲編號` = 遊戲配置,`413080` = 桌面配置(虛擬手把沒有按鍵)。
 * 只挑切換那幾行並只留編號,不整份帶出。
 */
export function steamInputLog (log = read(path.join(os.homedir(), '.steam/steam/logs/controller.txt'))): string {
  const hits = [...log.matchAll(/^\[([^\]]+)\].*activation for controller:? *(\d+),? *app:? *(\d+)/gim)].slice(-4)
  return hits.map(m => `${m[1]} 手把 ${m[2]} → ${m[3]}${m[3] === '413080' ? '(桌面配置)' : ''}`).join('、') || (log ? '沒有切換記錄' : '讀不到 controller.txt')
}

/** 所有輸入裝置的名稱與編號(不含序號、藍牙位址):手把沒被認成手把時看得出來 */
export const inputNames = (text = read('/proc/bus/input/devices')): string =>
  [...text.matchAll(/^I:.*Vendor=(\w+) Product=(\w+).*\nN: Name="(.*)"$/gm)].map(m => `${m[3]}(${m[1]}:${m[2]})`).join('、') || '無'

function checkGameFiles (): void {
  const libs = steamLibraries(os.homedir())
  const games = [['PoE1', 'Path of Exile', '238960'], ['PoE2', 'Path of Exile 2', '2694490']].map(([name, dir, id]) => {
    const lib = libs.find(l => existsSync(path.join(l, 'steamapps/common', dir)))
    if (!lib) return `${name} 沒找到`
    return `${name} 在 ${lib}(Client.txt ${existsSync(path.join(lib, 'steamapps/common', dir, 'logs/Client.txt')) ? '有' : '沒有'}、Proton 資料夾 ${libs.some(l => existsSync(path.join(l, 'steamapps/compatdata', id))) ? '有' : '沒有'})`
  })
  note('遊戲檔案', games.every(g => g.endsWith('沒找到')) ? 'fail' : 'ok', `Steam 遊戲庫 ${libs.length} 個;${games.join(';')}`)
}

const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM' } }

/** 執行期間留一個檔,正常結束才刪 → 下次啟動看到它還在,就是上次當掉或被強制結束 */
function watchSession (file: string): void {
  try {
    const last = JSON.parse(read(file) || 'null') as { pid: number, version: string, started: string } | null
    if (last && !alive(last.pid)) console.warn(`[linux] ✗ 上次沒有正常結束(版本 ${last.version},${last.started} 啟動):程式當掉、被強制結束,或直接關機 / 切換模式。前一段記錄的最後幾行與 launch.log 是線索`)
    writeFileSync(file, JSON.stringify({ pid: process.pid, version: app.getVersion(), started: new Date().toLocaleString('sv-SE') }))
    process.on('exit', () => { rmSync(file, { force: true }) })
  } catch (e) { console.warn('[linux] 寫不了執行標記', e) }
}

/** 主行程確定要跑之後呼叫一次(`--quit` 之類的控制行程不呼叫) */
export function startLinuxDiag (): void {
  if (process.platform !== 'linux') return
  for (const l of envLines()) console.log(`[linux] ${l}`)
  checkGameFiles()
  watchSession(path.join(app.getPath('userData'), 'session.json'))
  app.on('render-process-gone', (_e, _w, d) => { if (d.reason !== 'clean-exit') console.error(`[linux] ✗ 畫面行程結束:${d.reason}(代碼 ${d.exitCode})`) })
  app.on('child-process-gone', (_e, d) => { if (d.reason !== 'clean-exit' && d.reason !== 'killed') console.error(`[linux] ✗ 子行程結束:${d.serviceName ?? d.name ?? d.type} ${d.reason}(代碼 ${d.exitCode})`) })
  process.on('uncaughtExceptionMonitor', (e, origin) => { console.error(`[linux] ✗ 未處理的錯誤(${origin})`, e) })
  process.on('unhandledRejection', (e) => { console.error('[linux] ✗ 未處理的 Promise 錯誤', e) })
}

const LAUNCH_TAIL = 200_000
/** 匯出記錄檔用:環境與各功能狀態;啟動輸出(最後一段) */
export const statusReport = (): string[] => [...envLines(), '----- 各功能狀態(✓ 正常、✗ 失敗、… 還沒用到)-----', ...board.lines()]
export function launchOutput (logDir: string): string {
  const text = read(path.join(logDir, 'launch.log'))
  return text && `----- launch.log -----\n${text.slice(-LAUNCH_TAIL)}`
}
