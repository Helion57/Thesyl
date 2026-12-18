<script setup lang="ts">
import { computed } from 'vue'
import { ICONS } from '@/lib/icons'
const props = withDefaults(defineProps<{ name: string; size?: number }>(), { size: 24 })
const d = computed(() => ICONS[props.name] ?? '')
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" class="icon">
    <path :d="d" />
  </svg>
</template>

<style scoped>
.icon {
  flex: none;
  display: block;
}
</style>
