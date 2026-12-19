import { app, BrowserWindow, ipcMain, Menu, Notification, protocol, session, shell } from 'electron'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import type { OpentubeApi, OpentubeEvents } from '@shared/api'
import { createHandlers, defaultDownloadDir } from './handlers'
import { store } from './store'
import { setFetchImpl } from './net'
import { configureClient } from './youtube/client'
import { configureStreams, userAgentForStreamClient } from './youtube/streams'
import { shutdownPoToken } from './youtube/potoken'
import { configureTools } from './services/ytdlp'
import { subscriptionFeed } from './youtube/api'
import { applyProxy, NET_PARTITION } from './proxy'
import { log } from './log'

app.setName('Thesyl')
// Thesyl was called Opentube. Keep using the old data folder so nobody loses subscriptions or history.
{
  const legacy = join(app.getPath('appData'), 'Opentube')
  if (existsSync(legacy) && !existsSync(join(app.getPath('appData'), 'Thesyl'))) app.setPath('userData', legacy)
}
// Lets a test instance run beside the real app without touching its data.
if ((process.env.THESYL_USER_DATA ?? process.env.OPENTUBE_USER_DATA)) app.setPath('userData', (process.env.THESYL_USER_DATA ?? process.env.OPENTUBE_USER_DATA) as string)

protocol.registerSchemesAsPrivileged([
  { scheme: 'ot-media', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } }
])

let win: BrowserWindow | null = null

function emit<K extends keyof OpentubeEvents>(event: K, payload: OpentubeEvents[K]): void {
  win?.webContents.send(`ot:event:${event}`, payload)
}

function navigate(path: string): void {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  emit('navigate', path)
}

function youTubePath(url: string): string | null {
  try {
    const u = new URL(url)
    const host = u.hostname.replace(/^www\.|^m\./, '')
    if (host === 'youtu.be') return `/watch?v=${u.pathname.slice(1)}`
    if (host !== 'youtube.com') return null
    if (u.pathname === '/watch') return `/watch?v=${u.searchParams.get('v')}${u.searchParams.get('t') ? `&t=${parseInt(u.searchParams.get('t')!, 10)}` : ''}`
    const s = u.pathname.match(/^\/shorts\/([\w-]{11})/)
    if (s) return `/shorts/${s[1]}`
    if (u.pathname === '/playlist') return `/playlist?list=${u.searchParams.get('list')}`
    const c = u.pathname.match(/^\/(channel\/UC[\w-]{22}|@[^/]+)/)
    if (c) return `/channel/${c[1].replace('channel/', '')}`
    if (u.pathname === '/results') return `/results?search_query=${encodeURIComponent(u.searchParams.get('search_query') ?? '')}`
    if (u.pathname.startsWith('/hashtag/')) return `/results?search_query=${encodeURIComponent('#' + u.pathname.split('/')[2])}`
    return null
  } catch {
    return null
  }
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 760,
    minHeight: 520,
    show: false,
    title: 'Thesyl',
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 16, y: 20 } }
      : { autoHideMenuBar: true, icon: join(__dirname, '../../build/icon.png') }),
    backgroundColor: '#0f0f0f',
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      autoplayPolicy: 'no-user-gesture-required'
    }
  })

  win.once('ready-to-show', () => win?.show())
  win.on('closed', () => (win = null))
  // Leaving the app while a video plays floats it in a resizable picture-in-picture window.
  const pip = (enter: boolean): void => {
    win?.webContents.executeJavaScript(`window.__otPip && window.__otPip(${enter})`, true).catch(() => undefined)
  }
  win.on('blur', () => pip(true))
  win.on('minimize', () => pip(true))
  win.on('hide', () => pip(true))
  win.on('focus', () => pip(false))
  win.on('restore', () => pip(false))
  win.on('enter-full-screen', () => win?.webContents.send('ot:fullscreen', true))
  win.on('leave-full-screen', () => win?.webContents.send('ot:fullscreen', false))

  // Links: YouTube links open inside the app, everything else in the browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    const p = youTubePath(url)
    if (p) navigate(p)
    else if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    const dev = process.env.ELECTRON_RENDERER_URL
    if (dev && url.startsWith(dev)) return
    e.preventDefault()
    const p = youTubePath(url)
    if (p) navigate(p)
    else if (/^https?:/.test(url)) shell.openExternal(url)
  })

  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else win.loadFile(join(__dirname, '../renderer/index.html'))
}

/** Serve a downloaded file with byte ranges, which <video> needs for seeking. */
async function serveFile(path: string, range: string | null): Promise<Response> {
  let size: number
  try {
    size = (await stat(path)).size
  } catch {
    return new Response('File is missing', { status: 404 })
  }
  const type = /\.(m4a|mp3|opus|ogg)$/i.test(path) ? 'audio/mp4' : /\.webm$/i.test(path) ? 'video/webm' : 'video/mp4'
  const m = range?.match(/bytes=(\d*)-(\d*)/)
  let start = 0
  let end = size - 1
  if (m && (m[1] || m[2])) {
    if (m[1]) {
      start = parseInt(m[1], 10)
      if (m[2]) end = Math.min(end, parseInt(m[2], 10))
    } else start = Math.max(0, size - parseInt(m[2], 10))
  }
  if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
  const body = Readable.toWeb(createReadStream(path, { start, end })) as unknown as BodyInit
  return new Response(body, {
    status: m ? 206 : 200,
    headers: {
      'Content-Type': type,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
      ...(m ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {})
    }
  })
}

function setupNetworking(): void {
  // Data requests: in-memory session (no cookies on disk, honours proxy).
  const netSession = session.fromPartition(NET_PARTITION)
  netSession.setUserAgent(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36'
  )
  setFetchImpl(async (input: any, init?: any) => {
    if (typeof input !== 'string' && !(input instanceof URL)) {
      // youtubei.js calls fetch(request, init) with the real headers and body in
      // `init`; per the fetch spec, init overrides what the Request carries.
      const req = new Request(input as Request, init)
      const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer()
      const headers: Record<string, string> = {}
      req.headers.forEach((v, k) => (headers[k] = v))
      return netSession.fetch(req.url, { method: req.method, headers, body, signal: req.signal })
    }
    return netSession.fetch(String(input), init)
  })

  // Renderer: video streams and captions need CORS headers, and googlevideo
  // checks the User-Agent matches the client that requested the stream.
  const ses = session.defaultSession
  const filter = { urls: ['*://*.googlevideo.com/*', '*://*.youtube.com/api/timedtext*', '*://*.c.youtube.com/*'] }
  ses.webRequest.onBeforeSendHeaders(filter, (details, cb) => {
    const headers = { ...details.requestHeaders }
    delete headers['Cookie']
    try {
      const c = new URL(details.url).searchParams.get('c')
      const ua = userAgentForStreamClient(c)
      if (ua) headers['User-Agent'] = ua
    } catch {
      /* ignore */
    }
    headers['Origin'] = 'https://www.youtube.com'
    headers['Referer'] = 'https://www.youtube.com/'
    cb({ requestHeaders: headers })
  })
  ses.webRequest.onHeadersReceived(filter, (details, cb) => {
    const headers = { ...details.responseHeaders }
    for (const k of Object.keys(headers)) if (/^access-control-/i.test(k)) delete headers[k]
    headers['Access-Control-Allow-Origin'] = ['*']
    headers['Access-Control-Allow-Headers'] = ['*']
    headers['Access-Control-Expose-Headers'] = ['*']
    headers['Access-Control-Allow-Methods'] = ['GET, POST, OPTIONS']
    const statusLine = details.method === 'OPTIONS' ? 'HTTP/1.1 200 OK' : details.statusLine
    cb({ responseHeaders: headers, statusLine })
  })
  // No cookies or referrers for thumbnails and avatars.
  ses.webRequest.onBeforeSendHeaders({ urls: ['*://*.ytimg.com/*', '*://*.ggpht.com/*', '*://*.googleusercontent.com/*'] }, (d, cb) => {
    const headers = { ...d.requestHeaders }
    delete headers['Cookie']
    delete headers['Referer']
    cb({ requestHeaders: headers })
  })
  // Deny every permission prompt except fullscreen and media keys.
  ses.setPermissionRequestHandler((_wc, permission, cb) => cb(['fullscreen', 'media', 'clipboard-sanitized-write'].includes(permission)))

  // Downloaded files, for offline playback.
  protocol.handle('ot-media', async (req) => {
    const path = decodeURIComponent(new URL(req.url).pathname)
    const allowed = store.data.downloads.some((d) => d.file === path)
    if (!allowed) return new Response('Not found', { status: 404 })
    return serveFile(path, req.headers.get('range'))
  })
}

function setupIpc(): void {
  const handlers = createHandlers(emit)
  ipcMain.handle('ot:call', async (_e, name: keyof OpentubeApi, args: unknown[]) => {
    const fn = handlers[name] as (...a: unknown[]) => Promise<unknown>
    if (typeof fn !== 'function') throw new Error(`Unknown call ${String(name)}`)
    try {
      return await fn(...args)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      log.warn(`${String(name)} failed: ${e instanceof Error && e.name === 'TypeError' ? e.stack : msg}`)
      throw new Error(msg)
    }
  })
}

function setupMenu(): void {
  const isDev = !!process.env.ELECTRON_RENDERER_URL
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'Thesyl',
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: () => navigate('/settings') },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    {
      label: 'File',
      submenu: [
        { label: 'Open YouTube Link…', accelerator: 'CmdOrCtrl+O', click: () => emit('navigate', '::open-link') },
        { label: 'Import…', click: () => navigate('/settings#data') },
        { type: 'separator' },
        { role: 'close' }
      ]
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { label: 'Search', accelerator: 'CmdOrCtrl+L', click: () => emit('navigate', '::focus-search') },
        { label: 'Toggle Sidebar', accelerator: 'CmdOrCtrl+\\', click: () => emit('navigate', '::toggle-sidebar') },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(isDev ? ([{ role: 'reload' }, { role: 'toggleDevTools' }] as Electron.MenuItemConstructorOptions[]) : [])
      ]
    },
    {
      label: 'Go',
      submenu: [
        { label: 'Back', accelerator: 'CmdOrCtrl+[', click: () => emit('navigate', '::back') },
        { label: 'Forward', accelerator: 'CmdOrCtrl+]', click: () => emit('navigate', '::forward') },
        { type: 'separator' },
        { label: 'Home', accelerator: 'CmdOrCtrl+Shift+H', click: () => navigate('/') },
        { label: 'Subscriptions', accelerator: 'CmdOrCtrl+Shift+S', click: () => navigate('/feed/subscriptions') },
        { label: 'History', accelerator: 'CmdOrCtrl+Y', click: () => navigate('/feed/history') },
        { label: 'Library', accelerator: 'CmdOrCtrl+Shift+L', click: () => navigate('/feed/library') },
        { label: 'Downloads', accelerator: 'CmdOrCtrl+Shift+D', click: () => navigate('/feed/downloads') }
      ]
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: 'Keyboard Shortcuts', accelerator: 'Shift+/', click: () => emit('navigate', '::shortcuts') },
        { label: 'Connection Check', click: () => navigate('/settings#health') },
        { label: 'Toggle Developer Tools', accelerator: 'Alt+Cmd+I', click: () => win?.webContents.toggleDevTools() }
      ]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

// Background check for new uploads from subscriptions.
async function checkNewVideos(initial: boolean): Promise<void> {
  const s = store.data.settings
  if (!store.data.subscriptions.length) return
  try {
    const { items } = await subscriptionFeed(store.data.subscriptions, true)
    const cache = store.data.feedCache
    const seen = new Set(cache.seenIds)
    const fresh = items.filter((v) => !seen.has(v.id) && (v.publishedAt ?? 0) > Date.now() - 1000 * 60 * 60 * 24)
    cache.seenIds = items.slice(0, 2000).map((v) => v.id)
    cache.items = items.slice(0, 600)
    cache.updatedAt = Date.now()
    store.save()
    if (initial || !fresh.length) return
    emit('subscriptions:new', fresh)
    if (!s.notifyNewVideos || !Notification.isSupported()) return
    for (const v of fresh.slice(0, 3)) {
      const n = new Notification({ title: v.channel?.name ?? 'New video', body: v.title, silent: false })
      n.on('click', () => navigate(`/watch?v=${v.id}`))
      n.show()
    }
    if (fresh.length > 3) {
      const n = new Notification({ title: 'Thesyl', body: `${fresh.length - 3} more new videos from your subscriptions` })
      n.on('click', () => navigate('/feed/subscriptions'))
      n.show()
    }
  } catch (e) {
    log.warn('new video check failed', e)
  }
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) app.quit()
else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  app.whenReady().then(async () => {
    const userData = app.getPath('userData')
    store.load(userData)
    const s = store.data.settings
    if (!s.downloadDir) store.setSettings({ downloadDir: defaultDownloadDir() })
    configureClient({ cacheDir: join(userData, 'yt-cache'), lang: s.language, location: s.region, persist: s.persistSession })
    configureStreams({ invidious: s.invidiousInstance, preferred: s.preferredClient })
    configureTools({
      resourcesBin: app.isPackaged ? join(process.resourcesPath, 'bin') : join(app.getAppPath(), 'resources', 'bin'),
      dataDir: userData,
      nodeRuntime: process.execPath,
      proxy: s.proxy
    })
    setupNetworking()
    if (s.proxy) await applyProxy(s.proxy)
    setupIpc()
    setupMenu()
    createWindow()

    // First pass seeds "seen" videos silently; then check every 30 minutes.
    setTimeout(() => checkNewVideos(store.data.feedCache.seenIds.length === 0), 20_000)
    setInterval(() => checkNewVideos(false), 30 * 60 * 1000)

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('open-url', (e, url) => {
    e.preventDefault()
    const p = youTubePath(url)
    if (p) navigate(p)
  })

  app.on('before-quit', () => {
    store.saveNow()
    shutdownPoToken()
  })
  app.on('window-all-closed', () => {
    // Standard macOS behaviour: stay running until Cmd+Q.
    if (process.platform !== 'darwin') app.quit()
  })
}
