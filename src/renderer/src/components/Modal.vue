<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import Icon from './Icon.vue'
defineProps<{ title: string; width?: number }>()
const emit = defineEmits<{ close: [] }>()
function onKey(e: KeyboardEvent): void {
  if (e.key === 'Escape') emit('close')
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="overlay" @mousedown.self="emit('close')">
    <div class="modal" :style="{ width: (width ?? 380) + 'px' }">
      <div class="head">
        <span>{{ title }}</span>
        <button class="icon-btn" @click="emit('close')"><Icon name="close" /></button>
      </div>
      <div class="body"><slot /></div>
    </div>
  </div>
</template>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  z-index: 1500;
  display: flex;
  align-items: center;
  justify-content: center;
}
.modal {
  background: var(--bg-menu);
  border-radius: 12px;
  box-shadow: var(--shadow);
  max-height: 85vh;
  display: flex;
  flex-direction: column;
  max-width: calc(100vw - 48px);
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 12px 8px 24px;
  font-size: 16px;
  font-weight: 500;
}
.body {
  padding: 0 24px 20px;
  overflow-y: auto;
}
</style>
