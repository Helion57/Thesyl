// Proof-of-Origin ("PO") tokens: YouTube's proof that a request comes from a
// real client. Needed by the web clients (MWEB/WEB) to get playable streams.
// We run the BotGuard challenge locally (see potoken.worker.ts) and cache the
// minter until it expires.
import type { Worker } from 'node:worker_threads'
import type { Innertube } from 'youtubei.js'
import createWorker from './potoken.worker?nodeWorker'
import { fetchJson, fetchText, BROWSER_UA } from '../net'
import { log } from '../log'

const REQUEST_KEY = 'O43z0dpjhgX20SCx4KAo'
const GOOG_API_KEY = 'AIzaSyDyT5W0Jh49F30Pqqtyfdf7pDLFKLJoAnw'

let worker: Worker | null = null
let seq = 0
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>()
let readyUntil = 0
let initPromise: Promise<void> | null = null
const cache = new Map<string, { token: string; at: number }>()

function getWorker(): Worker {
  if (worker) return worker
  worker = createWorker({})
  worker.unref()
  worker.on('message', (m: { id: number; ok: boolean; result?: unknown; error?: string }) => {
    const p = pending.get(m.id)
    if (!p) return
    pending.delete(m.id)
    if (m.ok) p.resolve(m.result)
    else p.reject(new Error(m.error))
  })
  worker.on('error', (e) => {
    log.warn('potoken worker crashed', e)
    for (const p of pending.values()) p.reject(e)
    pending.clear()
    worker = null
    readyUntil = 0
  })
  return worker
}

function call<T>(msg: Record<string, unknown>, timeoutMs = 20000): Promise<T> {
  const w = getWorker()
  const id = ++seq
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => {
      pending.delete(id)
      reject(new Error('PO token worker timed out'))
    }, timeoutMs)
    pending.set(id, {
      resolve: (v) => {
        clearTimeout(t)
        resolve(v)
      },
      reject: (e) => {
        clearTimeout(t)
        reject(e)
      }
    })
    w.postMessage({ ...msg, id })
  })
}

async function init(yt: Innertube): Promise<void> {
  const challenge = await yt.getAttestationChallenge('ENGAGEMENT_TYPE_UNBOUND')
  const bg = challenge.bg_challenge
  if (!bg) throw new Error('YouTube did not return a BotGuard challenge')
  const interpreterUrl = bg.interpreter_url?.private_do_not_access_or_else_trusted_resource_url_wrapped_value
  if (!interpreterUrl) throw new Error('BotGuard challenge had no interpreter URL')
  const interpreterJs = await fetchText(interpreterUrl.startsWith('//') ? `https:${interpreterUrl}` : interpreterUrl, {
    headers: { 'user-agent': BROWSER_UA }
  })
  const botguardResponse = await call<string>({
    type: 'init',
    interpreterJs,
    program: bg.program,
    globalName: bg.global_name
  })
  const it = await fetchJson<unknown[]>('https://www.youtube.com/api/jnn/v1/GenerateIT', {
    method: 'POST',
    headers: {
      'content-type': 'application/json+protobuf',
      'x-goog-api-key': GOOG_API_KEY,
      'x-user-agent': 'grpc-web-javascript/0.1',
      'user-agent': BROWSER_UA
    },
    body: JSON.stringify([REQUEST_KEY, botguardResponse])
  })
  const integrityToken = it[0]
  const ttl = typeof it[1] === 'number' ? it[1] : 3600
  if (typeof integrityToken !== 'string') throw new Error('Could not get an integrity token from YouTube')
  await call({ type: 'minter', integrityToken })
  // refresh a bit before YouTube's stated expiry
  readyUntil = Date.now() + Math.max(60, ttl - 300) * 1000
  cache.clear()
  log.info(`PO token minter ready (ttl ${ttl}s)`)
}

/** Mint a PO token bound to `binding` (a video id, or visitor data). */
export async function mintPoToken(yt: Innertube, binding: string): Promise<string> {
  const hit = cache.get(binding)
  if (hit && Date.now() < readyUntil) return hit.token
  if (Date.now() >= readyUntil) {
    if (!initPromise) initPromise = init(yt).finally(() => (initPromise = null))
    await initPromise
  }
  const token = await call<string>({ type: 'mint', binding })
  cache.set(binding, { token, at: Date.now() })
  if (cache.size > 200) cache.delete(cache.keys().next().value!)
  return token
}

export function resetPoToken(): void {
  readyUntil = 0
  cache.clear()
}

export function shutdownPoToken(): void {
  worker?.terminate()
  worker = null
}
