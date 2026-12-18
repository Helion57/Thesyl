<script setup lang="ts">
import { useUi } from '@/stores/ui'
const ui = useUi()
</script>

<template>
  <TransitionGroup name="toast" tag="div" class="toasts">
    <div v-for="t in ui.toasts" :key="t.id" class="toast">
      <span>{{ t.text }}</span>
      <button v-if="t.action" class="act" @click="t.action.run(); ui.toasts = ui.toasts.filter((x) => x.id !== t.id)">
        {{ t.action.label }}
      </button>
    </div>
  </TransitionGroup>
</template>

<style scoped>
.toasts {
  position: fixed;
  left: 24px;
  bottom: 24px;
  z-index: 2000;
  display: flex;
  flex-direction: column;
  gap: 8px;
  pointer-events: none;
}
.toast {
  pointer-events: auto;
  min-width: 288px;
  max-width: 560px;
  padding: 14px 16px;
  background: #f1f1f1;
  color: #0f0f0f;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
  font-size: 14px;
}
:global(.theme-light) .toast {
  background: #0f0f0f;
  color: #f1f1f1;
}
.act {
  color: #065fd4;
  font-weight: 500;
  text-transform: none;
}
:global(.theme-light) .act {
  color: #3ea6ff;
}
.toast-enter-active,
.toast-leave-active {
  transition: all 0.25s var(--ease);
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(16px);
}
</style>
