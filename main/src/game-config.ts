/**
 * PoE2「顯示進階詞綴」鍵(2026-12-13):查價送給遊戲的複製鍵 = Ctrl + 這個鍵 + C。
 * 移植自 Exiled Exchange 2 `main/src/host-files/GameConfig.ts`(MIT;路徑、按鍵格式)。只讀,不寫遊戲設定檔。
 * 與 EE2 不同:
 * - 依移動方式讀 `[WASD_ACTION_KEYS]` 或 `[ACTION_KEYS]`(EE2 只讀後者;兩段在遊戲裡各自設定)。
 * - 沒綁鍵 / 綁到送不出的鍵(滑鼠鍵)→ 空字串 = 只送 Ctrl + C(EE2 照送 Alt,拿不到進階格式又會觸發別的程式)。
 * - 遊戲每次回到前景都重讀(檔案沒變就略過),遊戲中改鍵不必重開本程式。
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { CodeToKey, hotkeyToString } from '@ipc/KeyToCode'

/** 遊戲預設鍵;找不到設定檔 / 檔案裡沒有這一項時使用 */
export const DEFAULT_SHOW_MODS_KEY = 'Alt'

const INI_KEY = 'show_advanced_item_descriptions'
const MODIFIERS: Record<string, string> = { 1: 'Shift', 2: 'Ctrl', 3: 'Alt' }

/** ini 的 `<VK 碼>[ <修飾鍵 1 Shift / 2 Ctrl / 3 Alt>]` → `Alt`、`Ctrl + F8`;沒綁(0)或不支援的鍵 → 空字串 */
function parseBinding (value: string): string {
  const [code = '', mod] = value.split(/\s+/)
  const key = CodeToKey[code]
  if (!key) return ''
  if (!mod || mod === '0') return hotkeyToString([key])
  return MODIFIERS[mod] ? hotkeyToString([key, MODIFIERS[mod]]) : ''
}

/** 設定檔內容 → 顯示進階詞綴鍵 */
export function parseShowModsKey (ini: string): string {
  const sections = new Map<string, Map<string, string>>()
  let current = new Map<string, string>()
  for (const raw of ini.replace(/^﻿/, '').split(/\r?\n/)) {
    const line = raw.trim()
    const header = /^\[(.+)\]$/.exec(line)
    if (header) {
      current = new Map()
      sections.set(header[1]!, current)
      continue
    }
    const eq = line.indexOf('=')
    if (eq > 0) current.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim())
  }
  const general = sections.get('GENERAL')
  const mode = general?.get('last_selected_KBM_input_mode') ?? general?.get('user_input_mode')
  const value = (mode === 'wasd' ? sections.get('WASD_ACTION_KEYS')?.get(INI_KEY) : undefined) ?? sections.get('ACTION_KEYS')?.get(INI_KEY)
  return value ? parseBinding(value) : DEFAULT_SHOW_MODS_KEY
}

export function poe2ConfigPaths (platform: NodeJS.Platform, dir: (name: 'documents' | 'home' | 'appData') => string): string[] {
  const file = 'poe2_production_Config.ini'
  if (platform === 'darwin') return [path.join(dir('appData'), 'Path of Exile 2', 'Preferences', file)]
  const game = path.join('My Games', 'Path of Exile 2', file)
  const paths = [path.join(dir('documents'), game)]
  if (platform === 'linux') {
    paths.push(path.join(dir('home'), '.local/share/Steam/steamapps/compatdata/2694490/pfx/drive_c/users/steamuser/Documents', game))
  }
  return paths
}

export class Poe2GameConfig {
  showModsKey = DEFAULT_SHOW_MODS_KEY
  private stamp: string | null = null
  private reading: Promise<void> | null = null
  private lastLog = ''

  constructor (private paths: string[], private log: (msg: string) => void = (m) => { console.log(m) }) {}

  /** 檔案有變才重讀;讀取失敗沿用目前的值(遊戲可能正在寫檔) */
  refresh (): Promise<void> {
    this.reading ??= this.read().finally(() => { this.reading = null })
    return this.reading
  }

  private async read () {
    for (const file of this.paths) {
      try {
        const st = await fs.stat(file)
        const stamp = `${file}|${st.mtimeMs}|${st.size}`
        if (stamp === this.stamp) return
        this.showModsKey = parseShowModsKey(await fs.readFile(file, 'utf8'))
        this.stamp = stamp
        this.logOnce(`[game-config] PoE2 顯示進階詞綴鍵:${this.showModsKey || '沒有可用的鍵(只送 Ctrl + C,拿不到詞綴階級)'}`)
        return
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
          this.logOnce(`[game-config] 讀 PoE2 設定檔失敗:${e instanceof Error ? e.message : String(e)}`)
          return
        }
      }
    }
    this.logOnce(`[game-config] 找不到 PoE2 設定檔,顯示進階詞綴鍵用 ${this.showModsKey}`)
  }

  private logOnce (msg: string) {
    if (msg === this.lastLog) return
    this.lastLog = msg
    this.log(msg)
  }
}
