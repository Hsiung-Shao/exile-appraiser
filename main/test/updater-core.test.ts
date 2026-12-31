// 自動更新純邏輯(`src/updater-core.ts`):狀態轉移、`autoUpdate` 開關、portable / --no-updates。
// 假 updater 模仿 electron-updater 6.8 BaseUpdater 的兩個行為:
// ① checkForUpdates 在 autoDownload 時接著下載;② 下載完成「發 update-downloaded 之後」同步 addQuitHandler,
//    只有當下 autoInstallOnAppQuit === true 才註冊;結束時(exit code 0)再讀一次旗標決定要不要 install(true, false)。
import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import type { UpdaterInfo } from '@ipc/types'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { UpdaterCore, classifyError, resolveReason, updaterFlags, type UpdaterLike } from '../src/updater-core'
import { STARTUP_INSTALL_WINDOW_MS, parsePendingUpdate, withRelaunchedFlag, type PendingUpdate } from '../src/startup-update'

class FakeUpdater extends EventEmitter implements UpdaterLike {
  autoDownload = true
  autoInstallOnAppQuit = true
  quitHandlerAdded = false
  latest: string | null = '3.29.91'
  failDownload = false
  checks = 0
  downloads = 0
  installs: Array<{ silent: boolean, runAfter: boolean, via: 'quitAndInstall' | 'quit' }> = []

  async checkForUpdates () {
    this.checks++
    this.emit('checking-for-update')
    if (!this.latest) { this.emit('update-not-available', {}); return { isUpdateAvailable: false } }
    this.emit('update-available', { version: this.latest })
    return { isUpdateAvailable: true, downloadPromise: this.autoDownload ? this.downloadUpdate() : null }
  }

  async downloadUpdate () {
    this.downloads++
    await Promise.resolve()
    if (this.failDownload) {
      const e = new Error('sha512 checksum mismatch')
      this.emit('error', e)
      throw e
    }
    this.emit('update-downloaded', { version: this.latest, downloadedFile: 'C:/cache/pending/ExileAppraiser-Setup.exe' })
    if (!this.quitHandlerAdded && this.autoInstallOnAppQuit) this.quitHandlerAdded = true
    return ['C:/cache/pending/ExileAppraiser-Setup.exe']
  }

  quitAndInstall (isSilent = false, isForceRunAfter = false) {
    this.installs.push({ silent: isSilent, runAfter: isForceRunAfter, via: 'quitAndInstall' })
  }

  /** 模擬 app 'quit'(exit code)。 */
  quit (exitCode = 0) {
    if (this.quitHandlerAdded && this.autoInstallOnAppQuit && exitCode === 0 && this.installs.length === 0) {
      this.installs.push({ silent: true, runAfter: false, via: 'quit' })
    }
  }
}

function setup (opts: { argv?: string[], portableDir?: string, platform?: string, isDev?: boolean, pending?: PendingUpdate | null, allowed?: boolean, writeFails?: boolean, blocker?: () => string | null } = {}) {
  const updater = new FakeUpdater()
  const sent: UpdaterInfo[] = []
  /** 磁碟上的記錄 */
  const disk = { pending: opts.pending ?? null as PendingUpdate | null }
  const announced: Array<{ version: string, go: () => void }> = []
  const clock = { now: 1_000 }
  const core = new UpdaterCore({
    updater,
    env: { argv: opts.argv ?? ['exe'], portableDir: opts.portableDir, platform: opts.platform ?? 'win32', version: '3.29.90', isDev: opts.isDev ?? false },
    send: (i) => { sent.push(i) },
    log: () => {},
    now: () => clock.now,
    pending: {
      read: () => disk.pending,
      write: (p) => { if (opts.writeFails) return false; disk.pending = p; return true }
    },
    startupInstallAllowed: () => opts.allowed !== false,
    installBlocker: opts.blocker,
    announceStartupInstall: (version, go) => { announced.push({ version, go }) }
  })
  const flush = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve()
  }
  return { updater, core, sent, flush, disk, announced, clock, states: () => sent.map(s => s.state) }
}

describe('resolveReason / updaterFlags', () => {
  it('安裝版 / portable / 非 Windows / --no-updates', () => {
    expect(resolveReason({ argv: [], platform: 'win32' })).toBe('unsigned-build')
    expect(resolveReason({ argv: [], platform: 'win32', portableDir: 'D:/x' })).toBe('not-supported')
    expect(resolveReason({ argv: [], platform: 'linux' })).toBe('not-supported')
    expect(resolveReason({ argv: [], platform: 'linux', appImage: '/home/u/x.AppImage' })).toBe('unsigned-build')
    expect(resolveReason({ argv: ['--no-updates'], platform: 'win32', portableDir: 'D:/x' })).toBe('disabled-by-flag')
  })
  it('旗標:autoInstallOnAppQuit 一律 false;autoDownload = 安裝版且 autoUpdate', () => {
    expect(updaterFlags('unsigned-build', true)).toEqual({ autoDownload: true, autoInstallOnAppQuit: false })
    expect(updaterFlags('unsigned-build', false)).toEqual({ autoDownload: false, autoInstallOnAppQuit: false })
    expect(updaterFlags('not-supported', true)).toEqual({ autoDownload: false, autoInstallOnAppQuit: false })
    expect(updaterFlags('disabled-by-flag', true)).toEqual({ autoDownload: false, autoInstallOnAppQuit: false })
  })
})

describe('classifyError', () => {
  it('404 與「repo 已建、沒有 Release」都算 not-found;網路錯誤 network;只留第一行', () => {
    expect(classifyError(new Error('HttpError: 404 \nheaders…')).errorKind).toBe('not-found')
    // 2026-09-30 本機實測 3.29.0 對真的 GitHub repo 的回應
    expect(classifyError(new Error('Error: No published versions on GitHub'))).toEqual({ error: 'Error: No published versions on GitHub', errorKind: 'not-found' })
    expect(classifyError(new Error('net::ERR_CONNECTION_REFUSED\nmore')).errorKind).toBe('network')
    expect(classifyError('weird').errorKind).toBe('other')
  })
})

describe('autoUpdate 開(預設)', () => {
  it('檢查 → 自動下載 → downloaded → 結束程式時不安裝,記下來等下次開啟', async () => {
    const { updater, core, flush, states, disk, announced } = setup()
    expect(updater.autoDownload).toBe(true)
    core.checkAtStartup()
    await flush()
    expect(states()).toEqual(['checking', 'downloading', 'downloaded'])
    expect(core.info).toMatchObject({ state: 'downloaded', version: '3.29.91', autoUpdate: true, reason: 'unsigned-build' })
    updater.quit(0)
    expect(updater.installs, '結束後常常馬上關機,不可在這時安裝').toEqual([])
    expect(announced, '這次才下載完的,不在使用中途安裝').toEqual([])
    expect(disk.pending).toEqual({ version: '3.29.91', attempts: 0 })
  })
  it('「立即重啟並更新」= quitAndInstall(true, true)', async () => {
    const { updater, core, flush } = setup()
    await core.check()
    await flush()
    core.install()
    expect(updater.installs).toEqual([{ silent: true, runAfter: true, via: 'quitAndInstall' }])
  })
  it('下載完成後不再重新檢查;沒有新版 → not-available', async () => {
    const a = setup()
    await a.core.check(); await a.flush()
    await a.core.check(); await a.flush()
    expect(a.updater.checks).toBe(1)
    const b = setup()
    b.updater.latest = null
    await b.core.check(); await b.flush()
    expect(b.states()).toEqual(['checking', 'not-available'])
    expect(b.updater.downloads).toBe(0)
  })
  it('自動下載失敗 → error(不 unhandled rejection),之後可再檢查重試', async () => {
    const { updater, core, flush, states } = setup()
    updater.failDownload = true
    await core.check(); await flush()
    expect(states()).toEqual(['checking', 'downloading', 'error'])
    expect(core.info.error).toBe('sha512 checksum mismatch')
    updater.failDownload = false
    await core.check(); await flush()
    expect(core.info.state).toBe('downloaded')
  })
  it('下載完成後關掉 autoUpdate → 清掉記錄;再打開 → 又記下', async () => {
    const { core, flush, disk } = setup()
    await core.check(); await flush()
    core.setAutoUpdate(false)
    expect(core.info.autoUpdate).toBe(false)
    expect(disk.pending).toBeNull()
    core.setAutoUpdate(true)
    expect(disk.pending).toEqual({ version: '3.29.91', attempts: 0 })
  })
})

describe('下次開啟程式時安裝', () => {
  const pending = { version: '3.29.91', attempts: 0 }
  it('先記次數、顯示提示,再靜默安裝並重新開啟', async () => {
    const { updater, core, flush, disk, announced } = setup({ pending })
    core.checkAtStartup(); await flush()
    expect(announced.map(a => a.version)).toEqual(['3.29.91'])
    expect(updater.installs).toEqual([])
    expect(disk.pending, '還在提示、沒真的裝 → 不計次').toEqual(pending)
    updater.quitAndInstall = function (s = false, r = false) {
      expect(disk.pending, '安裝前就要寫入').toEqual({ version: '3.29.91', attempts: 1 })
      FakeUpdater.prototype.quitAndInstall.call(this, s, r)
    }
    announced[0].go()
    expect(updater.installs).toEqual([{ silent: true, runAfter: true, via: 'quitAndInstall' }])
  })
  it('試過 2 次仍是舊版 → 不再自動安裝(不會無限重裝),仍可手動', async () => {
    const { updater, core, flush, disk, announced } = setup({ pending: { ...pending, attempts: 2 } })
    core.checkAtStartup(); await flush()
    expect(announced).toEqual([])
    expect(disk.pending).toEqual({ version: '3.29.91', attempts: 2 })
    core.install()
    expect(updater.installs.length).toBe(1)
  })
  it('次數寫不進磁碟 → 不安裝', async () => {
    const { updater, core, flush, announced } = setup({ pending, writeFails: true })
    core.checkAtStartup(); await flush()
    announced[0].go()
    expect(updater.installs).toEqual([])
  })
  it('提示顯示期間關掉自動更新 → 不裝(也不跳安裝精靈)', async () => {
    const { updater, core, flush, announced } = setup({ pending })
    core.checkAtStartup(); await flush()
    core.setAutoUpdate(false)
    announced[0].go()
    expect(updater.installs).toEqual([])
  })
  it('自我重新啟動 / 預覽不安裝;啟動太久才取回也不安裝', async () => {
    const a = setup({ pending, allowed: false })
    a.core.checkAtStartup(); await a.flush()
    expect(a.announced).toEqual([])
    const b = setup({ pending })
    b.core.checkAtStartup()
    b.clock.now += STARTUP_INSTALL_WINDOW_MS + 1
    await b.flush()
    expect(b.announced).toEqual([])
    expect(b.disk.pending).toEqual(pending)
  })
  it('記錄的是舊版號、現在有更新的版本 → 這次只下載,次數重算', async () => {
    const { core, flush, disk, announced } = setup({ pending: { version: '3.29.80', attempts: 2 } })
    core.checkAtStartup(); await flush()
    expect(announced).toEqual([])
    expect(disk.pending).toEqual({ version: '3.29.91', attempts: 0 })
  })
  it('自動更新關 → 不下載也不安裝;已是最新 → 清掉記錄', async () => {
    const a = setup({ pending })
    a.core.setAutoUpdate(false)
    a.core.checkAtStartup(); await a.flush()
    expect(a.updater.downloads).toBe(0)
    expect(a.announced).toEqual([])
    const b = setup({ pending })
    b.updater.latest = null
    b.core.checkAtStartup(); await b.flush()
    expect(b.disk.pending).toBeNull()
  })
  it('記錄檔損毀當成沒有;重新啟動旗標只留一個;main.ts 有接線', () => {
    for (const raw of [null, '', '{', 'null', '{"version":"x","attempts":0}', '{"version":"1.2.3"}', '{"version":"1.2.3","attempts":-1}']) expect(parsePendingUpdate(raw)).toBeNull()
    expect(parsePendingUpdate('{"version":"1.2.3","attempts":1}')).toEqual({ version: '1.2.3', attempts: 1 })
    expect(withRelaunchedFlag(['--relaunched', '--window'])).toEqual(['--window', '--relaunched'])
    const main = fs.readFileSync(path.join(__dirname, '../src/main.ts'), 'utf8')
    expect(main).toContain('withRelaunchedFlag(stripRegexShareArgs(')
    expect(main).toContain('startupInstallToastMessage(')
  })
})

describe('autoUpdate 關(手動流程)', () => {
  it('available 停住;按下載 → downloaded;結束不安裝;按安裝 = quitAndInstall(false)', async () => {
    const { updater, core, flush, states } = setup()
    core.setAutoUpdate(false)
    expect(updater.autoDownload).toBe(false)
    await core.check(); await flush()
    expect(core.info.state).toBe('available')
    expect(updater.downloads).toBe(0)
    await core.download(); await flush()
    expect(states().slice(-2)).toEqual(['downloading', 'downloaded'])
    updater.quit(0)
    expect(updater.installs).toEqual([])
    core.install()
    expect(updater.installs).toEqual([{ silent: false, runAfter: false, via: 'quitAndInstall' }])
  })
  it('available 時打開 autoUpdate → 立刻開始下載', async () => {
    const { updater, core, flush } = setup()
    core.setAutoUpdate(false)
    await core.check(); await flush()
    core.setAutoUpdate(true)
    await flush()
    expect(updater.downloads).toBe(1)
    expect(core.info.state).toBe('downloaded')
  })
  it('同值 setAutoUpdate 不重送狀態', () => {
    const { core, sent } = setup()
    core.setAutoUpdate(true)
    expect(sent).toEqual([])
  })
})

describe('portable / --no-updates / 開發模式', () => {
  it('portable:只檢查不下載,download() 無作用,結束不安裝', async () => {
    const { updater, core, flush } = setup({ portableDir: 'D:/portable' })
    expect(updater.autoDownload).toBe(false)
    expect(updater.autoInstallOnAppQuit).toBe(false)
    await core.check(); await flush()
    expect(core.info).toMatchObject({ state: 'available', reason: 'not-supported' })
    await core.download(); await flush()
    expect(updater.downloads).toBe(0)
    core.setAutoUpdate(false); core.setAutoUpdate(true)
    expect(updater.autoDownload).toBe(false)
    expect(updater.downloads).toBe(0)
  })
  it('--no-updates:不檢查', async () => {
    const { updater, core } = setup({ argv: ['exe', '--no-updates'] })
    await core.check()
    expect(updater.checks).toBe(0)
    expect(core.info.reason).toBe('disabled-by-flag')
  })
  it('開發模式沒有 --force-update-check 不檢查;有就檢查', async () => {
    const a = setup({ isDev: true })
    await a.core.check()
    expect(a.updater.checks).toBe(0)
    const b = setup({ isDev: true, argv: ['exe', '--force-update-check'] })
    await b.core.check(); await b.flush()
    expect(b.updater.checks).toBe(1)
    // 假 feed 的假 exe:可以下載,但結束時絕不執行
    expect(b.core.info.state).toBe('downloaded')
    expect(b.updater.autoInstallOnAppQuit).toBe(false)
    b.updater.quit(0)
    expect(b.updater.installs).toEqual([])
  })
})

describe('磁碟空間不足時不安裝(2026-12-23)', () => {
  it('啟動時安裝:不關程式、不計嘗試次數,清出空間後下次照裝', async () => {
    const pending = { version: '3.29.91', attempts: 0 }
    const a = setup({ pending, blocker: () => 'C: 300 MB < 1200 MB' })
    a.core.checkAtStartup(); await a.flush()
    expect(a.announced).toEqual([])
    expect(a.updater.installs).toEqual([])
    expect(a.disk.pending).toEqual(pending)
    expect(a.core.info).toMatchObject({ state: 'error', errorKind: 'disk-space', error: 'C: 300 MB < 1200 MB' })
    const b = setup({ pending: a.disk.pending, blocker: () => null })
    b.core.checkAtStartup(); await b.flush()
    expect(b.announced.map(x => x.version)).toEqual(['3.29.91'])
  })
  it('使用者按「立即重啟並更新」也擋', async () => {
    const { updater, core, flush } = setup({ blocker: () => 'C: 300 MB < 1200 MB' })
    await core.check(); await flush()
    core.install()
    expect(updater.installs).toEqual([])
    expect(core.info.errorKind).toBe('disk-space')
  })
  it('清出空間後再按就會安裝(審查 2026-12-23)', async () => {
    let why: string | null = 'C: 300 MB < 1200 MB'
    const { updater, core, flush } = setup({ blocker: () => why })
    await core.check(); await flush()
    expect(core.install()).toBe(false)
    why = null
    expect(core.install()).toBe(true)
    expect(updater.installs.length).toBe(1)
  })
})
