// Creates and caches the youtubei.js (InnerTube) session.
import { Innertube, Parser, Platform, UniversalCache } from 'youtubei.js'
import { netFetch } from '../net'
import { log } from '../log'

// youtubei.js needs a JS evaluator to run YouTube's player code (signature and
// "n" parameter deciphering). The script it builds is self-contained and ends
// with `return process(...)`, which yields { n, sig }.
Platform.shim.eval = (data: { output: string }) => {
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  return new Function(data.output)()
}

// youtubei.js's default parser error handler dereferences `packageInfo.bugs.url`, and the
// package.json it ships in dist/ has no `bugs` field, so the first node YouTube sends that
// fails to parse throws "Cannot read properties of undefined (reading 'url')" and takes the
// whole response down with it (search, video details, comments, recommendations). Replace it
// with one that logs the real problem and skips only the offending node.
Parser.setParserErrorHandler(({ classname, ...ctx }: { classname: string; [k: string]: unknown }) => {
  const err = ctx.error as Error | undefined
  if (ctx.error_type === 'parse') log.warn(`parser: ${classname} failed: ${err?.stack?.split('\n').slice(0, 3).join(' | ') ?? err}`)
  else if (ctx.error_type === 'typecheck') log.warn(`parser: ${classname} type mismatch`)
  else log.warn(`parser: ${classname} ${String(ctx.error_type)}`)
})

let instance: Promise<Innertube> | null = null
let createdAt = 0
let cacheDir: string | undefined
let lang = 'en'
let location = 'US'
let persist = true

const MAX_AGE = 1000 * 60 * 60 * 6 // recreate the session every 6 hours

export function configureClient(opts: { cacheDir?: string; lang?: string; location?: string; persist?: boolean }): void {
  if (opts.persist !== undefined && opts.persist !== persist) {
    persist = opts.persist
    resetClient()
  }
  if (opts.cacheDir !== undefined) cacheDir = opts.cacheDir
  const changed = (opts.lang && opts.lang !== lang) || (opts.location && opts.location !== location)
  if (opts.lang) lang = opts.lang
  if (opts.location) location = opts.location
  if (changed) resetClient()
}

export function resetClient(): void {
  instance = null
}

export function yt(): Promise<Innertube> {
  if (instance && Date.now() - createdAt < MAX_AGE) return instance
  createdAt = Date.now()
  instance = Innertube.create({
    lang,
    location,
    retrieve_player: true,
    generate_session_locally: false,
    // Reusing one session across launches looks like a normal returning browser and triggers far
    // fewer bot checks. Settings can turn it off; then no visitor ID is kept on disk.
    enable_session_cache: persist,
    cache: cacheDir ? new UniversalCache(true, cacheDir) : new UniversalCache(false),
    fetch: netFetch
  }).catch((e) => {
    instance = null
    log.error('Could not create YouTube session', e)
    throw e
  })
  return instance
}
