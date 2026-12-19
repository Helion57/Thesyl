<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import Icon from './Icon.vue'
import Avatar from './Avatar.vue'
import { useLibrary } from '@/stores/library'

defineProps<{ mini?: boolean }>()
const emit = defineEmits<{ navigate: [] }>()
const route = useRoute()
const lib = useLibrary()
const showAllSubs = ref(false)

const main = [
  { to: '/', icon: 'home', label: 'Home' },
  { to: '/shorts', icon: 'shorts', label: 'Shorts' },
  { to: '/feed/subscriptions', icon: 'subscriptions', label: 'Subscriptions' }
]
const you = [
  { to: '/feed/history', icon: 'history', label: 'History' },
  { to: '/feed/playlists', icon: 'playlist', label: 'Playlists' },
  { to: '/playlist?list=WL', icon: 'watchLater', label: 'Watch later' },
  { to: '/playlist?list=LL', icon: 'likeOutline', label: 'Liked videos' },
  { to: '/feed/downloads', icon: 'download', label: 'Downloads' }
]
const explore = [
  { cat: 'Music', icon: 'music' },
  { cat: 'Gaming', icon: 'gaming' },
  { cat: 'News', icon: 'news' },
  { cat: 'Sports', icon: 'sports' },
  { cat: 'Learning', icon: 'learning' },
  { cat: 'Podcasts', icon: 'podcasts' }
]
const subs = computed(() => (showAllSubs.value ? lib.subscriptions : lib.subscriptions.slice(0, 7)))

function active(to: string): boolean {
  return route.fullPath === to || (to === '/shorts' && route.name === 'shorts')
}
</script>

<template>
  <nav v-if="mini" class="mini">
    <RouterLink v-for="i in main" :key="i.to" :to="i.to" class="mini-item" :class="{ active: active(i.to) }">
      <Icon :name="i.icon === 'home' && !active('/') ? 'homeOutline' : i.icon" />
      <span>{{ i.label }}</span>
    </RouterLink>
    <RouterLink to="/feed/library" class="mini-item" :class="{ active: active('/feed/library') }">
      <Icon name="person" />
      <span>You</span>
    </RouterLink>
    <RouterLink to="/feed/downloads" class="mini-item" :class="{ active: active('/feed/downloads') }">
      <Icon name="download" />
      <span>Downloads</span>
    </RouterLink>
  </nav>

  <nav v-else class="guide" @click="(e) => (e.target as HTMLElement).closest('a') && emit('navigate')">
    <section>
      <RouterLink v-for="i in main" :key="i.to" :to="i.to" class="item" :class="{ active: active(i.to) }">
        <Icon :name="i.icon === 'home' && !active('/') ? 'homeOutline' : i.icon" />
        <span>{{ i.label }}</span>
      </RouterLink>
    </section>
    <section>
      <RouterLink to="/feed/library" class="item head" :class="{ active: active('/feed/library') }">
        <span>You</span>
        <Icon name="chevronRight" :size="20" />
      </RouterLink>
      <RouterLink v-for="i in you" :key="i.to" :to="i.to" class="item" :class="{ active: active(i.to) }">
        <Icon :name="i.icon" />
        <span>{{ i.label }}</span>
      </RouterLink>
    </section>
    <section v-if="lib.subscriptions.length">
      <RouterLink to="/feed/channels" class="item head">
        <span>Subscriptions</span>
        <Icon name="chevronRight" :size="20" />
      </RouterLink>
      <RouterLink
        v-for="s in subs"
        :key="s.id"
        :to="`/channel/${s.id}`"
        class="item"
        :class="{ active: route.path.startsWith(`/channel/${s.id}`) }"
      >
        <Avatar :src="s.avatar" :name="s.name" :size="24" />
        <span class="ellipsis">{{ s.name }}</span>
      </RouterLink>
      <button v-if="lib.subscriptions.length > 7" class="item" @click="showAllSubs = !showAllSubs">
        <Icon :name="showAllSubs ? 'expandLess' : 'expandMore'" />
        <span>{{ showAllSubs ? 'Show fewer' : `Show ${lib.subscriptions.length - 7} more` }}</span>
      </button>
    </section>
    <section>
      <div class="title">Explore</div>
      <RouterLink
        v-for="e in explore"
        :key="e.cat"
        :to="`/feed/explore/${e.cat}`"
        class="item"
        :class="{ active: route.params.cat === e.cat }"
      >
        <Icon :name="e.icon" />
        <span>{{ e.cat }}</span>
      </RouterLink>
    </section>
    <section>
      <RouterLink to="/settings" class="item" :class="{ active: active('/settings') }">
        <Icon name="settings" />
        <span>Settings</span>
      </RouterLink>
    </section>
    <footer>
      Thesyl is a private YouTube client. No account, no tracking. Everything you do stays on this computer.
    </footer>
  </nav>
</template>

<style scoped>
.guide {
  width: var(--guide-w);
  padding: 0 12px 24px;
  overflow-y: auto;
  height: 100%;
}
section {
  padding: 12px 0;
  border-bottom: 1px solid var(--border);
}
.item {
  display: flex;
  align-items: center;
  gap: 24px;
  height: 40px;
  padding: 0 12px;
  border-radius: 10px;
  font-size: 14px;
  width: 100%;
  text-align: left;
}
.item:hover {
  background: var(--bg-hover);
}
.item.active {
  background: var(--bg-chip);
  font-weight: 500;
}
.item.head {
  font-size: 16px;
  font-weight: 600;
  gap: 8px;
}
.title {
  font-size: 16px;
  font-weight: 600;
  padding: 6px 12px 4px;
}
.ellipsis {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
footer {
  padding: 16px 12px;
  font-size: 12px;
  line-height: 18px;
  color: var(--fg-3);
}
.mini {
  width: var(--mini-guide-w);
  padding: 4px;
  display: flex;
  flex-direction: column;
}
.mini-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 16px 0 14px;
  border-radius: 10px;
  font-size: 10px;
}
.mini-item:hover {
  background: var(--bg-hover);
}
.mini-item.active span {
  font-weight: 600;
}
</style>
