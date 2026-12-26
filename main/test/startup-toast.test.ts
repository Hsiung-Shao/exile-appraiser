// 啟動時「已在背景執行」提示的純邏輯(main/src/startup-toast.ts):是否顯示、更新後首次、訊息組字、HTML、位置。
import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  STARTUP_ATTACH_GRACE_MS, TOAST_MARGIN, TOAST_SIZE, compareVersions, escapeHtml, gameNoAccessToastMessage, isFirstRunAfterUpdate, needsOcrPack, ocrLangMissingToastMessage, ocrRegionPicked, parseLastRun, priceCheckHotkeyLabel,
  scanToastMessage, serializeLastRun, shouldShowGameAttachToast, shouldShowStartupToast, toastBounds, toastHtml, toastLang, toastMessage,
  toastWorkArea, type GameAttachToastEnv, type ToastStartupEnv
} from '../src/startup-toast'

const base: ToastStartupEnv = { enabled: true, controlRequest: false, selftest: false, preview: false, secondInstance: false, alreadyShown: false }

describe('shouldShowStartupToast', () => {
  it('一般啟動:設定開或舊設定檔沒有這欄 → 顯示', () => {
    expect(shouldShowStartupToast(base)).toBe(true)
    expect(shouldShowStartupToast({ ...base, enabled: undefined })).toBe(true)
  })
  it('設定關 → 不顯示', () => {
    expect(shouldShowStartupToast({ ...base, enabled: false })).toBe(false)
  })
  it('控制參數 / 自我測試 / 預覽 / 第二實例 / 已顯示過 → 不顯示', () => {
    for (const k of ['controlRequest', 'selftest', 'preview', 'secondInstance', 'alreadyShown'] as const) {
      expect(shouldShowStartupToast({ ...base, [k]: true }), k).toBe(false)
    }
  })
})

describe('更新後第一次啟動', () => {
  it('compareVersions', () => {
    expect(compareVersions('0.1.0', '0.1.1')).toBe(-1)
    expect(compareVersions('0.2.0', '0.1.9')).toBe(1)
    expect(compareVersions('v1.0.0', '1.0.0')).toBe(0)
    expect(compareVersions('0.10.0', '0.9.0')).toBe(1)
    expect(compareVersions('garbage', '1.0.0')).toBeNull()
  })
  it('上次版本比目前舊才算', () => {
    expect(isFirstRunAfterUpdate('0.1.0', '0.1.1')).toBe(true)
    expect(isFirstRunAfterUpdate('0.1.1', '0.1.1')).toBe(false)
    expect(isFirstRunAfterUpdate('0.2.0', '0.1.1')).toBe(false) // 降版
    expect(isFirstRunAfterUpdate(null, '0.1.0')).toBe(false) // 第一次安裝
    expect(isFirstRunAfterUpdate('', '0.1.0')).toBe(false)
    expect(isFirstRunAfterUpdate('x', '0.1.0')).toBe(false)
  })
  it('last_run.json 往返與損毀', () => {
    expect(parseLastRun(serializeLastRun('0.1.0'))).toBe('0.1.0')
    expect(parseLastRun(null)).toBeNull()
    expect(parseLastRun('{')).toBeNull()
    expect(parseLastRun('null')).toBeNull()
    expect(parseLastRun('{"lastRunVersion":3}')).toBeNull()
  })
})

describe('訊息組字', () => {
  it('查價熱鍵 = 按住鍵 + 主鍵(同註冊的組合)', () => {
    expect(priceCheckHotkeyLabel('Ctrl', 'D')).toBe('Ctrl + D')
    expect(priceCheckHotkeyLabel('alt', 'd')).toBe('Alt + D')
    expect(priceCheckHotkeyLabel('', 'F5')).toBe('F5')
    expect(priceCheckHotkeyLabel('Ctrl', '')).toBeNull()
    expect(priceCheckHotkeyLabel(undefined, undefined)).toBeNull()
  })
  it('介面語言:只有 en 是英文,其餘繁中', () => {
    expect(toastLang('en')).toBe('en')
    expect(toastLang('cmn-Hant')).toBe('cmn-Hant')
    expect(toastLang(undefined)).toBe('cmn-Hant')
  })
  it('繁中:一般 / 更新後 / 沒有熱鍵', () => {
    expect(toastMessage({ lang: 'cmn-Hant', version: '0.1.0', hotkey: 'Ctrl + D', updated: false }))
      .toEqual({ lang: 'cmn-Hant', title: '流亡鑑價 v0.1.0 已在背景執行', hint: '在遊戲中按 Ctrl + D 查價 · 系統匣圖示開啟設定' })
    expect(toastMessage({ lang: 'cmn-Hant', version: '0.1.1', hotkey: 'Ctrl + D', updated: true }).title)
      .toBe('已更新至 v0.1.1,在背景執行中')
    expect(toastMessage({ lang: 'cmn-Hant', version: '0.1.0', hotkey: null, updated: false }).hint).toBe('系統匣圖示開啟設定')
  })
  it('英文:一般 / 更新後', () => {
    const m = toastMessage({ lang: 'en', version: '0.1.0', hotkey: 'Alt + D', updated: false })
    expect(m.title).toBe('ExileAppraiser v0.1.0 is running in the background')
    expect(m.hint).toBe('Press Alt + D in game to price check · Tray icon for settings')
    expect(toastMessage({ lang: 'en', version: '0.1.1', hotkey: null, updated: true }).title).toBe('Updated to v0.1.1, running in the background')
  })
})

describe('toastHtml', () => {
  const msg = toastMessage({ lang: 'cmn-Hant', version: '0.1.0', hotkey: 'Ctrl + D', updated: false })
  it('內容跳脫、CSP 無腳本、深色 token', () => {
    const html = toastHtml({ ...msg, hint: '<script>x</script>&' }, null)
    expect(html).toContain('&lt;script&gt;x&lt;/script&gt;&amp;')
    expect(html).not.toMatch(/<script/i)
    expect(html).toContain("default-src 'none'")
    expect(html).toContain('#192029')
    expect(html).toContain('lang="zh-Hant"')
    expect(escapeHtml(`"'`)).toBe('&quot;&#39;')
  })
  it('圖示只收 png data URL', () => {
    expect(toastHtml(msg, 'data:image/png;base64,AAAA')).toContain('<img class="icon" src="data:image/png;base64,AAAA"')
    expect(toastHtml(msg, 'https://evil.example/x.png')).not.toContain('<img')
    expect(toastHtml(msg, 'data:image/png;base64,AA" onerror="x')).not.toContain('<img')
  })
  it('animate:false 不帶動畫', () => {
    expect(toastHtml(msg, null)).toContain('animation:')
    expect(toastHtml(msg, null, { animate: false })).not.toContain('animation:')
  })
})

describe('toastBounds', () => {
  it('主螢幕工作區右下角、留邊距', () => {
    const b = toastBounds({ x: 0, y: 0, width: 1920, height: 1040 })
    expect(b).toEqual({ x: 1920 - TOAST_SIZE.width - TOAST_MARGIN, y: 1040 - TOAST_SIZE.height - TOAST_MARGIN, width: TOAST_SIZE.width, height: TOAST_SIZE.height })
    const off = toastBounds({ x: -1920, y: 40, width: 1920, height: 1000 })
    expect(off.x).toBe(-TOAST_SIZE.width - TOAST_MARGIN)
    expect(off.y).toBe(40 + 1000 - TOAST_SIZE.height - TOAST_MARGIN)
  })
})

// code review 第 B 批:提示畫在遊戲所在的螢幕
describe('toastWorkArea', () => {
  // 主螢幕 2560×1440 @150%(DIP 1707×960);副螢幕在左、直立 1440×2560 @100%
  const primary = { rect: { x: 0, y: 0, width: 2560, height: 1440 }, workArea: { x: 0, y: 0, width: 1707, height: 912 } }
  const secondary = { rect: { x: -1440, y: -1114, width: 1440, height: 2560 }, workArea: { x: -1440, y: -1114, width: 1440, height: 2520 } }
  const displays = [primary, secondary]
  it('沒有遊戲視窗 → 主螢幕', () => {
    expect(toastWorkArea(null, displays, primary.workArea)).toBe(primary.workArea)
    expect(toastWorkArea({ x: 0, y: 0, width: 0, height: 0 }, displays, primary.workArea)).toBe(primary.workArea)
  })
  it('遊戲在副螢幕 → 副螢幕的工作區', () => {
    expect(toastWorkArea({ x: -1440, y: -500, width: 1440, height: 810 }, displays, primary.workArea)).toBe(secondary.workArea)
  })
  it('遊戲在主螢幕 → 主螢幕', () => {
    expect(toastWorkArea({ x: 0, y: 23, width: 2560, height: 1369 }, displays, primary.workArea)).toBe(primary.workArea)
  })
  it('跨兩個螢幕 → 含中心點的那個;中心點在螢幕外 → 重疊最大的', () => {
    expect(toastWorkArea({ x: -1200, y: 0, width: 1600, height: 900 }, displays, primary.workArea)).toBe(secondary.workArea)
    expect(toastWorkArea({ x: 2000, y: -2000, width: 1000, height: 2200 }, displays, primary.workArea)).toBe(primary.workArea)
  })
  it('不在任何螢幕上(最小化 -32000)→ 主螢幕', () => {
    expect(toastWorkArea({ x: -32000, y: -32000, width: 160, height: 28 }, displays, primary.workArea)).toBe(primary.workArea)
  })
})

// 第 16 步:遊戲啟動時再顯示一次
describe('shouldShowGameAttachToast', () => {
  const att: GameAttachToastEnv = {
    enabled: true, mode: 'overlay', preview: false, selftest: false, controlRequest: false, relaunching: false,
    wasAttached: false, firstAttach: true, msSinceTracking: 0
  }
  it('程式啟動時遊戲已在(第一次 attach、寬限內)→ 不顯示(啟動那次已顯示)', () => {
    expect(shouldShowGameAttachToast({ ...att, msSinceTracking: 40 })).toBe(false)
    expect(shouldShowGameAttachToast({ ...att, msSinceTracking: STARTUP_ATTACH_GRACE_MS - 1 })).toBe(false)
  })
  it('程式啟動後才開遊戲(第一次 attach、超過寬限)→ 顯示', () => {
    expect(shouldShowGameAttachToast({ ...att, msSinceTracking: STARTUP_ATTACH_GRACE_MS })).toBe(true)
    expect(shouldShowGameAttachToast({ ...att, msSinceTracking: 10 * 60_000 })).toBe(true)
  })
  it('遊戲關掉再開(detach 後的 attach)→ 顯示,不論離啟動多久', () => {
    expect(shouldShowGameAttachToast({ ...att, firstAttach: false, msSinceTracking: 100 })).toBe(true)
    expect(shouldShowGameAttachToast({ ...att, firstAttach: false, msSinceTracking: 60_000 })).toBe(true)
  })
  it('沒經過 detach 的重複 attach → 不顯示', () => {
    expect(shouldShowGameAttachToast({ ...att, firstAttach: false, wasAttached: true, msSinceTracking: 60_000 })).toBe(false)
  })
  it('設定關 / window 模式 / 預覽 / 自我測試 / 控制參數 / 重新啟動中 → 不顯示;舊設定檔沒有這欄 → 顯示', () => {
    const later = { ...att, firstAttach: false, msSinceTracking: 60_000 }
    expect(shouldShowGameAttachToast({ ...later, enabled: false })).toBe(false)
    expect(shouldShowGameAttachToast({ ...later, mode: 'window' })).toBe(false)
    expect(shouldShowGameAttachToast({ ...later, preview: true })).toBe(false)
    expect(shouldShowGameAttachToast({ ...later, selftest: true })).toBe(false)
    expect(shouldShowGameAttachToast({ ...later, controlRequest: true })).toBe(false)
    expect(shouldShowGameAttachToast({ ...later, relaunching: true })).toBe(false)
    expect(shouldShowGameAttachToast({ ...later, enabled: undefined })).toBe(true)
  })
})

describe('缺 OCR 語言包的提示(使用者操作辨識時)', () => {
  it('寫明缺哪一種語言(兩語)', () => {
    expect(ocrLangMissingToastMessage('cmn-Hant', false).title).toContain('繁體中文')
    expect(ocrLangMissingToastMessage('cmn-Hant', true).title).toContain('英文')
    expect(ocrLangMissingToastMessage('en', false).title).toContain('Traditional Chinese')
  })
  it('開 Windows 語言設定的 IPC:位址寫死、不收參數、預覽端不開放', () => {
    const src = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
    const m = /'open-language-settings': \{[\s\S]*?\n    \},/.exec(src)?.[0] ?? ''
    expect(m).toContain('preview: false')
    expect(m).toContain('fn: async () =>')
    expect(m).toContain("'ms-settings:regionlanguage'")
  })
  it('啟動檢查只在會用到辨識時做:PoE2 + overlay + 至少開一種', () => {
    const on = { game: 'poe2', revealAutoEnabled: true, runeshapeEnabled: false } as const
    expect(needsOcrPack(on, 'overlay')).toBe(true)
    expect(needsOcrPack({ ...on, revealAutoEnabled: false, runeshapeEnabled: true }, 'overlay')).toBe(true)
    expect(needsOcrPack({ ...on, revealAutoEnabled: false }, 'overlay')).toBe(false)
    expect(needsOcrPack(on, 'window')).toBe(false)
    expect(needsOcrPack({ ...on, game: 'poe1' }, 'overlay')).toBe(false)
  })
  it('只有框了新的區域才算;啟動第一份設定、其他設定變動、清除區域都不算', () => {
    const a = { x: 0, y: 0, w: 0.3, h: 0.5 }
    const b = { ...a, w: 0.4 }
    expect(ocrRegionPicked(null, { ocrRegion: null, runeshapeRegion: a })).toBe(false)
    expect(ocrRegionPicked({ ocrRegion: null, runeshapeRegion: a }, { ocrRegion: null, runeshapeRegion: { ...a } })).toBe(false)
    expect(ocrRegionPicked({ ocrRegion: null, runeshapeRegion: a }, { ocrRegion: null, runeshapeRegion: b })).toBe(true)
    expect(ocrRegionPicked({}, { ocrRegion: a, runeshapeRegion: null })).toBe(true)
    expect(ocrRegionPicked({ ocrRegion: a, runeshapeRegion: b }, { ocrRegion: null, runeshapeRegion: null })).toBe(false)
  })
})

// 第 16 步:辨識開關通知
describe('scanToastMessage', () => {
  it('單行(繁中 / 英文)', () => {
    expect(scanToastMessage('cmn-Hant', [{ kind: 'reveal', paused: false }])).toEqual({ lang: 'cmn-Hant', kind: 'scan', title: '褻瀆辨識:已啟動', hint: '' })
    expect(scanToastMessage('cmn-Hant', [{ kind: 'rune', paused: true }]).title).toBe('符文辨識:已暫停')
    expect(scanToastMessage('en', [{ kind: 'reveal', paused: true }]).title).toBe('Desecration detection: paused')
    expect(scanToastMessage('en', [{ kind: 'rune', paused: false }]).title).toBe('Rune detection: on')
  })
  it('倉庫價格(PoE1,2026-10-14)兩語', () => {
    expect(scanToastMessage('cmn-Hant', [{ kind: 'stash', paused: true }]).title).toBe('倉庫價格:已暫停')
    expect(scanToastMessage('en', [{ kind: 'stash', paused: false }]).title).toBe('Stash prices: on')
  })
  it('兩行:褻瀆在上(不論傳入順序)', () => {
    const m = scanToastMessage('cmn-Hant', [{ kind: 'rune', paused: true }, { kind: 'reveal', paused: true }])
    expect([m.title, m.hint]).toEqual(['褻瀆辨識:已暫停', '符文辨識:已暫停'])
    const e = scanToastMessage('en', [{ kind: 'reveal', paused: false }, { kind: 'rune', paused: false }])
    expect([e.title, e.hint]).toEqual(['Desecration detection: on', 'Rune detection: on'])
  })
  it('HTML:scan 樣式、單行不輸出第二行、兩行都跳脫', () => {
    const one = toastHtml(scanToastMessage('cmn-Hant', [{ kind: 'reveal', paused: false }]), null)
    expect(one).toContain('data-toast="scan"')
    expect(one).toContain('褻瀆辨識:已啟動')
    expect(one).not.toContain('data-toast="hint"')
    const two = toastHtml(scanToastMessage('en', [{ kind: 'reveal', paused: true }, { kind: 'rune', paused: false }]), null)
    expect(two).toContain('<div class="hint" data-toast="hint">Rune detection: on</div>')
    expect(two).toContain('lang="en"')
    // 啟動提示照舊是 startup 樣式
    expect(toastHtml(toastMessage({ lang: 'en', version: '1.0.0', hotkey: null, updated: false }), null)).toContain('data-toast="startup"')
  })
})

// 使用者回報:裝好後熱鍵與系統匣的「在瀏覽器開啟設定」都沒反應。同步的錯誤框沒關之前整個 main 停住,又常被遊戲蓋住
describe('遊戲以系統管理員身分執行', () => {
  it('提示兩語都說明原因與處理方式', () => {
    expect(gameNoAccessToastMessage('cmn-Hant').title).toContain('系統管理員')
    expect(gameNoAccessToastMessage('cmn-Hant').hint).toContain('系統管理員')
    expect(gameNoAccessToastMessage('en').title).toContain('administrator')
  })
  it('main 不使用會停住整個行程的同步對話框', () => {
    const dir = new URL('../src/', import.meta.url)
    const files = (readdirSync(dir, { recursive: true }) as string[]).filter(f => f.endsWith('.ts'))
    expect(files.length).toBeGreaterThan(20)
    const bad = files.filter(f => /dialog\.(showErrorBox|show\w+Sync)\s*\(/.test(readFileSync(new URL(f.replace(/\\/g, '/'), dir), 'utf8')))
    expect(bad).toEqual([])
  })
})
