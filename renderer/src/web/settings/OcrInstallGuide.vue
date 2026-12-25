<!--
  Windows OCR 語言包安裝步驟(2026-12-25,使用者要求):依目前的辨識語言列出要裝哪一個。
  缺語言包時由 OcrSharedSection 展開顯示(`missing`:有「一鍵安裝」,手動步驟收起來);已安裝時收在「安裝方式」裡,只有手動步驟。
-->
<template>
  <div class="ocr-install" data-setting="ocr-install" :data-lang="tag">
    <p class="ocr-install-title">{{ t('ppz.ocr.install.title', { lang: langName }) }}</p>
    <p>{{ t(english ? 'ppz.ocr.install.other_lang_en' : 'ppz.ocr.install.other_lang_zh') }}</p>
    <div v-if="oneClick" class="ocr-install-auto">
      <button class="btn primary" data-action="ocr-install" :disabled="installing" @click="install">{{ t(installing ? 'ppz.ocr.install.auto_busy' : 'ppz.ocr.install.auto') }}</button>
      <span class="ocr-install-msg" :class="{ bad: result && !installing }" data-setting="ocr-install-result" role="status">{{ message }}</span>
    </div>
    <component :is="oneClick ? 'details' : 'div'" class="ocr-install-more" data-setting="ocr-install-manual">
    <summary v-if="oneClick">{{ t('ppz.ocr.install.manual') }}</summary>
    <ol>
      <li>{{ t('ppz.ocr.install.step_open') }}
        <button v-if="canOpen" class="btn sm" data-action="ocr-open-settings" @click="openSettings">{{ t('ppz.ocr.install.open') }}</button>
      </li>
      <li>{{ t('ppz.ocr.install.step_add', { lang: langName }) }}</li>
      <li>{{ t('ppz.ocr.install.step_download') }}</li>
      <li>{{ t('ppz.ocr.install.step_check') }}</li>
    </ol>
    <p class="note">{{ t('ppz.ocr.install.command_lead') }}</p>
    <div class="ocr-install-cmd">
      <code data-setting="ocr-install-command">{{ command }}</code>
      <button class="btn ghost sm" data-action="ocr-copy-command" @click="copy">{{ copied ? t('ppz.ocr.install.copied') : t('ppz.ocr.install.copy') }}</button>
    </div>
    </component>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Host } from '@/web/background/IPC'
import type { OcrInstallResult } from '@ipc/types'
import { ocrInstallCommand } from '@/web/ocr-lang'

// 安裝要幾分鐘,關掉設定再打開仍要看得到「安裝中」
const installing = shallowRef(false)
const result = shallowRef<OcrInstallResult | null>(null)

export default defineComponent({
  props: { english: { type: Boolean, required: true }, missing: { type: Boolean, default: false } },
  emits: ['installed'],
  setup (props, { emit }) {
    const { t } = useI18n()
    const copied = shallowRef(false)
    const command = computed(() => ocrInstallCommand(props.english))
    watch(command, () => { copied.value = false; result.value = null })
    const message = computed(() => {
      if (installing.value) return t('ppz.ocr.install.auto_wait')
      const r = result.value
      if (!r) return t('ppz.ocr.install.auto_note')
      if (r.kind === 'failed') return t('ppz.ocr.install.result_failed', { code: r.code ?? '—' })
      return r.kind === 'done' ? '' : t(`ppz.ocr.install.result_${r.kind}`)
    })
    async function install () {
      if (installing.value) return
      installing.value = true
      result.value = null
      try {
        result.value = await Host.ocrInstallPack()
      } catch {
        result.value = { kind: 'failed' }
      } finally {
        installing.value = false
      }
      if (result.value.kind === 'done') { result.value = null; emit('installed') }
    }
    return {
      t,
      command,
      oneClick: computed(() => props.missing && Host.canInstallOcrPack),
      installing,
      result,
      message,
      install,
      copied,
      tag: computed(() => props.english ? 'en' : 'zh'),
      langName: computed(() => t(props.english ? 'ppz.ocr.install.lang_en' : 'ppz.ocr.install.lang_zh')),
      canOpen: Host.canOpenLanguageSettings,
      openSettings: () => { void Host.openLanguageSettings() },
      async copy () {
        try {
          await navigator.clipboard.writeText(command.value)
          copied.value = true
        } catch { copied.value = false } // 複製不了時指令本身可以選取
      }
    }
  }
})
</script>

<style>
.settings-panel .ocr-install { margin-top: 8px; padding: 10px 12px; border: 1px solid var(--edge-1); border-radius: 4px; font-size: var(--fs-sm); color: var(--ink-1); }
.settings-panel .ocr-install-title { color: var(--ink-0); font-weight: 600; }
.settings-panel .ocr-install-auto { display: flex; align-items: center; gap: 10px; margin-top: 8px; }
.settings-panel .ocr-install-auto .btn { flex: none; }
.settings-panel .ocr-install-msg { font-size: var(--fs-xs); color: var(--ink-2); }
.settings-panel .ocr-install-msg.bad { color: var(--bad); }
.settings-panel .ocr-install ol { margin: 6px 0 8px; padding-left: 1.6em; list-style: decimal; line-height: 1.7; }
.settings-panel .ocr-install-cmd { display: flex; align-items: center; gap: 8px; margin-top: 4px; }
.settings-panel .ocr-install-cmd code { flex: 1; min-width: 0; overflow-wrap: anywhere; user-select: text; font-family: var(--font-mono, monospace); font-size: var(--fs-xs); color: var(--ink-0); }
.settings-panel .ocr-install-more { margin-top: 6px; font-size: var(--fs-sm); color: var(--ink-2); }
.settings-panel .ocr-install-more > summary { cursor: pointer; }
</style>
