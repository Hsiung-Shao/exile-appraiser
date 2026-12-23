<!--
  章節地圖(2026-12-09,章節助手「劇情指南」與小卡迷你地圖共用):PoE1 世界面板底圖 + 節點 + 連線。
  資料 data/poe1/campaign/maps/(scripts/sync-campaign-maps.mjs,全部取自 GGPK,座標 = 世界面板座標 902 × 570)。
  - `view` = 要畫的範圍(世界面板座標);外框寬高比照它,底圖以比例放大平移(不依賴底圖像素大小)。
  - 節點:路線上的(`order` 有)亮、帶順序數字;`current` 金色光暈(你在這裡)、`next` 橘框(下一站)、`selected` 白框。
  - `interactive` 才可點 / 滑過(emit select / hover);小卡裡不可互動(點擊穿透由外層決定)。
  - 沒有底圖(`map.img` 沒有,PoE2 2026-12-23)= 路線示意圖:點陣底、標籤可折兩行、城鎮不淡化、傳送點 ◆ / 頭目小標記。
  - 尺寸全用 em,跟著外層字級。
-->
<template>
  <div ref="root" class="am" :class="{ interactive, schematic }" :style="{ aspectRatio: `${view.w} / ${view.h}` }" data-guide="act-map">
    <img v-if="src" class="am-img" :src="src" alt="" draggable="false" :style="imgStyle" @error="broken = true">
    <div v-if="broken" class="am-broken">{{ brokenText }}</div>
    <svg class="am-lines" :viewBox="`${view.x} ${view.y} ${view.w} ${view.h}`" preserveAspectRatio="none" aria-hidden="true">
      <line v-for="e in lines" :key="e.k" :x1="e.x1" :y1="e.y1" :x2="e.x2" :y2="e.y2" :class="e.cls" vector-effect="non-scaling-stroke" />
    </svg>
    <component :is="interactive ? 'button' : 'div'" v-for="p in shown" :key="p.id" class="am-pin" :type="interactive ? 'button' : undefined"
      :class="p.cls" :style="{ left: p.left, top: p.top }" :data-pin="p.id" :title="p.title" :aria-label="interactive ? p.name : undefined"
      @mouseenter="interactive && emit('hover', p.id)" @mouseleave="interactive && emit('hover', null)" @focus="interactive && emit('hover', p.id)" @blur="interactive && emit('hover', null)"
      @click="interactive && emit('select', p.id)">
      <span class="am-dot"><span v-if="p.n" class="am-n">{{ p.n }}</span><i v-else-if="p.town" class="fas fa-house" aria-hidden="true"></i>
        <span v-if="p.boss" class="am-boss" data-mark="boss"><i class="fas fa-skull" aria-hidden="true"></i></span><span v-if="p.wp" class="am-wp" data-mark="wp" aria-hidden="true">◆</span></span>
      <span v-if="p.label" class="am-lbl" :style="labelW ? { maxWidth: `${labelW}px` } : undefined">{{ p.name }}</span>
    </component>
  </div>
</template>

<script setup lang="ts">
import { computed, onUnmounted, shallowRef, watch } from 'vue'
import type { ActMap, ViewRect } from '../../../../core/src/campaign/map'
import { pickText, type GuideLang } from '../../../../core/src/campaign/guide'
import { mapImageUrl } from './guide-state'

const props = withDefaults(defineProps<{
  map: ActMap
  panel: { w: number, h: number }
  view: ViewRect
  /** 示意圖一格的大小(標籤最寬 = 一格) */
  cell?: { w: number, h: number }
  lang: GuideLang
  order?: Map<string, number> | null
  current?: string | null
  next?: string | null
  selected?: string | null
  /** 哪些節點顯示名稱:all / route(路線上的)/ marked(目前、下一站、選取的) */
  labels?: 'all' | 'route' | 'marked'
  interactive?: boolean
  brokenText?: string
}>(), { order: null, current: null, next: null, selected: null, labels: 'route', interactive: false, brokenText: '' })
const emit = defineEmits<{ select: [id: string], hover: [id: string | null] }>()

const broken = shallowRef(false)
const schematic = computed(() => !props.map.img)
const src = computed(() => props.map.img ? mapImageUrl(props.map.img) : '')
watch(src, () => { broken.value = false })

const imgStyle = computed(() => {
  const v = props.view
  return {
    width: `${props.panel.w / v.w * 100}%`,
    left: `${-v.x / v.w * 100}%`,
    top: `${-v.y / v.h * 100}%`
  }
})

const inView = (x: number, y: number) => {
  const v = props.view
  const m = Math.min(v.w, v.h) * 0.02
  return x >= v.x - m && x <= v.x + v.w + m && y >= v.y - m && y <= v.y + v.h + m
}

// 量外框寬與字級:名稱標籤互相重疊時,只留優先的(目前 / 下一站 / 選取 > 路線順序前面的)
const root = shallowRef<HTMLElement | null>(null)
const box = shallowRef({ w: 0, fs: 16 })
const measure = () => {
  const el = root.value
  if (!el) return
  const w = el.getBoundingClientRect?.().width ?? 0
  const fs = Number.parseFloat(getComputedStyle?.(el).fontSize ?? '') || 16
  if (w !== box.value.w || fs !== box.value.fs) box.value = { w, fs }
}
let ro: ResizeObserver | null = null
watch(root, (el) => {
  ro?.disconnect(); ro = null
  if (!el) return
  measure()
  if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(measure); ro.observe(el) }
}, { flush: 'post' })
onUnmounted(() => ro?.disconnect())

/** 示意圖的標籤最寬(px)= 一格再少一點;0 = 不限(一行) */
const labelW = computed(() => props.cell && box.value.w ? Math.floor(props.cell.w / props.view.w * box.value.w * 0.96) : 0)

/** 標籤大約的外框(px;CJK 一字一個字寬、其他半個) */
function labelRect (x: number, y: number, name: string) {
  const f = box.value.fs * 0.72
  const full = [...name].reduce((n, ch) => n + (/[⺀-￿]/.test(ch) ? 1 : 0.56), 0) * f + f * 0.7
  const w = labelW.value ? Math.min(full, labelW.value) : full
  const h = f * (schematic.value ? 1.2 : 1.4) * Math.ceil(full / w)
  const top = y + box.value.fs * 0.62
  return { l: x - w / 2, r: x + w / 2, t: top, b: top + h }
}

const shown = computed(() => {
  const v = props.view
  const W = box.value.w
  const H = W * v.h / v.w
  const pins = props.map.pins.filter(p => inView(p.x, p.y))
  const isMarked = (id: string) => id === props.current || id === props.next || id === props.selected
  // 決定哪些顯示名稱:依優先序放,撞到已放的就不放(還沒量到大小 = 全放)
  const want = pins.filter(p => props.labels === 'all' || isMarked(p.id) || (props.labels === 'route' && ((props.order?.get(p.id) ?? 0) > 0 || schematic.value)))
  want.sort((a, b) => (isMarked(b.id) ? 1 : 0) - (isMarked(a.id) ? 1 : 0) || ((props.order?.get(a.id) ?? 999) - (props.order?.get(b.id) ?? 999)))
  const labeled = new Set<string>()
  const placed: Array<ReturnType<typeof labelRect>> = []
  for (const p of want) {
    if (!W) { labeled.add(p.id); continue }
    const r = labelRect((p.x - v.x) / v.w * W, (p.y - v.y) / v.h * H, pickText(p.name, props.lang))
    if (placed.some(q => r.l < q.r && r.r > q.l && r.t < q.b && r.b > q.t)) continue
    placed.push(r)
    labeled.add(p.id)
  }
  return pins.map(p => {
    const n = props.order?.get(p.id) ?? 0
    const label = labeled.has(p.id)
    return {
      id: p.id,
      name: pickText(p.name, props.lang),
      n,
      town: p.town === true,
      wp: schematic.value && p.wp === true,
      boss: schematic.value && p.boss === true,
      label,
      title: label ? undefined : pickText(p.name, props.lang),
      left: `${(p.x - v.x) / v.w * 100}%`,
      top: `${(p.y - v.y) / v.h * 100}%`,
      cls: {
        route: n > 0,
        off: props.order != null && n === 0 && !(schematic.value && p.town),
        wp: p.wp === true,
        town: p.town === true,
        current: p.id === props.current,
        next: p.id === props.next,
        selected: p.id === props.selected
      }
    }
  })
})

const lines = computed(() => {
  const at = new Map(props.map.pins.map(p => [p.id, p]))
  const out: Array<{ k: string, x1: number, y1: number, x2: number, y2: number, cls: string }> = []
  for (const [a, b] of props.map.edges) {
    const p = at.get(a); const q = at.get(b)
    if (!p || !q) continue
    // 示意圖:PoE2 路線不列回城鎮的步驟,城鎮照樣算在路線上
    const on = (x: typeof p) => (props.order?.get(x.id) ?? 0) > 0 || (schematic.value && x.town === true)
    const onRoute = on(p) && on(q)
    out.push({ k: `${a}|${b}`, x1: p.x, y1: p.y, x2: q.x, y2: q.y, cls: onRoute || !props.order ? 'route' : 'off' })
  }
  // 目前 → 下一站:另畫一條醒目的(不一定相鄰,例:傳送點)
  const c = props.current ? at.get(props.current) : null
  const n = props.next ? at.get(props.next) : null
  if (c && n && c !== n) out.push({ k: 'go', x1: c.x, y1: c.y, x2: n.x, y2: n.y, cls: 'go' })
  return out
})
</script>

<style scoped>
.am { position: relative; width: 100%; overflow: hidden; border-radius: 0.4em; background: #15120d; user-select: none; }
.am-img { position: absolute; max-width: none; height: auto; pointer-events: none; }
.am-broken { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #9aa0a6; font-size: 0.85em; }
.am-lines { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; }
.am-lines line { stroke: rgb(255 255 255 / 0.75); stroke-width: 1.6; stroke-dasharray: 4 4; }
.am-lines line.off { stroke: rgb(255 255 255 / 0.28); }
.am-lines line.go { stroke: #ffb36b; stroke-width: 2.4; stroke-dasharray: 6 4; }
.am-pin { position: absolute; transform: translate(-50%, -50%); display: flex; flex-direction: column; align-items: center; padding: 0; background: none; border: 0; color: inherit; cursor: default; }
.am.interactive .am-pin { cursor: pointer; }
.am-dot {
  display: flex; align-items: center; justify-content: center;
  width: 1.35em; height: 1.35em; border-radius: 50%;
  background: radial-gradient(circle at 50% 40%, #5aa9e6, #1d4f86 70%);
  border: 0.12em solid #c9d6e8; box-shadow: 0 0 0.35em rgb(0 0 0 / 0.8);
  color: #fff; font-size: 0.8em; font-weight: 700; line-height: 1;
}
.am-pin.town .am-dot { background: radial-gradient(circle at 50% 40%, #8a8f99, #3c4048 70%); }
.am-pin.off .am-dot { width: 0.9em; height: 0.9em; opacity: 0.55; border-width: 0.1em; }
.am-n { font-size: 0.82em; }
.am-pin.town .fa-house { font-size: 0.62em; }
.am-pin.selected .am-dot { outline: 0.16em solid #fff; outline-offset: 0.08em; }
.am-pin.next .am-dot { outline: 0.18em solid #ffb36b; outline-offset: 0.08em; }
.am-pin.current .am-dot { width: 1.6em; height: 1.6em; background: radial-gradient(circle at 50% 40%, #ffe7a3, #c9932c 70%); color: #2a1d05; box-shadow: 0 0 0.6em 0.2em rgb(255 200 90 / 0.85); }
.am.interactive .am-pin:hover .am-dot, .am.interactive .am-pin:focus-visible .am-dot { transform: scale(1.18); }
.am-lbl {
  margin-top: 0.15em; padding: 0 0.3em; border-radius: 0.25em; white-space: nowrap;
  background: rgb(0 0 0 / 0.62); color: #f2efe6; font-size: 0.72em; line-height: 1.35;
}
.am-pin.current .am-lbl { color: #ffd98a; }
.am-pin.next .am-lbl { color: #ffb36b; }
.am.schematic { background: #15120d radial-gradient(rgb(255 255 255 / 0.07) 1px, transparent 1.5px) 0 0 / 1.4em 1.4em; }
.am.schematic .am-lines line { stroke-dasharray: none; stroke: rgb(214 196 150 / 0.55); stroke-width: 2; }
.am.schematic .am-lines line.off { stroke: rgb(214 196 150 / 0.22); }
.am.schematic .am-lines line.go { stroke: #ffb36b; stroke-width: 2.6; stroke-dasharray: 6 4; }
/* 圓點中心對準節點、標籤掛在下面(折成兩行也不會把圓點推離連線) */
.am.schematic .am-pin { transform: translate(-50%, 0); margin-top: -0.54em; }
.am.schematic .am-pin.off { margin-top: -0.36em; }
.am.schematic .am-pin.current { margin-top: -0.64em; }
.am.schematic .am-dot { position: relative; flex: none; }
.am.schematic .am-lbl { white-space: normal; text-align: center; text-wrap: balance; width: max-content; padding: 0; background: none; line-height: 1.2; text-shadow: 0 0 0.25em #000, 0 0 0.25em #000, 0 0 0.12em #000; }
.am.schematic .am-pin.off .am-lbl { opacity: 0.65; }
.am-boss, .am-wp { position: absolute; top: -0.62em; line-height: 1; text-shadow: 0 0 0.2em #000, 0 0 0.2em #000; }
.am-boss { right: -0.75em; color: #ff8f80; font-size: 0.72em; }
.am-wp { left: -0.72em; color: #8fc7ff; font-size: 0.8em; }
</style>
