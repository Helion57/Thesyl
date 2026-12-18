// Live chat (and chat replay) for live streams, pushed to the UI in batches.
import type { LiveChatMessage } from '@shared/types'
import { yt } from './client'
import { cachedInfo } from './api'
import { bestThumb, txt } from './normalize'
import { log } from '../log'

type AnyObj = any
let current: AnyObj = null
let buffer: LiveChatMessage[] = []
let timer: NodeJS.Timeout | null = null

function toMessage(item: AnyObj): LiveChatMessage | null {
  if (!item?.id) return null
  if (item.type !== 'LiveChatTextMessage' && item.type !== 'LiveChatPaidMessage' && item.type !== 'LiveChatMembershipItem') {
    return null
  }
  const a = item.author ?? {}
  const color =
    typeof item.body_background_color === 'number'
      ? `#${(item.body_background_color & 0xffffff).toString(16).padStart(6, '0')}`
      : undefined
  return {
    id: item.id,
    author: txt(a.name),
    avatar: bestThumb(a.thumbnails, 32) || undefined,
    text: txt(item.message ?? item.header_subtext),
    isModerator: !!a.is_moderator,
    isOwner: !!a.is_creator,
    isMember: Array.isArray(a.badges) && a.badges.some((b: AnyObj) => /member/i.test(b?.tooltip ?? '')),
    amount: item.purchase_amount,
    color
  }
}

export async function startLiveChat(videoId: string, emit: (msgs: LiveChatMessage[]) => void): Promise<boolean> {
  stopLiveChat()
  let info = cachedInfo(videoId)
  if (!info) info = await (await yt()).getInfo(videoId)
  if (!info?.livechat) return false
  const chat = info.getLiveChat()
  current = chat
  const push = (action: AnyObj): void => {
    if (action.type === 'ReplayChatItemAction') {
      for (const a of action.actions ?? []) push(a)
      return
    }
    if (action.type === 'AddChatItemAction') {
      const m = toMessage(action.item)
      if (m) buffer.push(m)
    }
  }
  chat.on('chat-update', push)
  chat.on('error', (e: unknown) => log.warn('live chat error', e))
  timer = setInterval(() => {
    if (buffer.length) {
      emit(buffer.slice(-100))
      buffer = []
    }
  }, 400)
  chat.start()
  return true
}

export function stopLiveChat(): void {
  try {
    current?.stop()
  } catch {
    /* ignore */
  }
  current = null
  buffer = []
  if (timer) clearInterval(timer)
  timer = null
}
