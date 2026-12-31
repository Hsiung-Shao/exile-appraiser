<!--
  自動辨識共用卡片(辨識語言 `ocrLang`、OCR 狀態、隱私與 CPU 各一句)。
  2026-11-18 設定重整:從 tabs/Recognition.vue 抽出,PoE2 在「自動辨識」頁、PoE1 在「倉庫」頁(倉庫價格也用 OCR)。
-->
<template>
  <section class="card" data-setting="ocr-shared">
    <div class="card-head">
      <span class="label">{{ t('ppz.scan.shared_section') }}</span>
      <help-tip id="scan-cpu" data-setting="scan-cpu-hint" :text="t('ppz.scan.cpu_help')" />
    </div>
    <p class="lead" data-setting="ocr-privacy">{{ t('ppz.scan.privacy') }}</p>
    <div class="srow">
      <span class="k">{{ t('ppz.ocr.lang') }} <help-tip id="ocr-lang" data-setting="ocr-lang-hint" :text="t('ppz.ocr.lang_hint')" /></span>
      <div class="ctl">
        <select v-model="config.ocrLang" class="select sm" data-setting="ocr-lang">
          <option value="follow">{{ t('ppz.ocr.lang_follow') }}</option>
          <option value="cmn-Hant">{{ t('ppz.ocr.lang_zh') }}</option>
          <option value="en">{{ t('ppz.ocr.lang_en') }}</option>
        </select>
      </div>
    </div>
    <div class="srow">
      <span class="k">{{ t('ppz.ocr.status') }}</span>
      <div class="ctl">
        <span class="ocr-status" :class="ocrStatus.kind" data-setting="ocr-status">{{ ocrStatus.text }}</span>
        <button v-if="canCheck" class="btn ghost sm" data-action="ocr-check" :disabled="checking" @click="checkOcr()">{{ t('ppz.ocr.check') }}</button>
      </div>
    </div>
  </section>
</template>

<script lang="ts">
import { computed, defineComponent, onMounted, onUnmounted, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { OcrAvailability } from '@ipc/types'
import { AppConfig, hostConfigSettled } from '@/web/Config'
import { afterHostConfigApplied } from '@/web/host-config-sync'
import { Host } from '@/web/background/IPC'
import HelpTip from './HelpTip.vue'
import { ocrUnavailable } from './ocr-pack-state'

export default defineComponent({
  components: { HelpTip },
  setup () {
    const { t } = useI18n()
    const config = AppConfig()

    // ---- WP-S:OCR 狀態(褻瀆 / 符文 / 倉庫價格共用) ----
    const ocrAvail = shallowRef<OcrAvailability | undefined | null>(null)
    const checking = shallowRef(false)
    const canCheck = Host.isElectron && !Host.isPreview
    async function checkOcr (quiet = false) {
      if (!canCheck) return
      checking.value = !quiet
      try {
        ocrAvail.value = await Host.ocrRevealAvailable()
      } catch (e) {
        ocrAvail.value = { ok: false, error: 'spawn-failed', message: String(e) }
      } finally {
        checking.value = false
      }
    }
    onMounted(() => { void checkOcr() })
    // 舊 CPU 用的引擎下載中 → 過幾秒再看一次,直到可用或失敗
    let again: ReturnType<typeof setTimeout> | undefined
    watch(ocrAvail, (a) => {
      clearTimeout(again)
      if (a && !a.ok && a.reason === 'compat-download') again = setTimeout(() => { void checkOcr(true) }, 3000)
    })
    onUnmounted(() => { clearTimeout(again) })
    // 第 22 步:辨識語言跟著客戶端語言;第 25 步起可用 `ocrLang` 獨立指定(main 收到設定後換語言包)→ 設定送到 main 之後重新檢查
    watch(() => [config.language, config.ocrLang], () => {
      if (canCheck) void afterHostConfigApplied(hostConfigSettled, () => { void checkOcr() }, 0)
    })
    const ocrStatus = computed(() => {
      if (!canCheck) return { kind: 'dim', text: t('ppz.ocr.status_preview') }
      const a = ocrAvail.value
      if (checking.value || a === null) return { kind: 'dim', text: t('ppz.ocr.status_checking') }
      if (a === undefined) return { kind: 'dim', text: t('ppz.ocr.status_preview') }
      if (a.ok) return { kind: 'good', text: t('ppz.ocr.status_ok', { lang: a.lang }) }
      if (a.reason === 'compat-download') return { kind: 'dim', text: t('ppz.ocr.status_compat_download') }
      if (a.reason) return { kind: 'bad', text: t(`ppz.ocr.status_${a.reason.replace(/-/g, '_')}`) }
      return { kind: 'bad', text: t('ppz.ocr.status_error', { error: a.message ?? a.error }) }
    })

    watch(ocrAvail, (a) => { ocrUnavailable.value = a != null && !a.ok }, { immediate: true })

    return { t, config, ocrStatus, checking, canCheck, checkOcr }
  }
})
</script>

<style>
.settings-panel .ocr-status { font-size: var(--fs-sm); }
.settings-panel .ocr-status.good { color: var(--good, var(--ink-0)); }
.settings-panel .ocr-status.bad { color: var(--bad); }
.settings-panel .ocr-status.dim { color: var(--ink-2); }
/* WP-S2 */
.settings-panel .ocr-region-status { font-size: var(--fs-sm); color: var(--ink-0); font-variant-numeric: tabular-nums; }
.settings-panel .ocr-region-status.unset { color: var(--ink-2); }
.settings-panel .ocr-pick-na { color: var(--ink-2); }
/* WP-R2 */
.settings-panel .rs-num { flex: 0 0 5.5em !important; min-width: 0; }
</style>
