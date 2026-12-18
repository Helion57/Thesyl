<script setup lang="ts">
import Modal from './Modal.vue'
import { useUi } from '@/stores/ui'
const ui = useUi()
const groups = [
  {
    title: 'Playback',
    keys: [
      ['K or Space', 'Play / pause'],
      ['J / L', 'Back / forward 10 seconds'],
      ['← / →', 'Back / forward 5 seconds'],
      ['↑ / ↓', 'Volume up / down'],
      ['M', 'Mute'],
      ['0 – 9', 'Jump to 0% – 90%'],
      [', / .', 'Previous / next frame (while paused)'],
      ['< / >', 'Slower / faster'],
      ['Shift+N / Shift+P', 'Next / previous video'],
      ['Ctrl+← / Ctrl+→', 'Previous / next chapter']
    ]
  },
  {
    title: 'View',
    keys: [
      ['F', 'Fullscreen'],
      ['T', 'Theater mode'],
      ['I', 'Mini player'],
      ['C', 'Captions on / off'],
      ['/', 'Search'],
      ['⌘[ / ⌘]', 'Back / forward'],
      ['⌘,', 'Settings']
    ]
  }
]
</script>

<template>
  <Modal v-if="ui.shortcutsOpen" title="Keyboard shortcuts" :width="560" @close="ui.shortcutsOpen = false">
    <div v-for="g in groups" :key="g.title" class="group">
      <div class="gt">{{ g.title }}</div>
      <div v-for="[k, d] in g.keys" :key="k" class="row">
        <span>{{ d }}</span>
        <kbd>{{ k }}</kbd>
      </div>
    </div>
  </Modal>
</template>

<style scoped>
.group {
  margin-bottom: 16px;
}
.gt {
  font-weight: 600;
  margin: 8px 0;
}
.row {
  display: flex;
  justify-content: space-between;
  padding: 6px 0;
  border-bottom: 1px solid var(--border);
}
kbd {
  font-family: var(--font);
  background: var(--bg-chip);
  border-radius: 4px;
  padding: 2px 8px;
  font-size: 13px;
}
</style>
