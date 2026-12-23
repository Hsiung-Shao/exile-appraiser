// 真安裝檔實測:安裝中斷後的復原、升級、解除安裝、可攜版重複開啟(main/build/installer.nsh、portable.unpackDirName)。
// 用**另一個名稱與 appId**(EaInstallTest)打包,裝在暫存目錄,不碰正式安裝、不發布、不送輸入;結束後自己解除安裝。
//
//   node scripts/installer-guard-test.mjs [--skip-pack] [--keep] [--quick]      先 `npm run build`;--quick = 只跑安裝 + 升級 + 解除安裝
import child_process from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, '.local-update-test', 'guard')
const NAME = 'EaInstallTest'
const WORK = path.join(os.tmpdir(), 'ea-guard')
const DIR = path.join(WORK, 'app dir') // 含空白:驗 /D 與引號
const EXE = path.join(DIR, `${NAME}.exe`)
const RUNONCE = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce'
const args = process.argv.slice(2)
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const results = []
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`) }

function pack () {
  const yml = fs.readFileSync(path.join(ROOT, 'main/electron-builder.yml'), 'utf8')
    .replace(/^publish:\r?\n(?:[ \t]+.*\r?\n)+/m, 'publish: null\n')
    .replace(/^productName: .*$/m, `productName: "${NAME}"`)
    .replace(/^appId: .*$/m, 'appId: "com.hsiungshao.ea-install-test"')
    .replace(/^nsis:\r?\n/m, 'compression: store\nnsis:\n  createDesktopShortcut: false\n')
    .replace(/^ {2}main: "main.js"/m, '  main: "main.js"\n  name: "ea-install-test"')
  fs.mkdirSync(OUT, { recursive: true })
  const cfg = path.join(OUT, 'electron-builder.yml')
  fs.writeFileSync(cfg, yml)
  const r = child_process.spawnSync(process.execPath, [path.join(ROOT, 'node_modules/electron-builder/cli.js'), 'build', '-p', 'never', '--win', '--config', cfg,
    '-c.extraMetadata.version=0.0.90', `-c.directories.output=${OUT}`], { cwd: path.join(ROOT, 'main'), stdio: ['ignore', 'pipe', 'inherit'], env })
  if (r.status !== 0) throw new Error(`electron-builder 失敗\n${r.stdout}`)
}

const setup = path.join(OUT, `${NAME}-Setup-0.0.90.exe`)
/** NSIS 的 /D 必須在最後且不加引號 → 整條命令列自己組 */
const run = (exe, rest) => new Promise((resolve, reject) => {
  const p = child_process.spawn(exe, [rest], { windowsVerbatimArguments: true, env, stdio: 'ignore' })
  p.on('error', reject); p.on('exit', resolve)
})
function runOnce () {
  const r = child_process.spawnSync('reg', ['query', RUNONCE, '/v', `${NAME}ResumeUpdate`], { encoding: 'utf8', env: { ...env, MSYS_NO_PATHCONV: '1' } })
  return r.status === 0 ? /REG_SZ\s+(.*)/.exec(r.stdout)?.[1].trim() ?? '' : null
}
const appOk = () => fs.existsSync(EXE) && fs.existsSync(path.join(DIR, 'resources/app.asar'))

async function interrupted (when, label, tree) {
  const p = child_process.spawn(setup, [`/S --updated /D=${DIR}`], { windowsVerbatimArguments: true, env, stdio: 'ignore' })
  const t0 = Date.now()
  while (!when() && Date.now() - t0 < 60_000 && p.exitCode === null) await sleep(5)
  // 移走舊版由子行程做 → 要整棵樹;複製新版在安裝程式自己裡面 → 直接結束(taskkill 慢 0.3 秒,檔案早就複製完)
  if (tree) child_process.spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' })
  else p.kill('SIGKILL')
  await sleep(500)
  const cmd = runOnce()
  check(`${label}:中斷後程式確實不完整`, !appOk(), `${Date.now() - t0} ms 時中斷`)
  check(`${label}:已登記下次登入補裝`, Boolean(cmd), `${cmd?.length ?? 0} 字元`)
  if (!cmd) return
  const m = /^"([^"]+)" (.*)$/.exec(cmd)
  await run(m[1], m[2])
  check(`${label}:執行補裝後程式完整`, appOk())
  check(`${label}:補裝後登記已清掉`, runOnce() === null)
}

async function portable () {
  const exe = path.join(OUT, `${NAME}-0.0.90-portable.exe`)
  const data = path.join(WORK, 'data')
  const flags = `--window --no-updates "--user-data-dir=${data}"`
  const dirs = () => fs.readdirSync(os.tmpdir()).filter(n => /^ns\w+\.tmp$/i.test(n) && fs.existsSync(path.join(os.tmpdir(), n, 'app', `${NAME}.exe`)))
  const count = d => fs.readdirSync(path.join(os.tmpdir(), d, 'app'), { recursive: true }).length
  const first = run(exe, flags)
  const until = async (f, ms) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await sleep(100); return f() }
  await until(() => fs.existsSync(path.join(data, 'logs')), 40_000)
  await sleep(2000)
  const mine = dirs()
  check('可攜版:解壓到自己的暫存目錄', mine.length === 1, mine.join(','))
  if (mine.length !== 1) return
  const before = count(mine[0])
  await run(exe, flags) // 第二次開啟:搶不到單一實例鎖,自己結束
  check('可攜版:執行中再點一次,正在用的檔案都還在', count(mine[0]) === before && before > 50, `${before} 個`)
  await run(exe, `--quit ${flags}`)
  await first
  check('可攜版:結束後暫存目錄清掉', dirs().length === 0)
}

if (!args.includes('--skip-pack')) pack()
fs.rmSync(WORK, { recursive: true, force: true })
fs.mkdirSync(WORK, { recursive: true })
try {
  await run(setup, `/S /D=${DIR}`)
  check('第一次安裝', appOk())
  check('第一次安裝不登記補裝', runOnce() === null)
  await run(setup, `/S --updated /D=${DIR}`)
  check('正常升級後程式完整、沒有殘留登記', appOk() && runOnce() === null)
  if (!args.includes('--quick')) {
    await interrupted(() => !fs.existsSync(EXE), '移走舊版後中斷', true)
    await interrupted(() => !fs.existsSync(path.join(DIR, 'resources')) && fs.existsSync(path.join(DIR, 'ffmpeg.dll')), '複製新版途中中斷', false)
    await portable()
  }
} finally {
  if (!args.includes('--keep')) {
    const un = path.join(DIR, `Uninstall ${NAME}.exe`)
    if (fs.existsSync(un)) await run(un, `/S /currentuser _?=${DIR}`)
    check('解除安裝後沒有殘留登記', runOnce() === null && !fs.existsSync(EXE))
    fs.rmSync(WORK, { recursive: true, force: true })
  }
}
process.exitCode = results.every(Boolean) ? 0 : 1
