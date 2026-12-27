<!--
  缺 Windows OCR 語言包時的一列:一鍵安裝 + 一句說明(2026-12-25 使用者裁定:不列手動步驟)。
  安裝失敗才多一顆「開啟 Windows 語言設定」。
  一種語言都偵測不到(正常的 Windows 至少有一種),或裝了仍抓不到 → 可以自己選語言包資料夾(2026-12-27 使用者要求)。
-->
<template>
  <div class="srow" data-setting="ocr-install">
    <span class="k"></span>
    <div class="ctl ocr-install">
      <button v-if="canInstall" class="btn primary sm" data-action="ocr-install" :disabled="installing" @click="install">{{ installing ? t('ppz.ocr.install.busy') : t('ppz.ocr.install.button', { lang: t(english ? 'ppz.ocr.lang_en' : 'ppz.ocr.lang_zh') }) }}</button>
      <button v-if="canInstall && canPick" class="btn sm" data-action="ocr-pick-folder" :disabled="installing" @click="pick">{{ t('ppz.ocr.install.pick') }}</button>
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
  props: { english: { type: Boolean, required: true }, noneFound: { type: Boolean, default: false } },
  emits: ['installed'],
  setup (props, { emit }) {
    const { t } = useI18n()
    watch(() => props.english, () => { result.value = null })
    const message = computed(() => {
      if (installing.value) return t('ppz.ocr.install.wait')
      const r = result.value
      if (!r || r.kind === 'done') return t(props.noneFound ? 'ppz.ocr.install.pick_hint' : 'ppz.ocr.install.note')
      if (r.kind === 'failed') return t('ppz.ocr.install.result_failed', { code: r.code ?? '—' })
      return t(`ppz.ocr.install.result_${r.kind.replace('-', '_')}`)
    })
    const canPick = computed(() => props.noneFound || (result.value != null && ['failed', 'missing', 'not-found'].includes(result.value.kind)))
    async function run (action: () => Promise<OcrInstallResult | null>) {
      if (installing.value) return
      installing.value = true
      const before = result.value
      result.value = null
      try {
        // null = 關掉選資料夾的視窗 → 原本的說明留著
        result.value = await action() ?? before
      } catch {
        result.value = { kind: 'failed' }
      } finally {
        installing.value = false
      }
      if (result.value?.kind === 'done') { result.value = null; emit('installed') }
    }
    return {
      t,
      installing,
      result,
      message,
      install: () => run(() => Host.ocrInstallPack()),
      pick: () => run(() => Host.ocrPickFolder()),
      canPick,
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
