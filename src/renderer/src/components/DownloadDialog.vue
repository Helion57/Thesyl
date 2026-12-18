<script setup lang="ts">
import { ref } from 'vue'
import Modal from './Modal.vue'
import Icon from './Icon.vue'
import { useUi } from '@/stores/ui'
import { api, plain } from '@/lib/api'

const ui = useUi()
const format = ref<'video' | 'audio'>('video')
const quality = ref('1080')
const qualities = ['2160', '1440', '1080', '720', '480', '360']

async function start(): Promise<void> {
  const v = ui.downloadDialog
  if (!v) return
  ui.downloadDialog = null
  try {
    await api.download(plain(v), format.value, format.value === 'audio' ? 'best' : quality.value)
    ui.toast('Download started', { label: 'View', run: () => location.assign('#/feed/downloads') })
  } catch (e) {
    ui.toast(`Download failed: ${e instanceof Error ? e.message : e}`)
  }
}
</script>

<template>
  <Modal v-if="ui.downloadDialog" title="Download" :width="420" @close="ui.downloadDialog = null">
    <div class="vt clamp-2">{{ ui.downloadDialog.title }}</div>
    <div class="seg">
      <button class="chip" :class="{ active: format === 'video' }" @click="format = 'video'">Video (MP4)</button>
      <button class="chip" :class="{ active: format === 'audio' }" @click="format = 'audio'">Audio only (M4A)</button>
    </div>
    <div v-if="format === 'video'" class="qs">
      <label v-for="q in qualities" :key="q" class="q">
        <input v-model="quality" type="radio" :value="q" />
        {{ q === '2160' ? '4K (2160p)' : q === '1440' ? '1440p' : q + 'p' }}
        <span v-if="q === '1080'" class="muted small">Recommended</span>
      </label>
      <div class="muted small note">If the video isn't available in this quality, the closest lower one is used.</div>
    </div>
    <div class="actions">
      <button class="btn ghost" @click="ui.downloadDialog = null">Cancel</button>
      <button class="btn primary" @click="start"><Icon name="download" :size="20" /> Download</button>
    </div>
  </Modal>
</template>

<style scoped>
.vt {
  font-weight: 500;
  margin-bottom: 16px;
  line-height: 20px;
}
.seg {
  display: flex;
  gap: 8px;
  margin-bottom: 16px;
}
.qs {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.q {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 32px;
  cursor: pointer;
}
.q input {
  accent-color: #3ea6ff;
}
.small {
  font-size: 12px;
}
.note {
  margin-top: 8px;
}
.actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 20px;
}
</style>
