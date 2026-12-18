<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import CompactVideo from './CompactVideo.vue'
import Icon from './Icon.vue'
import { usePlayer } from '@/stores/player'

const player = usePlayer()
const collapsed = ref(false)
const list = ref<HTMLElement | null>(null)
const q = computed(() => player.queue!)

watch(
  () => q.value?.index,
  async () => {
    await nextTick()
    list.value?.querySelector('.active')?.scrollIntoView({ block: 'nearest' })
  },
  { immediate: true }
)
</script>

<template>
  <div v-if="player.queue" class="queue">
    <div class="head">
      <div class="titles">
        <div class="title clamp-1">{{ q.title }}</div>
        <div class="sub">{{ q.index + 1 }} / {{ q.items.length }}</div>
      </div>
      <button class="icon-btn" :class="{ on: player.loop }" title="Loop playlist" @click="player.loop = !player.loop"><Icon name="repeat" /></button>
      <button class="icon-btn" :class="{ on: player.shuffle }" title="Shuffle" @click="player.shuffle = !player.shuffle"><Icon name="shuffle" /></button>
      <button class="icon-btn" @click="collapsed = !collapsed"><Icon :name="collapsed ? 'expandMore' : 'expandLess'" /></button>
      <button class="icon-btn" title="Close queue" @click="player.queue = null"><Icon name="close" /></button>
    </div>
    <div v-if="!collapsed" ref="list" class="list">
      <div v-for="(v, i) in q.items" :key="v.id + i" class="item" :class="{ active: i === q.index }">
        <CompactVideo :video="v" :index="i" :active="i === q.index" :query="q.playlistId ? { list: q.playlistId } : {}" @select="q.index = i" />
        <button v-if="!q.playlistId" class="rm" title="Remove" @click="player.removeFromQueue(i)"><Icon name="close" :size="18" /></button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.queue {
  border: 1px solid var(--border);
  border-radius: 12px;
  overflow: hidden;
  margin-bottom: 16px;
}
.head {
  display: flex;
  align-items: center;
  padding: 12px 8px 12px 16px;
  background: var(--bg-desc);
}
.titles {
  flex: 1;
  min-width: 0;
}
.title {
  font-size: 18px;
  font-weight: 700;
}
.sub {
  font-size: 12px;
  color: var(--fg-2);
  margin-top: 4px;
}
.icon-btn.on {
  color: #3ea6ff;
}
.list {
  max-height: 420px;
  overflow-y: auto;
  padding: 8px 0;
}
.item {
  position: relative;
  padding: 4px 8px 4px 0;
}
.item.active {
  background: var(--bg-hover);
}
.item :deep(.compact.active) {
  background: transparent;
}
.item :deep(.thumb) {
  width: 100px;
}
.rm {
  position: absolute;
  right: 8px;
  bottom: 8px;
  opacity: 0;
  color: var(--fg-2);
}
.item:hover .rm {
  opacity: 1;
}
</style>
