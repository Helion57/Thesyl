<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { ChannelDetails, ChannelSort, ChannelTab, FeedItem } from '@shared/types'
import Avatar from '@/components/Avatar.vue'
import Icon from '@/components/Icon.vue'
import FeedGrid from '@/components/FeedGrid.vue'
import Modal from '@/components/Modal.vue'
import SubscribeButton from '@/components/SubscribeButton.vue'
import { api } from '@/lib/api'
import { setShortsQueue } from '@/lib/shortsQueue'
import { useUi } from '@/stores/ui'
import { useSettings } from '@/stores/settings'

const route = useRoute()
const router = useRouter()
const ui = useUi()
const settings = useSettings()
const ch = ref<ChannelDetails | null>(null)
const error = ref<string | null>(null)
const items = ref<FeedItem[]>([])
const cont = ref<string | undefined>()
const loading = ref(false)
const sort = ref<ChannelSort>('latest')
const aboutOpen = ref(false)
const searchOpen = ref(false)
const searchQ = ref('')
const searching = ref(false)

const id = computed(() => String(route.params.id))
const tab = computed<ChannelTab | 'search'>(() => (route.params.tab as ChannelTab) || ch.value?.tabs[0] || 'videos')
const TAB_LABEL: Record<string, string> = { videos: 'Videos', shorts: 'Shorts', streams: 'Live', playlists: 'Playlists', podcasts: 'Podcasts' }
const blocked = computed(() => settings.s.blockedChannels.some((b) => b.id === ch.value?.id))

async function loadChannel(): Promise<void> {
  ch.value = null
  error.value = null
  items.value = []
  try {
    ch.value = await api.channel(id.value)
    document.title = `${ch.value.name} - Opentube`
    if (ch.value.id !== id.value) router.replace(`/channel/${ch.value.id}${route.params.tab ? '/' + route.params.tab : ''}`)
    else loadTab()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  }
}

async function loadTab(): Promise<void> {
  if (!ch.value) return
  loading.value = true
  items.value = []
  cont.value = undefined
  try {
    const r = searching.value && searchQ.value ? await api.channelSearch(ch.value.id, searchQ.value) : await api.channelTab(ch.value.id, tab.value as ChannelTab, sort.value)
    items.value = r.items
    cont.value = r.continuation
    if (tab.value === 'shorts') setShortsQueue(r.items.filter((i) => i.type === 'video') as never)
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}

async function more(): Promise<void> {
  if (!cont.value || loading.value) return
  loading.value = true
  try {
    const r = await api.continuation(cont.value)
    const seen = new Set(items.value.map((i) => i.id))
    items.value.push(...r.items.filter((i) => !seen.has(i.id)))
    cont.value = r.continuation
  } catch {
    cont.value = undefined
  } finally {
    loading.value = false
  }
}

function setSort(s: ChannelSort): void {
  sort.value = s
  loadTab()
}

function doSearch(): void {
  if (!searchQ.value.trim()) return
  searching.value = true
  loadTab()
}

function goTab(t: string): void {
  searching.value = false
  searchOpen.value = false
  sort.value = 'latest'
  router.push(`/channel/${id.value}/${t}`)
}

async function toggleBlock(): Promise<void> {
  if (!ch.value) return
  const c = ch.value
  const list = blocked.value
    ? settings.s.blockedChannels.filter((b) => b.id !== c.id)
    : [...settings.s.blockedChannels, { id: c.id, name: c.name }]
  await settings.update({ blockedChannels: list })
  ui.toast(blocked.value ? `${c.name} is hidden from your feeds` : `${c.name} is visible again`)
}

watch(id, loadChannel, { immediate: true })
watch(() => route.params.tab, () => ch.value && loadTab())
</script>

<template>
  <div class="channel">
    <div v-if="error && !ch" class="page-narrow"><div class="error-box">{{ error }}</div></div>
    <template v-if="ch">
      <div class="inner">
        <div v-if="ch.banner" class="banner" :style="{ backgroundImage: `url(${ch.banner})` }" />
        <div class="header">
          <Avatar :src="ch.avatar" :name="ch.name" :size="160" />
          <div class="info">
            <h1>{{ ch.name }} <Icon v-if="ch.verified" name="checkCircle" :size="20" /></h1>
            <div class="meta">
              <b v-if="ch.handle">{{ ch.handle }}</b>
              <span v-if="ch.subscribers"> • {{ ch.subscribers }}</span>
              <span v-if="ch.videoCount"> • {{ ch.videoCount }}</span>
            </div>
            <button v-if="ch.description" class="about-line clamp-1" @click="aboutOpen = true">
              {{ ch.description.split('\n')[0] }} <span class="more">...more</span>
            </button>
            <div class="links">
              <a v-if="ch.links?.[0]" :href="ch.links[0].url" target="_blank" class="link">{{ ch.links[0].url.replace(/^https?:\/\/(www\.)?/, '') }}</a>
              <button v-if="(ch.links?.length ?? 0) > 1" class="muted" @click="aboutOpen = true">and {{ ch.links!.length - 1 }} more links</button>
            </div>
            <div class="btns">
              <SubscribeButton :channel="{ id: ch.id, name: ch.name, avatar: ch.avatar }" />
              <button class="btn" @click="toggleBlock"><Icon name="block" :size="20" /> {{ blocked ? 'Unblock' : 'Hide from feeds' }}</button>
              <button class="btn" @click="api.openExternal(`https://www.youtube.com/channel/${ch.id}`)"><Icon name="openNew" :size="20" /></button>
            </div>
          </div>
        </div>
        <div class="tabs">
          <button v-for="t in ch.tabs" :key="t" class="tab" :class="{ active: tab === t && !searching }" @click="goTab(t)">{{ TAB_LABEL[t] }}</button>
          <div class="tab-search" :class="{ open: searchOpen }">
            <button class="icon-btn" @click="searchOpen = !searchOpen"><Icon name="search" /></button>
            <input v-if="searchOpen" v-model="searchQ" class="sin" placeholder="Search" autofocus @keydown.enter="doSearch" />
          </div>
        </div>
      </div>
      <div class="content">
        <div v-if="(tab === 'videos' || tab === 'shorts' || tab === 'streams') && !searching" class="chips">
          <button class="chip" :class="{ active: sort === 'latest' }" @click="setSort('latest')">Latest</button>
          <button class="chip" :class="{ active: sort === 'popular' }" @click="setSort('popular')">Popular</button>
          <button class="chip" :class="{ active: sort === 'oldest' }" @click="setSort('oldest')">Oldest</button>
        </div>
        <div v-if="!loading && !items.length && !error" class="empty"><p>This channel has nothing here.</p></div>
        <FeedGrid :items="items" :loading="loading" :has-more="!!cont" hide-channel :shorts-shelf="false" :min-width="tab === 'shorts' ? 200 : 300" @more="more" />
      </div>
      <Modal v-if="aboutOpen" title="About" :width="560" @close="aboutOpen = false">
        <div class="about">
          <div class="desc">{{ ch.description }}</div>
          <template v-if="ch.links?.length">
            <h3>Links</h3>
            <a v-for="l in ch.links" :key="l.url" :href="l.url" target="_blank" class="lrow">
              <b>{{ l.title }}</b>
              <span class="link">{{ l.url.replace(/^https?:\/\//, '') }}</span>
            </a>
          </template>
          <h3>Channel details</h3>
          <div v-if="ch.handle" class="drow"><Icon name="person" :size="20" /> {{ ch.handle }}</div>
          <div v-if="ch.subscribers" class="drow"><Icon name="subscriptions" :size="20" /> {{ ch.subscribers }}</div>
          <div v-if="ch.videoCount" class="drow"><Icon name="playlist" :size="20" /> {{ ch.videoCount }}</div>
          <div v-if="ch.totalViews" class="drow"><Icon name="explore" :size="20" /> {{ ch.totalViews }}</div>
          <div v-if="ch.joined" class="drow"><Icon name="info" :size="20" /> {{ ch.joined }}</div>
          <div v-if="ch.country" class="drow"><Icon name="explore" :size="20" /> {{ ch.country }}</div>
        </div>
      </Modal>
    </template>
    <div v-else-if="!error" class="spinner" />
  </div>
</template>

<style scoped>
.inner {
  max-width: 1284px;
  margin: 0 auto;
  padding: 0 24px;
}
.banner {
  margin-top: 16px;
  aspect-ratio: 6.2 / 1;
  border-radius: 16px;
  background-size: cover;
  background-position: center;
}
.header {
  display: flex;
  gap: 24px;
  align-items: center;
  margin: 24px 0 8px;
}
.info {
  min-width: 0;
}
h1 {
  font-size: 36px;
  font-weight: 700;
  margin: 0 0 8px;
  display: flex;
  align-items: center;
  gap: 8px;
}
.meta {
  color: var(--fg-2);
  font-size: 14px;
}
.meta b {
  color: var(--fg);
  font-weight: 500;
}
.about-line {
  color: var(--fg-2);
  margin-top: 8px;
  max-width: 600px;
  text-align: left;
}
.about-line .more {
  color: var(--fg);
  font-weight: 500;
}
.links {
  margin-top: 6px;
  display: flex;
  gap: 8px;
  font-size: 14px;
}
.link {
  color: #3ea6ff;
}
.btns {
  display: flex;
  gap: 8px;
  margin-top: 16px;
}
.tabs {
  display: flex;
  align-items: center;
  gap: 24px;
  border-bottom: 1px solid var(--border);
  margin-top: 8px;
}
.tab {
  height: 48px;
  font-size: 16px;
  font-weight: 500;
  color: var(--fg-2);
  border-bottom: 2px solid transparent;
}
.tab:hover {
  color: var(--fg);
  border-bottom-color: var(--fg-3);
}
.tab.active {
  color: var(--fg);
  border-bottom-color: var(--fg);
}
.tab-search {
  display: flex;
  align-items: center;
}
.tab-search.open {
  border-bottom: 1px solid var(--fg);
}
.sin {
  background: transparent;
  border: 0;
  outline: none;
  width: 220px;
  height: 36px;
}
.content {
  max-width: 1284px;
  margin: 0 auto;
  padding: 0 24px 48px;
}
.about .desc {
  white-space: pre-wrap;
  line-height: 20px;
  margin-bottom: 16px;
}
h3 {
  font-size: 18px;
  margin: 20px 0 12px;
}
.lrow {
  display: flex;
  flex-direction: column;
  padding: 6px 0;
}
.drow {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 8px 0;
}
</style>
