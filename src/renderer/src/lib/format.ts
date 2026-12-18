// Formatting helpers that match how YouTube words things.

export function compact(n?: number | null): string {
  if (n == null || !Number.isFinite(n)) return ''
  if (n < 1000) return String(n)
  const units = [
    { v: 1e9, s: 'B' },
    { v: 1e6, s: 'M' },
    { v: 1e3, s: 'K' }
  ]
  for (const u of units) {
    if (n >= u.v) {
      const x = n / u.v
      return `${x >= 10 ? Math.floor(x) : Math.floor(x * 10) / 10}${u.s}`
    }
  }
  return String(n)
}

export function viewsText(v?: string): string {
  if (!v) return ''
  // RSS gives "12345 views"; YouTube gives "1.2M views". Normalise the former.
  const m = v.match(/^(\d{4,}) views?$/)
  if (m) return `${compact(parseInt(m[1], 10))} views`
  // Newer YouTube layouts send a bare "8.5M".
  if (/^\d[\d,.]*\s*[KMB]?$/i.test(v)) return `${v} views`
  return v.replace(/^(\d[\d,.]*\s*[KMB]?) views?$/i, '$1 views')
}

export function timeAgo(ms?: number): string {
  if (!ms) return ''
  const s = Math.max(1, Math.floor((Date.now() - ms) / 1000))
  const steps: [number, string][] = [
    [60 * 60 * 24 * 365, 'year'],
    [60 * 60 * 24 * 30, 'month'],
    [60 * 60 * 24 * 7, 'week'],
    [60 * 60 * 24, 'day'],
    [60 * 60, 'hour'],
    [60, 'minute'],
    [1, 'second']
  ]
  for (const [secs, name] of steps) {
    if (s >= secs) {
      const n = Math.floor(s / secs)
      return `${n} ${name}${n > 1 ? 's' : ''} ago`
    }
  }
  return 'just now'
}

export function clock(sec?: number): string {
  if (sec == null || !Number.isFinite(sec) || sec < 0) return '0:00'
  sec = Math.floor(sec)
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}

export function parseClock(t: string): number {
  return t
    .split(':')
    .map((x) => parseInt(x, 10))
    .reduce((a, b) => a * 60 + b, 0)
}

export function dayLabel(ms: number): string {
  const d = new Date(ms)
  const today = new Date()
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((start(today) - start(d)) / 86400000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  if (diff < 7) return d.toLocaleDateString(undefined, { weekday: 'long' })
  if (d.getFullYear() === today.getFullYear()) return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export function feedBucket(ms?: number): string {
  if (!ms) return 'Older'
  const days = (Date.now() - ms) / 86400000
  if (days < 1) return 'Today'
  if (days < 2) return 'Yesterday'
  if (days < 7) return 'This week'
  if (days < 30) return 'This month'
  return 'Older'
}

export function published(v: { published?: string; publishedAt?: number }): string {
  return v.published || timeAgo(v.publishedAt)
}

const URL_RE = /(https?:\/\/[^\s<]+[^\s<.,:;"')\]!?])/g
const TIME_RE = /(^|\s)((?:\d{1,2}:)?\d{1,2}:\d{2})(?=\s|$|[,.)\]])/g
const HASH_RE = /(^|\s)(#[\p{L}\p{N}_]+)/gu

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Turns plain text into safe HTML with clickable links, timestamps and hashtags. */
export function richText(text: string): string {
  return esc(text)
    .replace(URL_RE, (u) => {
      const shown = u.replace(/^https?:\/\/(www\.)?/, '')
      return `<a href="${u}" target="_blank" class="link">${shown.length > 60 ? shown.slice(0, 57) + '…' : shown}</a>`
    })
    .replace(TIME_RE, (_m, pre, t) => `${pre}<a href="#" data-t="${parseClock(t)}" class="link">${t}</a>`)
    .replace(HASH_RE, (_m, pre, tag) => `${pre}<a href="#" data-q="${tag}" class="link">${tag}</a>`)
}
