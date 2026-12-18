<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import Modal from './Modal.vue'
import { useUi } from '@/stores/ui'
import { api } from '@/lib/api'
const ui = useUi()
const router = useRouter()
const url = ref('')
const error = ref('')
async function open(): Promise<void> {
  error.value = ''
  const r = await api.resolveUrl(url.value)
  if (!r) {
    error.value = "That doesn't look like a YouTube link."
    return
  }
  ui.openLinkOpen = false
  url.value = ''
  if (r.kind === 'video') router.push({ name: 'watch', query: { v: r.id, ...(r.t ? { t: String(r.t) } : {}) } })
  else if (r.kind === 'channel') router.push(`/channel/${r.id}`)
  else if (r.kind === 'playlist') router.push({ name: 'playlist', query: { list: r.id } })
  else router.push({ name: 'search', query: { search_query: r.id } })
}
</script>

<template>
  <Modal v-if="ui.openLinkOpen" title="Open YouTube link" :width="520" @close="ui.openLinkOpen = false">
    <input v-model="url" class="input" placeholder="https://www.youtube.com/watch?v=…" autofocus @keydown.enter="open" />
    <div v-if="error" class="err">{{ error }}</div>
    <div class="actions">
      <button class="btn primary" @click="open">Open</button>
    </div>
  </Modal>
</template>

<style scoped>
.err {
  color: #ff4e45;
  margin-top: 8px;
}
.actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}
</style>
