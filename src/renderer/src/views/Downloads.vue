<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { AppInfo, DownloadEntry } from '@shared/types'
import Icon from '@/components/Icon.vue'
import { api } from '@/lib/api'
import { timeAgo } from '@/lib/format'
import { useUi, type MenuItem } from '@/stores/ui'

const ui = useUi()
const info = ref<AppInfo | null>(null)
const tab = ref<'all' | 'video' | 'audio'>('all')

const active = computed(() => ui.downloads.filter((d) => d.status === 'queued' || d.status === 'downloading'))
const finished = computed(() =>
  ui.downloads
    .filter((d) => d.status !== 'queued' && d.status !== 'downloading')
    .filter((d) => tab.value === 'all' || d.format === tab.value)
    .sort((a, b) => b.createdAt - a.createdAt)
)

function statusText(d: DownloadEntry): string {
  if (d.status === 'queued') return 'Waiting...'
  if (d.status === 'downloading') return [`${Math.round(d.progress * 100)}%`, d.speed, d.eta ? `${d.eta} left` : ''].filter(Boolean).join(' • ')
  if (d.status === 'error') return d.error || 'Download failed'
  if (d.status === 'cancelled') return 'Cancelled'
  return `${d.format === 'audio' ? 'Audio' : d.quality === 'best' ? 'Video' : d.quality + 'p'} • ${timeAgo(d.createdAt) || 'just now'}`
}

async function remove(d: DownloadEntry, deleteFile: boolean): Promise<void> {
  await api.removeDownload(d.id, deleteFile)
  ui.toast(deleteFile ? 'Download deleted' : 'Removed from list')
}

function menu(e: MouseEvent, d: DownloadEntry): void {
  const items: MenuItem[] = []
  if (d.status === 'done') {
    items.push({ label: 'Show in Finder', icon: 'folder', run: () => api.revealDownload(d.id) })
    items.push({ label: 'Watch online instead', icon: 'openNew', run: () => window.location.assign(`#/watch?v=${d.video.id}`) })
  }
  if (d.status === 'error' || d.status === 'cancelled')
    items.push({ label: 'Try again', icon: 'refresh', run: () => api.download(JSON.parse(JSON.stringify(d.video)), d.format, d.quality) })
  items.push({ label: 'Remove from list', icon: 'close', run: () => remove(d, false) })
  if (d.status === 'done') items.push({ label: 'Delete file', icon: 'delete', run: () => remove(d, true), danger: true })
  ui.openMenu(e, items)
}

onMounted(async () => {
  document.title = 'Downloads - Opentube'
  ui.loadDownloads()
  info.value = await api.appInfo()
})
</script>

<template>
  <div class="page-narrow">
    <h1 class="page-title">Downloads</h1>
    <div v-if="info && !info.ytdlp" class="error-box">
      Downloads need yt-dlp, which wasn't found. Go to <RouterLink to="/settings#downloads">Settings</RouterLink> and press Update yt-dlp.
    </div>
    <p v-if="info" class="muted where">
      Saving to <b>{{ info.downloadDir }}</b>
      <RouterLink to="/settings#downloads" class="change">Change</RouterLink>
    </p>

    <section v-if="active.length">
      <h2 class="section-title">In progress</h2>
      <div v-for="d in active" :key="d.id" class="dl">
        <img :src="d.video.thumbnail" class="thumb" alt="" />
        <div class="text">
          <div class="title clamp-2">{{ d.video.title }}</div>
          <div class="muted small">{{ d.video.channel?.name }}</div>
          <div class="progress"><div class="fill" :style="{ width: d.progress * 100 + '%' }" /></div>
          <div class="muted small">{{ statusText(d) }}</div>
        </div>
        <button class="icon-btn" title="Cancel" @click="api.cancelDownload(d.id)"><Icon name="close" /></button>
      </div>
    </section>

    <section>
      <div class="chips">
        <button class="chip" :class="{ active: tab === 'all' }" @click="tab = 'all'">All</button>
        <button class="chip" :class="{ active: tab === 'video' }" @click="tab = 'video'">Videos</button>
        <button class="chip" :class="{ active: tab === 'audio' }" @click="tab = 'audio'">Audio</button>
      </div>
      <div v-if="!finished.length && !active.length" class="empty">
        <Icon name="download" :size="64" />
        <p>Videos you download show up here, ready to watch offline.</p>
      </div>
      <div v-for="d in finished" :key="d.id" class="dl" :class="{ failed: d.status !== 'done' }">
        <RouterLink v-if="d.status === 'done'" :to="{ name: 'watch', query: { v: d.video.id, local: d.id } }" class="thumb-link">
          <img :src="d.video.thumbnail" class="thumb" alt="" />
          <span class="badge"><Icon :name="d.format === 'audio' ? 'headphones' : 'download'" :size="14" /></span>
        </RouterLink>
        <img v-else :src="d.video.thumbnail" class="thumb" alt="" />
        <div class="text">
          <RouterLink v-if="d.status === 'done'" :to="{ name: 'watch', query: { v: d.video.id, local: d.id } }" class="title clamp-2">{{ d.video.title }}</RouterLink>
          <div v-else class="title clamp-2">{{ d.video.title }}</div>
          <div class="muted small">{{ d.video.channel?.name }}</div>
          <div class="small" :class="d.status === 'error' ? 'err' : 'muted'">{{ statusText(d) }}</div>
        </div>
        <button class="icon-btn" @click="menu($event, d)"><Icon name="moreVert" /></button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.where {
  font-size: 13px;
  margin-bottom: 16px;
}
.where b {
  color: var(--fg);
  font-weight: 500;
  word-break: break-all;
}
.change {
  color: #3ea6ff;
  margin-left: 8px;
}
section {
  margin-bottom: 24px;
}
.dl {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 8px;
  border-radius: 12px;
}
.dl:hover {
  background: var(--bg-hover);
}
.thumb-link {
  position: relative;
  flex-shrink: 0;
}
.thumb {
  width: 200px;
  aspect-ratio: 16 / 9;
  object-fit: cover;
  border-radius: 8px;
  flex-shrink: 0;
  background: var(--skeleton);
}
.failed .thumb {
  opacity: 0.5;
}
.badge {
  position: absolute;
  right: 6px;
  bottom: 6px;
  background: rgba(0, 0, 0, 0.8);
  color: #fff;
  border-radius: 4px;
  padding: 2px 4px;
  display: flex;
}
.text {
  flex: 1;
  min-width: 0;
}
.title {
  font-size: 16px;
  font-weight: 500;
  line-height: 22px;
  margin-bottom: 4px;
}
.small {
  font-size: 13px;
}
.err {
  color: #ff6b6b;
}
.progress {
  height: 4px;
  border-radius: 2px;
  background: var(--bg-hover);
  margin: 8px 0 6px;
  overflow: hidden;
}
.fill {
  height: 100%;
  background: var(--accent);
  transition: width 0.3s;
}
</style>
