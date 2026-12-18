<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import TopBar from './components/TopBar.vue'
import Guide from './components/Guide.vue'
import Player from './components/Player.vue'
import ContextMenu from './components/ContextMenu.vue'
import Toasts from './components/Toasts.vue'
import SaveDialog from './components/SaveDialog.vue'
import DownloadDialog from './components/DownloadDialog.vue'
import ShortcutsDialog from './components/ShortcutsDialog.vue'
import OpenLinkDialog from './components/OpenLinkDialog.vue'
import Icon from './components/Icon.vue'
import Logo from './components/Logo.vue'
import { useSettings } from './stores/settings'
import { useLibrary } from './stores/library'
import { usePlayer } from './stores/player'
import { useUi } from './stores/ui'
import { api, onEvent } from './lib/api'

const settings = useSettings()
const lib = useLibrary()
const player = usePlayer()
const ui = useUi()
const route = useRoute()
const router = useRouter()
const topbar = ref<InstanceType<typeof TopBar> | null>(null)
const ready = ref(false)

const isWatch = computed(() => route.name === 'watch')
const isShorts = computed(() => route.name === 'shorts')
const showGuide = computed(() => !isWatch.value)
const guideMini = computed(() => !ui.guideOpen || !ui.wide || isShorts.value)
const playerTarget = computed(() => (player.watchSlot ? '#watch-player' : '#mini-video'))

onMounted(async () => {
  await Promise.all([settings.load(), lib.load(), ui.loadDownloads()])
  ready.value = true
})

onEvent('navigate', (path) => {
  if (path === '::back') router.back()
  else if (path === '::forward') router.forward()
  else if (path === '::focus-search') topbar.value?.focusSearch()
  else if (path === '::toggle-sidebar') ui.toggleGuide(route.name)
  else if (path === '::open-link') ui.openLinkOpen = true
  else if (path === '::shortcuts') ui.shortcutsOpen = true
  else router.push(path)
})

// Drop a YouTube link anywhere to open it.
async function onDrop(e: DragEvent): Promise<void> {
  const text = e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain')
  if (!text) return
  const r = await api.resolveUrl(text.split('\n')[0])
  if (!r) return
  if (r.kind === 'video') router.push({ name: 'watch', query: { v: r.id, ...(r.t ? { t: String(r.t) } : {}) } })
  else if (r.kind === 'channel') router.push(`/channel/${r.id}`)
  else if (r.kind === 'playlist') router.push({ name: 'playlist', query: { list: r.id } })
}
</script>

<template>
  <div class="app" @dragover.prevent @drop.prevent="onDrop">
    <TopBar ref="topbar" />
    <div class="body">
      <aside v-if="showGuide" class="side">
        <Guide :mini="guideMini" />
      </aside>
      <main id="main-scroll" class="main" :class="{ watch: isWatch }">
        <RouterView v-if="ready" v-slot="{ Component }">
          <KeepAlive :include="['Home', 'Search', 'Subscriptions', 'Explore', 'History']" :max="6">
            <component :is="Component" :key="route.name === 'watch' || route.name === 'shorts' ? route.name : route.fullPath" />
          </KeepAlive>
        </RouterView>
      </main>
    </div>

    <!-- drawer guide (watch page / narrow windows) -->
    <Transition name="drawer">
      <div v-if="ui.drawerOpen" class="drawer-bg" @mousedown.self="ui.drawerOpen = false">
        <div class="drawer">
          <div class="drawer-head" :class="{ fs: ui.fullscreen }">
            <button class="icon-btn" @click="ui.drawerOpen = false"><Icon name="menu" /></button>
            <RouterLink to="/" @click="ui.drawerOpen = false"><Logo /></RouterLink>
          </div>
          <Guide @navigate="ui.drawerOpen = false" />
        </div>
      </div>
    </Transition>

    <!-- mini player -->
    <div v-show="player.mini" class="mini-frame">
      <div id="mini-video" class="mini-video" />
      <div v-if="player.summary" class="mini-info">
        <div class="mi-title clamp-1">{{ player.summary.title }}</div>
        <div class="mi-ch clamp-1">
          {{ player.summary.channel?.name }}
          <template v-if="player.queue"> • {{ player.queue.title }} {{ player.queue.index + 1 }}/{{ player.queue.items.length }}</template>
        </div>
      </div>
    </div>

    <Teleport v-if="player.videoId" :to="playerTarget" defer>
      <Player :mini="player.mini" />
    </Teleport>

    <ContextMenu />
    <SaveDialog />
    <DownloadDialog />
    <ShortcutsDialog />
    <OpenLinkDialog />
    <Toasts />
  </div>
</template>

<style scoped>
.app {
  height: 100%;
  display: flex;
  flex-direction: column;
}
.body {
  flex: 1;
  display: flex;
  min-height: 0;
}
.side {
  flex: none;
  height: 100%;
}
.main {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  overflow-x: hidden;
  position: relative;
}
.drawer-bg {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  z-index: 900;
}
.drawer {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  background: var(--bg);
  display: flex;
  flex-direction: column;
}
.drawer-head {
  display: flex;
  align-items: center;
  gap: 8px;
  height: var(--topbar-h);
  padding: 0 16px 0 84px;
}
.drawer-head.fs {
  padding-left: 16px; /* no window buttons in full screen */
}
.drawer .guide {
  flex: 1;
}
.drawer-enter-active,
.drawer-leave-active {
  transition: opacity 0.2s;
}
.drawer-enter-active .drawer,
.drawer-leave-active .drawer {
  transition: transform 0.2s var(--ease);
}
.drawer-enter-from,
.drawer-leave-to {
  opacity: 0;
}
.drawer-enter-from .drawer,
.drawer-leave-to .drawer {
  transform: translateX(-100%);
}
.mini-frame {
  position: fixed;
  right: 16px;
  bottom: 16px;
  width: 400px;
  z-index: 800;
  background: var(--bg-elev);
  border-radius: 12px;
  overflow: hidden;
  box-shadow: 0 8px 40px rgba(0, 0, 0, 0.55);
}
.mini-video {
  width: 100%;
  aspect-ratio: 16 / 9;
  background: #000;
}
.mini-info {
  padding: 10px 14px 12px;
}
.mi-title {
  font-weight: 500;
  font-size: 14px;
}
.mi-ch {
  color: var(--fg-2);
  font-size: 12px;
  margin-top: 2px;
}
</style>
