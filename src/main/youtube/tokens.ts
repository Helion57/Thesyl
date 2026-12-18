// Continuation tokens: youtubei.js keeps "load more" state inside live objects
// that can't cross IPC. We park them here and hand the UI an opaque id.
import { randomUUID } from 'node:crypto'

const store = new Map<string, unknown>()
const MAX = 300

export function park(obj: unknown): string {
  const id = randomUUID()
  store.set(id, obj)
  if (store.size > MAX) store.delete(store.keys().next().value!)
  return id
}

export function take<T>(id: string): T {
  const obj = store.get(id)
  if (!obj) throw new Error('This list expired. Reload the page to continue.')
  return obj as T
}
