/**
 * 過濾器同步的右下角通知字串(兩語;只提示玩家自己在遊戲按「重新載入過濾器」,**不送任何按鍵**)。
 * 純函式:測試 main/test/filter-sync.test.ts。
 */
import type { ToastLang, ToastMessage } from '../startup-toast'
import type { SyncNotice } from './service'

export function filterSyncToast (lang: ToastLang, n: SyncNotice): ToastMessage {
  const en = lang === 'en'
  if (n.kind === 'updated') {
    const why = n.reason === 'prices'
      ? (en ? ' (price tiers changed)' : '(物價分級變了)')
      : n.reason === 'settings' ? (en ? ' (settings changed)' : '(設定變了)')
        : n.reason === 'author' ? (en ? ' (author updated it)' : '(作者更新了)') : ''
    return {
      lang,
      title: en ? `Loot filter updated: ${n.name}${why}` : `過濾器已更新:${n.name}${why}`,
      hint: en ? 'In game, open Options › Game › Item Filter and press Reload.' : '請在遊戲「選項 › 遊戲 › 物品過濾器」按「重新載入」。'
    }
  }
  if (n.kind === 'conflict') {
    return {
      lang,
      title: en ? 'New loot filter is waiting' : '過濾器有新版等你確認',
      hint: en ? `"${n.file}" in the game folder was not written by ExileAppraiser. Confirm in Settings › Loot filter.` : `遊戲資料夾裡的「${n.file}」不是 EA 寫的,請到 設定 › 過濾器 確認。`
    }
  }
  return {
    lang,
    title: en ? 'Loot filter unlinked' : '過濾器已解除連結',
    hint: en ? 'Pair again from the website to keep syncing.' : '要繼續同步,請到網站重新取得配對碼。'
  }
}
