// Network layer for everything the main process fetches.
// In the app, requests go through an in-memory Electron session, so they honour
// the proxy setting and leave no cookies on disk. In the smoke test (plain Node)
// we fall back to the global fetch.

type FetchFn = typeof fetch

let impl: FetchFn = globalThis.fetch.bind(globalThis)

export function setFetchImpl(fn: FetchFn): void {
  impl = fn
}

export const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36'

/** fetch() that works with both Request objects and URL strings. */
export const netFetch: FetchFn = async (input, init) => {
  return impl(input as any, init)
}

export async function fetchJson<T>(url: string, init?: RequestInit, timeoutMs = 15000): Promise<T> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await netFetch(url, { ...init, signal: ctrl.signal })
    if (!res.ok) throw new HttpError(res.status, `${res.status} ${res.statusText} for ${new URL(url).host}`)
    return (await res.json()) as T
  } finally {
    clearTimeout(t)
  }
}

export async function fetchText(url: string, init?: RequestInit, timeoutMs = 15000): Promise<string> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await netFetch(url, { ...init, signal: ctrl.signal })
    if (!res.ok) throw new HttpError(res.status, `${res.status} ${res.statusText} for ${new URL(url).host}`)
    return await res.text()
  } finally {
    clearTimeout(t)
  }
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message)
  }
}

/** Run async tasks with a concurrency limit. */
export async function pool<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  async function worker(): Promise<void> {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

export async function sha256Hex(text: string): Promise<string> {
  const { createHash } = await import('node:crypto')
  return createHash('sha256').update(text).digest('hex')
}
