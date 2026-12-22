<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { FeedItem, VideoItem } from '@shared/types'
import VideoCard from './VideoCard.vue'
import PlaylistCard from './PlaylistCard.vue'
import ShortCard from './ShortCard.vue'
import Avatar from './Avatar.vue'
import Icon from './Icon.vue'
import SubscribeButton from './SubscribeButton.vue'
import { useColumns, useInfinite } from '@/composables'
import { useSettings } from '@/stores/settings'
import { useLibrary } from '@/stores/library'
import { useUi } from '@/stores/ui'
import { setShortsQueue } from '@/lib/shortsQueue'

const props = withDefaults(
  defineProps<{ items: FeedItem[]; loading?: boolean; hasMore?: boolean; hideChannel?: boolean; shortsShelf?: boolean; minWidth?: number }>(),
  { loading: false, hasMore: false, hideChannel: false, shortsShelf: true, minWidth: 320 }
)
const emit = defineEmits<{ more: [] }>()
const settings = useSettings()
const lib = useLibrary()
const ui = useUi()
const { cols, el } = useColumns(props.minWidth)
const sentinel = ref<HTMLElement | null>(null)
useInfinite(
  sentinel,
  () => {
    if (props.hasMore && !props.loading) emit('more')
  },
  '1200px',
  () => props.loading
)

const blocked = computed(() => new Set(settings.s.blockedChannels.map((b) => b.id)))
const visible = computed(() =>
  props.items.filter((i) => {
    if (i.type === 'video' && ui.hiddenIds.has(i.id)) return false
    if (i.type === 'video' && i.channel && blocked.value.has(i.channel.id)) return false
    if (i.type === 'video' && settings.s.hideWatchedInFeeds && (lib.progress[i.id] ?? 0) > 0.9) return false
    return true
  })
)
const shorts = computed(() => visible.value.filter((i): i is VideoItem => i.type === 'video' && !!i.isShort))
const regular = computed(() => visible.value.filter((i) => !(i.type === 'video' && i.isShort)))
const shortsMode = computed(() => props.shortsShelf && regular.value.length > 0)
const mainItems = computed(() => (shortsMode.value ? regular.value : visible.value))
const shelfAt = computed(() => Math.min(mainItems.value.length, cols.value * 2))
const shortsCols = computed(() => Math.max(2, Math.min(8, Math.floor(cols.value * 1.7))))

watch(
  () => props.items.map((i) => i.id).join(','),
  () => {
    const ids = props.items.filter((i) => i.type === 'video').map((i) => i.id)
    if (ids.length) lib.loadProgress(ids)
  },
  { immediate: true }
)
</script>

<template>
  <div ref="el" class="feed">
    <div class="grid" :style="{ '--cols': cols }">
      <template v-for="(item, i) in mainItems" :key="item.type + item.id">
        <div v-if="shortsMode && i === shelfAt && shorts.length && !settings.s.hideShorts" class="shelf">
          <div class="section-title"><Icon name="shorts" />Shorts</div>
          <div class="shorts-row" :style="{ '--scols': shortsCols }">
            <ShortCard v-for="s in shorts.slice(0, shortsCols)" :key="s.id" :video="s" @open="setShortsQueue(shorts)" />
          </div>
        </div>
        <VideoCard v-if="item.type === 'video' && !item.isShort" :video="item" :hide-channel="hideChannel" />
        <ShortCard
          v-else-if="item.type === 'video' && !settings.s.hideShorts"
          :video="item"
          @open="setShortsQueue(shorts)"
        />
        <PlaylistCard v-else-if="item.type === 'playlist'" :playlist="item" />
        <div v-else-if="item.type === 'channel'" class="channel-card">
          <RouterLink :to="`/channel/${item.id}`"><Avatar :src="item.avatar" :name="item.name" :size="120" /></RouterLink>
          <RouterLink :to="`/channel/${item.id}`" class="cname">{{ item.name }}</RouterLink>
          <div class="muted small">{{ item.subscribers }}</div>
          <SubscribeButton :channel="{ id: item.id, name: item.name, avatar: item.avatar }" />
        </div>
      </template>
      <template v-if="loading">
        <div v-for="n in cols * (items.length ? 1 : 3)" :key="'sk' + n" class="sk">
          <div class="skeleton" style="aspect-ratio: 16/9; border-radius: 12px" />
          <div class="sk-row">
            <div class="skeleton" style="width: 36px; height: 36px; border-radius: 50%" />
            <div style="flex: 1">
              <div class="skeleton" style="height: 16px; width: 90%; margin-bottom: 8px" />
              <div class="skeleton" style="height: 14px; width: 60%" />
            </div>
          </div>
        </div>
      </template>
    </div>
    <div ref="sentinel" style="height: 1px" />
  </div>
</template>

<style scoped>
.shelf {
  grid-column: 1 / -1;
  border-top: 4px solid var(--border);
  border-bottom: 4px solid var(--border);
  padding-bottom: 24px;
}
.shorts-row {
  display: grid;
  grid-template-columns: repeat(var(--scols), minmax(0, 1fr));
  gap: 16px;
}
.channel-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 16px 0;
  text-align: center;
}
.cname {
  font-size: 16px;
  font-weight: 500;
}
.small {
  font-size: 13px;
}
.sk-row {
  display: flex;
  gap: 12px;
  margin-top: 12px;
}
</style>
