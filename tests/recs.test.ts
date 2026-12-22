import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildRecommendations, composeHomePage, noteImpressions, topInterests, tokens } from '../src/main/recs.ts'

const NOW = Date.UTC(2026, 11, 18)
let n = 0
const vid = (title: string, ch: string, extra: Record<string, unknown> = {}) => ({
  type: 'video' as const, id: `v${n++}`, title, thumbnail: '', durationSec: 600, published: '3 days ago',
  channel: { id: ch, name: ch }, ...extra
})
const empty = () => ({
  version: 1, settings: {} as any, subscriptions: [] as any[], history: [] as any[],
  playlists: [{ id: 'WL', videos: [] }, { id: 'LL', videos: [] }] as any[], savedPlaylists: [], searchHistory: [] as string[],
  recPool: [] as any[], downloads: [], feedCache: { items: [], updatedAt: 0, seenIds: [] }, impressions: {} as Record<string, [number, number]>,
  feedback: { videos: {} as Record<string, number>, lessChannels: {} as Record<string, any>, badTitles: [] as string[] },
  interestPool: [] as any[]
})
const seeded = (() => { let x = 7; return () => (x = (x * 16807) % 2147483647) / 2147483647 })()
const watch = (d: any, v: any, frac = 1, daysAgo = 1) => d.history.unshift({ video: v, watchedAt: NOW - daysAgo * 86400000, progressSec: v.durationSec * frac })
const pool = (d: any, v: any, from = 'x') => d.recPool.push({ video: v, fromId: from, at: NOW })
const run = (d: any, limit = 40) => buildRecommendations(d, [], { now: NOW, rnd: seeded, limit })

test('tokens drop stopwords and add word pairs', () => {
  const t = tokens('The Best Minecraft Redstone Tutorial 2024')
  assert.ok(t.includes('minecraft') && t.includes('redstone') && t.includes('minecraft redstone'))
  assert.ok(!t.includes('the') && !t.includes('2024') && !t.includes('best'))
})

test('never recommends watched, not-interested videos', () => {
  const d = empty()
  const w = vid('Minecraft redstone computer', 'A'); watch(d, w)
  const ni = vid('Minecraft pig farm', 'B'); d.feedback.videos[ni.id] = NOW
  const ok = vid('Minecraft castle build', 'C')
  ;[w, ni, ok].forEach((v) => pool(d, v, w.id))
  const ids = run(d).map((v) => v.id)
  assert.deepEqual(ids, [ok.id])
})

test('learns topics and channels from what you watch', () => {
  const d = empty()
  for (let i = 0; i < 8; i++) watch(d, vid(`Minecraft redstone build ${i}`, 'MC'), 0.9, i + 1)
  const mine = vid('Minecraft redstone door', 'MC2')
  const other = vid('Gardening tomatoes in winter', 'G')
  const filler = Array.from({ length: 15 }, (_, i) => vid(`Random cooking pasta ${i}`, `K${i}`))
  ;[other, ...filler, mine].forEach((v) => pool(d, v, d.history[0].video.id))
  const top = run(d, 10).map((v) => v.id)
  assert.ok(top.indexOf(mine.id) >= 0 && top.indexOf(mine.id) < 3, `topic match should rank near the top, got ${top.indexOf(mine.id)}`)
})

test('completion matters: finished videos teach more than abandoned ones', () => {
  const d = empty()
  for (let i = 0; i < 5; i++) watch(d, vid(`Astronomy black holes explained ${i}`, 'AST'), 1, i + 1)
  for (let i = 0; i < 5; i++) watch(d, vid(`Celebrity gossip drama ${i}`, 'GOS'), 0.03, i + 1)
  const a = vid('Astronomy neutron stars', 'AST2'), g = vid('Celebrity gossip scandal', 'GOS2')
  ;[g, a].forEach((v) => pool(d, v, d.history[0].video.id))
  const ids = run(d, 2).map((v) => v.id)
  assert.equal(ids[0], a.id)
})

test('one channel cannot flood the page', () => {
  const d = empty()
  for (let i = 0; i < 6; i++) watch(d, vid(`Chess opening theory ${i}`, 'CH'), 1, i + 1)
  for (let i = 0; i < 30; i++) pool(d, vid(`Chess opening trap ${i}`, 'CH'), d.history[0].video.id)
  for (let i = 0; i < 30; i++) pool(d, vid(`Chess endgame study ${i}`, `X${i}`), d.history[0].video.id)
  const top = run(d, 20)
  const fromCH = top.filter((v) => v.channel!.id === 'CH').length
  assert.ok(fromCH <= 6, `channel share too high: ${fromCH}/20`)
})

test('"show less" demotes a channel and "not interested" teaches words', () => {
  const d = empty()
  for (let i = 0; i < 5; i++) watch(d, vid(`Guitar lesson blues ${i}`, 'GT'), 1, i + 1)
  const a = vid('Guitar lesson jazz', 'GT'), b = vid('Guitar lesson rock', 'GT2')
  ;[a, b].forEach((v) => pool(d, v, d.history[0].video.id))
  assert.equal(run(d, 2)[0].id, a.id)
  d.feedback.lessChannels['GT'] = { name: 'GT', at: NOW }
  assert.equal(run(d, 2)[0].id, b.id)
})

test('keeps exploring: low-affinity candidates appear in the first screen', () => {
  const d = empty()
  for (let i = 0; i < 10; i++) watch(d, vid(`Football tactics analysis ${i}`, 'FB'), 1, i + 1)
  for (let i = 0; i < 20; i++) pool(d, vid(`Football tactics breakdown ${i}`, `F${i}`), d.history[0].video.id)
  const novel = Array.from({ length: 6 }, (_, i) => vid(`Origami crane folding ${i}`, `O${i}`))
  novel.forEach((v) => pool(d, v, d.history[0].video.id))
  const top = run(d, 16).map((v) => v.id)
  assert.ok(novel.some((v) => top.includes(v.id)), 'expected at least one exploratory pick')
  assert.ok(top.slice(0, 4).every((id) => !novel.some((v) => v.id === id)), 'exploration should not lead the page')
})

test('cold start still returns something sensible', () => {
  const d = empty()
  for (let i = 0; i < 12; i++) pool(d, vid(`Topic ${i} news`, `C${i}`))
  assert.equal(run(d).length, 12)
})

test('topInterests surfaces the strongest topics', () => {
  const d = empty()
  for (let i = 0; i < 6; i++) watch(d, vid(`Blender geometry nodes tutorial ${i}`, 'BL'), 1, i + 1)
  assert.ok(topInterests(d as any, 3).some((t) => t.includes('blender') || t.includes('geometry')))
})

test('each refresh shows videos the last one did not', () => {
  const d = empty()
  for (let i = 0; i < 80; i++) pool(d, vid(`topic${i} unique${i} subject${i}`, `ch${i % 20}`))
  const page = (hold: Set<string>) => composeHomePage(d as any, new Set(), hold, { now: NOW, rnd: seeded, size: 24 }).map((v) => v.id)
  const first = page(new Set())
  noteImpressions(d.impressions, first, NOW)
  const second = page(new Set(first))
  assert.equal(first.length, 24)
  assert.equal(second.length, 24)
  assert.equal(second.filter((id) => first.includes(id)).length, 0)
})

test('home weaves in subscription uploads and drops short adverts', () => {
  const d = empty()
  for (let i = 0; i < 40; i++) pool(d, vid(`alpha${i} beta${i} gamma${i}`, `ch${i}`))
  const ad = vid('buy this thing now please', 'brand', { durationSec: 30 })
  pool(d, ad)
  d.subscriptions.push({ id: 'mine', name: 'mine' })
  ;(d.feedCache.items as any[]).push(vid('my channel new upload', 'mine', { publishedAt: NOW - 86400000 }))
  const out = composeHomePage(d as any, new Set(), new Set(), { now: NOW, rnd: seeded, size: 24 })
  assert.equal(out[0].channel?.id, 'mine')
  assert.ok(!out.some((v) => v.id === ad.id))
})
