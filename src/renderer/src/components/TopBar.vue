<script setup lang="ts">
const isMac = /Mac/.test(navigator.userAgent)
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Icon from './Icon.vue'
import Logo from './Logo.vue'
import Avatar from './Avatar.vue'
import { api } from '@/lib/api'
import { useUi } from '@/stores/ui'
import { useSettings } from '@/stores/settings'
import { published } from '@/lib/format'

const ui = useUi()
const settings = useSettings()
const route = useRoute()
const router = useRouter()
const query = ref('')
const focused = ref(false)
const suggestions = ref<string[]>([])
const history = ref<string[]>([])
const sel = ref(-1)
const input = ref<HTMLInputElement | null>(null)
const bellOpen = ref(false)

const activeDownloads = computed(() => ui.downloads.filter((d) => d.status === 'downloading').length)

watch(
  () => route.query.search_query,
  (q) => {
    if (route.name === 'search') query.value = String(q ?? '')
  },
  { immediate: true }
)

let timer: ReturnType<typeof setTimeout> | null = null
watch(query, (q) => {
  sel.value = -1
  if (timer) clearTimeout(timer)
  if (!q.trim()) {
    suggestions.value = []
    return
  }
  timer = setTimeout(async () => {
    try {
      suggestions.value = await api.suggestions(q)
    } catch {
      suggestions.value = []
    }
  }, 150)
})

const dropdown = computed(() => {
  if (!query.value.trim()) return history.value.slice(0, 12).map((t) => ({ text: t, history: true }))
  const hist = history.value.filter((h) => h.toLowerCase().startsWith(query.value.toLowerCase())).slice(0, 3)
  return [...hist.map((t) => ({ text: t, history: true })), ...suggestions.value.filter((s) => !hist.includes(s)).map((t) => ({ text: t, history: false }))].slice(0, 12)
})

async function onFocus(): Promise<void> {
  focused.value = true
  history.value = await api.searchHistory()
}

function onBlur(): void {
  setTimeout(() => (focused.value = false), 150)
}

async function submit(text?: string): Promise<void> {
  const q = (text ?? (sel.value >= 0 ? dropdown.value[sel.value]?.text : query.value) ?? '').trim()
  if (!q) return
  query.value = q
  focused.value = false
  input.value?.blur()
  // Pasted YouTube links open directly.
  if (/^(https?:\/\/)?(www\.|m\.)?(youtube\.com|youtu\.be)\//.test(q)) {
    const r = await api.resolveUrl(q)
    if (r?.kind === 'video') return void router.push({ name: 'watch', query: { v: r.id, ...(r.t ? { t: String(r.t) } : {}) } })
    if (r?.kind === 'channel') return void router.push(`/channel/${r.id}`)
    if (r?.kind === 'playlist') return void router.push({ name: 'playlist', query: { list: r.id } })
  }
  api.addSearchHistory(q)
  router.push({ name: 'search', query: { search_query: q } })
}

function key(e: KeyboardEvent): void {
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    sel.value = Math.min(dropdown.value.length - 1, sel.value + 1)
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    sel.value = Math.max(-1, sel.value - 1)
  } else if (e.key === 'Escape') {
    input.value?.blur()
  }
}

async function removeHistory(t: string): Promise<void> {
  history.value = history.value.filter((h) => h !== t)
  await api.clearSearchHistory()
  for (const h of [...history.value].reverse()) await api.addSearchHistory(h)
}

function toggleGuide(): void {
  ui.toggleGuide(route.name)
}

function focusSearch(): void {
  nextTick(() => input.value?.focus())
}
defineExpose({ focusSearch })

onMounted(() => {
  window.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(t.tagName) && !t.isContentEditable) {
      e.preventDefault()
      input.value?.focus()
    }
  })
})
</script>

<template>
  <header class="topbar drag" :class="{ fullscreen: ui.fullscreen }">
    <div class="left">
      <div v-if="isMac" class="traffic" />
      <button class="icon-btn no-drag" title="Menu" @click="toggleGuide"><Icon name="menu" /></button>
      <RouterLink to="/" class="no-drag logo-link" title="Thesyl Home"><Logo /></RouterLink>
      <div class="nav no-drag">
        <button class="icon-btn small" title="Back (⌘[)" @click="router.back()"><Icon name="chevronLeft" :size="22" /></button>
        <button class="icon-btn small" title="Forward (⌘])" @click="router.forward()"><Icon name="chevronRight" :size="22" /></button>
      </div>
    </div>

    <div class="center no-drag">
      <form class="search" :class="{ focused }" @submit.prevent="submit()">
        <div class="field">
          <Icon v-if="focused" name="search" :size="20" class="lead" />
          <input
            ref="input"
            v-model="query"
            placeholder="Search"
            spellcheck="false"
            autocomplete="off"
            @focus="onFocus"
            @blur="onBlur"
            @keydown="key"
          />
          <button v-if="query" type="button" class="icon-btn clear" @click="query = ''"><Icon name="close" :size="20" /></button>
        </div>
        <button class="go" type="submit" title="Search"><Icon name="search" /></button>
        <div v-if="focused && dropdown.length" class="dropdown">
          <div
            v-for="(d, i) in dropdown"
            :key="d.text + d.history"
            class="sug"
            :class="{ sel: i === sel }"
            @mousedown.prevent="submit(d.text)"
          >
            <Icon :name="d.history ? 'history' : 'search'" :size="20" />
            <span class="t">{{ d.text }}</span>
            <button v-if="d.history" class="rm" @mousedown.stop.prevent="removeHistory(d.text)">Remove</button>
          </div>
        </div>
      </form>
    </div>

    <div class="right no-drag">
      <RouterLink to="/feed/downloads" class="icon-btn dl" title="Downloads">
        <Icon name="download" />
        <span v-if="activeDownloads" class="dot">{{ activeDownloads }}</span>
      </RouterLink>
      <div class="bell-wrap">
        <button class="icon-btn" title="New from your subscriptions" @click="bellOpen = !bellOpen">
          <Icon name="bell" />
          <span v-if="ui.newVideos.length" class="dot">{{ ui.newVideos.length > 9 ? '9+' : ui.newVideos.length }}</span>
        </button>
        <div v-if="bellOpen" class="bell" @mouseleave="bellOpen = false">
          <div class="bell-head">
            New from your subscriptions
            <button class="btn small ghost" @click="ui.newVideos = []">Clear</button>
          </div>
          <div v-if="!ui.newVideos.length" class="muted pad">Nothing new yet. Thesyl checks every 30 minutes.</div>
          <RouterLink
            v-for="v in ui.newVideos"
            :key="v.id"
            :to="{ name: 'watch', query: { v: v.id } }"
            class="bell-item"
            @click="bellOpen = false"
          >
            <Avatar v-if="v.type === 'video'" :src="v.channel?.avatar" :name="v.channel?.name" :size="40" />
            <div class="bt">
              <div class="clamp-2">{{ v.type === 'video' ? v.title : '' }}</div>
              <div class="muted small">{{ v.type === 'video' ? published(v) : '' }}</div>
            </div>
            <img v-if="v.type === 'video'" :src="v.thumbnail" class="bthumb" />
          </RouterLink>
        </div>
      </div>
      <RouterLink to="/settings" class="icon-btn" title="Settings (⌘,)"><Icon name="settings" /></RouterLink>
      <button class="icon-btn" :title="settings.theme === 'dark' ? 'Light theme' : 'Dark theme'" @click="settings.update({ theme: settings.theme === 'dark' ? 'light' : 'dark' })">
        <Icon name="moon" :size="22" />
      </button>
    </div>
  </header>
</template>

<style scoped>
.topbar {
  height: var(--topbar-h);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px 0 8px;
  background: var(--bg);
  position: relative;
  z-index: 50;
  gap: 16px;
}
.left {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}
.traffic {
  width: 72px;
}
.fullscreen .traffic {
  width: 0;
}
.logo-link {
  padding: 8px 8px 8px 12px;
}
.nav {
  display: flex;
  margin-left: 4px;
}
.icon-btn.small {
  width: 32px;
  height: 32px;
}
.center {
  flex: 0 1 720px;
  min-width: 0;
}
.search {
  display: flex;
  position: relative;
}
.field {
  flex: 1;
  display: flex;
  align-items: center;
  height: 40px;
  border: 1px solid var(--border-input);
  border-right: 0;
  border-radius: 40px 0 0 40px;
  background: var(--bg-input);
  padding: 0 4px 0 16px;
  min-width: 0;
}
.focused .field {
  border-color: #1c62b9;
  margin-left: -32px;
  padding-left: 12px;
  box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.3);
}
.lead {
  margin-right: 8px;
  color: var(--fg);
}
input {
  flex: 1;
  border: 0;
  outline: none;
  background: transparent;
  font-size: 16px;
  min-width: 0;
}
.clear {
  width: 36px;
  height: 36px;
}
.go {
  width: 64px;
  height: 40px;
  border: 1px solid var(--border-input);
  border-radius: 0 40px 40px 0;
  background: var(--bg-chip);
  display: flex;
  align-items: center;
  justify-content: center;
}
.go:hover {
  background: var(--bg-chip-hover);
}
.dropdown {
  position: absolute;
  top: 44px;
  left: -32px;
  right: 64px;
  background: var(--bg-menu);
  border-radius: 12px;
  padding: 16px 0;
  box-shadow: var(--shadow);
  border: 1px solid var(--border);
}
.sug {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 0 16px;
  height: 32px;
  font-size: 16px;
  font-weight: 500;
  cursor: default;
}
.sug.sel,
.sug:hover {
  background: var(--bg-hover);
}
.sug .t {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.rm {
  color: #3ea6ff;
  font-size: 13px;
  opacity: 0;
}
.sug:hover .rm {
  opacity: 1;
}
.right {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}
.dl,
.bell-wrap {
  position: relative;
}
.dot {
  position: absolute;
  top: 4px;
  right: 2px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 8px;
  background: #cc0000;
  color: #fff;
  font-size: 11px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 2px solid var(--bg);
}
.bell {
  position: absolute;
  right: 0;
  top: 44px;
  width: 480px;
  max-height: 70vh;
  overflow-y: auto;
  background: var(--bg-menu);
  border-radius: 12px;
  box-shadow: var(--shadow);
  border: 1px solid var(--border);
}
.bell-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 8px 8px 16px;
  border-bottom: 1px solid var(--border);
  font-size: 16px;
}
.bell-item {
  display: flex;
  gap: 12px;
  padding: 12px 16px;
  align-items: flex-start;
}
.bell-item:hover {
  background: var(--bg-hover);
}
.bt {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  line-height: 20px;
}
.bthumb {
  width: 86px;
  aspect-ratio: 16/9;
  object-fit: cover;
  border-radius: 4px;
}
.pad {
  padding: 24px 16px;
}
.small {
  font-size: 12px;
}
@media (max-width: 900px) {
  .nav,
  .logo-link .word {
    display: none;
  }
}
</style>
