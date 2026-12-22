import { ref } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'home', component: () => import('./views/Home.vue') },
    { path: '/results', name: 'search', component: () => import('./views/Search.vue') },
    { path: '/watch', name: 'watch', component: () => import('./views/Watch.vue') },
    { path: '/shorts/:id?', name: 'shorts', component: () => import('./views/Shorts.vue') },
    { path: '/channel/:id/:tab?', name: 'channel', component: () => import('./views/Channel.vue') },
    { path: '/playlist', name: 'playlist', component: () => import('./views/Playlist.vue') },
    { path: '/feed/subscriptions', name: 'subscriptions', component: () => import('./views/Subscriptions.vue') },
    { path: '/feed/channels', name: 'channels', component: () => import('./views/Channels.vue') },
    { path: '/feed/history', name: 'history', component: () => import('./views/History.vue') },
    { path: '/feed/library', name: 'library', component: () => import('./views/Library.vue') },
    { path: '/feed/playlists', name: 'playlists', component: () => import('./views/Playlists.vue') },
    { path: '/feed/downloads', name: 'downloads', component: () => import('./views/Downloads.vue') },
    { path: '/feed/explore/:cat', name: 'explore', component: () => import('./views/Explore.vue') },
    { path: '/settings', name: 'settings', component: () => import('./views/Settings.vue') },
    { path: '/:rest(.*)*', redirect: '/' }
  ]
})

/** Ticks every time you go to Home on purpose (not with Back), even if you are already on it. */
export const homeVisits = ref(0)

// Scroll memory for the main scroll container: restore on back/forward.
const positions = new Map<string, number>()
let popped = false
// Ask the router's own history, which tells us before it navigates. A second `popstate` listener on the
// window runs after the navigation has already finished, so Back looked like a fresh visit.
router.options.history.listen(() => (popped = true))

export function scroller(): HTMLElement | null {
  return document.getElementById('main-scroll')
}

router.beforeEach((_to, from) => {
  const el = scroller()
  if (el) positions.set(from.fullPath, el.scrollTop)
})

router.afterEach((to) => {
  if (to.name === 'home' && !popped) homeVisits.value++
  const restore = popped ? (positions.get(to.fullPath) ?? 0) : 0
  popped = false
  const apply = (tries: number): void => {
    const el = scroller()
    if (!el) return
    el.scrollTop = restore
    if (restore && Math.abs(el.scrollTop - restore) > 2 && tries > 0) setTimeout(() => apply(tries - 1), 80)
  }
  requestAnimationFrame(() => apply(12))
})
