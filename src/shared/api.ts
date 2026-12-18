import type {
  AppInfo,
  Branding,
  ChannelDetails,
  ChannelSort,
  ChannelTab,
  CommentsPage,
  DislikeInfo,
  DownloadEntry,
  FeedItem,
  HealthResult,
  HistoryEntry,
  LocalPlaylist,
  Page,
  PlaylistDetails,
  SearchFilters,
  Settings,
  SponsorSegment,
  StreamSource,
  Subscription,
  VideoDetails,
  VideoItem
} from './types'

/**
 * Every function the UI can call in the main process.
 * Main implements this object; the renderer gets a typed proxy of it.
 */
export interface OpentubeApi {
  // ---- YouTube ----
  search(query: string, filters?: SearchFilters): Promise<Page & { correctedQuery?: string }>
  suggestions(query: string): Promise<string[]>
  video(id: string): Promise<VideoDetails>
  stream(id: string, opts: { audioOnly?: boolean; avoid?: string[]; preview?: boolean }): Promise<StreamSource>
  captions(videoId: string, trackId: string): Promise<string>
  comments(videoId: string, sort: 'top' | 'newest'): Promise<CommentsPage>
  commentReplies(token: string): Promise<CommentsPage>
  continuation(token: string): Promise<Page>
  commentsContinuation(token: string): Promise<CommentsPage>
  channel(id: string): Promise<ChannelDetails>
  channelTab(id: string, tab: ChannelTab, sort?: ChannelSort): Promise<Page>
  channelSearch(id: string, query: string): Promise<Page>
  playlist(id: string): Promise<PlaylistDetails>
  playlistContinuation(token: string): Promise<{ items: VideoItem[]; continuation?: string }>
  resolveUrl(url: string): Promise<{ kind: 'video' | 'channel' | 'playlist' | 'search'; id: string; t?: number } | null>
  explore(category: string): Promise<Page>
  home(): Promise<Page>
  subscriptionFeed(force?: boolean): Promise<{ items: VideoItem[]; errors: string[]; updatedAt: number }>
  recommended(): Promise<VideoItem[]>
  /** Last Home feed, so the page can paint instantly while it refreshes. */
  homeSnapshot(): Promise<VideoItem[]>
  saveHomeSnapshot(items: VideoItem[]): Promise<void>
  /** Warm the caches for a video the user is likely to open. */
  prefetch(id: string, opts?: { stream?: boolean }): Promise<void>
  /** Teach the local recommender: hide a video, or see less of a channel. Undo reverses it. */
  feedback(kind: 'notInterested' | 'lessChannel', video: VideoItem, undo?: boolean): Promise<void>
  /** What the recommender thinks you like, for the Settings page. */
  interests(): Promise<{ topics: string[]; lessChannels: { id: string; name: string }[]; hidden: number }>
  resetRecommendations(): Promise<void>
  shortsInfo(id: string): Promise<VideoDetails>
  health(): Promise<HealthResult[]>
  liveChatStart(videoId: string): Promise<boolean>
  liveChatStop(): Promise<void>

  // ---- extra services ----
  sponsorSegments(videoId: string, categories: string[]): Promise<SponsorSegment[]>
  dislikes(videoId: string): Promise<DislikeInfo | null>
  branding(videoId: string): Promise<Branding | null>

  // ---- local data ----
  getSettings(): Promise<Settings>
  setSettings(patch: Partial<Settings>): Promise<Settings>
  subscriptions(): Promise<Subscription[]>
  subscribe(ch: { id: string; name: string; avatar?: string }): Promise<Subscription[]>
  unsubscribe(id: string): Promise<Subscription[]>
  history(): Promise<HistoryEntry[]>
  addHistory(video: VideoItem, progressSec: number): Promise<void>
  removeHistory(videoId: string): Promise<void>
  clearHistory(): Promise<void>
  progressFor(ids: string[]): Promise<Record<string, number>>
  playlists(): Promise<LocalPlaylist[]>
  createPlaylist(name: string, description?: string): Promise<LocalPlaylist>
  renamePlaylist(id: string, name: string, description?: string): Promise<void>
  deletePlaylist(id: string): Promise<void>
  addToPlaylist(id: string, video: VideoItem): Promise<void>
  removeFromPlaylist(id: string, videoId: string): Promise<void>
  movePlaylistItem(id: string, from: number, to: number): Promise<void>
  savedRemotePlaylists(): Promise<{ id: string; title: string; thumbnail: string; channel?: string; videoCount?: string }[]>
  toggleSavedPlaylist(p: { id: string; title: string; thumbnail: string; channel?: string; videoCount?: string }): Promise<boolean>
  searchHistory(): Promise<string[]>
  addSearchHistory(q: string): Promise<void>
  clearSearchHistory(): Promise<void>
  rememberRelated(fromId: string, items: VideoItem[]): Promise<void>

  // ---- import / export ----
  importFile(): Promise<{ subscriptions: number; history: number; playlists: number; message: string } | null>
  exportBackup(): Promise<string | null>
  resetAll(): Promise<void>

  // ---- downloads ----
  downloads(): Promise<DownloadEntry[]>
  download(video: VideoItem, format: 'video' | 'audio', quality: string): Promise<DownloadEntry>
  cancelDownload(id: string): Promise<void>
  removeDownload(id: string, deleteFile: boolean): Promise<void>
  revealDownload(id: string): Promise<void>
  chooseDownloadDir(): Promise<string | null>
  updateYtdlp(): Promise<string>

  // ---- app ----
  appInfo(): Promise<AppInfo>
  openExternal(url: string): Promise<void>
  copyText(text: string): Promise<void>
  setFullscreen(on: boolean): Promise<void>
}

export type ApiName = keyof OpentubeApi

/** Events pushed from main to the renderer. */
export interface OpentubeEvents {
  'downloads:changed': DownloadEntry[]
  'livechat:messages': import('./types').LiveChatMessage[]
  'navigate': string
  'subscriptions:new': FeedItem[]
}
