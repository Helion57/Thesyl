// Smoke test for the data layer, run without the UI:
//   npm run smoke            (uses Electron as plain Node)
// Prints one line per check so failures are easy to spot.
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as Y from './youtube/api'
import { BUILTIN_SOURCES, onlySource, resolveStream } from './youtube/streams'
import { configureClient, yt } from './youtube/client'
import { mintPoToken, shutdownPoToken } from './youtube/potoken'
import { dislikes, sponsorSegments, branding } from './services/external'
import { configureTools, ytdlpVersion } from './services/ytdlp'

const TEST_VIDEO = process.argv[2] || 'jNQXAC9IVRw'
let failures = 0

async function check(name: string, fn: () => Promise<unknown>): Promise<void> {
  const t = Date.now()
  try {
    const r = await fn()
    console.log(`PASS ${name} (${Date.now() - t}ms): ${typeof r === 'string' ? r : JSON.stringify(r).slice(0, 160)}`)
  } catch (e) {
    failures++
    console.log(`FAIL ${name} (${Date.now() - t}ms): ${e instanceof Error ? e.message : String(e)}`)
  }
}

async function main(): Promise<void> {
  configureClient({ cacheDir: join(tmpdir(), 'opentube-smoke-cache') })
  configureTools({ resourcesBin: join(process.cwd(), 'resources', 'bin'), nodeRuntime: process.execPath })
  await check('session', async () => (await yt()).session.context.client.clientVersion)
  let firstChannel = ''
  let firstPlaylist = ''
  await check('search', async () => {
    const r = await Y.search('lofi hip hop')
    firstChannel = r.items.find((i) => i.type === 'video' && i.channel?.id)?.['channel' as never]?.['id'] ?? ''
    return `${r.items.length} items, types=${[...new Set(r.items.map((i) => i.type))].join(',')}, more=${!!r.continuation}, first="${r.items[0]?.['title' as never] ?? r.items[0]?.['name' as never]}"`
  })
  await check('search playlists', async () => {
    const r = await Y.search('beatles playlist', { type: 'playlist' })
    firstPlaylist = r.items.find((i) => i.type === 'playlist')?.id ?? ''
    return `${r.items.length} items, first=${firstPlaylist}`
  })
  await check('suggestions', async () => (await Y.suggestions('minecr')).join(' | '))
  let related = 0
  await check('video details', async () => {
    const v = await Y.video(TEST_VIDEO)
    related = v.related.length
    return `"${v.title}" by ${v.channel.name} (${v.channel.id}), ${v.viewsText}, likes=${v.likes}, related=${v.related.length}, chapters=${v.chapters.length}, captions=${v.captions.length}, sb=${!!v.storyboard}`
  })
  await check('video with chapters', async () => {
    const v = await Y.video('8jPQjjsBbIc')
    return `chapters=${v.chapters.length} heatmap=${v.heatmap.length} first="${v.chapters[0]?.title}"`
  })
  await check('related has items', async () => {
    if (!related) throw new Error('no related videos')
    return related
  })
  await check('comments', async () => {
    const c = await Y.comments(TEST_VIDEO, 'top')
    const withReplies = c.items.find((i) => i.replies)
    let replies = 0
    if (withReplies?.replies) replies = (await Y.commentReplies(withReplies.replies)).items.length
    return `${c.count} total, ${c.items.length} loaded, replies loaded=${replies}, first="${c.items[0]?.text.slice(0, 40)}"`
  })
  await check('channel', async () => {
    const id = firstChannel || 'UC4QobU6STFB0P71PMvOGN5A'
    const c = await Y.channel(id)
    return `${c.name} ${c.handle} ${c.subscribers} tabs=${c.tabs.join(',')} banner=${!!c.banner} avatar=${!!c.avatar}`
  })
  await check('channel videos tab', async () => {
    const p = await Y.channelTab('UCBR8-60-B28hp2BmDPdntcQ', 'videos')
    return `${p.items.length} items, more=${!!p.continuation}, first="${p.items[0]?.['title' as never]}" dur=${p.items[0]?.['duration' as never]}`
  })
  await check('channel popular sort', async () => {
    const p = await Y.channelTab('UCBR8-60-B28hp2BmDPdntcQ', 'videos', 'popular')
    return `${p.items.length} items, first="${p.items[0]?.['title' as never]}"`
  })
  await check('channel shorts tab', async () => `${(await Y.channelTab('UCBR8-60-B28hp2BmDPdntcQ', 'shorts')).items.length} shorts`)
  await check('channel by handle', async () => (await Y.channel('@YouTube')).name)
  await check('playlist', async () => {
    const p = await Y.playlist(firstPlaylist || 'PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI')
    return `"${p.title}" ${p.items.length} items, more=${!!p.continuation}`
  })
  await check('home', async () => {
    const n = (await Y.home()).items.length
    if (!n) throw new Error('home feed is empty')
    return `${n} items`
  })
  await check('rss', async () => {
    const r = await Y.subscriptionFeed([{ id: 'UCBR8-60-B28hp2BmDPdntcQ', name: 'YouTube' }], true)
    return `${r.items.length} items, errors=${r.errors.length}`
  })
  await check('resolve url', async () => JSON.stringify(await Y.resolveUrl('https://www.youtube.com/@YouTube')))
  await check('po token', async () => `${(await mintPoToken(await yt(), TEST_VIDEO)).length} chars`)
  for (const c of BUILTIN_SOURCES) {
    await check(`stream via ${c}`, async () => {
      const s = await resolveStream(TEST_VIDEO, {
        avoid: onlySource(c),
        remember: false
      })
      return `${s.kind} ${s.kind === 'dash' ? `${s.manifest.length} bytes, reps=${(s.manifest.match(/<Representation/g) ?? []).length}` : ''}`
    })
  }
  await check('stream auto', async () => (await resolveStream(TEST_VIDEO, {})).client)
  await check('sponsorblock', async () => (await sponsorSegments('dQw4w9WgXcQ', ['sponsor', 'intro', 'outro', 'filler', 'music_offtopic'])).length)
  await check('ryd', async () => JSON.stringify(await dislikes(TEST_VIDEO)))
  await check('dearrow', async () => JSON.stringify(await branding('dQw4w9WgXcQ')))
  await check('yt-dlp', async () => {
    const v = await ytdlpVersion()
    if (!v) throw new Error('not found')
    return v
  })
  shutdownPoToken()
  console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed')
  process.exit(failures ? 1 : 0)
}

main()
