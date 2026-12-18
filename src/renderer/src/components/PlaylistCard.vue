<script setup lang="ts">
import type { PlaylistItem } from '@shared/types'
import Icon from './Icon.vue'
defineProps<{ playlist: PlaylistItem; row?: boolean }>()
</script>

<template>
  <RouterLink :to="{ name: 'playlist', query: { list: playlist.id } }" class="pl" :class="{ row }">
    <div class="stack">
      <div class="layer l2" />
      <div class="layer l1" />
      <div class="thumb">
        <img v-if="playlist.thumbnail" :src="playlist.thumbnail" loading="lazy" alt="" />
        <div class="count">
          <Icon name="playlist" :size="16" />
          {{ playlist.videoCount ?? '' }}
        </div>
        <div class="play-all"><Icon name="play" :size="20" /> PLAY ALL</div>
      </div>
    </div>
    <div class="text">
      <div class="title clamp-2">{{ playlist.title }}</div>
      <div class="meta">{{ playlist.channel?.name ?? (playlist.local ? 'Local playlist' : 'Playlist') }}</div>
      <div class="meta link">View full playlist</div>
    </div>
  </RouterLink>
</template>

<style scoped>
.pl {
  display: block;
  min-width: 0;
}
.pl.row {
  display: flex;
  gap: 16px;
}
.row .stack {
  width: 360px;
  max-width: 45%;
  flex: none;
}
.stack {
  position: relative;
  padding-top: 8px;
}
.layer {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  border-radius: 12px 12px 0 0;
  background: var(--fg-3);
  height: 20px;
}
.l1 {
  top: 4px;
  width: 92%;
  opacity: 0.6;
}
.l2 {
  top: 0;
  width: 84%;
  opacity: 0.35;
}
.thumb {
  position: relative;
  aspect-ratio: 16 / 9;
  border-radius: 12px;
  overflow: hidden;
  background: var(--skeleton);
}
.thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.count {
  position: absolute;
  right: 6px;
  bottom: 6px;
  background: rgba(0, 0, 0, 0.8);
  color: #fff;
  font-size: 12px;
  font-weight: 500;
  padding: 2px 6px;
  border-radius: 4px;
  display: flex;
  align-items: center;
  gap: 4px;
}
.play-all {
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.7);
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  font-weight: 500;
  opacity: 0;
  transition: opacity 0.15s;
}
.pl:hover .play-all {
  opacity: 1;
}
.text {
  margin-top: 12px;
  min-width: 0;
}
.row .text {
  margin-top: 8px;
}
.title {
  font-size: 16px;
  font-weight: 500;
  line-height: 22px;
}
.meta {
  font-size: 14px;
  color: var(--fg-2);
  line-height: 20px;
}
.link:hover {
  color: var(--fg);
}
</style>
