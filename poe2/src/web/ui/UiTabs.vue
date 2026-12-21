<template>
  <div>
    <div class="flex mb-1 gap-px">
      <button
        v-for="(tab, index) in tabs"
        :key="tab"
        @click="updateTab(tab)"
        class="px-2 py-1 text-gray-400 leading-none"
        :class="{
          'bg-gray-900': modelValue === tab,
          'bg-gray-700': modelValue !== tab,
          'rounded-l': index === 0,
          'rounded-r': index === tabs.length - 1,
        }"
      >
        {{ labels?.[tab] ?? tab }}
      </button>
    </div>

    <slot :selected="modelValue" />
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";

export default defineComponent({
  name: "UiTabs",
  props: {
    modelValue: {
      type: String,
      required: true,
    },
    tabs: {
      type: Array as () => string[],
      required: true,
    },
    // exile-appraiser: 2026-12-21 分頁值與顯示文字分開(符文選單的分頁值是英文鍵,畫面顯示翻譯)
    labels: {
      type: Object as () => Record<string, string>,
      default: undefined,
    },
  },
  emits: ["update:modelValue"],
  setup(_, { emit }) {
    return {
      updateTab(tab: string) {
        emit("update:modelValue", tab);
      },
    };
  },
});
</script>

<style lang="postcss" module></style>
