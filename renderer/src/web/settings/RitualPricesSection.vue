<!-- 設定 › 自動辨識(PoE2):祭祀面板價格的開關、價格來源、字級、單位。面板位置固定、不用框選,也不用文字辨識 → 沒有間隔 / 區域 / 語言可調 -->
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
          <button v-for="s in RUNE_SOURCES" :key="s" :class="{ on: config.ritualPriceSource === s }" :data-value="s" @click="config.ritualPriceSource = s">{{ t(`ppz.runeshape.price_source_${s}`) }}</button>
        </div>
      </div>
    </div>
    <div class="srow">
      <span class="k">{{ t('ppz.badge_style.size') }} <help-tip id="ritual-size" :text="t('ppz.ritual.size_hint')" /></span>
      <div class="ctl" data-setting="ritual-size">
        <input :value="size ?? config.ocrBadgeStyle.fontSize ?? config.fsBase" class="slider" type="range" :min="BADGE_FONT_SIZE_MIN" :max="BADGE_FONT_SIZE_MAX" step="1"
          :class="{ follow: size == null }" :aria-label="t('ppz.badge_style.size')" @input="draft = valueOf($event)" @change="config.ritualFontSize = valueOf($event); draft = null">
        <span class="num bs-size-val">{{ size == null ? t('ppz.badge_style.size_follow') : `${size}px` }}</span>
        <button class="btn ghost sm" data-action="ritual-size-follow" :disabled="config.ritualFontSize == null" @click="config.ritualFontSize = null">{{ t('ppz.ritual.size_follow') }}</button>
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
import { computed, defineComponent, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { AppConfig } from '@/web/Config'
import { BADGE_FONT_SIZE_MAX, BADGE_FONT_SIZE_MIN } from '@/web/overlay/badge-style'
import { RITUAL_UNIT_LANGS } from '@/web/overlay/ritual-view'
import { RUNE_SOURCES } from '@/web/overlay/rune-price'
import HelpTip from './HelpTip.vue'

export default defineComponent({
  components: { HelpTip },
  setup () {
    const config = AppConfig()
    /** 拖曳中的值;放開才寫設定 */
    const draft = shallowRef<number | null>(null)
    const size = computed(() => draft.value ?? config.ritualFontSize)
    const valueOf = (e: Event) => Number((e.target as HTMLInputElement).value)
    return { t: useI18n().t, config, draft, size, valueOf, BADGE_FONT_SIZE_MAX, BADGE_FONT_SIZE_MIN, RITUAL_UNIT_LANGS, RUNE_SOURCES }
  }
})
</script>
