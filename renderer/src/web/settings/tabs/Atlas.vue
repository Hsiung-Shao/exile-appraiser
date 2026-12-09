<!--
  設定 › 輿圖策略(2026-12-09,移植 PobTools,只 PoE1,不含收益)。內容是 ../../atlas/AtlasPanel.vue,
  填滿右側內容區(settings-tabs.ts `fill`)。專案存 userData/atlas_build_poe1.json(../../atlas/store.ts)。
-->
<template>
  <atlas-panel class="settings-atlas" />
</template>

<script lang="ts">
import { defineComponent } from 'vue'
import AtlasPanel from '../../atlas/AtlasPanel.vue'

export default defineComponent({
  components: { AtlasPanel }
})
</script>

<style>
.settings-panel .settings-atlas {
  flex: 1;
  min-height: 0;
  border: 1px solid var(--edge-0);
  border-radius: var(--radius-m);
  overflow: hidden;
}
</style>
