<script setup lang="ts">
import type { VideoItem } from '@shared/types'
import Thumb from './Thumb.vue'
import { viewsText } from '@/lib/format'
defineProps<{ video: VideoItem }>()
const emit = defineEmits<{ open: [] }>()
</script>

<template>
  <RouterLink :to="`/shorts/${video.id}`" class="short" @click="emit('open')">
    <Thumb :video="video" vertical :show-actions="false" />
    <div class="title clamp-2">{{ video.title }}</div>
    <div class="meta">{{ viewsText(video.views) }}</div>
  </RouterLink>
</template>

<style scoped>
.short {
  display: block;
  min-width: 0;
}
.title {
  margin-top: 8px;
  font-size: 16px;
  font-weight: 500;
  line-height: 22px;
}
.meta {
  font-size: 14px;
  color: var(--fg-2);
}
</style>
