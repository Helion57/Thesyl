<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { SPONSOR_CATEGORIES, type AppInfo, type HealthResult, type Settings, type SponsorAction } from '@shared/types'
import Icon from '@/components/Icon.vue'
import Modal from '@/components/Modal.vue'
import { api } from '@/lib/api'
import { useLibrary } from '@/stores/library'
import { useSettings } from '@/stores/settings'
import { useUi } from '@/stores/ui'

const route = useRoute()
const settings = useSettings()
const lib = useLibrary()
const ui = useUi()
const info = ref<AppInfo | null>(null)
const health = ref<HealthResult[] | null>(null)
const checking = ref(false)
const updating = ref(false)
const ytdlpMsg = ref('')
const importing = ref(false)
const confirmReset = ref(false)
const newKeyword = ref('')
const active = ref('general')

const SECTIONS = [
  { id: 'general', label: 'General', icon: 'settings' },
  { id: 'playback', label: 'Playback', icon: 'play' },
  { id: 'sponsorblock', label: 'SponsorBlock', icon: 'skip' },
  { id: 'feeds', label: 'Feeds and content', icon: 'home' },
  { id: 'privacy', label: 'Privacy and history', icon: 'shield' },
  { id: 'downloads', label: 'Downloads', icon: 'download' },
  { id: 'network', label: 'Connection', icon: 'link' },
  { id: 'data', label: 'Import and backup', icon: 'upload' },
  { id: 'about', label: 'About', icon: 'info' }
]

const REGIONS: [string, string][] = [
  ['US', 'United States'], ['GB', 'United Kingdom'], ['DE', 'Germany'], ['AT', 'Austria'], ['CH', 'Switzerland'], ['FR', 'France'],
  ['NL', 'Netherlands'], ['ES', 'Spain'], ['IT', 'Italy'], ['SE', 'Sweden'], ['NO', 'Norway'], ['DK', 'Denmark'], ['FI', 'Finland'],
  ['PL', 'Poland'], ['CA', 'Canada'], ['AU', 'Australia'], ['NZ', 'New Zealand'], ['IE', 'Ireland'], ['IN', 'India'], ['JP', 'Japan'],
  ['KR', 'South Korea'], ['BR', 'Brazil'], ['MX', 'Mexico'], ['ID', 'Indonesia'], ['MY', 'Malaysia'], ['SG', 'Singapore'], ['TH', 'Thailand'],
  ['PH', 'Philippines'], ['ZA', 'South Africa'], ['TR', 'Turkey']
]
const LANGS: [string, string][] = [
  ['en', 'English'], ['de', 'Deutsch'], ['fr', 'Français'], ['es', 'Español'], ['it', 'Italiano'], ['nl', 'Nederlands'], ['pt', 'Português'],
  ['sv', 'Svenska'], ['pl', 'Polski'], ['ja', '日本語'], ['ko', '한국어'], ['id', 'Bahasa Indonesia'], ['ms', 'Bahasa Melayu'], ['tr', 'Türkçe']
]
const CLIENTS: [Settings['preferredClient'], string][] = [
  ['auto', 'Automatic (recommended)'],
  ['VISIONOS', 'Vision Pro (recommended)'],
  ['VISIONOS_HLS', 'Vision Pro (HLS)'],
  ['ANDROID_VR', 'Android VR'],
  ['MWEB', 'Mobile web'],
  ['WEB_EMBEDDED', 'Embedded player'],
  ['IOS', 'iOS'],
  ['TV', 'TV'],
  ['ytdlp', 'yt-dlp']
]
const ACTIONS: [SponsorAction, string][] = [
  ['skip', 'Skip automatically'],
  ['manual', 'Show a skip button'],
  ['show', 'Show in seek bar'],
  ['off', 'Ignore']
]

const interests = ref<{ topics: string[]; lessChannels: { id: string; name: string }[]; hidden: number } | null>(null)
async function loadInterests(): Promise<void> {
  interests.value = await api.interests().catch(() => null)
}
async function resetRecs(): Promise<void> {
  await api.resetRecommendations()
  ui.hiddenIds = new Set()
  await loadInterests()
  ui.toast('Recommendations reset')
}
loadInterests()

function set<K extends keyof Settings>(key: K, value: Settings[K]): void {
  settings.update({ [key]: value } as Partial<Settings>)
}

function setCategory(id: string, action: SponsorAction): void {
  settings.update({ sponsorCategories: { ...settings.s.sponsorCategories, [id]: action } })
}

function addKeyword(): void {
  const k = newKeyword.value.trim()
  if (!k || settings.s.blockedKeywords.includes(k)) return
  set('blockedKeywords', [...settings.s.blockedKeywords, k])
  newKeyword.value = ''
}

async function runHealth(): Promise<void> {
  checking.value = true
  health.value = null
  try {
    health.value = await api.health()
  } finally {
    checking.value = false
  }
}

async function doUpdateYtdlp(): Promise<void> {
  updating.value = true
  ytdlpMsg.value = ''
  try {
    ytdlpMsg.value = await api.updateYtdlp()
    info.value = await api.appInfo()
  } catch (e) {
    ytdlpMsg.value = e instanceof Error ? e.message : String(e)
  } finally {
    updating.value = false
  }
}

async function chooseDir(): Promise<void> {
  const d = await api.chooseDownloadDir()
  if (d) {
    await settings.load()
    info.value = await api.appInfo()
  }
}

async function doImport(): Promise<void> {
  importing.value = true
  try {
    const r = await api.importFile()
    if (r) {
      ui.toast(r.message, undefined, 6000)
      await lib.load()
    }
  } catch (e) {
    ui.toast(`Import failed: ${e instanceof Error ? e.message : String(e)}`, undefined, 6000)
  } finally {
    importing.value = false
  }
}

async function doExport(): Promise<void> {
  const path = await api.exportBackup()
  if (path) ui.toast(`Backup saved to ${path}`, undefined, 6000)
}

async function doReset(): Promise<void> {
  await api.resetAll()
  await lib.load()
  confirmReset.value = false
  ui.toast('Thesyl data cleared')
}

function jump(id: string): void {
  active.value = id
  document.getElementById(`s-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

onMounted(async () => {
  document.title = 'Settings - Thesyl'
  info.value = await api.appInfo()
  const h = route.hash.replace('#', '')
  if (h) {
    await nextTick()
    jump(h)
    if (h === 'health') runHealth()
  }
})
</script>

<template>
  <div class="settings">
    <nav class="toc">
      <h1>Settings</h1>
      <button v-for="s in SECTIONS" :key="s.id" class="toc-item" :class="{ active: active === s.id }" @click="jump(s.id)">
        <Icon :name="s.icon" :size="20" /> {{ s.label }}
      </button>
    </nav>

    <div class="body">
      <section id="s-general">
        <h2>General</h2>
        <div class="row">
          <div class="label">Appearance<small>Follow your system or pick one</small></div>
          <div class="seg">
            <button :class="{ on: settings.s.theme === 'system' }" @click="set('theme', 'system')">System</button>
            <button :class="{ on: settings.s.theme === 'dark' }" @click="set('theme', 'dark')">Dark</button>
            <button :class="{ on: settings.s.theme === 'light' }" @click="set('theme', 'light')">Light</button>
          </div>
        </div>
        <div class="row">
          <div class="label">Location<small>Changes trending, Explore and search results</small></div>
          <select class="input sel" :value="settings.s.region" @change="set('region', ($event.target as HTMLSelectElement).value)">
            <option v-for="[c, n] in REGIONS" :key="c" :value="c">{{ n }}</option>
          </select>
        </div>
        <div class="row">
          <div class="label">Content language<small>Language of titles and dates YouTube sends</small></div>
          <select class="input sel" :value="settings.s.language" @change="set('language', ($event.target as HTMLSelectElement).value)">
            <option v-for="[c, n] in LANGS" :key="c" :value="c">{{ n }}</option>
          </select>
        </div>
        <div class="row">
          <div class="label">Keyboard shortcuts<small>Same keys as YouTube: K, J, L, F, T, I, M, C and more</small></div>
          <button class="btn" @click="ui.shortcutsOpen = true"><Icon name="keyboard" :size="20" /> Show shortcuts</button>
        </div>
      </section>

      <section id="s-playback">
        <h2>Playback</h2>
        <div class="row">
          <div class="label">Preferred quality</div>
          <select class="input sel" :value="settings.s.quality" @change="set('quality', ($event.target as HTMLSelectElement).value as Settings['quality'])">
            <option value="auto">Auto (adapts to your connection)</option>
            <option value="2160">2160p (4K)</option>
            <option value="1440">1440p</option>
            <option value="1080">1080p</option>
            <option value="720">720p</option>
            <option value="480">480p</option>
            <option value="360">360p</option>
          </select>
        </div>
        <div class="row">
          <div class="label">Default speed</div>
          <select class="input sel" :value="settings.s.playbackRate" @change="set('playbackRate', Number(($event.target as HTMLSelectElement).value))">
            <option v-for="r in [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3]" :key="r" :value="r">{{ r === 1 ? 'Normal' : r + 'x' }}</option>
          </select>
        </div>
        <button class="row toggle" @click="set('autoplay', !settings.s.autoplay)">
          <div class="label">Autoplay next video<small>Plays the next video in the queue or from Up next</small></div>
          <span class="switch" :class="{ on: settings.s.autoplay }" />
        </button>
        <button class="row toggle" @click="set('theaterMode', !settings.s.theaterMode)">
          <div class="label">Start in theater mode</div>
          <span class="switch" :class="{ on: settings.s.theaterMode }" />
        </button>
        <button class="row toggle" @click="set('audioOnly', !settings.s.audioOnly)">
          <div class="label">Audio only by default<small>Saves bandwidth, good for music and podcasts</small></div>
          <span class="switch" :class="{ on: settings.s.audioOnly }" />
        </button>
        <button class="row toggle" @click="set('autoPip', !settings.s.autoPip)">
          <div class="label">Picture-in-picture when you leave the app<small>A floating, resizable window keeps the video on top of other apps</small></div>
          <span class="switch" :class="{ on: settings.s.autoPip }" />
        </button>
        <button class="row toggle" @click="set('hoverPreview', !settings.s.hoverPreview)">
          <div class="label">Preview videos on hover<small>Rest the pointer on a thumbnail to play a short clip with sound. Uses a little extra data.</small></div>
          <span class="switch" :class="{ on: settings.s.hoverPreview }" />
        </button>
        <div v-if="settings.s.hoverPreview" class="row">
          <div class="label">Preview volume<small>{{ Math.round(settings.s.previewVolume * 100) }}%. Previews stay silent while a video is playing.</small></div>
          <input
            class="range"
            type="range"
            min="0"
            max="1"
            step="0.05"
            :value="settings.s.previewVolume"
            @input="set('previewVolume', +($event.target as HTMLInputElement).value)"
          />
        </div>
        <button class="row toggle" @click="set('persistSession', !settings.s.persistSession)">
          <div class="label">Remember the YouTube session<small>Looks like one returning visitor, which means far fewer "are you a bot?" checks. Turn off to start anonymous every launch.</small></div>
          <span class="switch" :class="{ on: settings.s.persistSession }" />
        </button>
        <button class="row toggle" @click="set('captionsAuto', !settings.s.captionsAuto)">
          <div class="label">Always show captions</div>
          <span class="switch" :class="{ on: settings.s.captionsAuto }" />
        </button>
        <div class="row">
          <div class="label">Caption language<small>Two-letter code, for example en or de. Empty uses the video's default.</small></div>
          <input class="input sel" :value="settings.s.captionsLang" placeholder="Default" @change="set('captionsLang', ($event.target as HTMLInputElement).value.trim())" />
        </div>
      </section>

      <section id="s-sponsorblock">
        <h2>SponsorBlock</h2>
        <p class="intro">Community-made segments that let you skip sponsors, intros and other filler. Only a short hash of the video ID is sent, so SponsorBlock can't tell which video you watch.</p>
        <button class="row toggle" @click="set('sponsorblock', !settings.s.sponsorblock)">
          <div class="label">Use SponsorBlock</div>
          <span class="switch" :class="{ on: settings.s.sponsorblock }" />
        </button>
        <template v-if="settings.s.sponsorblock">
          <div v-for="c in SPONSOR_CATEGORIES" :key="c.id" class="row">
            <div class="label cat"><span class="dot" :style="{ background: c.color }" /> {{ c.label }}</div>
            <select class="input sel" :value="settings.s.sponsorCategories[c.id] ?? c.defaultAction" @change="setCategory(c.id, ($event.target as HTMLSelectElement).value as SponsorAction)">
              <option v-for="[a, l] in ACTIONS" :key="a" :value="a">{{ l }}</option>
            </select>
          </div>
        </template>
        <button class="row toggle" @click="set('ryd', !settings.s.ryd)">
          <div class="label">Show dislikes<small>Estimated counts from Return YouTube Dislike</small></div>
          <span class="switch" :class="{ on: settings.s.ryd }" />
        </button>
        <button class="row toggle" @click="set('dearrow', !settings.s.dearrow)">
          <div class="label">DeArrow<small>Replaces clickbait titles and thumbnails with community ones</small></div>
          <span class="switch" :class="{ on: settings.s.dearrow }" />
        </button>
      </section>

      <section id="s-feeds">
        <h2>Feeds and content</h2>
        <button class="row toggle" @click="set('hideShorts', !settings.s.hideShorts)">
          <div class="label">Hide Shorts</div>
          <span class="switch" :class="{ on: settings.s.hideShorts }" />
        </button>
        <button class="row toggle" @click="set('hideWatchedInFeeds', !settings.s.hideWatchedInFeeds)">
          <div class="label">Hide videos you've watched</div>
          <span class="switch" :class="{ on: settings.s.hideWatchedInFeeds }" />
        </button>
        <button class="row toggle" @click="set('hideComments', !settings.s.hideComments)">
          <div class="label">Hide comments</div>
          <span class="switch" :class="{ on: settings.s.hideComments }" />
        </button>
        <button class="row toggle" @click="set('hideRelated', !settings.s.hideRelated)">
          <div class="label">Hide Up next suggestions<small>Keeps the watch page about the one video</small></div>
          <span class="switch" :class="{ on: settings.s.hideRelated }" />
        </button>
        <button class="row toggle" @click="set('notifyNewVideos', !settings.s.notifyNewVideos)">
          <div class="label">Notify me about new videos<small>Checks your subscriptions every 30 minutes while Thesyl is open</small></div>
          <span class="switch" :class="{ on: settings.s.notifyNewVideos }" />
        </button>
        <div class="block">
          <div class="label">Hidden channels<small>Never shown in Home, Search, Subscriptions or Up next</small></div>
          <div v-if="!settings.s.blockedChannels.length" class="muted small">None. Use "Don't recommend channel" in any video menu.</div>
          <div class="tags">
            <span v-for="b in settings.s.blockedChannels" :key="b.id" class="tag">
              <RouterLink :to="`/channel/${b.id}`">{{ b.name }}</RouterLink>
              <button @click="set('blockedChannels', settings.s.blockedChannels.filter((x) => x.id !== b.id))"><Icon name="close" :size="16" /></button>
            </span>
          </div>
        </div>
        <div class="block">
          <div class="label">Hidden keywords<small>Videos whose titles contain these words are hidden</small></div>
          <div class="kw">
            <input v-model="newKeyword" class="input" placeholder="Add a word or phrase" @keydown.enter="addKeyword" />
            <button class="btn" :disabled="!newKeyword.trim()" @click="addKeyword">Add</button>
          </div>
          <div class="tags">
            <span v-for="k in settings.s.blockedKeywords" :key="k" class="tag">
              {{ k }}
              <button @click="set('blockedKeywords', settings.s.blockedKeywords.filter((x) => x !== k))"><Icon name="close" :size="16" /></button>
            </span>
          </div>
        </div>
      </section>

      <section id="s-privacy">
        <h2>Privacy and history</h2>
        <p class="intro">Thesyl has no account and sends no analytics. Your subscriptions, history and playlists are stored only in a file on this computer.</p>
        <button class="row toggle" @click="set('historyPaused', !settings.s.historyPaused)">
          <div class="label">Pause watch history</div>
          <span class="switch" :class="{ on: settings.s.historyPaused }" />
        </button>
        <button class="row toggle" @click="set('searchHistory', !settings.s.searchHistory)">
          <div class="label">Remember searches</div>
          <span class="switch" :class="{ on: settings.s.searchHistory }" />
        </button>
        <div class="row">
          <div class="label">Manage history</div>
          <RouterLink to="/feed/history" class="btn">Open watch history</RouterLink>
        </div>
      </section>

      <section id="s-downloads">
        <h2>Downloads</h2>
        <div class="row">
          <div class="label">Save downloads to<small class="path">{{ info?.downloadDir }}</small></div>
          <button class="btn" @click="chooseDir"><Icon name="folder" :size="20" /> Change</button>
        </div>
        <div class="row">
          <div class="label">
            yt-dlp
            <small>{{ info?.ytdlp ? 'Installed. Used for downloads and as a backup when YouTube changes something.' : 'Not found. Press Update to install it.' }}</small>
            <small v-if="ytdlpMsg" class="msg">{{ ytdlpMsg }}</small>
          </div>
          <button class="btn" :disabled="updating" @click="doUpdateYtdlp"><Icon name="refresh" :size="20" :class="{ spin: updating }" /> {{ updating ? 'Updating...' : 'Update yt-dlp' }}</button>
        </div>
        <div class="row">
          <div class="label">ffmpeg<small>{{ info?.ffmpeg ? 'Found. Downloads can be merged into a single high quality file.' : 'Not found. Downloads are limited to 720p single files. On Mac: brew install ffmpeg' }}</small></div>
          <Icon :name="info?.ffmpeg ? 'checkCircle' : 'info'" />
        </div>
      </section>

      <section id="s-network">
        <h2>Connection</h2>
        <div class="row">
          <div class="label">Proxy<small>For example socks5://127.0.0.1:9050 for Tor, or http://host:port. Empty uses your system's settings.</small></div>
          <input class="input wide" :value="settings.s.proxy" placeholder="No proxy" @change="set('proxy', ($event.target as HTMLInputElement).value.trim())" />
        </div>
        <div class="row">
          <div class="label">Video source<small>Automatic tries several YouTube clients and falls back on its own.</small></div>
          <select class="input sel" :value="settings.s.preferredClient" @change="set('preferredClient', ($event.target as HTMLSelectElement).value as Settings['preferredClient'])">
            <option v-for="[c, l] in CLIENTS" :key="c" :value="c">{{ l }}</option>
          </select>
        </div>
        <div class="row">
          <div class="label">Invidious instance (optional)<small>Last-resort fallback for playback, for example https://yewtu.be</small></div>
          <input class="input wide" :value="settings.s.invidiousInstance" placeholder="Not used" @change="set('invidiousInstance', ($event.target as HTMLInputElement).value.trim())" />
        </div>
        <div id="s-health" class="block">
          <div class="row flat">
            <div class="label">Connection check<small>Tests search, video info and every playback source</small></div>
            <button class="btn" :disabled="checking" @click="runHealth"><Icon name="refresh" :size="20" :class="{ spin: checking }" /> {{ checking ? 'Checking...' : 'Run check' }}</button>
          </div>
          <div v-if="health" class="health">
            <div v-for="h in health" :key="h.name" class="h-row">
              <Icon :name="h.ok ? 'checkCircle' : 'close'" :size="18" :class="h.ok ? 'ok' : 'bad'" />
              <b>{{ h.name }}</b>
              <span class="muted">{{ h.detail }}</span>
              <span class="ms">{{ h.ms }} ms</span>
            </div>
          </div>
        </div>
      </section>

      <section id="s-data">
        <h2>Import and backup</h2>
        <p class="intro">
          Bring your subscriptions, history and playlists from Google Takeout, FreeTube, NewPipe, Invidious, an OPML file or a Thesyl backup. Importing adds to what you have; it never deletes anything.
        </p>
        <div class="row">
          <div class="label">Import<small>{{ lib.subscriptions.length }} subscriptions and {{ lib.playlists.length }} playlists right now</small></div>
          <button class="btn primary" :disabled="importing" @click="doImport"><Icon name="upload" :size="20" /> {{ importing ? 'Importing...' : 'Choose file' }}</button>
        </div>
        <div class="row">
          <div class="label">Export backup<small>One JSON file with everything. FreeTube and Thesyl can both read it.</small></div>
          <button class="btn" @click="doExport"><Icon name="download" :size="20" /> Export</button>
        </div>
        <div class="row">
          <div class="label">Clear all data<small>Removes subscriptions, history, playlists and caches. Settings and downloads stay.</small></div>
          <button class="btn danger" @click="confirmReset = true"><Icon name="delete" :size="20" /> Clear</button>
        </div>
      </section>

      <section id="s-interests">
        <h2>Recommendations</h2>
        <p class="muted small">Your feed is ranked on this computer from your history, likes, searches and subscriptions. Nothing is sent anywhere.</p>
        <div v-if="interests?.topics.length" class="row">
          <div class="label">
            What it thinks you like
            <small>{{ interests.topics.join(' • ') }}</small>
          </div>
        </div>
        <div v-else class="row"><div class="label">Still learning<small>Watch a few videos and it will start to adapt.</small></div></div>
        <div v-if="interests && (interests.hidden || interests.lessChannels.length)" class="row">
          <div class="label">
            Your corrections
            <small>{{ interests.hidden }} hidden videos<template v-if="interests.lessChannels.length"> • less of {{ interests.lessChannels.map((c) => c.name).join(', ') }}</template></small>
          </div>
        </div>
        <div class="row">
          <div class="label">Reset recommendations<small>Forgets "Not interested" choices and the topics it searched for. History and subscriptions stay.</small></div>
          <button class="btn" @click="resetRecs">Reset</button>
        </div>
      </section>

      <section id="s-about">
        <h2>About</h2>
        <div class="about">
          <div class="app-icon"><Icon name="play" :size="36" /></div>
          <div>
            <b>Thesyl {{ info?.version }}</b>
            <div class="muted small">A private YouTube client for Mac, Windows and Linux. No Google account, no ads, no tracking.</div>
            <div class="muted small">Data folder: {{ info?.dataDir }}</div>
          </div>
        </div>
        <p class="muted small credits">
          Built with youtubei.js, BgUtils, Shaka Player, yt-dlp, SponsorBlock, Return YouTube Dislike and DeArrow. Inspired by FreeTube and NewPipe.
        </p>
      </section>
    </div>

    <Modal v-if="confirmReset" title="Clear all Thesyl data?" :width="440" @close="confirmReset = false">
      <p class="muted">This removes your {{ lib.subscriptions.length }} subscriptions, your watch history and all playlists. Export a backup first if you might want them back.</p>
      <div class="modal-btns">
        <button class="btn" @click="confirmReset = false">Cancel</button>
        <button class="btn danger" @click="doReset">Clear everything</button>
      </div>
    </Modal>
  </div>
</template>

<style scoped>
.settings {
  display: flex;
  gap: 32px;
  max-width: 1100px;
  margin: 0 auto;
  padding: 24px;
}
.toc {
  width: 220px;
  flex-shrink: 0;
  position: sticky;
  top: 24px;
  align-self: flex-start;
}
.toc h1 {
  font-size: 24px;
  font-weight: 700;
  margin: 0 0 16px 12px;
}
.toc-item {
  display: flex;
  align-items: center;
  gap: 14px;
  width: 100%;
  height: 40px;
  padding: 0 12px;
  border-radius: 10px;
  font-size: 14px;
  text-align: left;
}
.toc-item:hover {
  background: var(--bg-hover);
}
.toc-item.active {
  background: var(--bg-hover);
  font-weight: 500;
}
.body {
  flex: 1;
  min-width: 0;
}
section {
  padding-bottom: 24px;
  margin-bottom: 24px;
  border-bottom: 1px solid var(--border);
  scroll-margin-top: 16px;
}
h2 {
  font-size: 20px;
  font-weight: 700;
  margin: 0 0 8px;
}
.intro {
  color: var(--fg-2);
  font-size: 14px;
  line-height: 20px;
  margin: 0 0 8px;
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  width: 100%;
  padding: 12px 0;
  text-align: left;
}
.row.flat {
  padding: 0;
}
.row.toggle {
  cursor: pointer;
}
.label {
  display: flex;
  flex-direction: column;
  font-size: 15px;
  min-width: 0;
}
.label small {
  color: var(--fg-2);
  font-size: 13px;
  margin-top: 3px;
  line-height: 18px;
}
.label .msg {
  color: var(--fg);
}
.label.cat {
  flex-direction: row;
  align-items: center;
  gap: 10px;
}
.dot {
  width: 12px;
  height: 12px;
  border-radius: 3px;
}
.path {
  word-break: break-all;
}
.sel {
  width: 240px;
  flex-shrink: 0;
}
.wide {
  width: 320px;
  flex-shrink: 0;
}
.seg {
  display: flex;
  background: var(--bg-hover);
  border-radius: 18px;
  padding: 3px;
}
.seg button {
  height: 30px;
  padding: 0 14px;
  border-radius: 15px;
  font-size: 14px;
}
.seg button.on {
  background: var(--bg-chip-active);
  color: var(--fg-chip-active);
}
.block {
  padding: 12px 0;
}
.small {
  font-size: 13px;
}
.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
}
.tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 32px;
  padding: 0 6px 0 12px;
  border-radius: 16px;
  background: var(--bg-chip);
  font-size: 14px;
}
.tag button {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
}
.tag button:hover {
  background: var(--bg-chip-hover);
}
.kw {
  display: flex;
  gap: 8px;
  margin-top: 10px;
  max-width: 480px;
}
.health {
  margin-top: 12px;
  border: 1px solid var(--border);
  border-radius: 12px;
  overflow: hidden;
}
.h-row {
  display: grid;
  grid-template-columns: 24px 180px 1fr auto;
  gap: 10px;
  align-items: center;
  padding: 10px 14px;
  font-size: 14px;
  border-bottom: 1px solid var(--border);
}
.h-row:last-child {
  border-bottom: 0;
}
.h-row .muted {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ok {
  color: #2ba640;
}
.bad {
  color: #ff4e45;
}
.ms {
  color: var(--fg-3);
  font-size: 12px;
}
.btn.danger {
  color: #ff4e45;
}
.spin {
  animation: spin 1s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.about {
  display: flex;
  gap: 16px;
  align-items: center;
}
.app-icon {
  width: 64px;
  height: 64px;
  border-radius: 16px;
  background: linear-gradient(135deg, #ff3b30, #ff7a3d);
  color: #fff;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}
.credits {
  margin-top: 16px;
  line-height: 18px;
}
.modal-btns {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
}
</style>
