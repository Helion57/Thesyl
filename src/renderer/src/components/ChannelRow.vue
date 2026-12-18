<script setup lang="ts">
import type { ChannelItem } from '@shared/types'
import Avatar from './Avatar.vue'
import Icon from './Icon.vue'
import SubscribeButton from './SubscribeButton.vue'
defineProps<{ channel: ChannelItem }>()
</script>

<template>
  <div class="channel-row">
    <RouterLink :to="`/channel/${channel.id}`" class="avatar-wrap">
      <Avatar :src="channel.avatar" :name="channel.name" :size="136" />
    </RouterLink>
    <RouterLink :to="`/channel/${channel.id}`" class="text">
      <div class="name">
        {{ channel.name }}
        <Icon v-if="channel.verified" name="checkCircle" :size="14" />
      </div>
      <div class="meta">{{ [channel.handle, channel.subscribers, channel.videoCount].filter(Boolean).join(' • ') }}</div>
      <div v-if="channel.description" class="meta clamp-2">{{ channel.description }}</div>
    </RouterLink>
    <SubscribeButton :channel="{ id: channel.id, name: channel.name, avatar: channel.avatar }" />
  </div>
</template>

<style scoped>
.channel-row {
  display: flex;
  align-items: center;
  gap: 16px;
}
.avatar-wrap {
  width: 360px;
  max-width: 45%;
  display: flex;
  justify-content: center;
  flex: none;
}
.text {
  flex: 1;
  min-width: 0;
}
.name {
  font-size: 18px;
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
}
.meta {
  color: var(--fg-2);
  font-size: 12px;
  line-height: 18px;
}
</style>
