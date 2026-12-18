<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount } from 'vue'
import Icon from './Icon.vue'
import { useUi } from '@/stores/ui'
const ui = useUi()
const style = computed(() => {
  const m = ui.menu
  if (!m) return {}
  const w = 280
  const h = m.items.length * 40 + 16
  const x = Math.min(m.x - w, window.innerWidth - w - 8)
  const y = m.y + h > window.innerHeight - 8 ? Math.max(8, m.y - h - 40) : m.y
  return { left: Math.max(8, x) + 'px', top: y + 'px', width: w + 'px' }
})
function close(): void {
  ui.menu = null
}
function onKey(e: KeyboardEvent): void {
  if (e.key === 'Escape') close()
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <div v-if="ui.menu" class="backdrop" @mousedown.self="close" @wheel="close">
    <div class="menu" :style="style">
      <button
        v-for="item in ui.menu.items"
        :key="item.label"
        class="mi"
        :class="{ danger: item.danger }"
        @click="
          () => {
            close()
            item.run()
          }
        "
      >
        <Icon v-if="item.icon" :name="item.icon" />
        <span>{{ item.label }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
}
.menu {
  position: absolute;
  background: var(--bg-menu);
  border-radius: 12px;
  padding: 8px 0;
  box-shadow: var(--shadow);
  border: 1px solid var(--border);
}
.mi {
  display: flex;
  align-items: center;
  gap: 16px;
  width: 100%;
  height: 40px;
  padding: 0 16px;
  text-align: left;
  font-size: 14px;
}
.mi:hover {
  background: var(--bg-hover);
}
.mi.danger {
  color: #ff4e45;
}
</style>
