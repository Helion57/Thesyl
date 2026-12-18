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

const props = withDefaults(
  defineProps<{ video: VideoItem; size?: 'large' | 'medium'; extraMenu?: MenuItem[]; query?: Record<string, string>; removable?: boolean }>(),
  { size: 'large' }
)
const emit = defineEmits<{ remove: [] }>()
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
  <div class="row" :class="size">
    <RouterLink :to="to" class="thumb-wrap"><Thumb :video="video" /></RouterLink>
    <div class="text">
      <RouterLink :to="to" class="title clamp-2">{{ title }}</RouterLink>
      <div v-if="size === 'medium'" class="meta">
        <span v-if="video.channel">{{ video.channel.name }}</span>
        <span v-if="video.views"> • {{ viewsText(video.views) }}</span>
        <span v-if="published(video)"> • {{ published(video) }}</span>
      </div>
      <template v-else>
        <div class="meta">
          {{ [viewsText(video.views), published(video)].filter(Boolean).join(' • ') }}
        </div>
        <RouterLink v-if="video.channel?.id" :to="`/channel/${video.channel.id}`" class="channel">
          <Avatar :src="video.channel.avatar" :name="video.channel.name" :size="24" />
          {{ video.channel.name }}
          <Icon v-if="video.channel.verified" name="checkCircle" :size="13" />
        </RouterLink>
        <div v-if="video.description" class="desc clamp-2">{{ video.description }}</div>
        <div v-if="video.isLive" class="badges"><span class="badge-live">LIVE</span></div>
      </template>
    </div>
    <div class="actions">
      <button v-if="removable" class="icon-btn" title="Remove" @click="emit('remove')"><Icon name="close" /></button>
      <button class="icon-btn" @click="ui.openMenu($event, videoMenu(video, extraMenu))"><Icon name="moreVert" /></button>
    </div>
  </div>
</template>

<style scoped>
.row {
  display: flex;
  gap: 16px;
  align-items: flex-start;
}
.thumb-wrap {
  flex: none;
  width: 360px;
  max-width: 45%;
}
.medium .thumb-wrap {
  width: 246px;
}
.text {
  flex: 1;
  min-width: 0;
}
.title {
  font-size: 18px;
  line-height: 26px;
  font-weight: 400;
  color: var(--fg);
}
.medium .title {
  font-size: 16px;
  line-height: 22px;
  font-weight: 500;
}
.meta {
  color: var(--fg-2);
  font-size: 12px;
  line-height: 18px;
  margin-top: 2px;
}
.medium .meta {
  font-size: 13px;
  margin-top: 6px;
}
.channel {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--fg-2);
  font-size: 12px;
  margin: 12px 0;
}
.channel:hover {
  color: var(--fg);
}
.desc {
  color: var(--fg-2);
  font-size: 12px;
  line-height: 18px;
}
.badges {
  margin-top: 8px;
}
.actions {
  display: flex;
  opacity: 0;
}
.row:hover .actions {
  opacity: 1;
}
</style>
