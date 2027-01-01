import {
  DEFAULT_ALARM_SETTINGS,
  DEFAULT_SPOTIFY_CLIENT_ID,
  DEFAULT_TIMER_SETTINGS,
  isValidSpotifyClientId,
  type AlarmSettings,
  type AlarmSettingsApi,
  type PomodoroProject,
  type PomodoroTask,
  type PomodoroTaskInput,
  type SpotifyApi,
  type SpotifyConnection,
  type SpotifyDevice,
  type SpotifyDevicesResponse,
  type SpotifyPlaylist,
  type SpotifyPlaylistsPage,
  type SpotifyProfile,
  type SpotifyTrack,
  type TimerSettings,
  type TimerSettingsApi,
  type WorkItemsApi,
  type WorkItemsSnapshot,
} from '../../shared/types'
import {
  renumberWorkItems,
  reorderProjects,
  reorderTasks,
  sortWorkItems,
} from '../../shared/work-order'

const STORAGE_KEYS = {
  workItems: 'pomoplay.web.work-items.v1',
  timerSettings: 'pomoplay.web.timer-settings.v1',
  alarmSettings: 'pomoplay.web.alarm-settings.v1',
  spotifyClientId: 'pomoplay.web.spotify-client-id.v1',
  spotifyTokens: 'pomoplay.web.spotify-tokens.v1',
  spotifyAuth: 'pomoplay.web.spotify-auth.v1',
} as const

const SPOTIFY_AUTH_URL = 'https://accounts.spotify.com/authorize'
const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token'
const SPOTIFY_API_URL = 'https://api.spotify.com/v1'
const SPOTIFY_SCOPES = [
  'user-read-private',
  'user-read-playback-state',
  'user-read-currently-playing',
  'user-modify-playback-state',
  'playlist-read-private',
  'playlist-read-collaborative',
].join(' ')
const MAX_PROJECT_NAME_LENGTH = 100
const MAX_TASK_NAME_LENGTH = 200
const MAX_TASK_NOTES_LENGTH = 5000
const MAX_ESTIMATED_POMODOROS = 99
const MAX_SAFE_MINUTES = Math.floor(Number.MAX_SAFE_INTEGER / 60)

interface BrowserTokens {
  accessToken: string
  refreshToken: string
  expiresAt: number
}

interface PendingAuthorization {
  state: string
  verifier: string
  redirectUri: string
}

function isBrowserTokens(value: unknown): value is BrowserTokens {
  return (
    isRecord(value) &&
    typeof value.accessToken === 'string' &&
    typeof value.refreshToken === 'string' &&
    typeof value.expiresAt === 'number'
  )
}

interface SpotifyPlaybackResponse {
  is_playing: boolean
  device?: { volume_percent: number | null }
  item: {
    name: string
    external_urls?: { spotify?: string }
    artists: Array<{ name: string }>
    album: { external_urls?: { spotify?: string }; name: string; images?: Array<{ url: string }> }
  } | null
}

class SpotifyRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = 'SpotifyRequestError'
  }
}

function readStorage(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key)
  } catch (error) {
    throw new Error('Browser storage is unavailable. Check your privacy settings and try again.', {
      cause: error,
    })
  }
}

function writeStorage(storage: Storage, key: string, value: string): void {
  try {
    storage.setItem(key, value)
  } catch (error) {
    throw new Error('Could not save data in browser storage. Check available storage and try again.', {
      cause: error,
    })
  }
}

function removeStorage(storage: Storage, key: string): void {
  try {
    storage.removeItem(key)
  } catch (error) {
    throw new Error('Could not remove saved browser data.', { cause: error })
  }
}

function parseStoredJson<T>(value: string, message: string): T {
  try {
    return JSON.parse(value) as T
  } catch (error) {
    throw new Error(message, { cause: error })
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function cloneSnapshot(data: WorkItemsSnapshot): WorkItemsSnapshot {
  return {
    projects: data.projects.map((project) => ({ ...project })),
    tasks: data.tasks.map((task) => ({ ...task })),
  }
}

function isWorkItemsSnapshot(value: unknown): value is WorkItemsSnapshot {
  if (!isRecord(value) || !Array.isArray(value.projects) || !Array.isArray(value.tasks)) {
    return false
  }

  const projectIds = new Set<string>()
  for (const project of value.projects) {
    if (
      !isRecord(project) ||
      typeof project.id !== 'string' ||
      typeof project.name !== 'string' ||
      typeof project.createdAt !== 'string' ||
      projectIds.has(project.id)
    ) {
      return false
    }
    projectIds.add(project.id)
  }

  const taskIds = new Set<string>()
  return value.tasks.every((task: unknown) => {
    if (
      !isRecord(task) ||
      typeof task.id !== 'string' ||
      typeof task.name !== 'string' ||
      typeof task.estimatedPomodoros !== 'number' ||
      !Number.isInteger(task.estimatedPomodoros) ||
      task.estimatedPomodoros < 1 ||
      typeof task.completedPomodoros !== 'number' ||
      !Number.isInteger(task.completedPomodoros) ||
      task.completedPomodoros < 0 ||
      typeof task.notes !== 'string' ||
      (task.projectId !== null && typeof task.projectId !== 'string') ||
      typeof task.completed !== 'boolean' ||
      typeof task.createdAt !== 'string' ||
      typeof task.updatedAt !== 'string' ||
      taskIds.has(task.id) ||
      (task.projectId !== null && !projectIds.has(task.projectId))
    ) {
      return false
    }
    taskIds.add(task.id)
    return true
  })
}

function validateProjectName(value: string): string {
  if (typeof value !== 'string') throw new Error('Enter a valid project name.')
  const name = value.trim()
  if (!name || name.length > MAX_PROJECT_NAME_LENGTH) {
    throw new Error(`Project names must be between 1 and ${MAX_PROJECT_NAME_LENGTH} characters.`)
  }
  return name
}

function validateTaskInput(value: PomodoroTaskInput): PomodoroTaskInput {
  if (!value || typeof value !== 'object') throw new Error('Enter valid task details.')
  if (typeof value.name !== 'string') throw new Error('Enter a valid task name.')
  const name = value.name.trim()
  if (!name || name.length > MAX_TASK_NAME_LENGTH) {
    throw new Error(`Task names must be between 1 and ${MAX_TASK_NAME_LENGTH} characters.`)
  }
  if (
    !Number.isInteger(value.estimatedPomodoros) ||
    value.estimatedPomodoros < 1 ||
    value.estimatedPomodoros > MAX_ESTIMATED_POMODOROS
  ) {
    throw new Error(`Estimated Pomodoros must be between 1 and ${MAX_ESTIMATED_POMODOROS}.`)
  }
  if (typeof value.notes !== 'string' || value.notes.length > MAX_TASK_NOTES_LENGTH) {
    throw new Error(`Task notes must be ${MAX_TASK_NOTES_LENGTH} characters or fewer.`)
  }
  if (value.projectId !== null && typeof value.projectId !== 'string') {
    throw new Error('Choose a valid project.')
  }
  return {
    name,
    estimatedPomodoros: value.estimatedPomodoros,
    notes: value.notes,
    projectId: value.projectId,
  }
}

class BrowserWorkItemsService implements WorkItemsApi {
  private data: WorkItemsSnapshot | null = null
  private queue: Promise<void> = Promise.resolve()

  getData(): Promise<WorkItemsSnapshot> {
    return this.run(async () => cloneSnapshot(await this.load()))
  }

  reorderProjects(orderedIds: string[]): Promise<WorkItemsSnapshot> {
    return this.mutate((current) => reorderProjects(current, orderedIds))
  }

  reorderTasks(orderedIds: string[]): Promise<WorkItemsSnapshot> {
    return this.mutate((current) => reorderTasks(current, orderedIds))
  }

  createProject(name: string): Promise<WorkItemsSnapshot> {
    const normalizedName = validateProjectName(name)
    return this.mutate((current) => ({
      ...current,
      projects: [
        ...current.projects,
        {
          id: crypto.randomUUID(),
          name: normalizedName,
          createdAt: new Date().toISOString(),
          order: current.projects.length,
        },
      ],
    }))
  }

  updateProject(id: string, name: string): Promise<WorkItemsSnapshot> {
    const normalizedName = validateProjectName(name)
    return this.mutate((current) => {
      if (!current.projects.some((project) => project.id === id)) {
        throw new Error('That project no longer exists.')
      }
      return {
        ...current,
        projects: current.projects.map((project) =>
          project.id === id ? { ...project, name: normalizedName } : project,
        ),
      }
    })
  }

  deleteProject(id: string): Promise<WorkItemsSnapshot> {
    return this.mutate((current) => {
      if (!current.projects.some((project) => project.id === id)) {
        throw new Error('That project no longer exists.')
      }
      return {
        projects: current.projects.filter((project) => project.id !== id),
        tasks: current.tasks.map((task) =>
          task.projectId === id ? { ...task, projectId: null } : task,
        ),
      }
    })
  }

  createTask(input: PomodoroTaskInput): Promise<WorkItemsSnapshot> {
    const taskInput = validateTaskInput(input)
    return this.mutate((current) => {
      this.validateProjectReference(taskInput.projectId, current.projects)
      const now = new Date().toISOString()
      const task: PomodoroTask = {
        id: crypto.randomUUID(),
        ...taskInput,
        completedPomodoros: 0,
        completed: false,
        createdAt: now,
        updatedAt: now,
        order: current.tasks.length,
      }
      return { ...current, tasks: [...current.tasks, task] }
    })
  }

  updateTask(id: string, input: PomodoroTaskInput): Promise<WorkItemsSnapshot> {
    const taskInput = validateTaskInput(input)
    return this.mutate((current) => {
      this.validateProjectReference(taskInput.projectId, current.projects)
      if (!current.tasks.some((task) => task.id === id)) {
        throw new Error('That task no longer exists.')
      }
      return {
        ...current,
        tasks: current.tasks.map((task) =>
          task.id === id
            ? { ...task, ...taskInput, updatedAt: new Date().toISOString() }
            : task,
        ),
      }
    })
  }

  completePomodoro(id: string): Promise<WorkItemsSnapshot> {
    return this.mutate((current) => {
      if (!current.tasks.some((task) => task.id === id)) {
        throw new Error('That task no longer exists.')
      }
      return {
        ...current,
        tasks: current.tasks.map((task) =>
          task.id === id
            ? {
                ...task,
                completedPomodoros: task.completedPomodoros + 1,
                updatedAt: new Date().toISOString(),
              }
            : task,
        ),
      }
    })
  }

  clearCompletedTasks(): Promise<WorkItemsSnapshot> {
    return this.mutate((current) => ({
      ...current,
      tasks: current.tasks.filter((task) => !task.completed),
    }))
  }

  toggleTask(id: string): Promise<WorkItemsSnapshot> {
    return this.mutate((current) => {
      if (!current.tasks.some((task) => task.id === id)) {
        throw new Error('That task no longer exists.')
      }
      return {
        ...current,
        tasks: current.tasks.map((task) =>
          task.id === id
            ? { ...task, completed: !task.completed, updatedAt: new Date().toISOString() }
            : task,
        ),
      }
    })
  }

  deleteTask(id: string): Promise<WorkItemsSnapshot> {
    return this.mutate((current) => {
      if (!current.tasks.some((task) => task.id === id)) {
        throw new Error('That task no longer exists.')
      }
      return { ...current, tasks: current.tasks.filter((task) => task.id !== id) }
    })
  }

  private run<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation)
    this.queue = result.then(() => undefined, () => undefined)
    return result
  }

  private mutate(
    update: (current: WorkItemsSnapshot) => WorkItemsSnapshot,
  ): Promise<WorkItemsSnapshot> {
    return this.run(async () => {
      const next = renumberWorkItems(update(await this.load()))
      writeStorage(localStorage, STORAGE_KEYS.workItems, JSON.stringify(next))
      this.data = next
      return cloneSnapshot(next)
    })
  }

  private async load(): Promise<WorkItemsSnapshot> {
    if (this.data) return this.data
    const saved = readStorage(localStorage, STORAGE_KEYS.workItems)
    if (!saved) {
      this.data = { projects: [], tasks: [] }
      return this.data
    }
    const candidate = parseStoredJson<unknown>(
      saved,
      'Could not load saved projects and tasks from browser storage.',
    )
    if (!isWorkItemsSnapshot(candidate)) {
      throw new Error('Saved project and task data has an invalid format.')
    }
    this.data = sortWorkItems(candidate)
    return this.data
  }

  private validateProjectReference(
    projectId: string | null,
    projects: PomodoroProject[],
  ): void {
    if (projectId !== null && !projects.some((project) => project.id === projectId)) {
      throw new Error('The selected project no longer exists.')
    }
  }
}

function validateTimerSettings(value: unknown): TimerSettings {
  if (!isRecord(value)) throw new Error('Enter valid timer settings.')
  const isPositiveInteger = (item: unknown, maximum = Number.MAX_SAFE_INTEGER): item is number =>
    typeof item === 'number' && Number.isSafeInteger(item) && item >= 1 && item <= maximum
  if (
    !isPositiveInteger(value.focusMinutes, MAX_SAFE_MINUTES) ||
    !isPositiveInteger(value.shortBreakMinutes, MAX_SAFE_MINUTES) ||
    !isPositiveInteger(value.longBreakMinutes, MAX_SAFE_MINUTES) ||
    !isPositiveInteger(value.longBreakInterval)
  ) {
    throw new Error('Timer values must be positive whole numbers.')
  }
  return {
    focusMinutes: value.focusMinutes,
    shortBreakMinutes: value.shortBreakMinutes,
    longBreakMinutes: value.longBreakMinutes,
    longBreakInterval: value.longBreakInterval,
  }
}

function validateAlarmSettings(value: unknown): AlarmSettings {
  const sounds: AlarmSettings['sound'][] = [
    'gentle-bell',
    'soft-chime',
    'digital-beep',
    'morning-alarm',
    'soft-notification',
  ]
  if (!isRecord(value)) throw new Error('Enter valid alarm settings.')
  if (typeof value.enabled !== 'boolean') {
    throw new Error('Choose whether timer alarms are enabled.')
  }
  const sound = sounds.find((candidate) => candidate === value.sound)
  if (!sound) {
    throw new Error('Choose an available alarm sound.')
  }
  if (
    typeof value.volume !== 'number' ||
    !Number.isInteger(value.volume) ||
    value.volume < 0 ||
    value.volume > 100
  ) {
    throw new Error('Alarm volume must be a whole number from 0 to 100.')
  }
  return {
    enabled: value.enabled,
    sound,
    volume: value.volume,
  }
}

class BrowserTimerSettingsService implements TimerSettingsApi {
  async get(): Promise<TimerSettings> {
    const saved = readStorage(localStorage, STORAGE_KEYS.timerSettings)
    if (!saved) return { ...DEFAULT_TIMER_SETTINGS }
    return validateTimerSettings(
      parseStoredJson(saved, 'Could not load saved timer settings from browser storage.'),
    )
  }

  async save(settings: TimerSettings): Promise<TimerSettings> {
    const validated = validateTimerSettings(settings)
    writeStorage(localStorage, STORAGE_KEYS.timerSettings, JSON.stringify(validated))
    return { ...validated }
  }
}

class BrowserAlarmSettingsService implements AlarmSettingsApi {
  async get(): Promise<AlarmSettings> {
    const saved = readStorage(localStorage, STORAGE_KEYS.alarmSettings)
    if (!saved) return { ...DEFAULT_ALARM_SETTINGS }
    return validateAlarmSettings(
      parseStoredJson(saved, 'Could not load saved alarm settings from browser storage.'),
    )
  }

  async save(settings: AlarmSettings): Promise<AlarmSettings> {
    const validated = validateAlarmSettings(settings)
    writeStorage(localStorage, STORAGE_KEYS.alarmSettings, JSON.stringify(validated))
    return { ...validated }
  }
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function randomUrlSafeString(byteLength: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength))
  return bytesToBase64Url(bytes)
}

let loggedSpotifyRedirectUri: string | null = null

function getSpotifyRedirectUri(): string {
  const configured = import.meta.env.VITE_SPOTIFY_REDIRECT_URI?.trim()
  const baseUrl = new URL(import.meta.env.BASE_URL, window.location.origin)
  const callbackUrl = new URL('callback', baseUrl)
  const redirectUri = configured || callbackUrl.href
  const callbackPath = callbackUrl.pathname
  let parsed: URL
  try {
    parsed = new URL(redirectUri)
  } catch (error) {
    throw new Error('Set a valid Spotify callback URL in the web environment settings.', {
      cause: error,
    })
  }
  if (
    parsed.origin !== window.location.origin ||
    parsed.pathname !== callbackPath ||
    (window.location.protocol === 'https:' && parsed.protocol !== 'https:')
  ) {
    throw new Error(
      `The Spotify redirect URI must use HTTPS and end with ${callbackPath} on this deployment.`,
    )
  }
  if (import.meta.env.DEV && loggedSpotifyRedirectUri !== redirectUri) {
    console.info('[Spotify OAuth] redirect_uri:', redirectUri)
    loggedSpotifyRedirectUri = redirectUri
  }
  return redirectUri
}

function parseSpotifyErrorMessage(value: unknown, fallback: string): string {
  if (!isRecord(value)) return fallback
  const error = value.error
  const message = value.error_description
  if (typeof message === 'string') return message
  if (typeof error === 'string') return error
  if (isRecord(error) && typeof error.message === 'string') return error.message
  return fallback
}

async function responseError(response: Response): Promise<SpotifyRequestError> {
  let detail: unknown
  try {
    detail = await response.json()
  } catch {
    detail = null
  }
  const fallback = `Spotify request failed (${response.status}).`
  return new SpotifyRequestError(parseSpotifyErrorMessage(detail, fallback), response.status)
}

class BrowserSpotifyService implements SpotifyApi {
  private refreshPromise: Promise<void> | null = null

  async getConnection(): Promise<SpotifyConnection> {
    const redirectUri = getSpotifyRedirectUri()
    let clientId: string
    try {
      clientId = this.getClientId()
    } catch (error) {
      if (!(error instanceof Error)) throw error
      return {
        connected: false,
        configured: false,
        configurationError: error.message,
        redirectUri,
      }
    }
    const tokens = this.loadTokens()
    if (!tokens) {
      return {
        connected: false,
        configured: Boolean(clientId),
        ...(clientId ? { clientId } : {}),
        redirectUri,
      }
    }
    try {
      const profile = await this.request<{ display_name: string | null }>('/me')
      return {
        connected: true,
        configured: true,
        clientId,
        redirectUri,
        profile: { displayName: profile.display_name || 'Spotify listener' },
      }
    } catch (error) {
      if (error instanceof SpotifyRequestError && error.status === 401) {
        this.clearTokens()
        return {
          connected: false,
          configured: Boolean(clientId),
          ...(clientId ? { clientId } : {}),
          redirectUri,
        }
      }
      throw error
    }
  }

  async setClientId(clientId: string): Promise<void> {
    const normalized = clientId.trim()
    if (!isValidSpotifyClientId(normalized)) {
      throw new Error('Enter a valid Spotify client ID.')
    }
    writeStorage(localStorage, STORAGE_KEYS.spotifyClientId, normalized)
  }

  async connect(): Promise<SpotifyProfile> {
    const clientId = this.getClientId()

    const verifier = randomUrlSafeString(32)
    const challenge = bytesToBase64Url(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))),
    )
    const state = randomUrlSafeString(24)
    const redirectUri = getSpotifyRedirectUri()
    const pending: PendingAuthorization = { state, verifier, redirectUri }
    writeStorage(sessionStorage, STORAGE_KEYS.spotifyAuth, JSON.stringify(pending))
    const authorizationUrl = new URL(SPOTIFY_AUTH_URL)
    authorizationUrl.search = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: pending.redirectUri,
      code_challenge_method: 'S256',
      code_challenge: challenge,
      state,
      scope: SPOTIFY_SCOPES,
    }).toString()
    window.location.assign(authorizationUrl.toString())
    return new Promise<SpotifyProfile>(() => {})
  }

  async completeAuthorization(callbackUrl: string): Promise<SpotifyProfile> {
    const callback = new URL(callbackUrl)
    const authError = callback.searchParams.get('error')
    const code = callback.searchParams.get('code')
    const returnedState = callback.searchParams.get('state')
    const saved = readStorage(sessionStorage, STORAGE_KEYS.spotifyAuth)
    removeStorage(sessionStorage, STORAGE_KEYS.spotifyAuth)

    if (!saved) throw new Error('This Spotify sign-in session expired. Return and try again.')
    const pending = parseStoredJson<PendingAuthorization>(
      saved,
      'Could not verify this Spotify sign-in session.',
    )
    if (!pending.state || !pending.verifier || pending.state !== returnedState) {
      throw new Error('This Spotify sign-in could not be verified. Return and try again.')
    }
    if (
      typeof pending.redirectUri !== 'string' ||
      pending.redirectUri !== getSpotifyRedirectUri()
    ) {
      throw new Error(
        'The Spotify callback URL changed during sign-in. Return to Pomora and connect again.',
      )
    }
    const redirectUrl = new URL(pending.redirectUri)
    if (callback.origin !== redirectUrl.origin || callback.pathname !== redirectUrl.pathname) {
      throw new Error('Spotify returned to an unexpected callback URL. Please try again.')
    }
    if (authError) {
      throw new Error(
        authError === 'access_denied'
          ? 'Spotify sign-in was cancelled.'
          : 'Spotify could not complete sign-in.',
      )
    }
    if (!code) throw new Error('Spotify did not return an authorization code.')

    const clientId = this.getClientId()
    if (!clientId) throw new Error('Add your Spotify client ID before connecting.')
    const response = await fetch(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        grant_type: 'authorization_code',
        code,
        redirect_uri: pending.redirectUri,
        code_verifier: pending.verifier,
      }),
    })
    if (!response.ok) throw await responseError(response)
    const data = await response.json() as {
      access_token?: unknown
      refresh_token?: unknown
      expires_in?: unknown
    }
    if (
      typeof data.access_token !== 'string' ||
      typeof data.refresh_token !== 'string' ||
      typeof data.expires_in !== 'number'
    ) {
      throw new Error('Spotify returned an invalid sign-in response. Please try again.')
    }
    this.saveTokens({
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Date.now() + data.expires_in * 1000,
    })
    try {
      const profile = await this.request<{ display_name: string | null }>('/me')
      return { displayName: profile.display_name || 'Spotify listener' }
    } catch (error) {
      this.clearTokens()
      throw error
    }
  }

  async cancelConnect(): Promise<void> {
    removeStorage(sessionStorage, STORAGE_KEYS.spotifyAuth)
  }

  async disconnect(): Promise<void> {
    this.clearTokens()
    await this.cancelConnect()
  }

  async getCurrentTrack(): Promise<SpotifyTrack | null> {
    try {
      const playback = await this.request<SpotifyPlaybackResponse | null>('/me/player')
      if (!playback?.item) return null
      return {
        name: playback.item.name,
        artists: playback.item.artists.map((artist) => artist.name),
        album: playback.item.album.name,
        artworkUrl: playback.item.album.images?.[0]?.url,
        trackUrl: playback.item.external_urls?.spotify,
        albumUrl: playback.item.album.external_urls?.spotify,
        isPlaying: playback.is_playing,
        ...(typeof playback.device?.volume_percent === 'number'
          ? { volumePercent: playback.device.volume_percent }
          : {}),
      }
    } catch (error) {
      if (error instanceof SpotifyRequestError && error.status === 404) return null
      throw error
    }
  }

  async getMyPlaylists(): Promise<SpotifyPlaylist[]> {
    const playlists: SpotifyPlaylistsPage['items'] = []
    let offset = 0
    let total = Number.POSITIVE_INFINITY
    try {
      while (offset < total) {
        const page = await this.request<SpotifyPlaylistsPage>(
          `/me/playlists?limit=50&offset=${offset}`,
        )
        playlists.push(...page.items)
        offset += page.items.length
        total = page.total
        if (page.items.length === 0) break
      }
    } catch (error) {
      if (error instanceof SpotifyRequestError && error.status === 403) {
        throw new Error(
          'Spotify denied playlist access. Disconnect and reconnect to grant playlist permissions.',
        )
      }
      throw error
    }
    return playlists.map((playlist) => ({
      id: playlist.id,
      uri: playlist.uri,
      name: playlist.name,
      description: playlist.description ?? '',
      artworkUrl: playlist.images?.[0]?.url,
    })) satisfies SpotifyPlaylist[]
  }

  async playPlaylist(playlistUri: string): Promise<void> {
    if (!/^spotify:playlist:[A-Za-z0-9]{22}$/.test(playlistUri)) {
      throw new Error('Choose a valid Spotify playlist.')
    }
    await this.playerCommand('PUT', '/me/player/play', { context_uri: playlistUri })
  }

  async play(): Promise<void> {
    await this.playerCommand('PUT', '/me/player/play')
  }

  async pause(): Promise<void> {
    await this.playerCommand('PUT', '/me/player/pause')
  }

  async next(): Promise<void> {
    await this.playerCommand('POST', '/me/player/next')
  }

  async previous(): Promise<void> {
    await this.playerCommand('POST', '/me/player/previous')
  }

  async setVolume(volumePercent: number): Promise<void> {
    if (!Number.isInteger(volumePercent) || volumePercent < 0 || volumePercent > 100) {
      throw new Error('Choose a volume between 0 and 100.')
    }
    await this.playerCommand('PUT', `/me/player/volume?volume_percent=${volumePercent}`)
  }

  private getClientId(): string {
    const environmentClientId = import.meta.env.VITE_SPOTIFY_CLIENT_ID?.trim()
    const saved = environmentClientId
      ? null
      : readStorage(localStorage, STORAGE_KEYS.spotifyClientId)?.trim()
    const clientId =
      environmentClientId || saved || DEFAULT_SPOTIFY_CLIENT_ID
    if (!isValidSpotifyClientId(clientId)) {
      throw new Error(
        'The Spotify client ID is invalid. Set VITE_SPOTIFY_CLIENT_ID to a 32-character client ID.',
      )
    }
    return clientId
  }

  private loadTokens(): BrowserTokens | null {
    const saved = readStorage(sessionStorage, STORAGE_KEYS.spotifyTokens)
    if (!saved) return null
    const tokens = parseStoredJson<unknown>(saved, 'Could not read the Spotify browser session.')
    if (!isBrowserTokens(tokens)) {
      this.clearTokens()
      throw new Error('The saved Spotify browser session is invalid. Reconnect Spotify.')
    }
    return tokens
  }

  private saveTokens(tokens: BrowserTokens): void {
    writeStorage(sessionStorage, STORAGE_KEYS.spotifyTokens, JSON.stringify(tokens))
  }

  private clearTokens(): void {
    removeStorage(sessionStorage, STORAGE_KEYS.spotifyTokens)
  }

  private async getValidToken(): Promise<string> {
    const tokens = this.loadTokens()
    if (!tokens) throw new Error('Connect your Spotify account to continue.')
    if (tokens.expiresAt <= Date.now() + 60_000) await this.refreshToken()
    const refreshed = this.loadTokens()
    if (!refreshed) throw new Error('Your Spotify session has expired. Connect again.')
    return refreshed.accessToken
  }

  private async refreshToken(): Promise<void> {
    if (this.refreshPromise) return this.refreshPromise
    const operation = this.performTokenRefresh()
    this.refreshPromise = operation
    try {
      await operation
    } finally {
      if (this.refreshPromise === operation) this.refreshPromise = null
    }
  }

  private async performTokenRefresh(): Promise<void> {
    const tokens = this.loadTokens()
    if (!tokens) throw new Error('Connect your Spotify account to continue.')
    const response = await fetch(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.getClientId(),
        grant_type: 'refresh_token',
        refresh_token: tokens.refreshToken,
      }),
    })
    if (!response.ok) {
      if (response.status === 400 || response.status === 401) this.clearTokens()
      throw await responseError(response)
    }
    const data = await response.json() as {
      access_token?: unknown
      refresh_token?: unknown
      expires_in?: unknown
    }
    if (typeof data.access_token !== 'string' || typeof data.expires_in !== 'number') {
      throw new Error('Spotify returned an invalid token refresh response. Reconnect your account.')
    }
    this.saveTokens({
      accessToken: data.access_token,
      refreshToken: typeof data.refresh_token === 'string'
        ? data.refresh_token
        : tokens.refreshToken,
      expiresAt: Date.now() + data.expires_in * 1000,
    })
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    responseMode: 'json' | 'none' = 'json',
  ): Promise<T> {
    const send = async (token: string) => fetch(`${SPOTIFY_API_URL}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, ...init.headers },
    }).catch((cause: unknown) => {
      throw new Error('Couldn’t reach Spotify. Check your internet connection and try again.', { cause })
    })
    let response = await send(await this.getValidToken())
    if (response.status === 401) {
      await this.refreshToken()
      response = await send(await this.getValidToken())
    }
    if (!response.ok) throw await responseError(response)
    if (responseMode === 'none' || response.status === 204) return undefined as T
    return await response.json() as T
  }

  async getDevices(): Promise<SpotifyDevice[]> {
    const response = await this.request<SpotifyDevicesResponse>('/me/player/devices')
    // Devices without an ID cannot be targeted by the Web API.
    return response.devices.flatMap((device) =>
      device.id
        ? [{
            id: device.id,
            name: device.name,
            type: device.type,
            isActive: device.is_active,
            isRestricted: device.is_restricted,
          }]
        : [],
    )
  }

  async transferPlayback(deviceId: string): Promise<void> {
    await this.playerCommand('PUT', '/me/player', { device_ids: [deviceId] })
  }

  private async playerCommand(
    method: 'PUT' | 'POST',
    path: string,
    body?: Record<string, string | string[]>,
  ): Promise<void> {
    try {
      await this.request(
        path,
        {
          method,
          ...(body
            ? {
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
              }
            : {}),
        },
        'none',
      )
    } catch (error) {
      if (error instanceof SpotifyRequestError && error.status === 403) {
        if (error.message.toLowerCase().includes('premium')) {
          throw new Error('Spotify playback control requires a Premium account.')
        }
        throw new Error('Spotify doesn’t allow that action right now on this device or for this content.')
      }
      if (error instanceof SpotifyRequestError && error.status === 404) {
        throw new Error(
          'No active Spotify device. Choose one in the player, or open Spotify on a device and try again.',
        )
      }
      throw error
    }
  }
}

export function createWebApis(): {
  workItems: WorkItemsApi
  timerSettings: TimerSettingsApi
  alarmSettings: AlarmSettingsApi
  spotify: SpotifyApi
} {
  return {
    workItems: new BrowserWorkItemsService(),
    timerSettings: new BrowserTimerSettingsService(),
    alarmSettings: new BrowserAlarmSettingsService(),
    spotify: new BrowserSpotifyService(),
  }
}

export async function completeSpotifyAuthorization(url: string): Promise<SpotifyProfile> {
  return new BrowserSpotifyService().completeAuthorization(url)
}
