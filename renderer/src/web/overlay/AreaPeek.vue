<!--
  章節助手小卡:地名懸停小視窗(2026-12-11,使用者要求 1 / 2 代都要)。小卡上「前往 X」的區域名與「下一站」加底線,
  懸浮選單開著(小卡可互動)時滑鼠移上去顯示這個區域:
  - 名稱 + 章名、區域等級 / 建議等級(有資料才有;角色等級不夠時變色)、傳送點;
  - PoE2:頭目、世界地圖上的說明文字(GGPK mappins;PoE2 的世界地圖是 3D 場景、沒有平面底圖與座標),下面附路線示意圖(2026-12-23);
  - PoE1:世界面板地圖放大到那一區(ActMap,目前位置金色、目標白框;資料 data/poe1/campaign/maps/)。
  擺在小卡左邊(放不下就右邊),上緣對齊滑到的地名,夾在畫面內。不送任何輸入、不可點(pointer-events: none)。
-->
<template>
  <div ref="el" class="ap" :style="{ left: pos.left + 'px', top: pos.top + 'px' }" data-guide="area-peek" :data-area="area">
    <div class="ap-head">
      <span class="ap-name">{{ name }}</span>
      <span v-if="actLabel" class="ap-act">{{ actLabel }}</span>
    </div>
    <div v-if="lvText" class="ap-lv" :class="lvTone" data-guide="peek-level">{{ lvText }}</div>
    <div v-if="wp" class="ap-wp" data-guide="peek-wp"><span class="ap-wp-icon" aria-hidden="true">◆</span>{{ t('ppz.guide.peek.waypoint') }}</div>
    <div v-if="bosses.length" class="ap-boss" data-guide="peek-boss">{{ t('ppz.guide.peek.boss') }}:{{ bosses.join(t('ppz.guide.sep')) }}</div>
    <div v-if="flavour" class="ap-flavour" data-guide="peek-flavour">{{ flavour }}</div>
    <div v-if="mapView" class="ap-map" data-guide="peek-map">
      <act-map :map="mapView.map" :panel="mapView.panel" :cell="mapView.cell" :view="mapView.view" :lang="lang" :order="mapView.order"
        :current="mapView.cur" :selected="mapView.target" labels="marked" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AppConfig } from '../Config'
import { actName, areaInfoOf, areaLabel, areaLevel, levelTone, pickText, type GuideLang } from '../../../../core/src/campaign/guide'
import { fitView, pinOfArea, pinOrder, zoomOpt } from '../../../../core/src/campaign/map'
import { campaignMaps, guideBlock, guideData, guideSteps } from './guide-state'
import ActMap from './ActMap.vue'
import { peekPlace } from './area-peek'

const props = defineProps<{
  area: string
  lang: GuideLang
  /** 滑到的地名與小卡的外框(視窗座標) */
  anchor: { top: number, bottom: number }
  card: { left: number, right: number }
}>()
const { t } = useI18n()
const config = AppConfig()

const g = computed(() => guideData.value)
/** 這個區域在路線上的章(路線沒經過 = 區域 id 開頭的章) */
const act = computed(() => {
  const s = guideSteps.value.find(x => x.step.area === props.area)
  if (s) return s.act
  const m = /^G?(\d+)_/.exec(props.area)
  return m ? Number(m[1]) : null
})
const name = computed(() => g.value ? areaLabel(g.value, props.area, props.lang) : props.area)
const actLabel = computed(() => act.value != null ? (actName(g.value, act.value, props.lang) ?? t('ppz.guide.act', { n: act.value })) : '')
const lv = computed(() => config.campaignGuide.areaLevel ? areaLevel(g.value, props.area) : null)
const lvText = computed(() => {
  const l = lv.value
  if (!l) return ''
  const parts = [t('ppz.guide.area_level', { n: l.lv })]
  if (l.rec != null) parts.push(t('ppz.guide.rec_level', { n: l.rec }))
  if (l.min != null && l.min !== l.rec) parts.push(t('ppz.guide.min_level', { n: l.min }))
  return parts.join(' · ')
})
const lvTone = computed(() => levelTone(lv.value, config.campaignGuide.charLevel))
const info = computed(() => areaInfoOf(g.value, props.area))
const pin = computed(() => {
  const m = campaignMaps.value
  return m && act.value != null ? pinOfArea(m.acts[act.value], props.area) : null
})
const wp = computed(() => info.value?.wp === true || pin.value?.wp === true)
const bosses = computed(() => (info.value?.bosses ?? []).map(b => pickText(b, props.lang)))
const flavour = computed(() => info.value?.flavour ? pickText(info.value.flavour, props.lang) : '')

// 地圖(PoE1 世界面板、PoE2 示意圖)放大到目標(目前位置在同一章就一起框進來)
const mapView = computed(() => {
  const m = campaignMaps.value
  const target = pin.value
  if (!m || !target || act.value == null) return null
  const map = m.acts[act.value]
  const cur = pinOfArea(map, guideBlock.value[0]?.act === act.value ? guideBlock.value[0]?.step.area : null)
  const pts = cur && cur !== target ? [target, cur] : [target]
  return {
    map,
    panel: m.panel,
    cell: m.cell,
    view: fitView(pts, m.panel, { aspect: m.cell ? 2.4 : 1.6, ...zoomOpt(m, 'peek') }),
    order: pinOrder(map, guideSteps.value, act.value),
    cur: cur?.id ?? null,
    target: target.id
  }
})

// 擺放:小卡左邊(放不下就右邊),上緣對齊地名、夾在畫面內;量到實際大小後再排一次
const el = shallowRef<HTMLElement | null>(null)
const box = shallowRef({ w: 0, h: 0 })
const measure = () => {
  const r = el.value?.getBoundingClientRect?.()
  if (r && (r.width !== box.value.w || r.height !== box.value.h)) box.value = { w: r.width, h: r.height }
}
watch([el, () => props.area, mapView], () => { requestAnimationFrame?.(measure) }, { flush: 'post', immediate: true })
const pos = computed(() => peekPlace(props.anchor, props.card, box.value, { w: window.innerWidth, h: window.innerHeight }))
</script>


<style scoped>
.ap {
  position: fixed; z-index: 40; width: 20em; max-width: calc(100vw - 16px);
  padding: 0.5em 0.65em; border-radius: 0.4em; pointer-events: none;
  background: rgba(14, 14, 18, 0.94); color: #e8e2d6; border: 1px solid rgba(255, 215, 110, 0.35);
  box-shadow: 0 0.3em 1em rgba(0, 0, 0, 0.5); font-size: 0.9em; line-height: 1.4;
}
.ap-head { display: flex; align-items: baseline; gap: 0.5em; }
.ap-name { font-weight: 600; color: #ffd76e; }
.ap-act { font-size: 0.85em; color: #a9a196; }
.ap-lv { margin-top: 0.15em; font-size: 0.9em; color: #cfc7b8; }
.ap-lv.under { color: #ffb36b; }
.ap-lv.low { color: #ff6b6b; }
.ap-wp { margin-top: 0.15em; font-size: 0.9em; color: #8fc7ff; }
.ap-wp-icon { margin-right: 0.3em; font-size: 0.8em; }
.ap-boss { margin-top: 0.15em; font-size: 0.9em; color: #ff8f8f; }
.ap-flavour { margin-top: 0.3em; font-size: 0.85em; font-style: italic; color: #b9b1a4; }
.ap-map { margin-top: 0.4em; font-size: 0.82em; }
</style>
