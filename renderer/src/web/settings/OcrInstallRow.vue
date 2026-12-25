<!--
  缺 Windows OCR 語言包時的一列:一鍵安裝 + 一句說明(2026-12-25 使用者裁定:不列手動步驟)。
  安裝失敗才多一顆「開啟 Windows 語言設定」。
-->
<template>
  <div class="srow" data-setting="ocr-install">
    <span class="k"></span>
    <div class="ctl ocr-install">
      <button v-if="canInstall" class="btn primary sm" data-action="ocr-install" :disabled="installing" @click="install">{{ installing ? t('ppz.ocr.install.busy') : t('ppz.ocr.install.button', { lang: t(english ? 'ppz.ocr.lang_en' : 'ppz.ocr.lang_zh') }) }}</button>
      <button v-if="canOpen && !installing && result?.kind === 'failed'" class="btn sm" data-action="ocr-open-settings" @click="openSettings">{{ t('ppz.ocr.install.open') }}</button>
    </div>
    <span class="note" :class="{ 'ocr-install-bad': result && !installing }" data-setting="ocr-install-result" role="status">{{ message }}</span>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { OcrInstallResult } from '@ipc/types'
import { Host } from '@/web/background/IPC'

// 安裝要幾分鐘,關掉設定再打開仍要看得到「安裝中」
const installing = shallowRef(false)
const result = shallowRef<OcrInstallResult | null>(null)

export default defineComponent({
  props: { english: { type: Boolean, required: true } },
  emits: ['installed'],
  setup (props, { emit }) {
    const { t } = useI18n()
    watch(() => props.english, () => { result.value = null })
    const message = computed(() => {
      if (installing.value) return t('ppz.ocr.install.wait')
      const r = result.value
      if (!r || r.kind === 'done') return t('ppz.ocr.install.note')
      if (r.kind === 'failed') return t('ppz.ocr.install.result_failed', { code: r.code ?? '—' })
      return t(`ppz.ocr.install.result_${r.kind}`)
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
      installing,
      result,
      message,
      install,
      canInstall: Host.canInstallOcrPack,
      canOpen: Host.canOpenLanguageSettings,
      openSettings: () => { void Host.openLanguageSettings() }
    }
  }
})
</script>

<style>
.settings-panel .srow > .note.ocr-install-bad { color: var(--bad); }
</style>
