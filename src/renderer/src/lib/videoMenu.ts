import type { VideoItem } from '@shared/types'
import type { MenuItem } from '@/stores/ui'
import { useUi } from '@/stores/ui'
import { useLibrary } from '@/stores/library'
import { usePlayer } from '@/stores/player'
import { useSettings } from '@/stores/settings'
import { api, plain } from './api'

export function videoMenu(v: VideoItem, extra: MenuItem[] = []): MenuItem[] {
  const ui = useUi()
  const lib = useLibrary()
  const player = usePlayer()
  const settings = useSettings()
  const items: MenuItem[] = [
    {
      label: 'Add to queue',
      icon: 'queue',
      run: () => {
        player.addToQueue(plain(v))
        ui.toast('Added to queue')
      }
    },
    {
      label: lib.watchLater.has(v.id) ? 'Remove from Watch later' : 'Save to Watch later',
      icon: 'watchLater',
      run: () => lib.toggleWatchLater(plain(v))
    },
    { label: 'Save to playlist', icon: 'save', run: () => (ui.saveDialog = plain(v)) },
    { label: 'Download', icon: 'download', run: () => (ui.downloadDialog = plain(v)) },
    {
      label: 'Copy link',
      icon: 'link',
      run: () => {
        api.copyText(`https://www.youtube.com/watch?v=${v.id}`)
        ui.toast('Link copied to clipboard')
      }
    },
    {
      label: 'Open on youtube.com',
      icon: 'openNew',
      run: () => api.openExternal(`https://www.youtube.com/watch?v=${v.id}`)
    }
  ]
  items.push({
    label: 'Not interested',
    icon: 'block',
    run: async () => {
      ui.hide(v.id, true)
      await api.feedback('notInterested', plain(v))
      ui.toast('Okay, fewer videos like this', {
        label: 'Undo',
        run: async () => {
          ui.hide(v.id, false)
          await api.feedback('notInterested', plain(v), true)
        }
      })
    }
  })
  if (v.channel?.id) {
    const ch = v.channel
    items.push({
      label: 'Show less from this channel',
      icon: 'block',
      run: async () => {
        await api.feedback('lessChannel', plain(v))
        ui.toast(`You'll see less of ${ch.name}`, { label: 'Undo', run: () => api.feedback('lessChannel', plain(v), true) })
      }
    })
    items.push({
      label: "Don't recommend channel",
      icon: 'block',
      run: async () => {
        const blocked = [...settings.s.blockedChannels.filter((b) => b.id !== ch.id), { id: ch.id, name: ch.name }]
        await settings.update({ blockedChannels: blocked })
        ui.toast(`You won't see ${ch.name} in feeds`, {
          label: 'Undo',
          run: () => settings.update({ blockedChannels: blocked.filter((b) => b.id !== ch.id) })
        })
      }
    })
  }
  return [...extra, ...items]
}
