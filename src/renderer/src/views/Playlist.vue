<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { PlaylistDetails, VideoItem } from '@shared/types'
import Icon from '@/components/Icon.vue'
import Modal from '@/components/Modal.vue'
import VideoRow from '@/components/VideoRow.vue'
import { useInfinite } from '@/composables'
import { api, plain } from '@/lib/api'
import { LIKED, WATCH_LATER, useLibrary } from '@/stores/library'
import { usePlayer } from '@/stores/player'
import { useUi } from '@/stores/ui'
import { clock } from '@/lib/format'

const route = useRoute()
const router = useRouter()
const lib = useLibrary()
const player = usePlayer()
const ui = useUi()

const id = computed(() => String(route.query.list ?? ''))
const local = computed(() => lib.playlists.find((p) => p.id === id.value) ?? null)
const remote = ref<PlaylistDetails | null>(null)
const error = ref<string | null>(null)
const loading = ref(false)
const editOpen = ref(false)
const editName = ref('')
const editDesc = ref('')
const sentinel = ref<HTMLElement | null>(null)
const dragFrom = ref<number | null>(null)
const dragOver = ref<number | null>(null)
const filter = ref('')

const special = computed(() => id.value === WATCH_LATER || id.value === LIKED)
const title = computed(() => local.value?.name ?? remote.value?.title ?? '')
const videos = computed<VideoItem[]>(() => local.value?.videos ?? remote.value?.items ?? [])
const shown = computed(() => {
  const q = filter.value.trim().toLowerCase()
  if (!q) return videos.value.map((v, i) => ({ v, i }))
  return videos.value
    .map((v, i) => ({ v, i }))
    .filter(({ v }) => v.title.toLowerCase().includes(q) || v.channel?.name.toLowerCase().includes(q))
})
const cover = computed(() => {
  const first = videos.value[0]
  return remote.value?.thumbnail || (first ? `https://i.ytimg.com/vi/${first.id}/hqdefault.jpg` : '')
})
const totalTime = computed(() => {
  const s = videos.value.reduce((a, v) => a + (v.durationSec ?? 0), 0)
  return s ? clock(s) : ''
})
const isSaved = computed(() => lib.saved.some((p) => p.id === id.value))

async function load(): Promise<void> {
  remote.value = null
  error.value = null
  filter.value = ''
  if (!id.value) return
  if (!lib.playlists.length) await lib.reloadPlaylists()
  if (local.value) {
    document.title = `${local.value.name} - Opentube`
    return
  }
  loading.value = true
  try {
    remote.value = await api.playlist(id.value)
    document.title = `${remote.value.title} - Opentube`
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}

async function more(): Promise<void> {
  const r = remote.value
  if (!r?.continuation || loading.value) return
  loading.value = true
  try {
    const next = await api.playlistContinuation(r.continuation)
    const seen = new Set(r.items.map((v) => v.id))
    r.items.push(...next.items.filter((v) => !seen.has(v.id)))
    r.continuation = next.continuation
  } catch {
    r.continuation = undefined
  } finally {
    loading.value = false
  }
}
useInfinite(sentinel, more)

function play(index = 0, shuffle = false): void {
  if (!videos.value.length) return
  player.shuffle = shuffle
  player.playQueue({ title: title.value, playlistId: id.value, local: !!local.value, items: plain(videos.value) }, shuffle ? Math.floor(Math.random() * videos.value.length) : index)
}

function openEdit(): void {
  if (!local.value) return
  editName.value = local.value.name
  editDesc.value = local.value.description ?? ''
  editOpen.value = true
}

async function saveEdit(): Promise<void> {
  if (!local.value || !editName.value.trim()) return
  await api.renamePlaylist(local.value.id, editName.value.trim(), editDesc.value.trim())
  await lib.reloadPlaylists()
  editOpen.value = false
}

async function remove(): Promise<void> {
  if (!local.value || special.value) return
  const name = local.value.name
  await api.deletePlaylist(local.value.id)
  await lib.reloadPlaylists()
  ui.toast(`Deleted ${name}`)
  router.replace('/feed/playlists')
}

async function removeVideo(v: VideoItem): Promise<void> {
  if (!local.value) return
  const pid = local.value.id
  await lib.removeFrom(pid, v.id)
  ui.toast(`Removed from ${title.value}`, { label: 'Undo', run: () => lib.addTo(pid, v, true) })
}

async function drop(to: number): Promise<void> {
  const from = dragFrom.value
  dragFrom.value = null
  dragOver.value = null
  if (!local.value || from === null || from === to) return
  // Optimistic reorder so the list does not jump.
  const list = local.value.videos
  const [x] = list.splice(from, 1)
  list.splice(to, 0, x)
  await api.movePlaylistItem(local.value.id, from, to)
  await lib.reloadPlaylists()
}

function share(): void {
  api.copyText(`https://www.youtube.com/playlist?list=${id.value}`)
  ui.toast('Link copied to clipboard')
}

function moreMenu(e: MouseEvent): void {
  const items = [] as { label: string; icon: string; run: () => void; danger?: boolean }[]
  if (local.value) {
    items.push({ label: 'Edit name and description', icon: 'edit', run: openEdit })
    if (!special.value) items.push({ label: 'Delete playlist', icon: 'delete', run: remove, danger: true })
  } else {
    items.push({ label: 'Copy link', icon: 'link', run: share })
    items.push({ label: 'Open on youtube.com', icon: 'openNew', run: () => api.openExternal(`https://www.youtube.com/playlist?list=${id.value}`) })
  }
  ui.openMenu(e, items)
}

function toggleSave(): void {
  const r = remote.value
  if (!r) return
  lib.toggleSaved({ id: r.id, title: r.title, thumbnail: cover.value, channel: r.channel?.name, videoCount: r.videoCount })
}

watch(id, load, { immediate: true })
</script>

<template>
  <div class="playlist-page">
    <div v-if="error" class="page-narrow"><div class="error-box">{{ error }}</div></div>
    <div v-else-if="!local && !remote" class="spinner" />
    <div v-else class="layout">
      <aside class="hero">
        <div class="bg" :style="{ backgroundImage: cover ? `url(${cover})` : undefined }" />
        <div class="hero-inner">
          <button class="cover" :disabled="!videos.length" @click="play(0)">
            <img v-if="cover" :src="cover" alt="" />
            <div v-else class="cover-empty"><Icon :name="id === LIKED ? 'like' : id === WATCH_LATER ? 'watchLater' : 'playlist'" :size="48" /></div>
            <div v-if="videos.length" class="cover-play"><Icon name="play" /> PLAY ALL</div>
          </button>
          <h1>{{ title }}</h1>
          <RouterLink v-if="remote?.channel?.id" :to="`/channel/${remote.channel.id}`" class="owner">{{ remote.channel.name }}</RouterLink>
          <div v-else-if="local" class="owner">{{ special ? 'Private' : 'Local playlist' }}</div>
          <div class="meta">
            <span>{{ remote?.videoCount ?? `${videos.length} videos` }}</span>
            <span v-if="remote?.views"> • {{ remote.views }}</span>
            <span v-if="remote?.updated"> • {{ remote.updated }}</span>
            <span v-if="local && totalTime"> • {{ totalTime }}</span>
          </div>
          <div class="hero-btns">
            <button v-if="remote" class="round" :class="{ on: isSaved }" :title="isSaved ? 'Remove from library' : 'Save playlist'" @click="toggleSave">
              <Icon :name="isSaved ? 'bookmark' : 'bookmarkOutline'" :size="22" />
            </button>
            <button v-if="local" class="round" title="Edit" @click="openEdit"><Icon name="edit" :size="22" /></button>
            <button v-if="remote" class="round" title="Share" @click="share"><Icon name="share" :size="22" /></button>
            <button class="round" title="More" @click="moreMenu"><Icon name="moreVert" :size="22" /></button>
          </div>
          <div class="play-btns">
            <button class="big light" :disabled="!videos.length" @click="play(0)"><Icon name="play" /> Play all</button>
            <button class="big" :disabled="!videos.length" @click="play(0, true)"><Icon name="shuffle" /> Shuffle</button>
          </div>
          <p v-if="local?.description || remote?.description" class="desc">{{ local?.description || remote?.description }}</p>
        </div>
      </aside>

      <section class="list">
        <div v-if="videos.length > 12" class="filter">
          <Icon name="search" :size="20" />
          <input v-model="filter" placeholder="Search in this playlist" />
        </div>
        <div v-if="!videos.length && !loading" class="empty">
          <Icon name="playlist" :size="64" />
          <p>No videos in this playlist yet.</p>
        </div>
        <div
          v-for="{ v, i } in shown"
          :key="v.id + i"
          class="item"
          :class="{ over: dragOver === i, dragging: dragFrom === i }"
          :draggable="!!local && !filter"
          @dragstart="dragFrom = i"
          @dragover.prevent="dragOver = i"
          @dragleave="dragOver === i && (dragOver = null)"
          @drop.prevent="drop(i)"
          @dragend="(dragFrom = null), (dragOver = null)"
        >
          <div class="idx">
            <Icon v-if="local && !filter" name="drag" :size="20" class="grip" />
            <span>{{ i + 1 }}</span>
          </div>
          <div class="row-wrap" @click.capture="player.shuffle = false">
            <VideoRow
              :video="v"
              size="medium"
              :query="{ list: id }"
              :removable="!!local"
              :extra-menu="local ? [{ label: `Remove from ${title}`, icon: 'delete', run: () => removeVideo(v) }] : []"
              @remove="removeVideo(v)"
            />
          </div>
        </div>
        <div v-if="loading && remote" class="spinner small" />
        <div ref="sentinel" style="height: 1px" />
      </section>
    </div>

    <Modal v-if="editOpen" title="Edit playlist" :width="440" @close="editOpen = false">
      <label class="field">
        <span>Name</span>
        <input v-model="editName" class="input" maxlength="150" :disabled="special" @keydown.enter="saveEdit" />
      </label>
      <label class="field">
        <span>Description</span>
        <textarea v-model="editDesc" class="input" rows="4" maxlength="5000" />
      </label>
      <div class="modal-btns">
        <button class="btn" @click="editOpen = false">Cancel</button>
        <button class="btn primary" :disabled="!editName.trim()" @click="saveEdit">Save</button>
      </div>
    </Modal>
  </div>
</template>

<style scoped>
.layout {
  display: flex;
  gap: 24px;
  padding: 24px;
  max-width: 1600px;
  margin: 0 auto;
  align-items: flex-start;
}
.hero {
  position: sticky;
  top: 24px;
  width: 360px;
  flex-shrink: 0;
  border-radius: 16px;
  overflow: hidden;
  color: #fff;
  min-height: calc(100vh - 104px);
}
.bg {
  position: absolute;
  inset: -40px;
  background-size: cover;
  background-position: center;
  filter: blur(40px) saturate(1.4);
  transform: scale(1.2);
  background-color: #444;
}
.bg::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(to bottom, rgba(0, 0, 0, 0.25), rgba(0, 0, 0, 0.75));
}
.hero-inner {
  position: relative;
  padding: 24px;
}
.cover {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 16 / 9;
  border-radius: 12px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.1);
}
.cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.cover-empty {
  height: 100%;
  display: grid;
  place-items: center;
  opacity: 0.7;
}
.cover-play {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  background: rgba(0, 0, 0, 0.6);
  font-weight: 500;
  opacity: 0;
  transition: opacity 0.15s;
}
.cover:hover .cover-play {
  opacity: 1;
}
h1 {
  font-size: 28px;
  line-height: 36px;
  font-weight: 700;
  margin: 20px 0 12px;
  word-break: break-word;
}
.owner {
  font-weight: 500;
  font-size: 14px;
  display: block;
}
.meta {
  font-size: 12px;
  opacity: 0.75;
  margin-top: 6px;
}
.hero-btns {
  display: flex;
  gap: 8px;
  margin-top: 16px;
}
.round {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.12);
  display: grid;
  place-items: center;
  color: #fff;
}
.round:hover,
.round.on {
  background: rgba(255, 255, 255, 0.22);
}
.play-btns {
  display: flex;
  gap: 8px;
  margin-top: 16px;
}
.big {
  flex: 1;
  height: 40px;
  border-radius: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-weight: 500;
  background: rgba(255, 255, 255, 0.15);
  color: #fff;
}
.big.light {
  background: #fff;
  color: #0f0f0f;
}
.big:disabled {
  opacity: 0.5;
}
.desc {
  font-size: 14px;
  line-height: 20px;
  margin-top: 16px;
  white-space: pre-wrap;
  opacity: 0.9;
}
.list {
  flex: 1;
  min-width: 0;
}
.filter {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  height: 40px;
  border-radius: 20px;
  background: var(--bg-hover);
  color: var(--fg-2);
  margin-bottom: 12px;
  max-width: 420px;
}
.filter input {
  flex: 1;
  background: transparent;
  border: 0;
  outline: none;
  color: var(--fg);
}
.item {
  display: flex;
  align-items: center;
  border-radius: 12px;
  padding: 4px 8px 4px 0;
  border-top: 2px solid transparent;
}
.item:hover {
  background: var(--bg-hover);
}
.item.over {
  border-top-color: var(--accent);
}
.item.dragging {
  opacity: 0.4;
}
.idx {
  width: 40px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--fg-2);
  font-size: 14px;
}
.grip {
  display: none;
  cursor: grab;
}
.item:hover .grip {
  display: block;
}
.item:hover .grip + span {
  display: none;
}
.row-wrap {
  flex: 1;
  min-width: 0;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 14px;
  font-size: 13px;
  color: var(--fg-2);
}
.field .input {
  width: 100%;
  resize: vertical;
}
.modal-btns {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.spinner.small {
  margin: 16px auto;
}
@media (max-width: 1000px) {
  .layout {
    flex-direction: column;
  }
  .hero {
    position: relative;
    top: 0;
    width: 100%;
    min-height: 0;
  }
}
</style>
