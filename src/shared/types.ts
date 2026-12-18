// Types shared between the main process (data layer) and the renderer (UI).
// Everything here must be plain, serialisable data: it crosses the IPC bridge.

export interface ChannelRef {
  id: string
  name: string
  avatar?: string
  verified?: boolean
  handle?: string
}

export interface VideoItem {
  type: 'video'
  id: string
  title: string
  thumbnail: string
  /** "12:34" style */
  duration?: string
  durationSec?: number
  /** "1.2M views" style, as YouTube shows it */
  views?: string
  /** "3 days ago" style */
  published?: string
  /** epoch ms when known exactly (RSS, local data) */
  publishedAt?: number
  channel?: ChannelRef
  isLive?: boolean
  isUpcoming?: boolean
  isShort?: boolean
  description?: string
}

export interface ChannelItem {
  type: 'channel'
  id: string
  name: string
  avatar?: string
  handle?: string
  subscribers?: string
  videoCount?: string
  description?: string
  verified?: boolean
}

export interface PlaylistItem {
  type: 'playlist'
  id: string
  title: string
  thumbnail: string
  videoCount?: string
  channel?: ChannelRef
  /** set for local (on-device) playlists */
  local?: boolean
}

export type FeedItem = VideoItem | ChannelItem | PlaylistItem

export interface Page<T = FeedItem> {
  items: T[]
  /** opaque token; pass to `continuation()` to load more */
  continuation?: string
}

export interface Chapter {
  title: string
  start: number
  thumbnail?: string
}

export interface CaptionTrack {
  id: string
  label: string
  lang: string
  auto: boolean
}

export interface VideoDetails {
  id: string
  title: string
  description: string
  views?: number
  viewsText?: string
  likes?: number
  published?: string
  publishDate?: string
  channel: ChannelRef & { subscribers?: string }
  durationSec: number
  isLive: boolean
  isUpcoming: boolean
  isLiveContent: boolean
  isFamilySafe?: boolean
  keywords: string[]
  category?: string
  thumbnail: string
  chapters: Chapter[]
  /** normalised 0..1 intensity, one entry per marker ("most replayed") */
  heatmap: number[]
  related: FeedItem[]
  relatedContinuation?: string
  captions: CaptionTrack[]
  commentCount?: string
  storyboard?: Storyboard
  hasLiveChat: boolean
  musicTracks: { song?: string; artist?: string }[]
}

export interface Storyboard {
  /** template URL, with $M replaced by the sheet index */
  template: string
  thumbWidth: number
  thumbHeight: number
  columns: number
  rows: number
  count: number
  /** interval between frames, in ms (0 = spread evenly) */
  interval: number
}

export type StreamSource =
  | { kind: 'dash'; manifest: string; client: string; poToken?: boolean }
  | { kind: 'hls'; url: string; client: string }
  | { kind: 'progressive'; url: string; client: string }

export interface Comment {
  id: string
  author: { id?: string; name: string; avatar?: string; isUploader?: boolean; verified?: boolean }
  text: string
  likes?: string
  published?: string
  replyCount?: number
  /** opaque token to load replies */
  replies?: string
  pinned?: boolean
  hearted?: boolean
}

export interface CommentsPage {
  count?: string
  items: Comment[]
  continuation?: string
  disabled?: boolean
}

export interface ChannelDetails {
  id: string
  name: string
  avatar?: string
  banner?: string
  handle?: string
  subscribers?: string
  videoCount?: string
  description?: string
  verified?: boolean
  tabs: ChannelTab[]
  links?: { title: string; url: string }[]
  joined?: string
  totalViews?: string
  country?: string
}

export type ChannelTab = 'videos' | 'shorts' | 'streams' | 'playlists' | 'podcasts'
export type ChannelSort = 'latest' | 'popular' | 'oldest'

export interface PlaylistDetails {
  id: string
  title: string
  description?: string
  channel?: ChannelRef
  videoCount?: string
  views?: string
  updated?: string
  thumbnail?: string
  items: VideoItem[]
  continuation?: string
}

export interface SearchFilters {
  type?: 'all' | 'video' | 'shorts' | 'channel' | 'playlist' | 'movie'
  uploadDate?: 'all' | 'today' | 'week' | 'month' | 'year'
  duration?: 'all' | 'under_three_mins' | 'three_to_twenty_mins' | 'over_twenty_mins'
  sort?: 'relevance' | 'popularity'
  features?: ('hd' | 'subtitles' | 'creative_commons' | 'live' | '4k' | 'hdr' | '360' | 'vr180')[]
}

// ---- external services ----

export interface SponsorSegment {
  uuid: string
  category: string
  actionType: string
  start: number
  end: number
}

export interface DislikeInfo {
  likes: number
  dislikes: number
  rating: number
}

export interface Branding {
  title?: string
  thumbnailTime?: number
}

// ---- local data ----

export interface Subscription {
  id: string
  name: string
  avatar?: string
  addedAt: number
}

export interface HistoryEntry {
  video: VideoItem
  watchedAt: number
  progressSec: number
}

export interface LocalPlaylist {
  id: string
  name: string
  description?: string
  createdAt: number
  updatedAt: number
  videos: VideoItem[]
}

export interface DownloadEntry {
  id: string
  video: VideoItem
  format: 'video' | 'audio'
  quality: string
  status: 'queued' | 'downloading' | 'done' | 'error' | 'cancelled'
  progress: number
  speed?: string
  eta?: string
  file?: string
  error?: string
  createdAt: number
}

export type SponsorAction = 'skip' | 'manual' | 'show' | 'off'

export interface Settings {
  theme: 'system' | 'dark' | 'light'
  quality: 'auto' | '2160' | '1440' | '1080' | '720' | '480' | '360'
  autoplay: boolean
  playbackRate: number
  volume: number
  muted: boolean
  captionsLang: string
  captionsAuto: boolean
  theaterMode: boolean
  sponsorblock: boolean
  sponsorCategories: Record<string, SponsorAction>
  ryd: boolean
  dearrow: boolean
  hideShorts: boolean
  hideWatchedInFeeds: boolean
  hideComments: boolean
  hideRelated: boolean
  historyPaused: boolean
  searchHistory: boolean
  blockedChannels: { id: string; name: string }[]
  blockedKeywords: string[]
  region: string
  language: string
  proxy: string
  downloadDir: string
  notifyNewVideos: boolean
  audioOnly: boolean
  autoPip: boolean
  hoverPreview: boolean
  previewVolume: number
  persistSession: boolean
  invidiousInstance: string
  preferredClient: 'auto' | 'VISIONOS' | 'VISIONOS_HLS' | 'ANDROID_VR' | 'MWEB' | 'WEB_EMBEDDED' | 'TV' | 'IOS' | 'ytdlp'
}

export const SPONSOR_CATEGORIES: { id: string; label: string; color: string; defaultAction: SponsorAction }[] = [
  { id: 'sponsor', label: 'Sponsor', color: '#00d400', defaultAction: 'skip' },
  { id: 'selfpromo', label: 'Self promotion', color: '#ffff00', defaultAction: 'skip' },
  { id: 'interaction', label: 'Interaction reminder', color: '#cc00ff', defaultAction: 'skip' },
  { id: 'intro', label: 'Intro', color: '#00ffff', defaultAction: 'show' },
  { id: 'outro', label: 'Endcards / credits', color: '#0202ed', defaultAction: 'show' },
  { id: 'preview', label: 'Preview / recap', color: '#008fd6', defaultAction: 'show' },
  { id: 'music_offtopic', label: 'Non-music section', color: '#ff9900', defaultAction: 'skip' },
  { id: 'filler', label: 'Filler tangent', color: '#7300ff', defaultAction: 'show' },
  { id: 'poi_highlight', label: 'Highlight', color: '#ff1684', defaultAction: 'show' }
]

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  quality: 'auto',
  autoplay: true,
  playbackRate: 1,
  volume: 1,
  muted: false,
  captionsLang: '',
  captionsAuto: false,
  theaterMode: false,
  sponsorblock: true,
  sponsorCategories: Object.fromEntries(SPONSOR_CATEGORIES.map((c) => [c.id, c.defaultAction])),
  ryd: true,
  dearrow: false,
  hideShorts: false,
  hideWatchedInFeeds: false,
  hideComments: false,
  hideRelated: false,
  historyPaused: false,
  searchHistory: true,
  blockedChannels: [],
  blockedKeywords: [],
  region: 'US',
  language: 'en',
  proxy: '',
  downloadDir: '',
  notifyNewVideos: true,
  audioOnly: false,
  autoPip: true,
  hoverPreview: true,
  previewVolume: 0.5,
  persistSession: true,
  invidiousInstance: '',
  preferredClient: 'auto'
}

export interface AppInfo {
  version: string
  platform: string
  ytdlp: boolean
  ffmpeg: boolean
  dataDir: string
  downloadDir: string
}

export interface HealthResult {
  name: string
  ok: boolean
  detail: string
  ms: number
}

export interface LiveChatMessage {
  id: string
  author: string
  avatar?: string
  text: string
  isMember?: boolean
  isModerator?: boolean
  isOwner?: boolean
  amount?: string
  color?: string
}
