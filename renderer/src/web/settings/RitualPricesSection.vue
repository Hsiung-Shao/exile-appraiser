<!-- 設定 › 自動辨識(PoE2):祭祀面板價格的開關。面板位置固定、不用框選,也不用文字辨識 → 沒有間隔 / 區域 / 語言可調 -->
<template>
  <section class="card scan-card" data-setting="ritual-section">
    <div class="card-head scan-head">
      <span class="label">{{ t('ppz.ritual.section') }}</span>
      <help-tip id="ritual-help" :text="t('ppz.ritual.help')" />
      <span class="grow" />
      <label class="scan-switch" :title="t('ppz.ritual.enabled')">
        <input v-model="config.ritualPricesEnabled" type="checkbox" role="switch" :aria-checked="config.ritualPricesEnabled" :aria-label="t('ppz.ritual.enabled')" data-setting="ritual-enabled">
        <span class="scan-switch-track" aria-hidden="true"><span class="scan-switch-knob" /></span>
      </label>
    </div>
    <p class="lead">{{ t('ppz.ritual.hint') }}</p>
  </section>
</template>

<script lang="ts">
import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import { AppConfig } from '@/web/Config'
import HelpTip from './HelpTip.vue'

export default defineComponent({
  components: { HelpTip },
  setup () { return { t: useI18n().t, config: AppConfig() } }
})
</script>
