<!-- exile-appraiser: 數值 text-white → text-ink-0(淺色主題下白字看不見;token 在深色島裡仍是亮字) -->
<template>
  <span>
    <span
      v-for="(part, idx) of parts"
      :key="idx"
      :class="{
        'text-ink-0 font-exo2 font-semibold': part.placeholder,
        'text-gray-200': !part.placeholder,
      }"
      >{{ part.text }}</span
    >
  </span>
</template>

<script setup lang="ts">
import { computed } from "vue";

const props = defineProps<{
  text: string;
  roll?: number;
  /** exile-appraiser: 各 # 自己的數值(三個以上數值的詞綴);沒有就每個 # 都用 roll */
  parts?: number[];
}>();

const parts = computed(() => {
  const res = [] as Array<{ text: string; placeholder?: boolean }>;
  props.text.split(/(?<![#])[+-]?[#]/gm).forEach((text, idx, parts) => {
    if (text !== "") {
      res.push({ text });
    }
    if (idx !== parts.length - 1) {
      if (props.roll == null) {
        console.log("No roll provided");
        res.push({ text: "#" });
      } else {
        res.push({
          text: String(props.parts?.[idx] ?? props.roll),
          placeholder: true,
        });
      }
    }
  });
  return res;
});
</script>
