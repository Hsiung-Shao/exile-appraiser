/**
 * Windows 已知資料夾(文件 / 桌面)的路徑,拿不到也不丟例外。
 *
 * 使用者 2026-12-26 回報:「文件」搬到別的地方後那個位置不見了 → `app.getPath('documents')` 丟
 * 「Failed to get 'documents' path」,main 的啟動流程停在半路(IPC 還沒登錄)→ 熱鍵、設定、瀏覽器設定全部沒反應。
 * ⚠ main 一律用這裡,不要直接呼叫 `app.getPath('documents' | 'desktop')`(守門 main/test/known-folder.test.ts)。
 */
import path from 'node:path'

export type KnownFolder = 'documents' | 'desktop'
const DEFAULT_NAME: Readonly<Record<KnownFolder, string>> = { documents: 'Documents', desktop: 'Desktop' }

/** 拿不到 → 使用者資料夾底下的預設位置(不保證存在,呼叫端本來就要檢查) */
export function knownFolder (name: KnownFolder, getPath: (name: KnownFolder) => string, home: string): string {
  try {
    return getPath(name)
  } catch (e) {
    const fallback = path.join(home, DEFAULT_NAME[name])
    console.warn(`[main] Windows 的「${name}」資料夾路徑讀不到,改用 ${fallback}(${e instanceof Error ? e.message : String(e)})`)
    return fallback
  }
}
