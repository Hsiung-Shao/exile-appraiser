/**
 * 正則狀態在遊戲內視窗與瀏覽器設定頁之間同步(2026-12-19 Discord 回報:在瀏覽器改了正則,遊戲內要重開程式才看得到)。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { defaultRegexState, parseRegexState, serializeRegexState } from '@exile-appraiser/regex'
import { Host } from '@/web/background/IPC'
import {
  applyExternalState, bookmarkGroupsOf, bookmarkRemap, ensureStarted, flushSave, hasPendingSave, picksOf, saveCustomBookmark, togglePickOn, useRegexStore
} from '@/web/regex/store'

describe('regex-state-changed', () => {
  it('另一端存檔 → 書籤與勾選立即換成那一份、不回存;之後自己再存不會蓋掉對方改的', async () => {
    let listener: ((e: { contents: string, source: string }) => void) | null = null
    vi.spyOn(Host, 'onRegexStateChanged').mockImplementation(cb => { listener = cb; return () => {} })
    let saved = ''
    const save = vi.spyOn(Host, 'regexStateSave').mockImplementation(async t => { saved = t })
    await ensureStarted('poe2')
    expect(listener).toBeTypeOf('function')
    togglePickOn('waystone_mods', 1, true)
    await flushSave()

    // 對方:同一份狀態加一個書籤、勾選改成第 0 條
    const s = parseRegexState(saved).state
    const page = useRegexStore().pageById('waystone_mods')!
    s.bookmarks.push({ name: '瀏覽器加的', page: '@custom', game: 'poe2', mode: 'any', lang: 'zh', keys: ['稀有'], alt: [''] })
    s.current = [{ page: 'waystone_mods', keys: [page.entries[0].en[0]], alt: [''] }]
    save.mockClear()
    listener!({ contents: serializeRegexState(s), source: 'preview:x' })

    expect(JSON.stringify(bookmarkGroupsOf('poe2'))).toContain('瀏覽器加的')
    expect(picksOf('waystone_mods')).toEqual([0])
    expect(hasPendingSave()).toBe(false)
    expect(save).not.toHaveBeenCalled()

    saveCustomBookmark('poe2', '遊戲內加的', '傳奇')
    await flushSave()
    expect(parseRegexState(saved).state.bookmarks.map(b => b.name)).toEqual(['瀏覽器加的', '遊戲內加的'])
  })

  it('內容壞掉 → 略過,現有書籤不變;自己有還沒寫出的改動 → 不被蓋掉', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const before = useRegexStore().ui.bookmarks.length
    applyExternalState('{壞掉')
    expect(useRegexStore().ui.bookmarks).toHaveLength(before)
    saveCustomBookmark('poe2', '還沒寫出', 'x')
    applyExternalState(serializeRegexState(defaultRegexState()))
    expect(useRegexStore().ui.bookmarks).toHaveLength(before + 1)
    await flushSave()
  })

  // 失敗代表:遊戲內開著「刪除 B」時瀏覽器刪掉 A,按確認刪到的是 C
  it('對方刪除 / 移動書籤 → 舊位置換成同一個書籤的新位置,被刪的 = -1', async () => {
    const s = defaultRegexState()
    const bm = (name: string, key: string) => ({ name, page: '@custom', game: 'poe2' as const, mode: 'any' as const, lang: 'zh' as const, keys: [key], alt: [''] })
    s.bookmarks = [bm('A', 'a'), bm('B', 'b'), bm('C', 'c'), bm('C', 'c2')]
    applyExternalState(serializeRegexState(s))
    s.bookmarks = [bm('C', 'c2'), bm('B 改名', 'b'), bm('C', 'c')]
    applyExternalState(serializeRegexState(s))
    expect([0, 1, 2, 3].map(bookmarkRemap.value!)).toEqual([-1, 1, 2, 0])
  })

  it('自己的存檔還在寫入中 → 不套用對方的,免得畫面與檔案內容互換', async () => {
    let done = (): void => {}
    vi.spyOn(Host, 'regexStateSave').mockImplementation(async () => { await new Promise<void>(resolve => { done = resolve }) })
    saveCustomBookmark('poe2', '寫入中', 'x')
    const p = flushSave()
    await Promise.resolve(); await Promise.resolve()
    expect(hasPendingSave()).toBe(true)
    applyExternalState(serializeRegexState(defaultRegexState()))
    expect(useRegexStore().ui.bookmarks.map(b => b.name)).toContain('寫入中')
    done(); await p
    expect(hasPendingSave()).toBe(false)
  })

  it('main 寫檔後廣播、瀏覽器設定頁收得到、preload 略過自己存的', () => {
    const read = (f: string): string => readFileSync(resolve(process.cwd(), '..', f), 'utf8')
    expect(read('main/src/main.ts')).toMatch(/fs\.rename\(tmp, file\)[\s\S]{0,400}send\('regex-state-changed', ev\)/)
    expect(read('main/src/host-handlers.ts')).toMatch(/PREVIEW_EVENTS[^\n]*'regex-state-changed'/)
    expect(read('main/src/preload.ts')).toMatch(/'regex-state-changed', \(e\) => \{\s*if \(e\?\.source !== 'electron'\)/)
  })
})
