<!--
  設定 › 章節助手(2026-12-06,只 PoE1;overlay 模式才有作用)。
  資料 data/poe1/campaign/guide.json(scripts/sync-campaign-guide.mjs:exile-leveling 路線 + GGPK 名稱 / 獎勵)。
  兩個熱鍵在熱鍵總表編輯,頁頂唯讀列出。Client.txt 路徑與計時器共用(設定在計時器頁)。
-->
<template>
  <overlay-gate v-if="!config.overlayMode" />
  <template v-else>
    <page-hotkeys :ids="['guidePrev', 'guideNext']" />
    <section class="card" data-setting="guide">
      <span class="label">{{ t('ppz.guide.section') }}</span>
      <p class="lead">{{ t('ppz.guide.lead') }}</p>
      <div class="chk-row">
        <label class="chk"><input v-model="g.enabled" type="checkbox" data-setting="guide-enabled"><span>{{ t('ppz.guide.enabled') }}</span></label>
      </div>
      <p class="note">{{ t('ppz.guide.source') }}</p>
      <template v-if="g.enabled">
        <div class="srow">
          <span class="k">{{ t('ppz.guide.route') }}</span>
          <div class="ctl col">
            <label class="chk"><input v-model="g.leagueStart" type="checkbox" data-setting="guide-league-start"><span>{{ t('ppz.guide.league_start') }}</span></label>
            <label class="chk"><input v-model="g.library" type="checkbox" data-setting="guide-library"><span>{{ t('ppz.guide.library') }}</span></label>
          </div>
        </div>
        <div class="srow">
          <span class="k">{{ t('ppz.guide.bandit') }}</span>
          <div class="ctl">
            <div class="seg" data-setting="guide-bandit">
              <button v-for="b in bandits" :key="b" :class="{ on: g.bandit === b }" :data-value="b" @click="g.bandit = b">{{ t(`ppz.guide.bandit_${b}`) }}</button>
            </div>
          </div>
        </div>
        <div class="srow">
          <span class="k">{{ t('ppz.guide.show') }}</span>
          <div class="ctl col">
            <label class="chk"><input v-model="g.rewards" type="checkbox" data-setting="guide-rewards"><span>{{ t('ppz.guide.rewards') }}</span></label>
            <label class="chk"><input v-model="g.nextStop" type="checkbox" data-setting="guide-next-stop"><span>{{ t('ppz.guide.show_next_stop') }}</span></label>
            <label class="chk"><input v-model="g.planShowCurrent" type="checkbox" data-setting="guide-plan-current"><span>{{ t('ppz.guide.plan.show_current') }}</span></label>
            <label class="chk"><input v-model="g.colored" type="checkbox" data-setting="guide-colored"><span>{{ t('ppz.guide.colored') }}</span></label>
            <label class="font-row">{{ t('ppz.guide.font_size') }}
              <input v-model.number="g.fontSize" type="range" :min="FONT_MIN" :max="FONT_MAX" step="1" data-setting="guide-font-size">
              <span>{{ g.fontSize }} px</span>
            </label>
            <label class="chk"><input v-model="g.hints" type="checkbox" data-setting="guide-hints"><span>{{ t('ppz.guide.hints') }}</span></label>
            <label v-if="g.hints" class="chk sub"><input v-model="g.dirHints" type="checkbox" data-setting="guide-dir-hints"><span>{{ t('ppz.guide.dir_hints') }}</span></label>
            <span v-if="g.hints && g.dirHints" class="note sub">≈ {{ t('ppz.guide.dir_note') }}</span>
          </div>
        </div>
        <div class="srow">
          <span class="k">{{ t('ppz.guide.class') }}</span>
          <div class="ctl col">
            <select class="select sm" data-setting="guide-class" :value="g.cls ?? ''" @change="onClass(($event.target as HTMLSelectElement).value)">
              <option value="">{{ t('ppz.guide.class_unset') }}</option>
              <option v-for="c in classes" :key="c.id" :value="c.id">{{ c.name }}</option>
            </select>
            <label class="chk"><input v-model="g.clsAuto" type="checkbox" data-setting="guide-class-auto"><span>{{ t('ppz.guide.class_auto') }}</span></label>
          </div>
        </div>
        <div class="srow" data-setting="guide-gems">
          <span class="k">{{ t('ppz.guide.gems') }}</span>
          <div class="ctl col grow">
            <span class="note">{{ t('ppz.guide.gems_lead') }}</span>
            <textarea v-model="pobCode" class="input pob" rows="2" spellcheck="false" :placeholder="t('ppz.guide.gems_paste')" data-setting="guide-pob"></textarea>
            <div class="btns">
              <button class="btn sm" data-action="guide-pob-import" :disabled="!pobCode.trim()" @click="onImport">{{ t('ppz.guide.gems_import') }}</button>
              <button v-if="g.gems.length" class="btn sm" data-action="guide-pob-clear" @click="onClearGems">{{ t('ppz.guide.gems_clear') }}</button>
            </div>
            <span v-if="pobError" class="warn" data-guide="pob-error">{{ pobError }}</span>
            <span v-if="g.gems.length" data-guide="gem-count">{{ t('ppz.guide.gems_count', { n: g.gems.length, cls: g.pobClass ?? '?' }) }}</span>
            <span v-if="g.gems.length && !g.cls" class="warn">{{ t('ppz.guide.gems_need_class') }}</span>
            <span v-else-if="missing" class="note" data-guide="gem-missing">{{ missing }}</span>
          </div>
        </div>
        <div class="srow">
          <span class="k">{{ t('ppz.guide.progress') }}</span>
          <div class="ctl">
            <span data-guide="progress">{{ progress }}</span>
            <button class="btn sm" data-action="guide-reset-progress" @click="g.step = null">{{ t('ppz.guide.reset_progress') }}</button>
            <button v-if="g.pos" class="btn sm" data-action="guide-reset-pos" @click="g.pos = null">{{ t('ppz.guide.reset_pos') }}</button>
          </div>
        </div>
        <p class="note">
          {{ t('ppz.guide.client_log_hint') }}
          <button type="button" class="linkish" data-action="guide-goto-timer" @click="jumpToTab('guide', 'timer')">{{ t('ppz.tab_timer') }} ›</button>
        </p>
      </template>
    </section>
    <guide-plan-editor v-if="g.enabled" />
  </template>
</template>

<script lang="ts">
import { computed, defineComponent, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AppConfig } from '@/web/Config'
import OverlayGate from '../OverlayGate.vue'
import PageHotkeys from '../PageHotkeys.vue'
import GuidePlanEditor from '../GuidePlanEditor.vue'
import { jumpToTab } from '../tabState'
import { GUIDE_BANDITS, GUIDE_FONT_MAX, GUIDE_FONT_MIN } from '@/web/overlay/guide-config'
import { guideBlock, guideData, guideGemPlan, guideLang, importPobCode, loadGuideData } from '@/web/overlay/guide-state'
import { areaLabel, gemLabel, pickText } from '../../../../../core/src/campaign/guide'

export default defineComponent({
  components: { OverlayGate, PageHotkeys, GuidePlanEditor },
  setup () {
    const { t } = useI18n()
    const config = AppConfig()
    const g = computed(() => config.campaignGuide)
    watch(() => g.value.enabled, (on) => { if (on) void loadGuideData() }, { immediate: true })
    const classes = computed(() => {
      const d = guideData.value
      return d ? Object.keys(d.classes).map(id => ({ id, name: pickText(d.classes[id], guideLang()) })) : []
    })
    const progress = computed(() => {
      const d = guideData.value
      const s = guideBlock.value[0]
      return d && s ? `${t('ppz.guide.act', { n: s.act })} · ${areaLabel(d, s.step.area, guideLang())}` : ''
    })
    function onClass (v: string) {
      g.value.cls = v || null
    }
    const pobCode = shallowRef('')
    const pobError = shallowRef('')
    async function onImport () {
      await loadGuideData()
      const r = await importPobCode(pobCode.value)
      if (r.ok) { pobCode.value = ''; pobError.value = '' } else pobError.value = t(r.reason === 'empty' ? 'ppz.guide.gems_empty' : 'ppz.guide.gems_bad_code')
    }
    function onClearGems () { g.value.gems = []; g.value.pobClass = null }
    const missing = computed(() => {
      const d = guideData.value
      const m = guideGemPlan.value?.missing ?? []
      return d && m.length ? t('ppz.guide.gems_missing', { list: m.map(k => gemLabel(d, k, guideLang())).join(t('ppz.guide.sep')) }) : ''
    })
    return { t, config, g, bandits: GUIDE_BANDITS, classes, progress, onClass, jumpToTab, pobCode, pobError, onImport, onClearGems, missing, FONT_MIN: GUIDE_FONT_MIN, FONT_MAX: GUIDE_FONT_MAX }
  }
})
</script>

<style scoped>
.ctl.col { flex-direction: column; align-items: flex-start; gap: 0.3em; }
.chk.sub, .note.sub { margin-left: 1.4em; }
.ctl.grow { flex: 1; min-width: 0; }
.pob { width: 100%; font-family: monospace; font-size: 0.85em; resize: vertical; }
.btns { display: flex; gap: 0.4em; }
.warn { color: var(--warn, #e8b04a); }
.font-row { display: flex; align-items: center; gap: 0.5em; }
.linkish { color: var(--gold); text-decoration: underline; background: none; padding: 0; }
</style>
