<!--
  輿圖畫布(2026-12-09,移植 PobTools `atlas_view.cpp`):2D canvas 畫 GGG atlastree-export 的 sprite。
  - 滾輪以游標為中心縮放、左 / 右鍵拖曳平移;短按 = 點擊。
  - 配點模式:懸停預覽最短路(綠)或會失去的節點(紅),左鍵配點 / 移除;多選一節點配點後或右鍵開選項。
  - 規劃模式:游標停 0.12 秒才求最少點預覽;左鍵想要 → 不要 → 清除,右鍵清除。
  - 版本比較:唯讀,新增 / 移除 / 變動的節點畫綠 / 紅 / 琥珀圈。
  - 叢集中央圖示 = 機制:點一下標出全輿圖同機制的節點。
  只在 renderer 畫圖,不送任何輸入;狀態在 ./store.ts。
-->
<template>
  <div ref="wrap" class="atlas-canvas" data-atlas="canvas"
    @wheel.prevent="onWheel" @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointerleave="onLeave"
    @contextmenu.prevent>
    <canvas ref="cv" />
    <div v-if="tip" class="atlas-tip" :style="tipStyle" data-atlas="tooltip">
      <template v-if="tip.mastery">
        <div class="tt-name mech">{{ tip.title }}</div>
        <div class="faint">{{ tip.sub }}</div>
      </template>
      <template v-else>
        <div class="tt-head">
          <span class="tt-name" :class="tip.kindCls">{{ tip.title }}</span>
          <span v-if="tip.cost" class="tt-cost" :class="tip.costCls">{{ tip.cost }}</span>
          <span v-if="tip.target" class="tt-target">{{ t('ppz.atlas.tt_target') }}</span>
        </div>
        <div v-for="(s, i) in tip.stats" :key="'s' + i" class="tt-stat">{{ s }}</div>
        <template v-if="tip.variants.length">
          <div class="faint">{{ tip.variantHead }}</div>
          <div v-for="(v, i) in tip.variants" :key="'v' + i" class="tt-var" :class="{ on: v.on }">{{ v.on ? '> ' : '' }}{{ v.text }}</div>
        </template>
        <div v-if="tip.actions.length" class="tt-sep" />
        <div v-for="(a, i) in tip.actions" :key="'a' + i" :class="a.cls">{{ a.text }}</div>
      </template>
    </div>
    <div v-if="picker" class="atlas-picker" :style="pickerStyle" data-atlas="variant-picker" @pointerdown.stop @wheel.stop>
      <div class="tt-name notable">{{ picker.name }}</div>
      <div v-for="(s, i) in picker.stats" :key="'p' + i" class="tt-stat">{{ s }}</div>
      <div class="faint">{{ t('ppz.atlas.pick_option') }}</div>
      <button v-for="(v, i) in picker.options" :key="i" class="atlas-opt" :class="{ on: i === picker.cur }" :data-variant="i" @click="pick(i)">{{ v }}</button>
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  ATLAS_KEYSTONE, ATLAS_NOTABLE, ATLAS_START, ATLAS_WORMHOLE, atlasPlanMinimal, stripStatMarkup,
  type AtlasDeco, type AtlasSpriteRef, type AtlasTree
} from '@exile-appraiser/core/atlas'
import { useAtlasStore } from './store'

// 色票同 PobTools ui_theme.h 的 tree-*(畫布永遠是深色)
const COL = {
  edgeOff: 'rgba(90,95,110,0.55)',
  edgeOn: 'rgba(116,202,244,0.94)',
  edgePath: 'rgba(102,211,143,0.86)',
  edgeLose: 'rgba(239,105,111,0.86)',
  hover: 'rgba(230,233,240,0.35)',
  targetRing: 'rgba(242,204,102,0.6)',
  want: 'rgb(102,211,143)',
  avoid: 'rgba(239,105,111,0.96)',
  mech: 'rgba(242,204,102,0.92)',
  search: 'rgba(165,180,252,0.96)',
  added: 'rgb(102,211,143)',
  removed: 'rgb(239,105,111)',
  modified: 'rgb(227,176,75)'
}
const SOLVE_DELAY = 120
const TARGET_RING_MIN_ZOOM = 0.10
const FOCUS_MIN_ZOOM = 0.16
const FOCUS_MS = 1600
const REJECT_MS = 2500
const MAX_ZOOM = 0.6

interface Preview { add: number[], drop: number[], points: number, exact: boolean, noop: boolean, empty: boolean, planned: boolean }

export default defineComponent({
  setup () {
    const { t } = useI18n()
    const store = useAtlasStore()
    const wrap = shallowRef<HTMLDivElement | null>(null)
    const cv = shallowRef<HTMLCanvasElement | null>(null)
    let ctx: CanvasRenderingContext2D | null = null
    let W = 0; let H = 0; let dpr = 1
    let zoom = 0; let minZoom = 0.01; let cx = 0; let cy = 0
    let raf = 0
    let ro: ResizeObserver | null = null
    // 互動
    const hover = shallowRef(-1)
    const hoverMastery = shallowRef(-1)
    const mouse = shallowRef({ x: 0, y: 0 })
    const preview = shallowRef<Preview | null>(null)
    let mark: Uint8Array = new Uint8Array(0)
    let dwellTimer: ReturnType<typeof setTimeout> | null = null
    let down: { x: number, y: number, btn: number, moved: boolean, id: number } | null = null
    // 定位動畫
    let focus: { x: number, y: number, z: number } | null = null
    let focusNode = -1
    let focusUntil = 0
    let lastFrame = 0

    const tree = () => store.tree.value
    const w2s = (x: number, y: number) => [W / 2 + (x - cx) * zoom, H / 2 + (y - cy) * zoom] as const
    const s2w = (x: number, y: number) => [cx + (x - W / 2) / zoom, cy + (y - H / 2) / zoom] as const

    function schedule () {
      if (!raf) raf = requestAnimationFrame(frame)
    }

    function fit (tr: AtlasTree) {
      const tw = Math.max(1, tr.maxX - tr.minX + 1600)
      const th = Math.max(1, tr.maxY - tr.minY + 1600)
      const f = Math.min(W / tw, H / th)
      minZoom = f * 0.85
      if (zoom <= 0) {
        zoom = f
        cx = (tr.minX + tr.maxX) / 2
        cy = (tr.minY + tr.maxY) / 2
      }
    }

    function resize () {
      const el = wrap.value; const c = cv.value
      if (!el || !c) return
      dpr = window.devicePixelRatio || 1
      W = el.clientWidth; H = el.clientHeight
      c.width = Math.max(1, Math.round(W * dpr))
      c.height = Math.max(1, Math.round(H * dpr))
      c.style.width = W + 'px'
      c.style.height = H + 'px'
      ctx = c.getContext('2d')
      const tr = tree()
      if (tr && W > 32 && H > 32) fit(tr)
      schedule()
    }

    // ---------------- 預覽 ----------------
    function clearPreview () {
      preview.value = null
      mark = new Uint8Array(tree()?.nodes.length ?? 0)
      if (dwellTimer) { clearTimeout(dwellTimer); dwellTimer = null }
    }

    function solvePreview () {
      const tr = tree()
      const h = hover.value
      if (!tr || h < 0 || tr.nodes[h].kind === ATLAS_START || store.mode.value === 'compare') return
      mark = new Uint8Array(tr.nodes.length)
      const used = tr.usedPoints()
      if (store.mode.value === 'alloc') {
        if (tr.nodes[h].alloc) {
          const drop = tr.findRemoveSet(h)
          for (const v of drop) mark[v] = 2
          preview.value = { add: [], drop, points: used - drop.length, exact: true, noop: false, empty: false, planned: false }
        } else {
          const add = tr.findPathTo(h)
          for (const v of add) mark[v] = 1
          preview.value = { add, drop: [], points: used + add.length, exact: true, noop: false, empty: add.length === 0, planned: false }
        }
      } else {
        // 規劃:點下去之後的目標集合(同 PobTools AtlasTargetsAfterClick)
        const n = tr.nodes[h]
        let targets = tr.targetIdx()
        if (!n.alloc) targets = [...targets, h].sort((a, b) => a - b)
        else if (n.target) targets = targets.filter(x => x !== h)
        else {
          const lost = new Set(tr.findRemoveSet(h))
          targets = targets.filter(x => !lost.has(x))
        }
        const p = atlasPlanMinimal(tr, targets, tr.blockedIdx(), tr.allocIdx())
        const next = new Uint8Array(tr.nodes.length)
        for (const v of p.nodes) next[v] = 1
        const add: number[] = []; const drop: number[] = []
        tr.nodes.forEach((nd, i) => {
          if (nd.kind === ATLAS_START) return
          if (next[i] && !nd.alloc) { add.push(i); mark[i] = 1 } else if (!next[i] && nd.alloc) { drop.push(i); mark[i] = 2 }
        })
        const cur = tr.targetIdx()
        const same = cur.length === targets.length && cur.every((v, i) => v === targets[i])
        preview.value = { add, drop, points: p.points, exact: p.exact, noop: !add.length && !drop.length && same, empty: p.nodes.length === 0, planned: true }
      }
      schedule()
    }

    function updateHover (sx: number, sy: number) {
      const tr = tree()
      if (!tr) return
      const [wx, wy] = s2w(sx, sy)
      let found = -1; let best = 0
      const pad = 14
      for (let i = 0; i < tr.nodes.length; i++) {
        const n = tr.nodes[i]
        const r = Math.max(n.on.w, n.on.h) / 2 + pad
        const dx = n.x - wx; const dy = n.y - wy
        const d = dx * dx + dy * dy
        if (d <= r * r && (found < 0 || d < best)) { found = i; best = d }
      }
      let fm = -1
      if (found < 0) {
        let bm = 0
        tr.masteries.forEach((m, i) => {
          const r = Math.max(m.spr.w, m.spr.h) / 2
          const dx = m.x - wx; const dy = m.y - wy
          const d = dx * dx + dy * dy
          if (d <= r * r && (fm < 0 || d < bm)) { fm = i; bm = d }
        })
      }
      hoverMastery.value = fm
      if (found !== hover.value) {
        hover.value = found
        clearPreview()
        if (found >= 0) {
          if (store.mode.value === 'plan') dwellTimer = setTimeout(() => { dwellTimer = null; solvePreview() }, SOLVE_DELAY)
          else solvePreview()
        }
      }
      schedule()
    }

    // ---------------- 輸入 ----------------
    function local (e: MouseEvent) {
      const r = wrap.value!.getBoundingClientRect()
      return [e.clientX - r.left, e.clientY - r.top] as const
    }

    function onWheel (e: WheelEvent) {
      if (!tree()) return
      focus = null
      const [sx, sy] = local(e)
      const [ax, ay] = s2w(sx, sy)
      const steps = -e.deltaY / 100
      zoom = Math.min(MAX_ZOOM, Math.max(minZoom, zoom * Math.pow(1.18, steps)))
      const [bx, by] = s2w(sx, sy)
      cx += ax - bx; cy += ay - by
      schedule()
    }

    function onDown (e: PointerEvent) {
      if (e.button !== 0 && e.button !== 2) return
      const [sx, sy] = local(e)
      down = { x: sx, y: sy, btn: e.button, moved: false, id: e.pointerId }
      wrap.value?.setPointerCapture(e.pointerId)
      store.variantPick.value = -1
    }

    function onMove (e: PointerEvent) {
      const [sx, sy] = local(e)
      if (down) {
        const dx = sx - down.x; const dy = sy - down.y
        if (!down.moved && dx * dx + dy * dy >= 16) down.moved = true
        if (down.moved) {
          focus = null
          cx -= e.movementX / zoom
          cy -= e.movementY / zoom
          mouse.value = { x: sx, y: sy }
          schedule()
          return
        }
      }
      mouse.value = { x: sx, y: sy }
      updateHover(sx, sy)
    }

    function onUp (e: PointerEvent) {
      const d = down
      down = null
      if (d) wrap.value?.releasePointerCapture(d.id)
      if (!d || d.moved) return
      const [sx, sy] = local(e)
      updateHover(sx, sy)
      const tr = tree()
      if (!tr) return
      const h = hover.value
      if (h < 0) {
        if (d.btn === 0 && hoverMastery.value >= 0) {
          for (const [id, list] of store.mechIdx.value.masteries) {
            if (list.includes(hoverMastery.value)) { store.mechSel.value = store.mechSel.value === id ? '' : id; break }
          }
          schedule()
        }
        return
      }
      const m = store.mode.value
      if (m === 'plan') store.clickPlan(h, d.btn === 2)
      else if (m === 'alloc') {
        const n = tr.nodes[h]
        if (d.btn === 0) store.clickAlloc(h)
        else if (n.alloc && n.variants.length) store.variantPick.value = h
      }
      clearPreview()
      solvePreview()
    }

    function onLeave () {
      if (down) return
      hover.value = -1
      hoverMastery.value = -1
      clearPreview()
      schedule()
    }

    function onKey (e: KeyboardEvent) {
      const tg = e.target as HTMLElement | null
      if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable)) return
      if (!wrap.value || wrap.value.offsetParent == null) return
      if (e.key === 'Escape' && (store.mechSel.value || store.variantPick.value >= 0)) {
        store.mechSel.value = ''
        store.variantPick.value = -1
        e.stopPropagation()
        schedule()
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && store.undoValid.value) {
        e.preventDefault()
        store.undoLast()
      }
    }

    // ---------------- 繪圖 ----------------
    function blit (spr: AtlasSpriteRef, x0: number, y0: number, x1: number, y1: number, flipV = false) {
      const img = store.sprites.value[spr.sheet]
      if (!img || !ctx) return
      const iw = img.naturalWidth; const ih = img.naturalHeight
      const sx = spr.uv[0] * iw; const sy = spr.uv[1] * ih
      const sw = (spr.uv[2] - spr.uv[0]) * iw; const sh = (spr.uv[3] - spr.uv[1]) * ih
      const [a0, b0] = w2s(x0, y0); const [a1, b1] = w2s(x1, y1)
      if (sw <= 0 || sh <= 0) return
      if (!flipV) ctx.drawImage(img, sx, sy, sw, sh, a0, b0, a1 - a0, b1 - b0)
      else {
        ctx.save()
        ctx.translate(a0, b1)
        ctx.scale(1, -1)
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, a1 - a0, b1 - b0)
        ctx.restore()
      }
    }

    function inView (x: number, y: number, m: number, wmin: readonly number[], wmax: readonly number[]) {
      return x >= wmin[0] - m && x <= wmax[0] + m && y >= wmin[1] - m && y <= wmax[1] + m
    }

    function drawDecos (decos: AtlasDeco[], wmin: readonly number[], wmax: readonly number[]) {
      for (const d of decos) {
        const hw = d.spr.w / 2
        if (!inView(d.x, d.y, Math.max(hw, d.spr.h), wmin, wmax)) continue
        if (d.half) {
          blit(d.spr, d.x - hw, d.y - d.spr.h, d.x + hw, d.y)
          blit(d.spr, d.x - hw, d.y, d.x + hw, d.y + d.spr.h, true)
        } else blit(d.spr, d.x - hw, d.y - d.spr.h / 2, d.x + hw, d.y + d.spr.h / 2)
      }
    }

    function ring (x: number, y: number, r: number, col: string, width: number) {
      if (!ctx) return
      const [sx, sy] = w2s(x, y)
      ctx.beginPath()
      ctx.arc(sx, sy, r, 0, Math.PI * 2)
      ctx.strokeStyle = col
      ctx.lineWidth = width
      ctx.stroke()
    }

    const diffRings = computed(() => {
      const m = new Map<number, string>()
      const tr = store.tree.value; const d = store.diff.value
      if (!tr || !d || store.mode.value !== 'compare') return m
      // 畫布永遠是本季的樹:對調時「新增」的是舊季才有的節點
      for (const [list, col] of [[d.added, COL.added], [d.removed, COL.removed], [d.modified, COL.modified]] as const) {
        for (const nd of list) { const i = tr.indexOfId(nd.id); if (i >= 0) m.set(i, col) }
      }
      return m
    })
    const mechNodes = computed(() => new Set(store.mechSel.value ? store.mechIdx.value.nodes.find(e => e.id === store.mechSel.value)?.idx ?? [] : []))
    const mechMasteries = computed(() => new Set(store.mechSel.value ? store.mechIdx.value.masteries.get(store.mechSel.value) ?? [] : []))
    const searchSet = computed(() => new Set(store.mode.value === 'compare' ? [] : store.searchHits.value))

    function frame (now: number) {
      raf = 0
      const tr = tree()
      if (!ctx || !tr || W < 32 || H < 32) return
      const dt = lastFrame ? Math.min(100, now - lastFrame) : 16
      lastFrame = now
      let again = false
      if (focus) {
        const k = 1 - Math.exp(-8 * dt / 1000)
        cx += (focus.x - cx) * k; cy += (focus.y - cy) * k; zoom += (focus.z - zoom) * k
        if ((focus.x - cx) ** 2 + (focus.y - cy) ** 2 < 1 && Math.abs(focus.z - zoom) < 0.001) {
          cx = focus.x; cy = focus.y; zoom = focus.z; focus = null
        } else again = true
      }
      const nowMs = Date.now()
      if (focusUntil > nowMs) again = true
      const rejectLeft = REJECT_MS - (nowMs - store.rejectAt.value)
      if (rejectLeft > 0) again = true

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.fillStyle = getComputedStyle(wrap.value!).getPropertyValue('--tree-bg') || '#0b0e13'
      ctx.fillRect(0, 0, W, H)
      const wmin = s2w(0, 0); const wmax = s2w(W, H)
      if (tr.bg) {
        ctx.globalAlpha = 0.65
        blit(tr.bg, tr.minX, tr.minY, tr.maxX, tr.maxY)
        ctx.globalAlpha = 1
      }
      drawDecos(tr.groupBg, wmin, wmax)

      // 連線
      const thick = Math.min(6, Math.max(1, zoom * 14))
      ctx.lineCap = 'round'
      for (const e of tr.edges) {
        if (e.wormhole) continue
        const na = tr.nodes[e.a]; const nb = tr.nodes[e.b]
        const m = 900
        if ((na.x < wmin[0] - m && nb.x < wmin[0] - m) || (na.x > wmax[0] + m && nb.x > wmax[0] + m) ||
            (na.y < wmin[1] - m && nb.y < wmin[1] - m) || (na.y > wmax[1] + m && nb.y > wmax[1] + m)) continue
        let col = COL.edgeOff; let w = thick
        const aIn = na.alloc || mark[e.a] === 1; const bIn = nb.alloc || mark[e.b] === 1
        if (mark[e.a] === 2 || mark[e.b] === 2) col = COL.edgeLose
        else if (na.alloc && nb.alloc) { col = COL.edgeOn; w = thick * 1.35 } else if (aIn && bIn) { col = COL.edgePath; w = thick * 1.2 }
        ctx.beginPath()
        if (e.arc) {
          const [ax, ay] = w2s(e.arc[0], e.arc[1])
          ctx.arc(ax, ay, e.arc[2] * zoom, e.arc[3], e.arc[3] + e.arc[4])
        } else {
          const [x0, y0] = w2s(na.x, na.y); const [x1, y1] = w2s(nb.x, nb.y)
          ctx.moveTo(x0, y0); ctx.lineTo(x1, y1)
        }
        ctx.strokeStyle = col
        ctx.lineWidth = w
        ctx.stroke()
      }

      drawDecos(tr.masteries, wmin, wmax)
      tr.masteries.forEach((m, i) => {
        const lit = mechMasteries.value.has(i)
        if (i !== hoverMastery.value && !lit) return
        const r = Math.max(Math.max(m.spr.w, m.spr.h) / 2 * zoom, 10)
        if (lit) ring(m.x, m.y, r, COL.mech, 4)
        if (i === hoverMastery.value) ring(m.x, m.y, r + 5, COL.hover, 2.5)
      })

      // 節點
      const planning = store.mode.value === 'plan'
      for (let i = 0; i < tr.nodes.length; i++) {
        const n = tr.nodes[i]
        if (!inView(n.x, n.y, 200, wmin, wmax)) continue
        const state = n.alloc ? 2 : mark[i] === 1 ? 1 : 0
        const icon = state === 2 ? n.on : n.off
        blit(icon, n.x - icon.w / 2, n.y - icon.h / 2, n.x + icon.w / 2, n.y + icon.h / 2)
        const fr = tr.frames[n.kind]
        if (fr) {
          const f = state === 2 ? fr.on : state === 1 ? fr.path : fr.off
          if (f && f.w > 0) blit(f, n.x - f.w / 2, n.y - f.h / 2, n.x + f.w / 2, n.y + f.h / 2)
        }
        const base = Math.max(n.on.w, n.on.h) / 2
        const dcol = diffRings.value.get(i)
        if (dcol) ring(n.x, n.y, (base + 16) * zoom, dcol, 3.5)
        if (mechNodes.value.has(i)) ring(n.x, n.y, Math.max((base + 14) * zoom, 7), COL.mech, 3)
        if (searchSet.value.has(i)) ring(n.x, n.y, Math.max((base + 20) * zoom, 9), COL.search, 3)
        if (n.target) {
          if (planning) ring(n.x, n.y, Math.max((base + 9) * zoom, 5), COL.want, 3.5)
          else if (zoom >= TARGET_RING_MIN_ZOOM) ring(n.x, n.y, (base + 8) * zoom, COL.targetRing, 2)
        }
        if (n.blocked) {
          const [sx, sy] = w2s(n.x, n.y)
          const r = (base + 10) * zoom
          ring(n.x, n.y, r, COL.avoid, 2.5)
          const k = r * 0.62
          ctx.beginPath()
          ctx.moveTo(sx - k, sy - k); ctx.lineTo(sx + k, sy + k)
          ctx.moveTo(sx - k, sy + k); ctx.lineTo(sx + k, sy - k)
          ctx.strokeStyle = COL.avoid
          ctx.lineWidth = 2.5
          ctx.stroke()
        }
        if (mark[i] === 2) ring(n.x, n.y, (base + 12) * zoom, COL.edgeLose, 2.5)
        if (i === hover.value) ring(n.x, n.y, (base + 18) * zoom, COL.hover, 2)
        if (i === focusNode && focusUntil > nowMs) {
          const a = (focusUntil - nowMs) / FOCUS_MS
          ring(n.x, n.y, (base + 24) * zoom, `rgba(242,204,102,${a.toFixed(3)})`, 3)
        }
      }

      // 左上角點數
      const p = store.points.value
      const label = `${p.used} / ${p.total}`
      ctx.font = '600 13px system-ui, sans-serif'
      const tw = ctx.measureText(label).width
      ctx.fillStyle = 'rgba(30,35,45,0.85)'
      roundRect(12, 12, tw + 20, 26, 6)
      ctx.fill()
      ctx.fillStyle = p.used > p.total ? '#e3b04b' : '#e6e9f0'
      ctx.textBaseline = 'middle'
      ctx.fillText(label, 22, 25)

      // 被拒的點擊:畫在畫布中央上方
      if (rejectLeft > 0 && store.status.value) {
        const fade = Math.min(1, rejectLeft / 600)
        ctx.font = '13px system-ui, sans-serif'
        const w = ctx.measureText(store.status.value).width + 28
        const x0 = (W - w) / 2
        ctx.globalAlpha = fade
        ctx.fillStyle = 'rgba(90,30,34,0.92)'
        roundRect(x0, 26, w, 32, 6)
        ctx.fill()
        ctx.strokeStyle = 'rgba(239,105,111,0.9)'
        ctx.lineWidth = 2
        ctx.stroke()
        ctx.fillStyle = '#fff'
        ctx.fillText(store.status.value, x0 + 14, 42)
        ctx.globalAlpha = 1
      }
      if (again) schedule()
    }

    function roundRect (x: number, y: number, w: number, h: number, r: number) {
      if (!ctx) return
      ctx.beginPath()
      ctx.moveTo(x + r, y)
      ctx.arcTo(x + w, y, x + w, y + h, r)
      ctx.arcTo(x + w, y + h, x, y + h, r)
      ctx.arcTo(x, y + h, x, y, r)
      ctx.arcTo(x, y, x + w, y, r)
      ctx.closePath()
    }

    // ---------------- 提示框 ----------------
    const kindCls = (k: number) => k === ATLAS_KEYSTONE ? 'keystone' : k === ATLAS_NOTABLE ? 'notable' : k === ATLAS_WORMHOLE ? 'wormhole' : 'small'
    const tip = computed(() => {
      void store.rev.value
      const tr = store.tree.value
      if (!tr || down?.moved || store.variantPick.value >= 0) return null
      if (hover.value < 0 && hoverMastery.value >= 0) {
        const m = tr.masteries[hoverMastery.value]
        let title = m.name
        for (const [id, list] of store.mechIdx.value.masteries) {
          if (!list.includes(hoverMastery.value)) continue
          const def = store.mechMap.value?.entries.find(e => e.def.id === id)?.def
          if (def && store.zhOn.value) title = m.name === def.en ? def.zh : title
        }
        return { mastery: true, title: title || '?', sub: t(mechMasteries.value.has(hoverMastery.value) ? 'ppz.atlas.mech_click_off' : 'ppz.atlas.mech_click_on') } as any
      }
      const h = hover.value
      if (h < 0) return null
      const n = tr.nodes[h]
      const pv = preview.value
      const compare = store.mode.value === 'compare'
      let cost = ''; let costCls = ''
      if (n.kind !== ATLAS_START && pv && !compare) {
        const net = pv.points - tr.usedPoints()
        cost = net > 0 ? `+${net} ${t('ppz.atlas.pt')}` : net < 0 ? `-${-net} ${t('ppz.atlas.pt')}` : `±0 ${t('ppz.atlas.pt')}`
        costCls = net > 0 ? 'good' : net < 0 ? 'bad' : 'faint'
      }
      const actions: Array<{ text: string, cls: string }> = []
      const total = tr.totalPoints
      if (compare) {
        // 唯讀
      } else if (n.kind === ATLAS_START) actions.push({ text: t('ppz.atlas.tt_start'), cls: 'faint' })
      else if (store.mode.value === 'alloc') {
        if (!pv) actions.push({ text: t('ppz.atlas.tt_calc'), cls: 'faint' })
        else if (n.alloc) actions.push({ text: t(pv.drop.length > 1 ? 'ppz.atlas.tt_remove_n' : 'ppz.atlas.tt_remove_1', { n: pv.drop.length }), cls: 'bad' })
        else if (pv.empty) actions.push({ text: t('ppz.atlas.tt_unreachable'), cls: 'faint' })
        else if (pv.points > total) actions.push({ text: t('ppz.atlas.tt_over', { n: pv.points, max: total }), cls: 'bad' })
        else actions.push({ text: t('ppz.atlas.tt_alloc', { n: pv.add.length, total: pv.points }), cls: 'good' })
        if (n.alloc && n.variants.length) actions.push({ text: t('ppz.atlas.tt_right_variant'), cls: 'faint' })
      } else if (!pv) actions.push({ text: t('ppz.atlas.tt_calc_min'), cls: 'faint' })
      else if (pv.empty) actions.push({ text: t('ppz.atlas.tt_no_root'), cls: 'faint' })
      else if (pv.noop) actions.push({ text: t('ppz.atlas.tt_noop'), cls: 'faint' })
      else if (pv.points > total) actions.push({ text: t('ppz.atlas.tt_over', { n: pv.points, max: total }), cls: 'bad' })
      else if (n.alloc && n.target) actions.push({ text: t('ppz.atlas.tt_untarget', { n: pv.points }), cls: 'bad' })
      else if (n.alloc) actions.push({ text: t('ppz.atlas.tt_drop_wiring', { n: pv.points }), cls: 'bad' })
      else {
        actions.push({ text: t('ppz.atlas.tt_want', { n: pv.points }), cls: 'good' })
        if (pv.drop.length) actions.push({ text: t('ppz.atlas.tt_reroute', { n: pv.drop.length }), cls: 'warn' })
        if (!pv.exact) actions.push({ text: t('ppz.atlas.tt_approx', { n: store.exactCap }), cls: 'faint' })
      }
      const name = store.nodeName(h)
      return {
        mastery: false,
        title: name || (n.kind === ATLAS_START ? t('ppz.atlas.start_node') : '?'),
        kindCls: kindCls(n.kind),
        cost,
        costCls,
        target: n.target,
        stats: n.stats.map(s => stripStatMarkup(store.statText(s))),
        variantHead: t(n.variant < 0 ? 'ppz.atlas.options_unpicked' : 'ppz.atlas.options'),
        variants: n.variants.map((v, i) => ({ on: i === n.variant, text: v.stats.map(s => stripStatMarkup(store.statText(s))).join('\n') })),
        actions
      }
    })
    const tipStyle = computed(() => {
      const m = mouse.value
      const left = m.x + 18 + 380 > W ? Math.max(4, m.x - 18 - 380) : m.x + 18
      return { left: left + 'px', top: Math.max(4, Math.min(m.y + 18, H - 80)) + 'px' }
    })

    // ---------------- 選項框 ----------------
    const picker = computed(() => {
      void store.rev.value
      const i = store.variantPick.value
      const tr = store.tree.value
      if (!tr || i < 0) return null
      const n = tr.nodes[i]
      if (!n || !n.alloc || !n.variants.length) return null
      return {
        name: store.nodeName(i),
        stats: n.stats.map(s => stripStatMarkup(store.statText(s))),
        options: n.variants.map(v => v.stats.map(s => stripStatMarkup(store.statText(s))).join('\n')),
        cur: n.variant,
        idx: i
      }
    })
    const pickerStyle = computed(() => {
      const tr = store.tree.value; const i = store.variantPick.value
      if (!tr || i < 0) return {}
      void store.rev.value
      const [sx, sy] = w2s(tr.nodes[i].x, tr.nodes[i].y)
      return { left: Math.max(4, Math.min(sx + 16, W - 340)) + 'px', top: Math.max(4, Math.min(sy + 16, H - 200)) + 'px' }
    })
    function pick (v: number) {
      const p = picker.value
      if (!p) return
      store.setVariant(p.idx, v)
      store.variantPick.value = -1
    }

    // ---------------- 生命週期 ----------------
    watch([store.rev, store.mechSel, store.search, store.mode, store.diff], () => { schedule() })
    watch(store.rev, () => { if (hover.value >= 0 && !dwellTimer) solvePreview() })
    watch(store.mode, () => { clearPreview(); hover.value = -1 })
    watch(store.tree, tr => { if (tr) { zoom = 0; resize() } })
    watch(store.focusReq, r => {
      const tr = tree()
      if (!r || !tr || zoom <= 0) return
      const n = tr.nodes[r.idx]
      if (!n) return
      focus = { x: n.x, y: n.y, z: Math.min(MAX_ZOOM, Math.max(minZoom, Math.max(zoom, FOCUS_MIN_ZOOM))) }
      focusNode = r.idx
      focusUntil = Date.now() + FOCUS_MS
      schedule()
    })

    onMounted(() => {
      ro = new ResizeObserver(() => resize())
      if (wrap.value) ro.observe(wrap.value)
      window.addEventListener('keydown', onKey, true)
      resize()
    })
    onBeforeUnmount(() => {
      ro?.disconnect()
      window.removeEventListener('keydown', onKey, true)
      if (raf) cancelAnimationFrame(raf)
      if (dwellTimer) clearTimeout(dwellTimer)
    })

    return { t, wrap, cv, onWheel, onDown, onMove, onUp, onLeave, tip, tipStyle, picker, pickerStyle, pick }
  }
})
</script>

<style>
.atlas-canvas {
  position: relative;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--tree-bg, #0b0e13);
  cursor: grab;
  touch-action: none;
  user-select: none;
}
.atlas-canvas canvas { display: block; }
.atlas-tip, .atlas-picker {
  position: absolute;
  z-index: 5;
  max-width: 24em;
  padding: 0.6em 0.9em;
  border-radius: var(--radius-m, 6px);
  background: rgba(18, 22, 30, 0.96);
  border: 1px solid rgba(255, 255, 255, 0.12);
  color: #e6e9f0;
  font-size: var(--fs-sm);
  line-height: 1.45;
  white-space: pre-line;
  pointer-events: none;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
}
.atlas-picker { pointer-events: auto; cursor: default; display: flex; flex-direction: column; gap: 0.25em; max-width: 21em; }
.atlas-tip .faint, .atlas-picker .faint { color: #8a92a3; }
.atlas-tip .good { color: #6fcf97; }
.atlas-tip .bad { color: #ef6b6b; }
.atlas-tip .warn { color: #e3b04b; }
.atlas-tip .tt-head { display: flex; gap: 0.8em; align-items: baseline; flex-wrap: wrap; }
.atlas-canvas .tt-name { font-weight: 600; }
.atlas-canvas .tt-name.keystone { color: #d973d9; }
.atlas-canvas .tt-name.notable, .atlas-canvas .tt-name.mech, .atlas-tip .tt-target { color: #f2cc66; }
.atlas-canvas .tt-name.wormhole { color: #8cccf2; }
.atlas-canvas .tt-stat { color: #a5b4fc; }
.atlas-tip .tt-var { color: #8a92a3; padding-left: 1em; }
.atlas-tip .tt-var.on { color: #a5b4fc; padding-left: 0; }
.atlas-tip .tt-sep { border-top: 1px solid rgba(255, 255, 255, 0.12); margin: 0.35em 0; }
.atlas-picker .atlas-opt {
  text-align: left;
  padding: 0.35em 0.6em;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.04);
  color: #c9cfdb;
  white-space: pre-line;
}
.atlas-picker .atlas-opt:hover { background: rgba(255, 255, 255, 0.1); }
.atlas-picker .atlas-opt.on { color: #a5b4fc; outline: 1px solid rgba(165, 180, 252, 0.5); }
</style>
