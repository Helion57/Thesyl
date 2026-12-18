// Applies the optional proxy (e.g. Tor at socks5://127.0.0.1:9050) to both the
// renderer's session (video, thumbnails) and the data session (API calls).
import { session } from 'electron'

export const NET_PARTITION = 'ot-net'

export async function applyProxy(proxy: string): Promise<void> {
  const config = proxy.trim() ? { proxyRules: proxy.trim() } : { mode: 'system' as const }
  await Promise.all([session.defaultSession.setProxy(config), session.fromPartition(NET_PARTITION).setProxy(config)])
  await Promise.all([
    session.defaultSession.closeAllConnections(),
    session.fromPartition(NET_PARTITION).closeAllConnections()
  ])
}
