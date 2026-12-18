<script setup lang="ts">
import { computed, watch } from 'vue'
import type { VideoItem } from '@shared/types'
import Thumb from './Thumb.vue'
import Avatar from './Avatar.vue'
import Icon from './Icon.vue'
import { published, viewsText } from '@/lib/format'
import { useUi, type MenuItem } from '@/stores/ui'
import { useSettings } from '@/stores/settings'
import { videoMenu } from '@/lib/videoMenu'
import { brandingFor } from '@/lib/branding'
import { rememberSeed } from '@/lib/seed'

const props = withDefaults(defineProps<{ video: VideoItem; hideChannel?: boolean; extraMenu?: MenuItem[]; query?: Record<string, string> }>(), {
  hideChannel: false
})
const ui = useUi()
rememberSeed(props.video)
watch(() => props.video, rememberSeed)
const settings = useSettings()
const title = computed(() => (settings.s.dearrow && brandingFor(props.video.id)?.title) || props.video.title)
const to = computed(() =>
  props.video.isShort ? `/shorts/${props.video.id}` : { name: 'watch', query: { v: props.video.id, ...(props.query ?? {}) } }
)
const meta = computed(() => [viewsText(props.video.views), published(props.video)].filter(Boolean).join(' • '))
</script>

<template>
  <div class="card">
    <RouterLink :to="to" class="thumb-link"><Thumb :video="video" /></RouterLink>
    <div class="details">
      <RouterLink v-if="!hideChannel && video.channel?.id" :to="`/channel/${video.channel.id}`" class="avatar-link">
        <Avatar :src="video.channel.avatar" :name="video.channel.name" :size="36" />
      </RouterLink>
      <div class="text">
        <RouterLink :to="to" class="title clamp-2" :title="title">{{ title }}</RouterLink>
        <RouterLink v-if="!hideChannel && video.channel" :to="`/channel/${video.channel.id}`" class="channel">
          {{ video.channel.name }}
          <Icon v-if="video.channel.verified" name="checkCircle" :size="13" />
        </RouterLink>
        <div class="meta">
          <span v-if="video.isLive" class="badge-live"><Icon name="live" :size="12" />LIVE</span>
          {{ meta }}
        </div>
      </div>
      <button class="icon-btn more" @click.prevent="ui.openMenu($event, videoMenu(video, extraMenu))">
        <Icon name="moreVert" :size="22" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.card {
  min-width: 0;
  position: relative;
}
.thumb-link {
  display: block;
}
.thumb-link {
  transition: transform 90ms ease, opacity 90ms ease;
}
.thumb-link:active {
  transform: scale(0.975);
  opacity: 0.85;
}
.thumb-link:hover :deep(img) {
  filter: brightness(1.05);
}
.details {
  display: flex;
  gap: 12px;
  margin-top: 12px;
  position: relative;
}
.avatar-link {
  flex: none;
}
.text {
  min-width: 0;
  flex: 1;
  padding-right: 24px;
}
.title {
  font-size: 16px;
  font-weight: 500;
  line-height: 22px;
  color: var(--fg);
  margin-bottom: 4px;
}
.channel {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--fg-2);
  font-size: 14px;
  line-height: 20px;
}
.channel:hover {
  color: var(--fg);
}
.meta {
  color: var(--fg-2);
  font-size: 14px;
  line-height: 20px;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.more {
  position: absolute;
  right: -10px;
  top: -6px;
  opacity: 0;
}
.card:hover .more,
.more:focus {
  opacity: 1;
}
</style>
