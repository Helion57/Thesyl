<script setup lang="ts">
import { computed, ref } from 'vue'
const props = withDefaults(defineProps<{ src?: string; name?: string; size?: number }>(), { size: 36 })
const failed = ref(false)
const initial = computed(() => (props.name ?? '?').replace(/^@/, '').trim().charAt(0).toUpperCase() || '?')
const hue = computed(() => {
  let h = 0
  for (const c of props.name ?? '') h = (h * 31 + c.charCodeAt(0)) % 360
  return h
})
</script>

<template>
  <img
    v-if="src && !failed"
    :src="src"
    class="avatar"
    :style="{ width: size + 'px', height: size + 'px' }"
    loading="lazy"
    alt=""
    @error="failed = true"
  />
  <div
    v-else
    class="avatar fallback"
    :style="{ width: size + 'px', height: size + 'px', fontSize: size * 0.45 + 'px', background: `hsl(${hue} 45% 45%)` }"
  >
    {{ initial }}
  </div>
</template>

<style scoped>
.avatar {
  border-radius: 50%;
  flex: none;
  object-fit: cover;
  background: var(--skeleton);
}
.fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-weight: 500;
}
</style>
