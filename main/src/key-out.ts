/** 對遊戲送鍵的唯一出口:Windows / macOS 用 uiohook,Linux 用 XTest(原因見 linux/keys.ts) */
import { uIOhook, UiohookKey } from 'uiohook-napi'
import { sendKey } from './linux/keys'

export type KeyName = keyof typeof UiohookKey
const linux = process.platform === 'linux'

export function keyToggle (key: KeyName, dir: 'down' | 'up'): void {
  if (linux) sendKey(String(key), dir === 'down')
  else uIOhook.keyToggle(UiohookKey[key], dir)
}

export function keyTap (key: KeyName, mods: KeyName[] = []): void {
  if (!linux) { uIOhook.keyTap(UiohookKey[key], mods.map(m => UiohookKey[m])); return }
  for (const m of mods) sendKey(String(m), true)
  sendKey(String(key), true)
  sendKey(String(key), false)
  for (const m of [...mods].reverse()) sendKey(String(m), false)
}
