<script setup lang="ts">
import { computed, ref } from 'vue'
import Modal from './Modal.vue'
import Icon from './Icon.vue'
import { useUi } from '@/stores/ui'
import { useLibrary } from '@/stores/library'
import { api } from '@/lib/api'

const ui = useUi()
const lib = useLibrary()
const creating = ref(false)
const name = ref('')
const video = computed(() => ui.saveDialog!)

function has(id: string): boolean {
  return !!lib.playlists.find((p) => p.id === id)?.videos.some((v) => v.id === video.value.id)
}
async function toggle(id: string): Promise<void> {
  if (has(id)) await lib.removeFrom(id, video.value.id)
  else await lib.addTo(id, video.value)
}
async function create(): Promise<void> {
  if (!name.value.trim()) return
  const p = await api.createPlaylist(name.value.trim())
  await lib.addTo(p.id, video.value)
  name.value = ''
  creating.value = false
}
</script>

<template>
  <Modal v-if="ui.saveDialog" title="Save video to…" @close="ui.saveDialog = null">
    <div class="list">
      <label v-for="p in lib.playlists" :key="p.id" class="opt">
        <input type="checkbox" :checked="has(p.id)" @change="toggle(p.id)" />
        <span class="name">{{ p.name }}</span>
        <Icon :name="p.id === 'WL' ? 'watchLater' : p.id === 'LL' ? 'likeOutline' : 'playlist'" :size="20" class="muted" />
      </label>
    </div>
    <div v-if="creating" class="create">
      <input v-model="name" class="input" placeholder="Playlist name" autofocus @keydown.enter="create" />
      <div class="row">
        <button class="btn blue" @click="create">Create</button>
      </div>
    </div>
    <button v-else class="btn ghost new" @click="creating = true"><Icon name="add" /> Create new playlist</button>
  </Modal>
</template>

<style scoped>
.list {
  max-height: 50vh;
  overflow-y: auto;
}
.opt {
  display: flex;
  align-items: center;
  gap: 16px;
  height: 40px;
  cursor: pointer;
}
.opt input {
  width: 18px;
  height: 18px;
  accent-color: #3ea6ff;
}
.name {
  flex: 1;
}
.new {
  margin-top: 8px;
  padding-left: 0;
}
.create {
  margin-top: 12px;
}
.row {
  display: flex;
  justify-content: flex-end;
  margin-top: 8px;
}
</style>
