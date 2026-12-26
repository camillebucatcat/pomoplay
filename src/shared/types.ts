export interface SpotifyProfile {
  displayName: string
}

export const DEFAULT_SPOTIFY_CLIENT_ID = 'e7e5462dd566468db014b88fc39e924d'

export function isValidSpotifyClientId(value: string): boolean {
  return /^[A-Za-z0-9]{32}$/.test(value)
}

export interface SpotifyConnection {
  connected: boolean
  configured: boolean
  configurationError?: string
  clientId?: string
  redirectUri?: string
  profile?: SpotifyProfile
}

export interface SpotifyTrack {
  name: string
  artists: string[]
  album: string
  artworkUrl?: string
  isPlaying: boolean
  volumePercent?: number
}

export interface SpotifyPlaylist {
  id: string
  uri: string
  name: string
  description: string
  artworkUrl?: string
}

export const FEATURED_SPOTIFY_PLAYLISTS: SpotifyPlaylist[] = [
  {
    id: '37i9dQZF1DWZeKCadgRdKQ',
    uri: 'spotify:playlist:37i9dQZF1DWZeKCadgRdKQ',
    name: 'Deep Focus',
    description: 'Atmospheric soundscapes for deep concentration.',
    artworkUrl: 'https://i.scdn.co/image/ab67706f000000026020f2f6476db518ef747da4',
  },
  {
    id: '37i9dQZF1DWWQRwui0ExPn',
    uri: 'spotify:playlist:37i9dQZF1DWWQRwui0ExPn',
    name: 'Lo-Fi Beats',
    description: 'Warm, mellow beats for steady focus.',
    artworkUrl: 'https://i.scdn.co/image/ab67706f00000002266beb50b0032b0f140a749e',
  },
  {
    id: '37i9dQZF1DX4sWSpwq3LiO',
    uri: 'spotify:playlist:37i9dQZF1DX4sWSpwq3LiO',
    name: 'Peaceful Piano',
    description: 'Gentle piano pieces for a calmer work session.',
    artworkUrl: 'https://i.scdn.co/image/ab67706f0000000270e1fb7db7b45809d6a80377',
  },
  {
    id: '37i9dQZF1DX8Uebhn9wzrS',
    uri: 'spotify:playlist:37i9dQZF1DX8Uebhn9wzrS',
    name: 'Chill Lofi Study Beats',
    description: 'Laid-back lo-fi rhythms for study and work.',
    artworkUrl: 'https://i.scdn.co/image/ab67706f000000021498ddc160581579f9b55979',
  },
  {
    id: '37i9dQZF1DX9sIqqvKsjG8',
    uri: 'spotify:playlist:37i9dQZF1DX9sIqqvKsjG8',
    name: 'Instrumental Study',
    description: 'Instrumental music to keep distractions away.',
    artworkUrl: 'https://i.scdn.co/image/ab67706f000000026cb530ab9aafafdaab62f4bb',
  },
  {
    id: '37i9dQZF1DWV7EzJMK2FUI',
    uri: 'spotify:playlist:37i9dQZF1DWV7EzJMK2FUI',
    name: 'Jazz in the Background',
    description: 'Soft jazz for an easy, unhurried flow.',
    artworkUrl: 'https://i.scdn.co/image/ab67706f00000002472120b92edea982b5feb264',
  },
]

export interface SpotifyPlaylistApiItem {
  id: string
  name: string
  description: string | null
  uri: string
  images?: Array<{ url: string }>
}

export interface SpotifyPlaylistsPage {
  items: SpotifyPlaylistApiItem[]
  total: number
}

export interface PomodoroProject {
  id: string
  name: string
  createdAt: string
}

export interface PomodoroTask {
  id: string
  name: string
  estimatedPomodoros: number
  completedPomodoros: number
  notes: string
  projectId: string | null
  completed: boolean
  createdAt: string
  updatedAt: string
}

export interface WorkItemsSnapshot {
  projects: PomodoroProject[]
  tasks: PomodoroTask[]
}

export interface TimerSettings {
  focusMinutes: number
  shortBreakMinutes: number
  longBreakMinutes: number
  longBreakInterval: number
}

export const DEFAULT_TIMER_SETTINGS: TimerSettings = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  longBreakInterval: 4,
}

export type AlarmSound =
  | 'gentle-bell'
  | 'soft-chime'
  | 'digital-beep'
  | 'morning-alarm'
  | 'soft-notification'

export interface AlarmSettings {
  enabled: boolean
  sound: AlarmSound
  volume: number
}

export const DEFAULT_ALARM_SETTINGS: AlarmSettings = {
  enabled: true,
  sound: 'gentle-bell',
  volume: 65,
}

export interface PomodoroTaskInput {
  name: string
  estimatedPomodoros: number
  notes: string
  projectId: string | null
}

export interface WorkItemsApi {
  getData(): Promise<WorkItemsSnapshot>
  createProject(name: string): Promise<WorkItemsSnapshot>
  updateProject(id: string, name: string): Promise<WorkItemsSnapshot>
  deleteProject(id: string): Promise<WorkItemsSnapshot>
  createTask(input: PomodoroTaskInput): Promise<WorkItemsSnapshot>
  updateTask(id: string, input: PomodoroTaskInput): Promise<WorkItemsSnapshot>
  completePomodoro(id: string): Promise<WorkItemsSnapshot>
  clearCompletedTasks(): Promise<WorkItemsSnapshot>
  toggleTask(id: string): Promise<WorkItemsSnapshot>
  deleteTask(id: string): Promise<WorkItemsSnapshot>
}

export interface TimerSettingsApi {
  get(): Promise<TimerSettings>
  save(settings: TimerSettings): Promise<TimerSettings>
}

export interface AlarmSettingsApi {
  get(): Promise<AlarmSettings>
  save(settings: AlarmSettings): Promise<AlarmSettings>
}

export type WebPushPermission =
  | 'default'
  | 'granted'
  | 'denied'
  | 'unsupported'

export interface WebPushUser {
  email: string | null
  displayName: string | null
}

export interface WebPushStatus {
  supported: boolean
  permission: WebPushPermission
  authConfigured: boolean
  pushConfigured: boolean
  subscribed: boolean
  subscriptionCount: number
  user: WebPushUser | null
}

export interface WebPushTimerSchedule {
  sessionId: string
  mode: 'focus' | 'short' | 'long'
  dueAt: number
}

export interface WebPushApi {
  getStatus(): Promise<WebPushStatus>
  signIn(): void
  signOut(): Promise<WebPushStatus>
  setEnabled(enabled: boolean): Promise<WebPushStatus>
  scheduleTimer(schedule: WebPushTimerSchedule): Promise<boolean>
  cancelTimer(sessionId: string): Promise<void>
  completeTimer(sessionId: string): Promise<void>
}

export interface SpotifyApi {
  getConnection(): Promise<SpotifyConnection>
  setClientId(clientId: string): Promise<void>
  connect(): Promise<SpotifyProfile>
  cancelConnect(): Promise<void>
  disconnect(): Promise<void>
  getCurrentTrack(): Promise<SpotifyTrack | null>
  getMyPlaylists(): Promise<SpotifyPlaylist[]>
  playPlaylist(playlistUri: string): Promise<void>
  play(): Promise<void>
  pause(): Promise<void>
  next(): Promise<void>
  previous(): Promise<void>
  setVolume(volumePercent: number): Promise<void>
}
