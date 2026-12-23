/**
 * 可攜版解壓暫存的清理(2026-12-23)。`portable.unpackDirName: true` 之後每次啟動解壓到自己的 `%TEMP%\ns****.tmp\app`(約 400 MB),
 * 正常結束由外層 exe 刪掉;開著程式直接關機時外層一起被關掉,就會留下來 → 下次啟動清掉以前留下的。
 *
 * 只刪「裡面確實是本程式」的資料夾,不刪自己正在用的,也不刪剛建立的(另一個可攜 exe 可能正在解壓)。
 */
import path from 'node:path'

export const STALE_AFTER_MS = 30 * 60_000

export interface PortableTempDeps {
  env: Record<string, string | undefined>
  execPath: string
  tempDir: string
  now: number
  list: (dir: string) => string[]
  exists: (p: string) => boolean
  mtimeMs: (p: string) => number
}

export function stalePortableDirs (d: PortableTempDeps): string[] {
  if (!d.env.PORTABLE_EXECUTABLE_FILE) return []
  const mine = path.win32.dirname(path.win32.dirname(d.execPath)).toLowerCase()
  const out: string[] = []
  for (const name of d.list(d.tempDir)) {
    if (!/^ns[0-9a-z]+\.tmp$/i.test(name)) continue
    const dir = path.win32.join(d.tempDir, name)
    if (dir.toLowerCase() === mine) continue
    if (!d.exists(path.win32.join(dir, 'app', 'ExileAppraiser.exe'))) continue
    if (d.now - d.mtimeMs(dir) < STALE_AFTER_MS) continue
    out.push(dir)
  }
  return out
}
