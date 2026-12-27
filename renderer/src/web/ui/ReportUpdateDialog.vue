<!--
  回報前發現不是最新版 → 請使用者先更新(2026-12-27,report-version.ts)。
  平常沒有「仍要回報」;只有更新本身失敗時才給,否則更新不了的人永遠無法回報。
-->
<template>
  <div v-if="gate" class="report-update" data-modal="report-update" @click.self="close">
    <div class="report-update-box" role="dialog" aria-modal="true" :aria-label="t('ppz.report.update_title')">
      <div class="report-update-title">{{ t('ppz.report.update_title') }}</div>
      <p>{{ t('ppz.report.update_body', { current: gate.info.currentVersion ?? version, latest: gate.info.version ?? '?' }) }}</p>
      <p v-if="failed" class="bad" data-report-update="failed">{{ t('ppz.report.update_failed', { error: gate.info.error ?? '' }) }}</p>
      <div class="report-update-btns">
        <button v-if="portable" class="btn primary" data-action="report-update-page" @click="openPage">{{ t('ppz.report.update_page') }} ↗</button>
        <button v-else-if="gate.info.state === 'downloaded' || diskSpace" class="btn primary" data-action="report-update-install" @click="install">{{ t('ppz.update.restart_now') }}</button>
        <button v-else-if="gate.info.state === 'available'" class="btn primary" data-action="report-update-download" @click="download">{{ t('ppz.report.update_download') }}</button>
        <button v-else-if="failed" class="btn primary" data-action="report-update-page" @click="openPage">{{ t('ppz.report.update_page') }} ↗</button>
        <button v-else class="btn primary" disabled data-action="report-update-busy">{{ t('ppz.report.update_downloading') }}</button>
        <button v-if="failed" class="btn" data-action="report-anyway" @click="anyway">{{ t('ppz.report.anyway') }}</button>
        <button class="btn" data-action="report-update-close" @click="close">{{ t('ppz.report.update_later') }}</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { Host } from '@/web/background/IPC'
import { reportGate } from '../report-gate'

const { t } = useI18n()
const version = Host.version
const gate = reportGate
const portable = computed(() => gate.value?.info.reason === 'not-supported')
const failed = computed(() => gate.value?.info.state === 'error')
const diskSpace = computed(() => failed.value && gate.value?.info.errorKind === 'disk-space')

let stop: (() => void) | null = null
// 開著期間下載完成 → 按鈕換成「立即重啟並更新」
onMounted(() => { stop = Host.onUpdaterState((info) => { if (gate.value) gate.value = { ...gate.value, info } }) })
onUnmounted(() => { stop?.() })

function close () { gate.value = null }
function install () { void Host.installUpdate() }
function download () { void Host.downloadUpdate() }
function openPage () {
  void Host.openExternal(gate.value?.info.releaseNotesUrl ?? 'https://github.com/Hsiung-Shao/exile-appraiser/releases')
  close()
}
function anyway () {
  const go = gate.value?.anyway
  close()
  go?.()
}
</script>

<style>
.report-update {
  position: absolute;
  inset: 0;
  z-index: 58; /* 設定(50)、懸浮選單(56)之上,框選層(60)之下 */
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgb(0 0 0 / 55%);
  pointer-events: auto;
}
.report-update-box {
  width: min(30em, 92%);
  padding: 1.1em 1.25em;
  border: 1px solid var(--edge-1);
  border-left: 3px solid var(--gold);
  border-radius: var(--radius-m);
  background: var(--surface-1-c);
  box-shadow: var(--shadow-float);
  color: var(--ink-0);
  font-size: var(--fs-base);
  line-height: 1.55;
}
.report-update-title { font-weight: 700; margin-bottom: 0.4em; }
.report-update-box p { color: var(--ink-1); }
.report-update-box p.bad { color: var(--bad); margin-top: 0.4em; }
.report-update-btns { display: flex; flex-wrap: wrap; gap: 0.5em; margin-top: 1em; }
</style>
