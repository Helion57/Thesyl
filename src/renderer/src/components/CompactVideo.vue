<script setup lang="ts">
import { computed, watch } from 'vue'
import type { VideoItem } from '@shared/types'
import Thumb from './Thumb.vue'
import Icon from './Icon.vue'
import { published, viewsText } from '@/lib/format'
import { useUi } from '@/stores/ui'
import { useSettings } from '@/stores/settings'
import { videoMenu } from '@/lib/videoMenu'
import { brandingFor } from '@/lib/branding'
import { rememberSeed } from '@/lib/seed'

const props = defineProps<{ video: VideoItem; active?: boolean; index?: number; query?: Record<string, string> }>()
const emit = defineEmits<{ select: [] }>()
const ui = useUi()
rememberSeed(props.video)
watch(() => props.video, rememberSeed)
const settings = useSettings()
const title = computed(() => (settings.s.dearrow && brandingFor(props.video.id)?.title) || props.video.title)
const to = computed(() =>
  props.video.isShort ? `/shorts/${props.video.id}` : { name: 'watch', query: { v: props.video.id, ...(props.query ?? {}) } }
)
</script>

<template>
  <div class="compact" :class="{ active }">
    <div v-if="index != null" class="index">
      <Icon v-if="active" name="play" :size="14" />
      <span v-else>{{ index + 1 }}</span>
    </div>
    <RouterLink :to="to" class="thumb" @click="emit('select')"><Thumb :video="video" :radius="8" :show-actions="false" size="mq" /></RouterLink>
    <RouterLink :to="to" class="text" @click="emit('select')">
      <div class="title clamp-2">{{ title }}</div>
      <div class="meta clamp-1">{{ video.channel?.name }}</div>
      <div class="meta">
        <span v-if="video.isLive" class="badge-live">LIVE</span>
        {{ [viewsText(video.views), published(video)].filter(Boolean).join(' • ') }}
      </div>
    </RouterLink>
    <button class="icon-btn more" @click="ui.openMenu($event, videoMenu(video))"><Icon name="moreVert" :size="20" /></button>
  </div>
</template>

<style scoped>
.compact {
  display: flex;
  gap: 8px;
  position: relative;
  border-radius: 8px;
}
.compact.active {
  background: var(--bg-hover);
}
.index {
  width: 24px;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--fg-2);
  font-size: 12px;
}
.compact:active .thumb {
  transform: scale(0.97);
  opacity: 0.85;
}
.thumb {
  transition: transform 90ms ease, opacity 90ms ease;
  width: 168px;
  flex: none;
}
.text {
  flex: 1;
  min-width: 0;
  padding-right: 24px;
}
.title {
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  margin-bottom: 4px;
}
.meta {
  font-size: 12px;
  line-height: 18px;
  color: var(--fg-2);
}
.more {
  position: absolute;
  right: -8px;
  top: -6px;
  opacity: 0;
  width: 36px;
  height: 36px;
}
.compact:hover .more {
  opacity: 1;
}
</style>
