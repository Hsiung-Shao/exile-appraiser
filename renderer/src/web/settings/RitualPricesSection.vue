<!-- 設定 › 自動辨識(PoE2):祭祀面板價格的開關、價格來源、標籤語言(字體大小用「徽章外觀」)。面板位置固定、不用框選,也不用文字辨識 → 沒有間隔 / 區域 / 語言可調 -->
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
    <div class="srow">
      <span class="k">{{ t('ppz.runeshape.price_source') }} <help-tip id="ritual-price-source" :text="t('ppz.ritual.price_source_hint')" /></span>
      <div class="ctl">
        <div class="seg" data-setting="ritual-price-source">
          <button v-for="s in RITUAL_PRICE_SHOWS" :key="s" :class="{ on: config.ritualPriceShow === s }" :data-value="s" @click="config.ritualPriceShow = s">{{ t(s === 'both' ? 'ppz.ritual.price_both' : `ppz.runeshape.price_source_${s}`) }}</button>
        </div>
      </div>
    </div>
    <div class="srow">
      <span class="k">{{ t('ppz.ritual.unit_lang') }}</span>
      <div class="ctl">
        <div class="seg" data-setting="ritual-unit-lang">
          <button v-for="l in RITUAL_UNIT_LANGS" :key="l" :class="{ on: config.ritualUnitLang === l }" :data-value="l" @click="config.ritualUnitLang = l">{{ t(`ppz.ritual.unit_lang_${l}`) }}</button>
        </div>
      </div>
    </div>
  </section>
</template>

<script lang="ts">
import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import { AppConfig } from '@/web/Config'
import { RITUAL_PRICE_SHOWS, RITUAL_UNIT_LANGS } from '@/web/overlay/ritual-view'
import HelpTip from './HelpTip.vue'

export default defineComponent({
  components: { HelpTip },
  setup () { return { t: useI18n().t, config: AppConfig(), RITUAL_PRICE_SHOWS, RITUAL_UNIT_LANGS } }
})
</script>
