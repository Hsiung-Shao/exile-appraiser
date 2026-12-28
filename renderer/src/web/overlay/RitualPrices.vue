<!--
  PoE2 祭祀面板(恩賜之物)的價格徽章(只在 overlay 掛)。main `ocr/ritual-scan.ts` 用圖示認出每件獎勵 → 這裡貼上 poe.ninja 價格。
  - 每件物品正中間一枚價格,通貨用英文代稱(ex / div),不列物品名稱。游標停在某件上 → 只留那一件(不蓋住遊戲說明框)。
  - `peek`(main 要重讀畫面)→ 全部收起。整層點擊穿透,不送任何輸入。
-->
<template>
  <div v-if="shown" ref="layer" class="rs-layer rt-layer pob-dark" data-ritual-layer :style="styleVars">
    <div v-for="b in badges" :key="b.key" class="rs-badge rt-badge" :class="b.status === 'ok' ? `ptier-${b.tier}` : 'rt-dim'"
      :data-ritual="b.refName" :data-status="b.status" :style="{ left: `${b.x}px`, top: `${b.y}px`, maxWidth: `${b.width - 4}px` }">
      <span v-if="b.price" class="rs-total">{{ b.price.value }}<span class="rs-unit">{{ b.price.unit }}</span><span v-if="b.lowConfidence" class="rs-lc">?</span></span>
      <span v-else>{{ b.status === 'loading' ? '…' : t('ppz.runeshape.no_price') }}</span>
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, onMounted, onUnmounted, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RitualScanEvent } from '@ipc/types'
import { AppConfig } from '../Config'
import { Host } from '../background/IPC'
import { usePoeninja } from '../background/Prices'
import { loadedGame } from '../games/active'
import { badgeStyleVars } from './badge-style'
import { overlayLayers } from './overlay-content'
import { layoutRitualBadges } from './ritual-view'
import { useScanLayer } from './useScanLayer'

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

    const badges = computed(() => {
      const e = shown.value
      if (!e) return []
      const snap = ninja.snapshot.value
      return layoutRitualBadges({
        rewards: e.rewards,
        hover: e.hover,
        peek: e.peek === true,
        client: e.client,
        viewport: viewport.value,
        snap: snap?.game === 'poe2' ? snap : null,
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

    return { t, layer, shown, badges, styleVars }
  }
})
</script>

<style>
/* 外觀沿用符文徽章(RuneshapePrices.vue 的 .rs-layer / .rs-badge / ptier-*),這裡只改擺法 */
.rt-layer .rt-badge {
  box-sizing: border-box;
  transform: translate(-50%, -50%);
  flex-wrap: wrap;
  justify-content: center;
  gap: 0;
  padding: 0 3px;
  border-left-width: 2px;
  border-radius: 4px;
  font-size: var(--badge-fs, var(--fs-xs));
  line-height: 1.2;
}
.rt-layer .rt-badge.rt-dim { font-size: var(--badge-fs-xs, var(--fs-xs)); color: var(--ink-2); }
</style>
