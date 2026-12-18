// Typed proxy around the preload bridge: api.search('cats') calls the main process.
import type { OpentubeApi, OpentubeEvents } from '@shared/api'

function cleanError(e: unknown): Error {
  const msg = e instanceof Error ? e.message : String(e)
  const clean = msg.replace(/^Error invoking remote method 'ot:call': (Error: )?/, '')
  if (/net::ERR_(INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|NETWORK_CHANGED|CONNECTION_|TUNNEL_|PROXY_|TIMED_OUT|ADDRESS_UNREACHABLE)/.test(clean))
    return new Error(`Can't reach YouTube right now. Check your internet connection or the proxy in Settings. (${clean.match(/net::\S+/)?.[0]})`)
  return new Error(clean)
}

export const api = new Proxy({} as OpentubeApi, {
  get(_t, name: string) {
    return async (...args: unknown[]) => {
      try {
        return await window.opentube.call(name, args)
      } catch (e) {
        throw cleanError(e)
      }
    }
  }
})

export function onEvent<K extends keyof OpentubeEvents>(event: K, cb: (payload: OpentubeEvents[K]) => void): () => void {
  return window.opentube.on(event, cb as (p: unknown) => void)
}

/** Strips Vue reactivity so objects can cross IPC (structured clone). */
export function plain<T>(v: T): T {
  return JSON.parse(JSON.stringify(v))
}
