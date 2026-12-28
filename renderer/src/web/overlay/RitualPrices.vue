<!--
  PoE2 祭祀面板(恩賜之物)的價格徽章(只在 overlay 掛)。main `ocr/ritual-scan.ts` 用圖示認出每件獎勵 → 這裡貼上 poe.ninja 價格。
  - 平常:每件物品右下角一枚價格,通貨用英文代稱(ex / div)。游標停在某件上 → 只留那一件,放在物品下方並列出名稱(不蓋住遊戲說明框)。
  - `peek`(main 要重讀畫面)→ 全部收起。整層點擊穿透,不送任何輸入。
-->
<template>
  <div v-if="shown" ref="layer" class="rs-layer rt-layer pob-dark" data-ritual-layer :style="styleVars">
    <div v-for="b in badges" :key="b.key" class="rs-badge rt-badge" :class="[b.status === 'ok' ? `ptier-${b.tier}` : 'rt-dim', { hovered: b.hovered }]"
      :data-ritual="b.candidates[0].refName" :data-status="b.status"
      :style="{ left: `${b.hovered ? b.center : b.right}px`, top: `${b.top}px`, ...(b.hovered ? {} : { maxWidth: `${b.width - 4}px` }) }">
      <template v-if="b.hovered">
        <span v-if="b.candidates.length > 1" class="rt-note">{{ t('ppz.ritual.several') }}</span>
        <span v-for="c in b.candidates.slice(0, MAX_LIST)" :key="c.refName" class="rt-row">
          <span class="rt-name">{{ c.name }}</span>
          <span v-if="c.price" class="rs-total">{{ c.price.value }}<span class="rs-unit">{{ c.price.unit }}</span><span v-if="c.lowConfidence" class="rs-lc">?</span></span>
          <span v-else class="rt-none">{{ b.status === 'loading' ? '…' : t('ppz.runeshape.no_price') }}</span>
        </span>
        <span v-if="b.candidates.length > MAX_LIST" class="rt-note">{{ t('ppz.ritual.more', { n: b.candidates.length - MAX_LIST }) }}</span>
      </template>
      <span v-else-if="b.price" class="rs-total">{{ b.price.value }}<span class="rs-unit">{{ b.price.unit }}</span><span v-if="b.lowConfidence" class="rs-lc">?</span></span>
      <span v-else>{{ b.status === 'loading' ? '…' : t('ppz.runeshape.no_price') }}</span>
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, onMounted, onUnmounted, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RitualScanEvent } from '@ipc/types'
import { itemByRef } from '@poe2-entry'
import { AppConfig } from '../Config'
import { Host } from '../background/IPC'
import { usePoeninja } from '../background/Prices'
import { loadedGame } from '../games/active'
import { badgeStyleVars } from './badge-style'
import { overlayLayers } from './overlay-content'
import { layoutRitualBadges } from './ritual-view'
import { dataGeneration } from './scan-dedupe'
import { useScanLayer } from './useScanLayer'

const MAX_LIST = 8

export default defineComponent({
  setup () {
    const { t } = useI18n()
    const config = AppConfig()
    const ninja = usePoeninja()
    const shown = shallowRef<RitualScanEvent | null>(null)
    const viewport = shallowRef({ w: window.innerWidth, h: window.innerHeight })

    function onScan (e: RitualScanEvent) {
      if (e.reason !== 'show' || loadedGame.value !== 'poe2' || config.realm === 'tw') { shown.value = null; return }
      if (!shown.value) ninja.queuePricesFetch()
      viewport.value = { w: window.innerWidth, h: window.innerHeight }
      shown.value = e
    }

    const nameOf = (refName: string, unique: boolean) =>
      config.uiLanguage === 'en' ? refName : itemByRef(unique ? 'UNIQUE' : 'ITEM', refName)?.name
    const badges = computed(() => {
      const e = shown.value
      if (!e) return []
      void dataGeneration.value
      const snap = ninja.snapshot.value
      return layoutRitualBadges({
        rewards: e.rewards,
        hover: e.hover,
        peek: e.peek === true,
        client: e.client,
        viewport: viewport.value,
        snap: snap?.game === 'poe2' ? snap : null,
        nameOf,
        thresholds: config.runeshapeThresholds
      })
    })
    const styleVars = computed(() => badgeStyleVars(config.ocrBadgeStyle, 'rune'))

    const { layer } = useScanLayer<RitualScanEvent>({
      source: 'ritual',
      subscribe: cb => Host.onRitualScanResult?.(cb) ?? (() => {}),
      handleEvent: onScan,
      drawn: [badges, styleVars],
      showing: () => shown.value != null
    })

    const onResize = () => { viewport.value = { w: window.innerWidth, h: window.innerHeight } }
    onMounted(() => { window.addEventListener('resize', onResize) })
    onUnmounted(() => {
      window.removeEventListener('resize', onResize)
      overlayLayers.ritual = false
    })
    watch(loadedGame, (g) => { if (g !== 'poe2') shown.value = null })
    // 重讀(peek)時仍算有內容:overlay 視窗不要跟著閃
    watch(() => shown.value != null, (v) => { overlayLayers.ritual = v }, { immediate: true })

    return { t, layer, shown, badges, styleVars, MAX_LIST }
  }
})
</script>

<style>
/* 外觀沿用符文徽章(RuneshapePrices.vue 的 .rs-layer / .rs-badge / ptier-*),這裡只改擺法 */
.rt-layer .rt-badge {
  box-sizing: border-box;
  transform: translate(-100%, -100%);
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0;
  padding: 0 3px;
  border-left-width: 2px;
  border-radius: 4px 0 0 0;
  font-size: var(--badge-fs, var(--fs-xs));
  line-height: 1.2;
}
.rt-layer .rt-badge.rt-dim { font-size: var(--badge-fs-xs, var(--fs-xs)); color: var(--ink-2); }
.rt-layer .rt-badge.hovered { transform: translate(-50%, 4px); flex-direction: column; align-items: stretch; padding: 3px 8px; border-radius: 5px; line-height: 1.35; }
.rt-layer .rt-row { display: flex; justify-content: space-between; gap: 1em; }
.rt-layer .rt-name { color: var(--ink-0); }
.rt-layer .rt-note, .rt-layer .rt-none { font-size: var(--badge-fs-xs, var(--fs-xs)); color: var(--ink-2); }
</style>
