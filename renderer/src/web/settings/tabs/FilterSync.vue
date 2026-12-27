<!--
  設定 › 工具 › 過濾器(2026-12-15,分支開發中,不合併 / 不發布;main/src/filter-sync/、docs/filter-sync.md)。
  玩家在過濾器網站按「連結 EA」拿 8 碼配對碼 → 這裡配對;之後 main 依排程下載、驗證、備份、寫入遊戲資料夾。
  這頁只顯示狀態與伺服器回的訊息(例如 402),不做任何付費判斷;只有 Electron 視窗能用(預覽端沒有這組 IPC)。
-->
<template>
  <p v-if="!available" class="note" data-filter-sync="electron-only">{{ t('ppz.filter_sync.electron_only') }}</p>
  <template v-else-if="view">
    <p v-if="error" class="err" role="alert" data-filter-sync="error">{{ error }}</p>
    <p v-else-if="view.message" :class="view.message.kind === 'error' ? 'err' : 'note'" role="status" data-filter-sync="message">{{ view.message.text }}</p>

    <!-- 等玩家決定:遊戲資料夾裡的同名檔案不是 EA 寫的 -->
    <section v-if="view.conflict" class="card" data-filter-sync="conflict">
      <div class="srow">
        <span class="k">{{ view.conflict.file }}<small class="k-sub">{{ t('ppz.filter_sync.conflict_text') }}</small></span>
        <div class="ctl">
          <button class="btn sm primary" data-action="filter-sync-overwrite" :disabled="busy" @click="run('resolve', true)">{{ t('ppz.filter_sync.conflict_overwrite') }}</button>
          <button class="btn sm" data-action="filter-sync-skip" :disabled="busy" @click="run('resolve', false)">{{ t('ppz.filter_sync.conflict_skip') }}</button>
        </div>
      </div>
    </section>

    <section v-if="!view.linked" class="card" data-filter-sync="pair">
      <div class="card-head"><span class="label">{{ t('ppz.filter_sync.section_pair') }}</span></div>
      <p class="note">{{ t('ppz.filter_sync.lead_pair') }} <button class="btn ghost sm" data-action="filter-sync-open-site" @click="openSite">{{ t('ppz.filter_sync.open_site') }} ↗</button></p>
      <p class="note">{{ t('ppz.filter_sync.public_test') }}</p>
      <div class="srow">
        <span class="k">{{ t('ppz.filter_sync.pair_label') }}</span>
        <div class="ctl">
          <input v-model="code" class="input sm fs-code num" maxlength="12" autocomplete="off" spellcheck="false"
            :placeholder="t('ppz.filter_sync.pair_placeholder')" :aria-label="t('ppz.filter_sync.pair_label')" data-setting="filter-sync-code" @keydown.enter="pair">
          <button class="btn sm primary" data-action="filter-sync-pair" :disabled="busy || code.trim() === ''" @click="pair">{{ busy ? t('ppz.filter_sync.pairing') : t('ppz.filter_sync.pair_btn') }}</button>
        </div>
      </div>
    </section>

    <section v-else class="card" data-filter-sync="linked">
      <div class="card-head">
        <span class="label">{{ t('ppz.filter_sync.section_linked') }}</span>
        <span class="grow" />
        <button class="btn sm" data-action="filter-sync-check" :disabled="busy || view.busy || manualWait > 0" :title="manualWait > 0 ? `${manualWait}s` : ''" @click="run('check')">
          {{ view.busy ? t('ppz.filter_sync.checking') : manualWait > 0 ? `${t('ppz.filter_sync.check_now')} (${manualWait})` : t('ppz.filter_sync.check_now') }}
        </button>
      </div>
      <div class="srow">
        <span class="k">{{ t('ppz.filter_sync.name') }}</span>
        <div class="ctl"><span data-filter-sync="name">{{ view.name }}</span><span class="fs-tag">{{ view.game === 'poe2' ? 'PoE2' : 'PoE1' }}</span></div>
      </div>
      <div class="srow">
        <span class="k">{{ t('ppz.filter_sync.file') }}</span>
        <div class="ctl"><span class="num" data-filter-sync="file">{{ view.file }}</span></div>
      </div>
      <div class="srow">
        <span class="k">{{ t('ppz.filter_sync.last_check') }}</span>
        <div class="ctl" data-filter-sync="last-check">{{ lastCheckText }}</div>
      </div>
      <div class="srow">
        <span class="k">{{ t('ppz.filter_sync.last_update') }}<small class="k-sub">{{ t('ppz.filter_sync.reload_hint') }}</small></span>
        <div class="ctl" data-filter-sync="last-update">{{ lastUpdateText }}</div>
      </div>
      <div class="srow">
        <span class="k">{{ t('ppz.filter_sync.next_check') }}<small class="k-sub">{{ t('ppz.filter_sync.schedule_hint') }}</small></span>
        <div class="ctl">{{ view.nextCheckAt ? fmt(view.nextCheckAt) : '—' }}</div>
      </div>
      <p class="note" data-filter-sync="public-test">{{ t('ppz.filter_sync.public_test') }}</p>
      <p v-if="!view.persisted" class="warn-text">{{ t('ppz.filter_sync.not_persisted') }}</p>
    </section>

    <section v-if="view.linked || view.folderCustom" class="card" data-filter-sync="folder">
      <div class="srow stack">
        <span class="k">{{ t('ppz.filter_sync.folder') }}<small class="k-sub">{{ t('ppz.filter_sync.folder_hint') }}</small></span>
        <div class="ctl fs-folder">
          <span class="num fs-path" :title="view.folder ?? ''" data-filter-sync="folder-path">{{ view.folder ?? '—' }}</span>
          <span class="fs-tag">{{ view.folderCustom ? t('ppz.filter_sync.folder_custom') : t('ppz.filter_sync.folder_default') }}</span>
          <span v-if="view.folder && !view.folderExists" class="warn-text" data-filter-sync="folder-missing">{{ t('ppz.filter_sync.folder_missing') }}</span>
          <button class="btn sm" :class="{ primary: folderLost }" data-action="filter-sync-folder" :disabled="busy" @click="pickFolder">{{ folderLost ? t('ppz.filter_sync.folder_pick') : t('ppz.filter_sync.folder_change') }}</button>
          <button v-if="view.folderCustom" class="btn ghost sm" data-action="filter-sync-folder-reset" :disabled="busy" @click="run('folder', true)">{{ t('ppz.filter_sync.folder_reset') }}</button>
        </div>
      </div>
      <p v-if="folderLost" class="note" data-filter-sync="folder-pick-hint">{{ t('ppz.filter_sync.folder_pick_hint') }}</p>
    </section>

    <section v-if="view.file" class="card" data-filter-sync="backups">
      <div class="card-head"><span class="label">{{ t('ppz.filter_sync.backups') }}</span></div>
      <p v-if="!view.backups.length" class="note">{{ t('ppz.filter_sync.no_backups') }}</p>
      <div v-for="b in view.backups" :key="b.id" class="srow" data-filter-sync="backup">
        <span class="k num">{{ fmt(b.at) }}<small class="k-sub">{{ sizeText(b.size) }}</small></span>
        <div class="ctl"><button class="btn sm" data-action="filter-sync-restore" :disabled="busy" @click="run('restore', b.id)">{{ t('ppz.filter_sync.restore') }}</button></div>
      </div>
    </section>

    <section v-if="view.linked" class="card" data-filter-sync="unlink">
      <div class="srow">
        <span class="k">{{ confirmUnlink ? t('ppz.filter_sync.unlink_confirm') : t('ppz.filter_sync.unlink') }}</span>
        <div class="ctl">
          <template v-if="confirmUnlink">
            <button class="btn sm danger" data-action="filter-sync-unlink-yes" :disabled="busy" @click="unlink">{{ t('ppz.filter_sync.unlink_yes') }}</button>
            <button class="btn sm" data-action="filter-sync-unlink-cancel" @click="confirmUnlink = false">{{ t('ppz.filter_sync.cancel') }}</button>
          </template>
          <button v-else class="btn sm" data-action="filter-sync-unlink" :disabled="busy" @click="confirmUnlink = true">{{ t('ppz.filter_sync.unlink') }}</button>
        </div>
      </div>
    </section>
  </template>
</template>

<script lang="ts">
import { computed, defineComponent, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FilterSyncView } from '@ipc/types'
import { Host } from '@/web/background/IPC'

/** ExileFilter 網站(與 main/src/filter-sync/core.ts FILTER_SYNC_BASE 同一個網址) */
const FILTER_SITE = 'https://filter.hsiungshao.com'

export default defineComponent({
  setup () {
    const { t, locale } = useI18n()
    const available = Host.canFilterSync
    const view = shallowRef<FilterSyncView | null>(null)
    const error = ref<string | null>(null)
    const busy = ref(false)
    const code = ref('')
    const confirmUnlink = ref(false)
    const now = ref(Date.now())

    const fmt = (ms: number) => new Date(ms).toLocaleString(locale.value === 'en' ? 'en-US' : 'zh-TW', { hour12: false })
    const sizeText = (n: number) => n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`

    async function run (action: 'pair' | 'check' | 'unlink' | 'restore' | 'resolve' | 'folder', arg?: string | boolean) {
      busy.value = true
      error.value = null
      try {
        const r = await Host.filterSync(action, arg)
        if (r) {
          view.value = r.view
          if (!r.ok) error.value = r.error
        }
        return r
      } finally {
        busy.value = false
      }
    }

    async function pair () {
      if (busy.value || code.value.trim() === '') return
      const r = await run('pair', code.value)
      if (r?.ok) code.value = ''
    }
    const folderLost = computed(() => view.value != null && !view.value.folderExists)
    /** 選好就檢查一次,不用等下一次排程 */
    async function pickFolder () {
      const before = view.value?.folder
      const r = await run('folder', false)
      if (r?.ok && r.view.linked && r.view.folderExists && r.view.folder !== before && manualWait.value === 0) await run('check')
    }
    const openSite = () => { void Host.openExternal(FILTER_SITE) }
    async function unlink () {
      await run('unlink')
      confirmUnlink.value = false
    }

    const lastCheckText = computed(() => {
      const v = view.value
      if (!v?.lastCheckAt) return t('ppz.filter_sync.never')
      const parts = [fmt(v.lastCheckAt)]
      if (v.lastCheckTrigger) parts.push(t(`ppz.filter_sync.trigger_${v.lastCheckTrigger}`))
      if (v.lastCheckOutcome) parts.push(t(`ppz.filter_sync.outcome_${v.lastCheckOutcome}`))
      return parts.join(' · ')
    })
    const lastUpdateText = computed(() => {
      const v = view.value
      if (!v?.lastUpdateAt) return t('ppz.filter_sync.never')
      return v.lastReason ? `${fmt(v.lastUpdateAt)} · ${t(`ppz.filter_sync.reason_${v.lastReason}`)}` : fmt(v.lastUpdateAt)
    })
    const manualWait = computed(() => {
      const at = view.value?.manualReadyAt
      return at == null ? 0 : Math.max(0, Math.ceil((at - now.value) / 1000))
    })

    let off: (() => void) | null = null
    let tick: ReturnType<typeof setInterval> | null = null
    onMounted(async () => {
      if (!available) return
      off = Host.onFilterSyncState((v) => { view.value = v })
      tick = setInterval(() => { now.value = Date.now() }, 1000)
      view.value = await Host.filterSyncGet()
    })
    onUnmounted(() => {
      off?.()
      if (tick) clearInterval(tick)
    })

    return { t, available, view, error, busy, code, confirmUnlink, folderLost, pickFolder, openSite, fmt, sizeText, run, pair, unlink, lastCheckText, lastUpdateText, manualWait }
  }
})
</script>

<style scoped>
.fs-code { width: 9em; text-transform: uppercase; letter-spacing: 0.08em; }
.fs-tag { margin-left: 0.5em; padding: 0 0.45em; border: 1px solid var(--edge-1); border-radius: var(--radius-s); font-size: var(--fs-sm, 0.9em); color: var(--ink-2); }
.fs-folder { flex-wrap: wrap; gap: 0.4em; }
.fs-path { overflow-wrap: anywhere; color: var(--ink-1); }
</style>
