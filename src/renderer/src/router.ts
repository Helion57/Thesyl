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

// Scroll memory for the main scroll container: restore on back/forward.
const positions = new Map<string, number>()
let popped = false
window.addEventListener('popstate', () => (popped = true))

export function scroller(): HTMLElement | null {
  return document.getElementById('main-scroll')
}

router.beforeEach((_to, from) => {
  const el = scroller()
  if (el) positions.set(from.fullPath, el.scrollTop)
})

router.afterEach((to) => {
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
