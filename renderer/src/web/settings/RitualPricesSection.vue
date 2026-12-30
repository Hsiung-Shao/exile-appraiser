<!-- 設定 › 自動辨識(PoE2):祭祀面板價格清單的開關、位置、最低顯示價值、來源與單位文字(字體大小用「徽章外觀」)。2026-12-29 使用者要求加框選區域;不用文字辨識 → 沒有間隔 / 語言可調 -->
<template>
  <section class="card scan-card" data-setting="ritual-section">
    <div class="card-head scan-head">
      <span class="label">{{ t('ppz.ritual.section') }}</span>
      <help-tip id="ritual-help" :text="t('ppz.ritual.help')" />
      <span class="grow" />
      <label v-if="config.realm !== 'tw'" class="scan-switch" :title="t('ppz.ritual.enabled')">
        <input v-model="config.ritualPricesEnabled" type="checkbox" role="switch" :aria-checked="config.ritualPricesEnabled" :aria-label="t('ppz.ritual.enabled')" data-setting="ritual-enabled">
        <span class="scan-switch-track" aria-hidden="true"><span class="scan-switch-knob" /></span>
      </label>
    </div>
    <!-- 2026-12-30:台服不掃描(main `ritualBlock` not-intl)→ 說清楚並藏起沒作用的選項 -->
    <p v-if="config.realm === 'tw'" class="lead" data-setting="ritual-tw">{{ t('ppz.ritual.tw') }}</p>
    <template v-else>
    <p class="lead">{{ t('ppz.ritual.hint') }}</p>
    <div class="srow">
      <span class="k">{{ t('ppz.ritual.region') }} <help-tip id="ritual-region" :text="t('ppz.ritual.region_hint')" /></span>
      <div class="ctl scan-region">
        <span class="ocr-region-status" :class="{ unset: !config.ritualRegion }" data-setting="ritual-region-status">{{ config.ritualRegion ? t('ppz.ocr.region.status_set', regionPercent(config.ritualRegion)) : t('ppz.ritual.region_unset') }}</span>
        <button v-if="canPick" class="btn sm primary" data-action="ritual-region-pick" @click="openRegionPicker('settings', 'ritual')">{{ t('ppz.ocr.region.pick') }}</button>
        <button class="btn sm" data-action="ritual-region-clear" :disabled="!config.ritualRegion" @click="config.ritualRegion = null">{{ t('ppz.ocr.region.clear') }}</button>
      </div>
    </div>
    <p v-if="!canPick" class="foot ocr-pick-na" data-setting="ritual-region-pick-unavailable">{{ t(isBrowser ? 'ppz.ocr.region.pick_preview' : 'ppz.ocr.region.pick_window') }}</p>
    <div class="srow">
      <span class="k">{{ t('ppz.ritual.list_pos') }} <help-tip id="ritual-list-pos" :text="t('ppz.ritual.list_pos_hint')" /></span>
      <div class="ctl">
        <span class="dim">{{ t(config.ritualListPos ? 'ppz.ritual.list_pos_set' : 'ppz.ritual.list_pos_auto') }}</span>
        <button class="btn sm" data-action="ritual-list-reset" :disabled="!config.ritualListPos" @click="config.ritualListPos = null">{{ t('ppz.menu.stash_card_reset') }}</button>
      </div>
    </div>
    <div class="srow">
      <span class="k">{{ t('ppz.ritual.min') }} <help-tip id="ritual-min" :text="t('ppz.ritual.min_hint')" /></span>
      <div class="ctl">
        <input :value="config.ritualMin.value" class="input sm rs-num" type="number" min="0" step="any" :aria-label="t('ppz.ritual.min')" data-setting="ritual-min" @change="setMin">
        <div class="seg" data-setting="ritual-min-unit">
          <button v-for="u in RITUAL_MIN_UNITS" :key="u" :class="{ on: config.ritualMin.unit === u }" :data-value="u" @click="config.ritualMin = { ...config.ritualMin, unit: u }">{{ t(`ppz.ritual.min_${u}`) }}</button>
        </div>
        <span v-if="!config.ritualMin.value" class="dim">{{ t('ppz.ritual.min_all') }}</span>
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
    </template>
  </section>
</template>

<script lang="ts">
import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import { AppConfig } from '@/web/Config'
import { Host } from '@/web/background/IPC'
import { openRegionPicker } from '@/web/overlay/ocr-reveal'
import { regionPercent } from '@/web/overlay/region-geom'
import { normRitualMin, RITUAL_MIN_UNITS, RITUAL_UNIT_LANGS } from '@/web/overlay/ritual-config'
import HelpTip from './HelpTip.vue'

export default defineComponent({
  components: { HelpTip },
  setup () {
    // 框選層只有 Electron overlay 有(同 OcrScanSection)
    const isBrowser = Host.isPreview || !Host.isElectron
    const config = AppConfig()
    function setMin (e: Event) {
      const el = e.target as HTMLInputElement
      config.ritualMin = normRitualMin({ ...config.ritualMin, value: Number(el.value) })
      // 壞值會變回 0,跟原本的 0 相同時畫面不會自己更新
      el.value = String(config.ritualMin.value)
    }
    return { t: useI18n().t, config, setMin, RITUAL_MIN_UNITS, RITUAL_UNIT_LANGS, isBrowser, canPick: !isBrowser && Host.isOverlay, openRegionPicker, regionPercent }
  }
})
</script>
