<!--
  設定 › 王戰收益(2026-12-09,移植 PobTools,只 PoE1)。內容是 ../../boss/BossProfitPanel.vue,
  填滿右側內容區(settings-tabs.ts `fill`)。手動修改存 userData/boss_profit_ui.json(../../boss/store.ts)。
-->
<template>
  <boss-profit-panel class="settings-boss" />
</template>

<script lang="ts">
import { defineComponent } from 'vue'
import BossProfitPanel from '../../boss/BossProfitPanel.vue'

export default defineComponent({
  components: { BossProfitPanel }
})
</script>

<style>
.settings-panel .settings-boss {
  flex: 1;
  min-height: 0;
  border: 1px solid var(--edge-0);
  border-radius: var(--radius-m);
  overflow: hidden;
  container-type: inline-size;
  container-name: settings-boss;
}
</style>
