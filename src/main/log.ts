// Tiny logger: console plus a ring buffer the health page can show.
const lines: string[] = []

function push(level: string, args: unknown[]): void {
  const text = args
    .map((a) => (a instanceof Error ? `${a.message}` : typeof a === 'string' ? a : JSON.stringify(a)))
    .join(' ')
  lines.push(`${new Date().toISOString()} ${level} ${text}`)
  if (lines.length > 500) lines.shift()
}

export const log = {
  info: (...a: unknown[]) => {
    push('INFO', a)
    console.log('[opentube]', ...a)
  },
  warn: (...a: unknown[]) => {
    push('WARN', a)
    console.warn('[opentube]', ...a)
  },
  error: (...a: unknown[]) => {
    push('ERROR', a)
    console.error('[opentube]', ...a)
  },
  recent: () => lines.slice(-200)
}
