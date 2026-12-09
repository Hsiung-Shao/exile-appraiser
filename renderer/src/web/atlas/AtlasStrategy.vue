<!--
  輿圖策略側邊欄的專案設定區(2026-12-09,移植 PobTools `renderMapPanel / renderAstrolabePanel / renderThreadPanel / renderNotesPanel`):
  主力地圖、星盤(每個半區一片)、綢帶(地圖裝置 3 格 + 浸血碑器)、備註。PobTools 有物品圖示,這裡只顯示文字。
  規則在 `@exile-appraiser/core/atlas` catalogs.ts;不合規則的存檔只提示並給「依規則修正」,不自動改。
-->
<template>
  <div class="atlas-strategy">
    <!-- 主力地圖 -->
    <details class="atlas-sec" open data-atlas-sec="map">
      <summary><span class="h">{{ t('ppz.atlas.map_title') }}</span><span class="note">{{ mapNote }}</span></summary>
      <p v-if="!mapDb" class="dim">{{ t('ppz.atlas.catalog_missing', { error: catalogError }) }}</p>
      <template v-else>
        <div v-if="curMap" class="atlas-map-cur" data-atlas="map-current">
          <div><span class="tier">{{ tierLabel(plannedTier) }}</span> <span class="accent">{{ mapName(curMap) }}</span></div>
          <div class="dim small">{{ mapSub(curMap) }}</div>
        </div>
        <div class="atlas-row">
          <span class="dim">{{ t('ppz.atlas.map_tier') }}</span>
          <select class="select sm" :value="plannedTier" :disabled="locked" data-atlas="map-tier" @change="setTier(+($event.target as HTMLSelectElement).value)">
            <option v-for="tv in tierOptions" :key="tv" :value="tv">{{ tierLabel(tv) }}</option>
          </select>
          <span class="dim">{{ t('ppz.atlas.map_map') }}</span>
          <button class="btn sm grow atlas-pick-btn" :disabled="locked" data-atlas="map-open" @click="mapOpen = !mapOpen">{{ curMap ? mapName(curMap) : t('ppz.atlas.map_choose') }} ▾</button>
          <button v-if="curMap" class="btn ghost sm" :disabled="locked" data-action="atlas-map-clear" @click="setMap('')">{{ t('ppz.atlas.clear') }}</button>
        </div>
        <div v-if="mapOpen" class="atlas-pop" data-atlas="map-list">
          <input v-model="mapQuery" class="input sm" type="search" :placeholder="t('ppz.atlas.map_search')">
          <div class="dim small">{{ t('ppz.atlas.n_maps', { n: mapHits.length }) }}</div>
          <div class="atlas-list">
            <button v-for="d in mapHits" :key="d.id" class="atlas-li" :class="{ on: d.id === active.mapId }" :title="mapTip(d)" @click="setMap(d.id)">{{ mapName(d) }}</button>
          </div>
        </div>
      </template>
    </details>

    <!-- 星盤 -->
    <details class="atlas-sec" open data-atlas-sec="astrolabes">
      <summary>
        <span class="h">{{ t('ppz.atlas.astro_title', { n: active.astrolabes.length, max: astroDb ? astroDb.regions.length : 4 }) }}</span>
        <span class="note">{{ t('ppz.atlas.astro_note') }}</span>
      </summary>
      <p v-if="!astroDb" class="dim">{{ t('ppz.atlas.catalog_missing', { error: catalogError }) }}</p>
      <template v-else>
        <div class="atlas-slots">
          <button v-for="q in astroDb.regions" :key="q.id" class="atlas-slot" :class="{ filled: placedIn(q.id) }" :disabled="locked"
            :title="slotTip(q.id)" :data-astro-slot="q.id" @click="clickSlot(q.id)">
            <span class="dim small">{{ compass(q.id) }}</span>
            <span class="slot-name">{{ placedIn(q.id) ? astroName(placedIn(q.id)!) : '＋' }}</span>
          </button>
        </div>
        <div v-if="slotMenu" class="atlas-pop row" data-atlas="astro-menu">
          <button class="btn sm" @click="openPicker(slotMenu)">{{ t('ppz.atlas.replace') }}</button>
          <button class="btn ghost sm" @click="removeAstro(slotMenu)">{{ t('ppz.atlas.remove') }}</button>
          <button class="btn ghost sm" @click="slotMenu = ''">✕</button>
        </div>
        <div v-if="pickerFor" class="atlas-pop" data-atlas="astro-picker">
          <div class="atlas-row"><b>{{ quadrantLabel(pickerFor) }}</b><span class="grow" /><button class="btn ghost sm" @click="pickerFor = ''">✕</button></div>
          <input v-model="astroQuery" class="input sm" type="search" :placeholder="t('ppz.atlas.astro_search')">
          <div class="atlas-list">
            <button v-for="d in astroHits" :key="d.id" class="atlas-li" :title="astroTip(d)" @click="placeAstro(d.id)">
              {{ astroName(d) }}<span v-if="!d.enabled" class="warn small"> {{ t('ppz.atlas.not_enabled_short') }}</span>
            </button>
          </div>
        </div>
        <div v-for="p in placedList" :key="p.region" class="atlas-astro" :data-astro-placed="p.region">
          <div><span class="dim">{{ quadrantLabel(p.region) }}</span> <span class="accent">{{ p.def ? astroName(p.def) : t('ppz.atlas.astro_unknown') }}</span></div>
          <template v-if="p.def">
            <div v-for="(l, i) in astroLines(p.def)" :key="i" class="stat small">{{ l }}</div>
            <div v-if="!p.def.enabled" class="warn small">{{ t('ppz.atlas.not_enabled') }}</div>
          </template>
        </div>
        <p v-if="placedList.length" class="dim small">{{ t('ppz.atlas.astro_hint') }}</p>
      </template>
    </details>

    <!-- 綢帶 -->
    <details class="atlas-sec" open data-atlas-sec="threads">
      <summary>
        <span class="h">{{ t('ppz.atlas.thread_title', { n: active.threads.length, max: THREAD_MAX_SLOTS }) }}</span>
        <span class="note">{{ rules.singleTypeKeystone ? t('ppz.atlas.thread_note_ks', { n: maxCount }) : t('ppz.atlas.thread_note', { n: maxCount }) }}</span>
      </summary>
      <p v-if="!threadDb" class="dim">{{ t('ppz.atlas.catalog_missing', { error: catalogError }) }}</p>
      <template v-else>
        <p v-if="locked" class="dim small">{{ t('ppz.atlas.thread_locked') }}</p>
        <template v-if="!locked && threadFix.note">
          <p class="warn small">{{ t('ppz.atlas.rule_mismatch') }}{{ threadFix.note }}</p>
          <button class="btn sm" data-action="atlas-thread-fix" @click="applyThreadFix">{{ t('ppz.atlas.rule_fix') }}</button>
        </template>
        <div v-for="(s, i) in active.threads" :key="i" class="atlas-row" :data-thread-row="s.id">
          <select class="select sm grow" :value="s.id" :disabled="locked" @change="setThreadType(i, ($event.target as HTMLSelectElement).value)">
            <option :value="s.id">{{ threadLabel(s.id) }}</option>
            <option v-for="d in pickableExcept(i)" :key="d.id" :value="d.id">{{ threadName(d) }}</option>
          </select>
          <input class="input sm num atlas-n" type="number" min="1" :max="maxCount" :value="s.count" :disabled="locked"
            :title="t('ppz.atlas.thread_count_tip', { n: maxCount })" @change="setThreadCount(i, ($event.target as HTMLInputElement).value)">
          <button class="btn ghost sm" :disabled="locked" :title="t('ppz.atlas.thread_remove')" @click="removeThread(i)">✕</button>
        </div>
        <select v-if="addable.length" class="select sm atlas-add" :disabled="locked" value="" data-atlas="thread-add" @change="addThread(($event.target as HTMLSelectElement))">
          <option value="" disabled>{{ t('ppz.atlas.thread_add') }}</option>
          <option v-for="d in addable" :key="d.id" :value="d.id">{{ threadName(d) }}</option>
        </select>
        <p v-else-if="rules.singleTypeKeystone && active.threads.length" class="dim small">{{ t('ppz.atlas.thread_ks_only') }}</p>
        <div v-if="vesselSlots > 0" class="atlas-row">
          <span>{{ t('ppz.atlas.vessel') }}</span>
          <input class="input sm num atlas-n" type="number" min="0" :max="vesselSlots" :value="vessels" :disabled="locked" @change="setVessels(($event.target as HTMLInputElement).value)">
          <span class="dim" :title="t('ppz.atlas.vessel_tip', { a: RITUAL_VESSEL_THRESHOLDS[0], b: RITUAL_VESSEL_THRESHOLDS[1], c: RITUAL_VESSEL_THRESHOLDS[2] })">{{ t('ppz.atlas.vessel_slots', { n: vesselSlots }) }}</span>
        </div>
      </template>
    </details>

    <!-- 備註 -->
    <details class="atlas-sec" data-atlas-sec="notes">
      <summary><span class="h">{{ t('ppz.atlas.notes') }}</span></summary>
      <textarea class="input atlas-notes" :value="active.notes" :disabled="locked" data-atlas="notes" @change="setNotes(($event.target as HTMLTextAreaElement).value)" />
    </details>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  MAP_TIER_UNIQUE, RITUAL_VESSEL_THRESHOLDS, THREAD_MAX_SLOTS, stripStatMarkup, threadClampCount, threadMaxCount,
  type AstrolabeDef, type AtlasMapDef, type ThreadDef
} from '@exile-appraiser/core/atlas'
import { useAtlasStore } from './store'

const COMPASS: Record<string, string> = { NorthWest: 'nw', NorthEast: 'ne', SouthEast: 'se', SouthWest: 'sw' }

export default defineComponent({
  setup () {
    const { t } = useI18n()
    const store = useAtlasStore()
    const active = store.active
    const zh = computed(() => store.ui.showZh)
    const locked = computed(() => store.mode.value !== 'alloc')

    // ---------- 地圖 ----------
    const mapDb = store.mapDb
    const mapOpen = shallowRef(false)
    const mapQuery = shallowRef('')
    const curMap = computed(() => active.value.mapId ? mapDb.value?.byId(active.value.mapId) ?? null : null)
    const plannedTier = computed(() => active.value.mapTier > 0 ? active.value.mapTier : (mapDb.value?.tiers.at(-1) ?? 0))
    const tierOptions = computed(() => [...(mapDb.value?.tiers ?? []), MAP_TIER_UNIQUE])
    const tierLabel = (v: number) => v === 0 ? t('ppz.atlas.tier_unset') : v === MAP_TIER_UNIQUE ? t('ppz.atlas.tier_unique') : `T${v}`
    const mapName = (d: AtlasMapDef) => zh.value ? d.zhArea : d.enArea
    const mapItem = (d: AtlasMapDef) => zh.value ? d.zhItem : d.enItem
    const regionLabel = (r: string) => r ? quadrantLabel(r) : t('ppz.atlas.region_pending')
    const mapSub = (d: AtlasMapDef) => [mapItem(d) !== mapName(d) ? mapItem(d) : '', regionLabel(d.region)].filter(Boolean).join(' · ')
    const ownTier = (d: AtlasMapDef) => d.kind === 'unique' ? t('ppz.atlas.tier_unique_short') : d.tier > 0 ? `T${d.tier}` : '-'
    const mapTip = (d: AtlasMapDef) => [mapItem(d) !== mapName(d) ? mapItem(d) : '', regionLabel(d.region), t('ppz.atlas.own_tier', { tier: ownTier(d) })].filter(Boolean).join(' · ')
    const mapNote = computed(() => curMap.value ? `${tierLabel(plannedTier.value)} · ${mapName(curMap.value)}` : t('ppz.atlas.not_chosen'))
    const mapHits = computed(() => {
      const db = mapDb.value
      if (!db) return []
      const q = mapQuery.value
      const hits = db.all.map(d => ({ d, s: db.matchScore(d, q) })).filter(h => h.s > 0)
      if (!q.trim()) {
        hits.sort((a, b) => a.d.region !== b.d.region ? (a.d.region < b.d.region ? -1 : 1) : a.d.tier !== b.d.tier ? a.d.tier - b.d.tier : a.d.enArea < b.d.enArea ? -1 : a.d.enArea > b.d.enArea ? 1 : 0)
      } else hits.sort((a, b) => a.s !== b.s ? b.s - a.s : a.d.enArea.length - b.d.enArea.length)
      return hits.map(h => h.d)
    })
    function setTier (v: number) { active.value.mapTier = v; store.buildEdited() }
    function setMap (id: string) { active.value.mapId = id; mapOpen.value = false; mapQuery.value = ''; store.buildEdited() }

    // ---------- 星盤 ----------
    const astroDb = store.astroDb
    const slotMenu = shallowRef('')
    const pickerFor = shallowRef('')
    const astroQuery = shallowRef('')
    const compass = (id: string) => COMPASS[id] ? t(`ppz.atlas.q_${COMPASS[id]}`) : id
    function quadrantLabel (id: string) {
      const q = astroDb.value?.regionById(id)
      const vault = q ? (zh.value ? q.vaultZh : q.vaultEn) : ''
      return vault ? `${compass(id)}${t('ppz.atlas.paren', { s: vault })}` : compass(id)
    }
    const astroName = (d: AstrolabeDef) => zh.value && d.zh ? d.zh : d.en
    const astroLines = (d: AstrolabeDef) => (zh.value ? d.descZh : d.descEn).map(stripStatMarkup)
    const astroTip = (d: AstrolabeDef) => [...astroLines(d), d.enabled ? '' : t('ppz.atlas.not_enabled_trade')].filter(Boolean).join('\n')
    const placedIn = (region: string) => {
      const p = active.value.astrolabes.find(a => a.region === region)
      return p ? astroDb.value?.byId(p.id) ?? null : null
    }
    const placedList = computed(() => {
      void store.rev.value
      const db = astroDb.value
      if (!db) return []
      return db.regions.flatMap(q => {
        const p = active.value.astrolabes.find(a => a.region === q.id)
        return p ? [{ region: q.id, def: db.byId(p.id) ?? null }] : []
      })
    })
    function slotTip (region: string) {
      const has = active.value.astrolabes.some(a => a.region === region)
      const d = placedIn(region)
      return quadrantLabel(region) + '\n' + (d ? astroName(d) + '\n' + t('ppz.atlas.slot_tip_filled') : has ? t('ppz.atlas.astro_unknown') + '\n' + t('ppz.atlas.slot_tip_filled') : t('ppz.atlas.slot_tip_empty'))
    }
    function clickSlot (region: string) {
      pickerFor.value = ''
      if (active.value.astrolabes.some(a => a.region === region)) slotMenu.value = slotMenu.value === region ? '' : region
      else openPicker(region)
    }
    function openPicker (region: string) {
      slotMenu.value = ''
      pickerFor.value = region
      astroQuery.value = ''
    }
    const astroHits = computed(() => {
      const db = astroDb.value
      if (!db) return []
      const q = astroQuery.value
      return db.all.map(d => ({ d, s: db.matchScore(d, q) })).filter(h => h.s > 0).sort((a, b) => b.s - a.s).map(h => h.d)
    })
    function placeAstro (id: string) {
      const db = astroDb.value
      const region = pickerFor.value
      if (!db || !region) return
      const others = active.value.astrolabes.filter(a => a.region !== region)
      if (db.canPlace(others, region, id).code !== 'ok') { store.notice.value = t('ppz.atlas.astro_refused'); return }
      active.value.astrolabes = [...others, { region, id }]
      pickerFor.value = ''
      store.buildEdited()
    }
    function removeAstro (region: string) {
      active.value.astrolabes = active.value.astrolabes.filter(a => a.region !== region)
      slotMenu.value = ''
      store.buildEdited()
    }

    // ---------- 綢帶 ----------
    const threadDb = store.threadDb
    const rules = store.threadRules
    const maxCount = computed(() => threadMaxCount(rules.value))
    const threadName = (d: ThreadDef) => zh.value && d.zh ? d.zh : d.en
    const threadLabel = (id: string) => { const d = threadDb.value?.byId(id); return d ? threadName(d) : id }
    const threadFix = computed(() => {
      void store.rev.value
      return threadDb.value ? threadDb.value.sanitize(active.value.threads, rules.value) : { out: [], note: '' }
    })
    const addable = computed(() => { void store.rev.value; return threadDb.value?.pickable(active.value.threads, rules.value) ?? [] })
    const pickableExcept = (i: number) => threadDb.value?.pickable(active.value.threads.filter((_, k) => k !== i), rules.value) ?? []
    const vesselSlots = computed(() => { void store.rev.value; return threadDb.value?.ritualVesselSlots(active.value.threads) ?? 0 })
    const vessels = computed(() => { void store.rev.value; return threadDb.value?.clampRitualVessels(active.value.ritualVessels, active.value.threads) ?? 0 })
    function threadsChanged () {
      const db = threadDb.value
      if (db) active.value.ritualVessels = db.clampRitualVessels(active.value.ritualVessels, active.value.threads)
      store.buildEdited()
    }
    function applyThreadFix () { active.value.threads = threadFix.value.out; threadsChanged() }
    function setThreadType (i: number, id: string) { active.value.threads[i] = { ...active.value.threads[i], id }; threadsChanged() }
    function setThreadCount (i: number, v: string) { active.value.threads[i] = { ...active.value.threads[i], count: threadClampCount(Number(v), rules.value) }; threadsChanged() }
    function removeThread (i: number) { active.value.threads.splice(i, 1); threadsChanged() }
    function addThread (el: HTMLSelectElement) {
      const id = el.value
      el.value = ''
      if (!id) return
      active.value.threads.push({ id, count: 1 })
      threadsChanged()
    }
    function setVessels (v: string) {
      const db = threadDb.value
      if (!db) return
      active.value.ritualVessels = db.clampRitualVessels(Number(v), active.value.threads)
      store.buildEdited()
    }

    function setNotes (v: string) { active.value.notes = v; store.buildEdited() }

    return {
      t, active, locked, catalogError: store.catalogError,
      mapDb, mapOpen, mapQuery, curMap, plannedTier, tierOptions, tierLabel, mapName, mapSub, mapTip, mapNote, mapHits, setTier, setMap,
      astroDb, slotMenu, pickerFor, astroQuery, compass, quadrantLabel, astroName, astroLines, astroTip, placedIn, placedList, slotTip,
      clickSlot, openPicker, astroHits, placeAstro, removeAstro,
      threadDb, rules, maxCount, threadName, threadLabel, threadFix, addable, pickableExcept, vesselSlots, vessels, applyThreadFix,
      setThreadType, setThreadCount, removeThread, addThread, setVessels, setNotes,
      THREAD_MAX_SLOTS, RITUAL_VESSEL_THRESHOLDS
    }
  }
})
</script>
