<!--
  設定 › 熱鍵 › 手把(2026-12-21 使用者要求:查價、鎖定查價、懸浮選單可以用手把按鍵叫出)。
  - 「錄製」→ main 開始輪詢 XInput(gamepad.ts),在手把上按住想要的組合再全部放開 = 錄好;15 秒沒按 / 再按一次「取消」結束。
  - 只在 overlay 模式有作用;預覽 / 純瀏覽器讀不到手把(按鈕停用 + 一句說明)。
  - 兩個動作綁同一組按鍵 → 標出來(按下去兩個都會觸發)。
-->
<template>
  <section class="card hk-group gp-card" data-setting="gamepad">
    <div class="hk-group-head">
      <span class="label">{{ t('ppz.gamepad.title') }}</span>
      <help-tip id="hk-gamepad" :text="t('ppz.gamepad.help')" />
    </div>
    <p class="foot">{{ t('ppz.gamepad.lead') }}</p>
    <p class="foot" data-gamepad-note="nav">{{ t('ppz.gamepad.nav') }}</p>
    <div v-for="a in ACTIONS" :key="a" class="srow" :data-gamepad-row="a">
      <span class="k">{{ t(`ppz.gamepad.action.${a}`) }}</span>
      <div class="ctl gp-ctl">
        <span class="gp-key num" :class="{ unset: !shown(a) }" :data-gamepad-combo="a">
          {{ recording === a ? (label(live) || t('ppz.gamepad.press')) : (label(config.gamepad[a]) || t('ppz.hk.unset')) }}
        </span>
        <button class="btn sm" :data-action="`gamepad-record-${a}`" :disabled="!canRecord" @click="toggle(a)">
          {{ recording === a ? t('ppz.gamepad.cancel') : t('ppz.gamepad.record') }}
        </button>
        <button v-if="config.gamepad[a] && recording !== a" class="btn sm" :data-action="`gamepad-clear-${a}`" @click="config.gamepad[a] = ''">
          {{ t('ppz.gamepad.clear') }}
        </button>
      </div>
      <span v-if="dups.includes(a)" class="note" :data-gamepad-dup="a">{{ t('ppz.gamepad.duplicate') }}</span>
    </div>
    <p v-if="!canRecord" class="foot" data-gamepad-note="preview">{{ t('ppz.gamepad.no_record') }}</p>
    <p v-else-if="unavailable" class="err-line" data-gamepad-note="unavailable">{{ t('ppz.gamepad.unavailable') }}</p>
    <p v-else-if="!config.overlayMode" class="foot" data-gamepad-note="window">{{ t('ppz.gamepad.overlay_only') }}</p>
  </section>
</template>

<script lang="ts">
import { computed, defineComponent, onBeforeUnmount, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { AppConfig } from '@/web/Config'
import { Host } from '@/web/background/IPC'
import HelpTip from './HelpTip.vue'
import { GAMEPAD_ACTIONS, gamepadDuplicates, gamepadLabel, type GamepadActionId } from '../gamepad-bindings'

export default defineComponent({
  components: { HelpTip },
  setup () {
    const { t } = useI18n()
    const config = AppConfig()
    const recording = shallowRef<GamepadActionId | null>(null)
    const live = shallowRef('')
    const liveSony = shallowRef(false)
    const unavailable = shallowRef(false)
    const canRecord = Host.canRecordGamepad

    const off = Host.onGamepadRecord((e) => {
      const target = recording.value
      if (!target) return
      if (e.unavailable) unavailable.value = true
      live.value = e.live
      liveSony.value = e.sony === true
      if (!e.done) return
      if (e.live) {
        config.gamepad[target] = e.live
        config.gamepad.style = e.sony ? 'ps' : 'xbox'
      }
      recording.value = null
      live.value = ''
    })

    function toggle (a: GamepadActionId) {
      if (recording.value === a) {
        Host.gamepadRecord(false)
        recording.value = null
        live.value = ''
        return
      }
      unavailable.value = false
      live.value = ''
      recording.value = a
      Host.gamepadRecord(true)
    }

    onBeforeUnmount(() => {
      off()
      if (recording.value) Host.gamepadRecord(false)
    })

    return {
      t,
      config,
      ACTIONS: GAMEPAD_ACTIONS,
      recording,
      live,
      unavailable,
      canRecord,
      dups: computed(() => gamepadDuplicates(config.gamepad)),
      label: (combo: string) => gamepadLabel(combo, recording.value ? (liveSony.value ? 'ps' : 'xbox') : config.gamepad.style),
      shown: (a: GamepadActionId) => recording.value === a ? live.value : config.gamepad[a],
      toggle
    }
  }
})
</script>

<style>
.settings-panel .gp-ctl {
  display: flex;
  align-items: center;
  gap: 0.4em;
}
.settings-panel .gp-key {
  min-width: 6em;
  color: var(--ink-0);
  font-size: var(--fs-sm);
}
.settings-panel .gp-key.unset {
  color: var(--ink-3);
  font-size: var(--fs-xs);
}
</style>
