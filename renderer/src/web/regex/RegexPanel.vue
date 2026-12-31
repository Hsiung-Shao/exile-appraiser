<!--
  Poe Regex 面板(WP5 + WP-C,設定 › 正則):勾選詞綴 / 數值條件 → 產生貼進遊戲搜尋列的字串。
  版面照 PobTools `host/regex_tool_ui.cpp`:標題列(遊戲 / 檢視 / 清單 / 模式 / 已勾選 / 雙語)+ 範本與分享碼
  → 清單(語料頁 RegexList.vue、演算法頁 RegexAlgoList.vue、已選合併 RegexCombined.vue;
    地圖詞綴 / 換界石詞綴頁頂端另有數值區 RegexNumericSection.vue,第 32 步)
  → 輸出(合併 / 單頁、長度三色、複製、輸出語言、無法單獨指定、用到的片段)→ 書籤(RegexBookmarks.vue)。
  演算法全在 `@exile-appraiser/regex`(純 TS);狀態在 ./store.ts。
  2026-11-18 設定重整:prop `part` = 設定 › 正則的子分頁 —— `generator` 只畫產生器、`bookmarks` 只畫書籤卡片(兩者都掛著,只切 v-show;
  書籤對話框 Teleport 到 body,產生器的「存成自訂書籤」照樣開得起來)。
-->
<template>
  <div class="rx-panel" data-regex="panel" :data-game="selGame" :data-page="page?.id ?? ''" :data-view="panelView">
    <!-- 2026-11-18 設計稿 P10-RegexGen:控制列不包卡片(遊戲 / 清單 / 語言 / 模式);合併檢視與雙語放在右側 -->
    <div v-show="part !== 'bookmarks'" class="rx-head" data-regex="header">
      <div class="rx-head-row">
        <div class="seg" data-regex="game">
          <button v-for="g in games" :key="g" :class="{ on: selGame === g }" :data-value="g"
            @click="switchGame(g)">{{ gameLabel(g) }}</button>
        </div>
        <select v-if="catalogue" class="select sm rx-page" data-regex="page" :value="page?.id"
          @change="switchPage(($event.target as HTMLSelectElement).value)">
          <option v-for="p in listed" :key="p.id" :value="p.id">{{ pageTitle(p) }}{{ pagePickCount(p) ? ` (${pagePickCount(p)})` : '' }}</option>
        </select>
        <div class="seg" data-regex="lang" :title="t('ppz.regex.lang_tip')">
          <button :class="{ on: ui.lang === 'zh' }" data-value="zh" @click="setLang('zh')">{{ t('ppz.regex.lang_zh_short') }}</button>
          <button :class="{ on: ui.lang === 'en' }" data-value="en" @click="setLang('en')">English</button>
        </div>
        <div class="seg" data-regex="mode">
          <button v-for="m in modes" :key="m" :class="{ on: ui.mode === m }" :data-value="m"
            :title="m === 'none' ? t('ppz.regex.mode_none_tip') : ''" @click="setMode(m)">{{ m === 'any' && ui.need > 1 ? t('ppz.regex.mode_any_n', { n: ui.need }) : t(`ppz.regex.mode_${m}`) }}</button>
        </div>
        <label v-if="ui.mode === 'any'" class="rx-need" :title="t('ppz.regex.need_tip')">
          {{ t('ppz.regex.need_before') }}
          <input class="input sm num" type="number" min="1" :max="needMax" data-regex="need" :value="ui.need" @change="onNeed">
          {{ t('ppz.regex.need_after') }}
        </label>
        <span v-if="page && panelView === 'page'" class="rx-count num" data-regex="count">{{ t('ppz.regex.picked', { n: picked.length, total: page.entries.length }) }}</span>
        <span class="grow" />
        <label class="chk" :title="t('ppz.regex.bilingual_tip')">
          <input type="checkbox" data-regex="bilingual" :checked="ui.bilingual"
            @change="setBilingual(($event.target as HTMLInputElement).checked)">
          {{ t('ppz.regex.bilingual') }}
        </label>
        <div v-if="catalogue" class="seg" data-regex="view">
          <button :class="{ on: panelView === 'page' }" data-value="page" @click="setPanelView('page')">{{ t('ppz.regex.view_page') }}</button>
          <button :class="{ on: panelView === 'combined' }" data-value="combined" @click="setPanelView('combined')">
            {{ t('ppz.regex.view_combined', { n: pickedPages.length }) }}
          </button>
        </div>
      </div>
      <p v-if="page && panelView === 'page' && pageNote" class="rx-note">{{ pageNote }}</p>
    </div>

    <section v-if="!catalogue" class="card" :class="{ bad: slot.phase === 'error' }" data-regex="status">
      <p v-if="slot.phase === 'error'" class="rx-bad">
        {{ t('ppz.regex.load_failed', { game: gameLabel(selGame), error: slot.error }) }}
        <button class="btn sm" data-regex="retry" @click="retryCatalogue(selGame)">{{ t('ppz.regex.retry') }}</button>
      </p>
      <p v-else class="rx-loading pulse">{{ t('ppz.regex.loading') }}</p>
    </section>

    <template v-if="page && out">
      <!-- 2026-11-18 設計稿 P10-RegexGen:左欄清單、右欄輸出 + 數值條件摘要(容器夠寬才分兩欄,窄時右欄疊到清單上方) -->
      <div v-show="part !== 'bookmarks'" class="rx-gen">
        <div class="rx-col">
          <RegexCombined v-if="panelView === 'combined'" />
          <template v-else-if="itemPage">
            <!-- 第 40 步:物品詞綴數值頁頂端的稀有度 / 汙染條件區;收合時改畫在右欄當摘要 -->
            <RegexNumericSection v-if="section && !sectionCollapsed" :key="section.id" :section="section" />
            <RegexItemModList :key="itemPage.id" :page="itemPage" />
          </template>
          <RegexAlgoList v-else-if="algoPage" :page="algoPage" />
          <template v-else>
            <RegexNumericSection v-if="section && !sectionCollapsed" :key="section.id" :section="section" />
            <RegexList />
          </template>
        </div>

        <aside class="rx-side">
        <section class="card rx-out" data-regex="output" :data-scope="scope">
          <div class="rx-out-row">
            <span class="label rx-out-label">{{ t('ppz.regex.output_hint') }}</span>
            <span class="grow" />
            <span class="num rx-len" :class="lenLevel" data-regex="length" :data-level="lenLevel" :data-len="shownLen"
              :title="t('ppz.regex.length', { len: shownLen, limit: shownLimit })">{{ shownLen }} / {{ shownLimit }}</span>
          </div>
          <!-- 2026-11-12:輸出框可直接改 / 自己寫(原樣使用、不經驗證);「還原」回到勾選產生的字串 -->
          <textarea class="input rx-query selectable" rows="5" spellcheck="false" data-regex="query"
            :value="shown" :placeholder="t('ppz.regex.query_placeholder')" :aria-label="t('ppz.regex.output_hint')"
            @input="onQueryInput" @keydown.enter.prevent
            @focus="manual === null && ($event.target as HTMLTextAreaElement).select()" />
          <span class="rx-query-hint">{{ t('ppz.regex.query_hint') }}</span>
          <div class="rx-out-row">
            <button class="btn primary sm rx-copy" data-regex="copy" :disabled="!shown" @click="copy">
              {{ copyState === 'ok' ? t('ppz.regex.copied') : copyState === 'fail' ? t('ppz.regex.copy_failed') : t('ppz.regex.copy') }}
            </button>
            <!-- 2026-11-18:依目前勾選存成書籤(同書籤卡片的「存成書籤」;產生器子分頁看不到書籤卡片,在這裡也放一顆) -->
            <button class="btn sm" data-regex="save-picks" :disabled="!page || !pagePickCount(page)"
              :title="page && pagePickCount(page) ? t('ppz.regex.bm_save_tip', { game: gameLabel(selGame) }) : t('ppz.regex.bm_save_need')" @click="bookmarkSaveRequest++">
              {{ t('ppz.regex.bm_save') }}
            </button>
            <button class="btn ghost sm" data-regex="share-copy" :disabled="!anyPicked && !ui.custom.length && !ui.excludes.length"
              :title="t('ppz.regex.share_copy_tip')" @click="copyShare">
              {{ shareState === 'ok' ? t('ppz.regex.copied') : shareState === 'fail' ? t('ppz.regex.copy_failed') : t('ppz.regex.share_code') }}
            </button>
          </div>
          <!-- 設計稿沒有畫的既有功能,收在次要一列 -->
          <div class="rx-out-row rx-out-more">
            <!-- 2026-11-12:把目前字串存成自訂字串書籤(固定字串;對話框在 RegexBookmarks.vue) -->
            <button class="btn ghost sm" data-regex="save-custom" :disabled="!shown" :title="t('ppz.regex.bm_save_output_tip')" @click="saveCustom">
              {{ t('ppz.regex.bm_save_output') }}
            </button>
            <!-- 2026-10-01:把目前字串加到「倉庫 › 倉庫搜尋」(熱鍵在那一頁設;2026-11-18 前分頁叫「倉庫與聊天」) -->
            <button class="btn ghost sm" data-regex="add-stash" :disabled="!shown || shown.length > 250" :title="t('ppz.regex.add_stash_tip')" @click="addStash">
              {{ stashState === 'ok' ? t('ppz.regex.add_stash_done') : stashState === 'dup' ? t('ppz.regex.add_stash_dup') : t('ppz.regex.add_stash') }}
            </button>
            <button class="btn ghost sm" data-regex="share-paste" :title="t('ppz.regex.share_paste_tip')" @click="openPaste">{{ t('ppz.regex.share_paste') }}</button>
          </div>
          <div class="rx-out-row rx-out-more">
            <select class="select sm rx-tpl" data-regex="template" :value="''" @change="onTemplate">
              <option value="" disabled>{{ t('ppz.regex.template_ph', { n: myTemplates.length }) }}</option>
              <option v-for="tp in myTemplates" :key="tp.id" :value="tp.id">{{ uiEn ? tp.name.en : tp.name.zh }}</option>
            </select>
            <div class="seg" data-regex="out-scope" :title="t('ppz.regex.out_scope_tip')">
              <button :class="{ on: scope === 'combined' }" data-value="combined" @click="setOutScope('combined')">{{ t('ppz.regex.scope_combined') }}</button>
              <button :class="{ on: scope === 'page' }" data-value="page" @click="setOutScope('page')">{{ t('ppz.regex.scope_page') }}</button>
            </div>
          </div>
          <div v-if="lenLevel === 'bad' || (manual === null && scope === 'combined' && out.perPage.length + (out.custom.length ? 1 : 0) + (out.excludes.length ? 1 : 0) > 1)" class="rx-out-row">
            <span v-if="manual === null && scope === 'combined' && out.perPage.length + (out.custom.length ? 1 : 0) + (out.excludes.length ? 1 : 0) > 1"
              class="rx-parts" data-regex="parts">
              {{ partsText }}
            </span>
            <span v-if="lenLevel === 'bad'" class="rx-bad" data-regex="over-limit">{{ t(manual === null ? 'ppz.regex.over_limit' : 'ppz.regex.bm_custom_over') }}</span>
          </div>
          <p v-if="manual !== null" class="dim rx-conflict-line" data-regex="manual-hint">
            {{ t('ppz.regex.manual_hint') }}
            <a href="#" data-regex="manual-reset" @click.prevent="resetManual">{{ t('ppz.regex.manual_reset') }}</a>
          </p>
          <div v-if="notice" class="rx-notice" data-regex="notice">
            <span>{{ t(notice.key, notice.params ?? {}) }}</span>
            <button class="btn ghost sm" @click="dismissNotice">{{ t('ppz.regex.dismiss') }}</button>
          </div>
          <p v-if="saveError" class="rx-bad">{{ t('ppz.regex.save_failed', { error: saveError }) }}</p>
          <!-- 以下幾行描述的是勾選產生的字串;手動輸入中(manual 有值)不顯示,免得和框裡的字串對不上 -->
          <!-- R10:稀有度 / 汙染條件互相矛盾 → 不出字串;合併只併目前頁的物品組 -->
          <p v-if="manual === null && !out.query && conditionClash" class="rx-bad rx-conflict-line" data-regex="condition-clash">{{ t('ppz.regex.condition_clash_out') }}</p>
          <p v-if="manual === null && !out.query && tooMany" class="rx-bad rx-conflict-line" data-regex="too-many">{{ t('ppz.regex.need_too_many') }}</p>
          <p v-if="manual === null && scope === 'combined' && mergeSkipped > 0" class="dim rx-conflict-line" data-regex="merge-skipped">
            {{ t('ppz.regex.merge_skipped', { n: mergeSkipped }) }}
          </p>
          <p v-if="manual === null && scope === 'combined' && out.conflicts.length" class="rx-warn rx-conflict-line" data-regex="conflict-count">
            {{ t('ppz.regex.conflicts', { n: out.conflicts.length }) }}
            <a v-if="panelView !== 'combined'" href="#" @click.prevent="setPanelView('combined')">{{ t('ppz.regex.see_combined') }}</a>
          </p>
          <p v-if="manual === null && scope === 'combined' && out.custom.length" class="dim rx-conflict-line">{{ t('ppz.regex.custom_unverified') }}</p>
          <!-- 2026-10-09:物品類型條件(regex/src/class-term.ts;目前只有碑牌頁) -->
          <p v-if="manual === null && out.classTerm" class="dim rx-conflict-line" data-regex="class-term">{{ t('ppz.regex.class_term', { term: out.classTerm }) }}</p>
          <template v-if="manual === null && scope === 'page' && result">
            <details v-if="result.unresolved.length" class="rx-details" data-regex="unresolved">
              <summary class="rx-warn">{{ t('ppz.regex.unresolved', { n: result.unresolved.length }) }}</summary>
              <ul>
                <li v-for="i in result.unresolved" :key="i">{{ lineIn(page.entries[i], ui.lang) }}</li>
              </ul>
              <p class="dim">{{ t('ppz.regex.unresolved_why') }}</p>
            </details>
            <details v-if="result.usedTokens.length" class="rx-details" data-regex="tokens">
              <summary>{{ t('ppz.regex.tokens', { n: result.usedTokens.length }) }}</summary>
              <p class="dim">{{ t('ppz.regex.tokens_hint') }}</p>
              <ul class="rx-tokens">
                <li v-for="(tk, i) in result.usedTokens" :key="i">「{{ tk }}」</li>
              </ul>
            </details>
          </template>
        </section>
        <!-- 數值條件收合時在右欄只列已設定的條件(設計稿的摘要小卡);點標題展開回清單上方編輯 -->
        <RegexNumericSection v-if="section && sectionCollapsed && panelView === 'page' && (itemPage || !algoPage)" :key="section.id" :section="section" />
        </aside>
      </div>

      <!-- 書籤子分頁看不到輸出卡片:書籤操作的結果 / 存檔失敗在這裡也顯示一份(2026-11-18 審查修正) -->
      <section v-if="part === 'bookmarks' && (notice || saveError)" class="card" data-regex="bm-notice">
        <div v-if="notice" class="rx-notice">
          <span>{{ t(notice.key, notice.params ?? {}) }}</span>
          <button class="btn ghost sm" @click="dismissNotice">{{ t('ppz.regex.dismiss') }}</button>
        </div>
        <p v-if="saveError" class="rx-bad">{{ t('ppz.regex.save_failed', { error: saveError }) }}</p>
      </section>
      <RegexBookmarks v-show="part !== 'generator'" />
    </template>

    <Teleport to="body">
      <div v-if="tplConfirm" class="modal rx-modal" :class="fsClass" :style="fsStyle" @mousedown.self="tplConfirm = null">
        <div class="rx-dialog" role="dialog" aria-modal="true" data-regex="template-dialog">
          <div class="rx-dialog-title">{{ t('ppz.regex.template_apply_title', { name: uiEn ? tplConfirm.name.en : tplConfirm.name.zh }) }}</div>
          <p>{{ uiEn ? tplConfirm.desc.en : tplConfirm.desc.zh }}</p>
          <p class="dim">{{ t('ppz.regex.template_apply_warn', { game: gameLabel(tplConfirm.game) }) }}</p>
          <div class="rx-dialog-btns">
            <button class="btn primary" data-regex="template-ok" @click="confirmTemplate">{{ t('ppz.regex.apply') }}</button>
            <button class="btn" @click="tplConfirm = null">{{ t('ppz.regex.cancel') }}</button>
          </div>
        </div>
      </div>
      <div v-if="paste" class="modal rx-modal" :class="fsClass" :style="fsStyle" @mousedown.self="paste = null">
        <div class="rx-dialog" role="dialog" aria-modal="true" data-regex="share-dialog">
          <div class="rx-dialog-title">{{ t('ppz.regex.share_paste') }}</div>
          <p class="dim">{{ t('ppz.regex.share_paste_warn') }}</p>
          <textarea v-model="paste.code" class="input rx-share-input" rows="4" spellcheck="false" data-regex="share-input"
            :placeholder="t('ppz.regex.share_paste_ph')" />
          <p v-if="paste.error" class="rx-bad" data-regex="share-error">{{ paste.error }}</p>
          <div class="rx-dialog-btns">
            <button class="btn primary" data-regex="share-ok" :disabled="!paste.code.trim() || paste.busy" @click="confirmPaste">{{ t('ppz.regex.apply') }}</button>
            <button class="btn" @click="paste = null">{{ t('ppz.regex.cancel') }}</button>
          </div>
        </div>
      </div>
      <!-- 一鍵從 PobTools 送正則分享碼 / 書籤包(incoming-share.ts):確認才套用 / 加入,取消不改任何狀態;點暗幕不關(避免誤觸) -->
      <div v-if="incoming" class="modal rx-modal" :class="fsClass" :style="fsStyle">
        <div class="rx-dialog" role="dialog" aria-modal="true" data-regex="incoming-dialog" :data-phase="incoming.phase">
          <div class="rx-dialog-title">{{ t(incoming.kind === 'bookmarks' ? 'ppz.regex.incoming_bm_title' : 'ppz.regex.incoming_title') }}</div>
          <p class="dim" data-regex="incoming-source">{{ t('ppz.regex.incoming_source', { source: 'PobTools' }) }}</p>
          <p v-if="incoming.phase === 'loading'" class="pulse">{{ t('ppz.regex.incoming_loading') }}</p>
          <p v-else-if="incoming.phase === 'error'" class="rx-bad" data-regex="incoming-error" :data-reason="incoming.reason">
            {{ t(`ppz.regex.incoming_err_${incoming.reason}`, { detail: incoming.detail }) }}
          </p>
          <!-- 第 40 步:書籤包 —— 依遊戲 → 資料夾列出要加入的書籤;新資料夾、改名、找不到的項目另外標示 -->
          <template v-else-if="incoming.phase === 'confirm-bookmarks'">
            <p data-regex="incoming-bm-total">{{ t('ppz.regex.incoming_bm_total', { n: incoming.summary.total }) }}</p>
            <p class="dim">{{ t('ppz.regex.incoming_bm_keep') }}</p>
            <div class="rx-incoming-list" data-regex="incoming-bm-list">
              <div v-for="g in incoming.summary.games" :key="g.game" class="rx-incoming-game" :data-game="g.game">
                <div class="label">{{ gameLabel(g.game) }}</div>
                <div v-for="f in g.folders" :key="f.folder" class="rx-incoming-folder" :data-folder="f.folder">
                  <div class="rx-incoming-fname">
                    {{ f.folder || t('ppz.regex.fd_uncategorized') }}
                    <span v-if="f.isNew" class="chip soft" data-regex="incoming-bm-newfolder">{{ t('ppz.regex.incoming_bm_new_folder') }}</span>
                  </div>
                  <ul>
                    <li v-for="(x, k) in f.items" :key="k" data-regex="incoming-bm-item" :data-bm="x.name">
                      <template v-if="x.name !== x.originalName">{{ t('ppz.regex.incoming_bm_renamed', { from: x.originalName, to: x.name }) }}</template>
                      <template v-else>{{ x.name }}</template>
                      <span class="dim">({{ pageTitleOf(x.page) }})</span>
                      <span v-if="x.missed > 0" class="rx-warn" data-regex="incoming-bm-missed">{{ t('ppz.regex.incoming_bm_missed', { n: x.missed }) }}</span>
                    </li>
                  </ul>
                </div>
              </div>
            </div>
            <p v-if="incoming.summary.renamed > 0" class="dim" data-regex="incoming-bm-renamed">{{ t('ppz.regex.incoming_bm_renamed_note', { n: incoming.summary.renamed }) }}</p>
            <p v-if="incoming.summary.withMissed > 0" class="rx-warn">{{ t('ppz.regex.incoming_bm_missed_note', { n: incoming.summary.withMissed }) }}</p>
          </template>
          <template v-else>
            <p data-regex="incoming-game">{{ t('ppz.regex.incoming_game', { game: gameLabel(incoming.summary.game) }) }}</p>
            <p class="rx-warn">{{ t('ppz.regex.incoming_overwrite', { game: gameLabel(incoming.summary.game) }) }}</p>
            <p class="dim">{{ incoming.summary.replaced.length ? t('ppz.regex.incoming_replaced', { n: incoming.summary.replaced.length }) : t('ppz.regex.incoming_replaced_none', { game: gameLabel(incoming.summary.game) }) }}</p>
            <ul v-if="incoming.summary.replaced.length" class="rx-incoming-list" data-regex="incoming-replaced">
              <li v-for="r in incoming.summary.replaced" :key="r.id">{{ pageTitleOf(r.id) }}({{ r.n }})</li>
            </ul>
            <p>{{ t('ppz.regex.incoming_lists', { n: incoming.summary.incoming.length }) }}</p>
            <ul v-if="incoming.summary.incoming.length" class="rx-incoming-list" data-regex="incoming-lists">
              <li v-for="r in incoming.summary.incoming" :key="r.id">{{ pageTitleOf(r.id) }}({{ r.n }})</li>
            </ul>
            <p class="dim" data-regex="incoming-rest">
              {{ t('ppz.regex.incoming_rest', {
                custom: incoming.summary.custom, excludes: incoming.summary.excludes, mode: incoming.summary.need > 1 ? t('ppz.regex.mode_any_n', { n: incoming.summary.need }) : t(`ppz.regex.mode_${incoming.summary.mode}`),
                curCustom: incoming.summary.current.custom, curExcludes: incoming.summary.current.excludes
              }) }}
            </p>
            <p v-if="incoming.summary.missed > 0 || incoming.summary.unknownPages.length" class="rx-warn" data-regex="incoming-missed">
              {{ t('ppz.regex.incoming_missed', { n: incoming.summary.missed, pages: incoming.summary.unknownPages.join(', ') || '-' }) }}
            </p>
          </template>
          <div class="rx-dialog-btns">
            <button v-if="incoming.phase === 'confirm'" class="btn primary" data-regex="incoming-ok" @click="confirmIncoming">{{ t('ppz.regex.apply') }}</button>
            <button v-else-if="incoming.phase === 'confirm-bookmarks'" class="btn primary" data-regex="incoming-ok" @click="confirmIncoming">{{ t('ppz.regex.incoming_bm_add') }}</button>
            <button class="btn" data-regex="incoming-cancel" @click="cancelIncoming">{{ incoming.phase === 'confirm' || incoming.phase === 'confirm-bookmarks' ? t('ppz.regex.cancel') : t('ppz.regex.incoming_close') }}</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, nextTick, onBeforeUnmount, shallowRef, watch, type PropType } from 'vue'
import { useI18n } from 'vue-i18n'
import { CUSTOM_BOOKMARK_LIMIT, NEED_MAX, charCount, isAlgoPage, isItemModPageId, lengthLevel, lineIn, type Mode, type RegexPage, type RegexTemplate } from '@exile-appraiser/regex'
import { AppConfig, addStashSearchEntry } from '@/web/Config'
import { useSettingsFs } from '@/web/settings/settings-fs'
import RegexList from './RegexList.vue'
import RegexAlgoList from './RegexAlgoList.vue'
import RegexItemModList from './RegexItemModList.vue'
import RegexCombined from './RegexCombined.vue'
import RegexBookmarks from './RegexBookmarks.vue'
import RegexNumericSection from './RegexNumericSection.vue'
import {
  GAMES, applyShareCode, applyTemplate, bookmarkSaveRequest, customBookmarkDraft, dismissNotice, ensureStarted, flushSave, gameLabel, hasPendingSave, isCollapsed, makeShareCode,
  pagePickCount, retryCatalogue, setBilingual, setLang, setMode, setNeed, setOutScope, setPanelView, switchGame, switchPage, useRegexStore
} from './store'
import { incomingShare } from './incoming'

/** 按鈕文字只能放純文字;複製失敗(例如視窗沒有焦點)時退回 execCommand */
async function writeClipboard (text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    return
  } catch {}
  const ta = document.createElement('textarea')
  ta.value = text
  ta.style.cssText = 'position:fixed;left:-9999px;top:0'
  document.body.appendChild(ta)
  ta.select()
  const ok = document.execCommand('copy')
  ta.remove()
  if (!ok) throw new Error('copy failed')
}

export default defineComponent({
  components: { RegexList, RegexAlgoList, RegexItemModList, RegexCombined, RegexBookmarks, RegexNumericSection },
  props: {
    /** 設定 › 正則的子分頁;`all` = 全部(預設) */
    part: { type: String as PropType<'all' | 'generator' | 'bookmarks'>, default: 'all' }
  },
  setup () {
    const { t, te } = useI18n()
    const store = useRegexStore()
    const config = AppConfig()
    void ensureStarted(config.game)

    const uiEn = computed(() => config.uiLanguage === 'en')
    const copyState = shallowRef<'' | 'ok' | 'fail'>('')
    const shareState = shallowRef<'' | 'ok' | 'fail'>('')
    let copyTimer: ReturnType<typeof setTimeout> | undefined
    let shareTimer: ReturnType<typeof setTimeout> | undefined

    const scope = computed(() => store.ui.outScope)
    const out = computed(() => scope.value === 'combined' ? store.combined.value : store.pageCombined.value)
    const pageTitle = (p: RegexPage) => (uiEn.value ? p.titleEn : '') || p.title

    // 字串變了,「已複製」「已加入」就不再成立
    const stashState = shallowRef<'' | 'ok' | 'dup'>('')
    let stashTimer: ReturnType<typeof setTimeout> | undefined
    // 2026-11-12:輸出框可直接輸入;null = 顯示勾選產生的字串,有值 = 使用者手動改過(到按「還原」為止)
    const manual = shallowRef<string | null>(null)
    const shown = computed(() => manual.value ?? out.value?.query ?? '')
    const shownLen = computed(() => manual.value === null ? out.value?.length ?? 0 : charCount(manual.value))
    const shownLimit = computed(() => manual.value === null ? out.value?.limit ?? CUSTOM_BOOKMARK_LIMIT : CUSTOM_BOOKMARK_LIMIT)
    watch(shown, () => { copyState.value = ''; stashState.value = '' })
    onBeforeUnmount(() => {
      clearTimeout(copyTimer)
      clearTimeout(stashTimer)
      clearTimeout(shareTimer)
      if (hasPendingSave()) void flushSave()
    })

    // 數值條件區收合 / 展開會換到另一欄(另一個元件實例):鍵盤焦點原本在它的標題鈕上時,跟到新的那一顆(審查 2026-11-18)
    const sectionCollapsed = computed(() => {
      const s = store.section.value
      return !!s && isCollapsed(s.sectionOf ?? s.id)
    })
    watch(sectionCollapsed, () => {
      const el = document.activeElement
      if (!(el instanceof HTMLElement) || el.dataset.regex !== 'section-toggle') return
      void nextTick(() => document.querySelector<HTMLElement>('.rx-panel [data-regex="section-toggle"]')?.focus())
    })

    const tplConfirm = shallowRef<RegexTemplate | null>(null)
    const paste = shallowRef<{ code: string, error: string, busy: boolean } | null>(null)

    const settingsFs = useSettingsFs()
    return {
      /** 對話框 Teleport 到 body,綁設定視窗獨立字級變數(第 21 步)+ `fs-own`(控制項補高,code review 第 C 批) */
      fsStyle: settingsFs.style,
      fsClass: settingsFs.cls,
      t,
      uiEn,
      games: GAMES,
      modes: ['any', 'all', 'none'] as Mode[],
      gameLabel,
      ui: store.ui,
      selGame: store.selGame,
      catalogue: store.catalogue,
      listed: store.listed,
      section: store.section,
      pagePickCount,
      bookmarkSaveRequest,
      page: store.page,
      picked: store.picked,
      pickedPages: store.pickedPages,
      mergeSkipped: store.mergeSkipped,
      anyPicked: store.anyPicked,
      conditionClash: computed(() => !!out.value?.conflicts.some(c => c.kind === 'conditionClash')),
      panelView: store.panelView,
      result: computed(() => store.result.value),
      algoPage: computed(() => isAlgoPage(store.page.value) ? store.page.value : null),
      // 第 37 步:物品詞綴數值頁(幾千條,先篩選再畫;第一次開頁才載入)
      itemPage: computed(() => isAlgoPage(store.page.value) && isItemModPageId(store.page.value.id) ? store.page.value : null),
      out,
      scope,
      notice: store.notice,
      saveError: store.saveError,
      slot: computed(() => store.catalogues[store.selGame.value]),
      myTemplates: computed(() => store.templates.value.filter(x => x.game === store.selGame.value)),
      copyState,
      shareState,
      tplConfirm,
      paste,
      /** 一鍵從 PobTools 送來的分享碼(確認 / 錯誤對話框) */
      incoming: incomingShare.view,
      pageTitleOf (id: string) {
        const p = store.pageById(id)
        return p ? pageTitle(p) : id
      },
      confirmIncoming () { incomingShare.confirm() },
      cancelIncoming () { incomingShare.cancel() },
      manual,
      shown,
      shownLen,
      shownLimit,
      onQueryInput (e: Event) {
        const el = e.target as HTMLTextAreaElement
        const v = el.value.replace(/[\r\n]+/g, ' ') // 遊戲搜尋列是單行(貼上多行文字時)
        if (v !== el.value) el.value = v
        manual.value = v === (out.value?.query ?? '') ? null : v
      },
      resetManual () { manual.value = null },
      lenLevel: computed(() => lengthLevel(shownLen.value, shownLimit.value)),
      /** 每頁貢獻:「地圖詞綴 38 · 地圖數值條件 55 · 自訂 9」 */
      partsText: computed(() => {
        const r = out.value
        if (!r) return ''
        const parts = r.perPage.map(c => { const p = store.pageById(c.id); return `${p ? pageTitle(p) : c.id} ${c.length}` })
        if (r.custom.length) parts.push(`${t('ppz.regex.custom')} ${r.customLength}`)
        if (r.excludes.length) parts.push(`${t('ppz.regex.excludes')} ${r.excludesLength}`)
        return parts.join(' · ')
      }),
      pageTitle,
      // 資料檔的 note 只有中文;英文介面用 i18n 的譯文(沒有就照原文)
      pageNote: computed(() => {
        const p = store.page.value
        if (!p) return ''
        const key = `ppz.regex.page_note.${p.id}`
        return uiEn.value && te(key) ? t(key) : p.note
      }),
      lineIn,
      switchGame,
      switchPage,
      setMode,
      needMax: NEED_MAX,
      onNeed: (ev: Event) => {
        const el = ev.target as HTMLInputElement
        setNeed(Number(el.value))
        el.value = String(store.ui.need)
      },
      tooMany: computed(() => !!out.value?.conflicts.some(c => c.kind === 'tooMany')),
      setOutScope,
      setPanelView,
      setLang,
      /** 數值條件區收合時改畫在右欄當摘要(收合狀態以宿主頁為鍵,同 RegexNumericSection) */
      sectionCollapsed,
      setBilingual,
      retryCatalogue,
      dismissNotice,
      onTemplate (e: Event) {
        const sel = e.target as HTMLSelectElement
        const tp = store.templates.value.find(x => x.id === sel.value)
        sel.value = ''
        if (tp) tplConfirm.value = tp
      },
      confirmTemplate () {
        const tp = tplConfirm.value
        tplConfirm.value = null
        if (tp) applyTemplate(tp)
      },
      async copyShare () {
        clearTimeout(shareTimer)
        try {
          await writeClipboard(await makeShareCode())
          shareState.value = 'ok'
        } catch {
          shareState.value = 'fail'
        }
        shareTimer = setTimeout(() => { shareState.value = '' }, 1600)
      },
      async openPaste () {
        paste.value = { code: '', error: '', busy: false }
        try {
          const clip = (await navigator.clipboard.readText()).trim()
          if (paste.value && !paste.value.code && /^[A-Za-z0-9_-]{16,}$/.test(clip)) paste.value = { ...paste.value, code: clip }
        } catch {}
      },
      async confirmPaste () {
        const p = paste.value
        if (!p) return
        paste.value = { ...p, busy: true, error: '' }
        try {
          const warnings = await applyShareCode(p.code)
          if (warnings.length) console.warn('[regex] 分享碼警告', warnings)
          paste.value = null
        } catch (e) {
          paste.value = { ...p, busy: false, error: t('ppz.regex.share_bad', { error: e instanceof Error ? e.message : String(e) }) }
        }
      },
      stashState,
      saveCustom () {
        if (shown.value.trim()) customBookmarkDraft.value = { game: store.selGame.value, text: shown.value }
      },
      /** 加到倉庫搜尋一鍵輸入(聊天指令分頁;熱鍵空白,使用者自己設);同一字串已在清單就不重複加 */
      addStash () {
        const r = addStashSearchEntry(config.stashSearch, shown.value)
        if (r === 'invalid') return
        if (r === 'added') config.stashSearch = [...config.stashSearch, { text: shown.value.trim(), hotkey: '' }]
        stashState.value = r === 'added' ? 'ok' : 'dup'
        clearTimeout(stashTimer)
        stashTimer = setTimeout(() => { stashState.value = '' }, 1600)
      },
      async copy () {
        const q = shown.value
        if (!q) return
        clearTimeout(copyTimer)
        try {
          await writeClipboard(q)
          copyState.value = 'ok'
        } catch {
          copyState.value = 'fail'
        }
        copyTimer = setTimeout(() => { copyState.value = '' }, 1600)
      }
    }
  }
})
</script>

<style>
.rx-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}
/* 2026-11-18 設計稿 P10:左清單 / 右輸出。窄時單欄,右欄(輸出)疊在清單上方;尺寸用 em(跟設定視窗獨立字級) */
.rx-panel {
  container: rx-panel / inline-size;
}
.rx-gen {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}
.rx-col,
.rx-side {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}
.rx-side {
  order: -1;
}
/* 52em:右欄 21em 之外清單至少還有約 30em(46em 時清單只剩 24em,太擠) */
@container rx-panel (min-width: 52em) {
  .rx-gen {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 21em;
    align-items: start;
    gap: 12px;
  }
  .rx-side {
    order: 0;
    position: sticky;
    top: 0;
  }
}
.rx-head {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.rx-out-more .btn.ghost {
  padding-inline: 6px;
  color: var(--ink-2);
}
.rx-query-hint {
  margin-top: -2px;
  font-size: var(--fs-2xs);
  color: var(--ink-3);
  text-align: right;
}
.rx-head-row,
.rx-out-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
}
.rx-incoming-game + .rx-incoming-game {
  margin-top: 6px;
}
.rx-incoming-folder ul {
  margin: 0 0 4px;
  padding-left: 1.4em;
}
.rx-incoming-fname {
  font-weight: 600;
}
.rx-incoming-list {
  margin: 0 0 6px;
  padding-left: 18px;
  max-height: 140px;
  overflow-y: auto;
  font-size: var(--fs-sm);
}
.rx-head-row .grow,
.rx-out-row .grow {
  flex: 1;
}
/* 次要兩列排緊一點(要寫在 .rx-out-row 的 gap 之後才蓋得過) */
.rx-out-row.rx-out-more {
  gap: 2px 4px;
}
.rx-page {
  min-width: 120px;
  max-width: 220px;
}
.rx-tpl {
  min-width: 140px;
  max-width: 260px;
}
.rx-need {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--fs-sm);
  color: var(--ink-2);
}
.rx-need .input {
  width: 4em;
}
.rx-count {
  font-size: var(--fs-xs);
  color: var(--ink-3);
}
.rx-note {
  margin: 8px 0 0;
  font-size: var(--fs-xs);
  color: var(--ink-3);
}
.rx-loading {
  margin: 0;
  color: var(--ink-2);
  font-size: var(--fs-sm);
}
.rx-bad {
  margin: 0;
  color: var(--bad);
  font-size: var(--fs-xs);
}
.rx-warn {
  color: var(--warn);
}
.rx-out {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.rx-out-label {
  margin: 0 !important;
}
.rx-query {
  height: auto;
  min-height: 64px;
  padding: 6px 9px;
  resize: vertical;
  font-family: var(--font-mono);
  word-break: break-all;
  user-select: text;
}
.rx-len {
  font-size: var(--fs-xs);
  color: var(--ok);
}
.rx-len.warn {
  color: var(--warn);
}
.rx-len.bad {
  color: var(--bad);
  font-weight: 600;
}
.rx-parts {
  font-size: var(--fs-2xs);
  color: var(--ink-3);
}
.rx-conflict-line {
  margin: 0;
  font-size: var(--fs-xs);
}
.rx-conflict-line.dim {
  color: var(--ink-3);
}
.rx-conflict-line a {
  margin-left: 6px;
  color: var(--gold);
}
.rx-copy {
  min-width: 72px;
  justify-content: center;
}
.rx-notice {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--fs-xs);
  color: var(--warn);
}
.rx-details {
  font-size: var(--fs-xs);
  color: var(--ink-2);
}
.rx-details summary {
  cursor: pointer;
}
.rx-details ul {
  margin: 4px 0;
  padding-left: 18px;
}
.rx-details .dim {
  margin: 4px 0 0;
  color: var(--ink-3);
}
.rx-tokens li {
  font-family: var(--font-mono);
  white-space: pre;
}
.rx-share-input {
  width: 100%;
  height: auto;
  margin: 6px 0;
  padding: 6px 9px;
  font-family: var(--font-mono);
  font-size: var(--fs-xs);
  word-break: break-all;
  resize: vertical;
}
</style>
