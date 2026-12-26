import { createHash, randomBytes } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { readFile, writeFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { safeStorage } from 'electron'
import type {
  SpotifyPlaylist,
  SpotifyPlaylistsPage,
  SpotifyProfile,
  SpotifyTrack,
} from '../shared/types'

interface TokenSet {
  accessToken: string
  refreshToken: string
  expiresAt: number
}

interface SpotifyUser {
  display_name: string | null
}

interface SpotifyPlayback {
  is_playing: boolean
  device?: {
    volume_percent: number | null
  }
  item: {
    name: string
    artists: Array<{ name: string }>
    album: {
      name: string
      images?: Array<{ url: string }>
    }
  } | null
}

const AUTH_ENDPOINT = 'https://accounts.spotify.com/authorize'
const TOKEN_ENDPOINT = 'https://accounts.spotify.com/api/token'
const API_ENDPOINT = 'https://api.spotify.com/v1'
const SCOPES = [
  'user-read-private',
  'user-read-playback-state',
  'user-read-currently-playing',
  'user-modify-playback-state',
  'playlist-read-private',
  'playlist-read-collaborative',
].join(' ')
const CALLBACK_TIMEOUT_MS = 5 * 60 * 1000

export class SpotifyService {
  private readonly tokenPath: string
  private readonly settingsPath: string
  private tokens: TokenSet | null = null
  private clientId = ''
  private refreshPromise: Promise<void> | null = null
  private activeAuth: {
    server: Server
    resolve: (value: { code: string }) => void
    reject: (error: Error) => void
  } | null = null

  constructor(private readonly dataPath: string) {
    this.tokenPath = join(dataPath, 'spotify-token')
    this.settingsPath = join(dataPath, 'spotify-settings.json')
  }

  async initialize(): Promise<void> {
    try {
      const settings = JSON.parse(await readFile(this.settingsPath, 'utf8')) as {
        clientId?: string
      }
      this.clientId = settings.clientId ?? ''
    } catch (error) {
      if (!isMissingFile(error)) throw error
    }

    try {
      const encrypted = await readFile(this.tokenPath)
      if (!safeStorage.isEncryptionAvailable()) {
        throw new Error('Secure token storage is unavailable on this device.')
      }
      this.tokens = JSON.parse(
        safeStorage.decryptString(encrypted),
      ) as TokenSet
    } catch (error) {
      if (isMissingFile(error)) return
      this.tokens = null
      await this.deleteTokenFile()
      throw new Error('Could not read the encrypted Spotify session.', { cause: error })
    }
  }

  async getConnection(): Promise<{
    connected: boolean
    configured: boolean
    clientId?: string
    profile?: SpotifyProfile
  }> {
    if (!this.tokens) {
      return {
        connected: false,
        configured: Boolean(this.clientId),
        ...(this.clientId ? { clientId: this.clientId } : {}),
      }
    }
    try {
      const profile = await this.request<SpotifyUser>('/me')
      return {
        connected: true,
        configured: true,
        clientId: this.clientId,
        profile: { displayName: profile.display_name || 'Spotify listener' },
      }
    } catch (error) {
      if (isUnauthorized(error)) {
        await this.clearSession()
        return {
          connected: false,
          configured: Boolean(this.clientId),
          ...(this.clientId ? { clientId: this.clientId } : {}),
        }
      }
      throw error
    }
  }

  async setClientId(clientId: string): Promise<void> {
    if (this.activeAuth) {
      throw new Error('Cancel Spotify sign-in before changing the client ID.')
    }
    const normalized = clientId.trim()
    if (!normalized || normalized.length > 200) {
      throw new Error('Enter a valid Spotify client ID.')
    }
    this.clientId = normalized
    await writeFile(this.settingsPath, JSON.stringify({ clientId: normalized }), {
      mode: 0o600,
    })
  }

  async connect(): Promise<SpotifyProfile> {
    if (!this.clientId) throw new Error('Add your Spotify client ID before connecting.')
    if (this.activeAuth) throw new Error('Spotify authorization is already in progress.')

    const verifier = randomBytes(32).toString('base64url')
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const state = randomBytes(24).toString('base64url')
    const { server, redirectUri } = await this.startCallbackServer(state)

    try {
      const authorizationUrl = new URL(AUTH_ENDPOINT)
      authorizationUrl.search = new URLSearchParams({
        client_id: this.clientId,
        response_type: 'code',
        redirect_uri: redirectUri,
        code_challenge_method: 'S256',
        code_challenge: challenge,
        state,
        scope: SCOPES,
      }).toString()
      const { code } = await this.waitForAuthorization(server, authorizationUrl.toString())
      const response = await fetch(TOKEN_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: this.clientId,
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
          code_verifier: verifier,
        }),
      })
      if (!response.ok) throw await spotifyError(response)

      const tokenData = await parseJsonResponse<{
        access_token: string
        refresh_token?: string
        expires_in: number
      }>(response, 'Spotify returned an invalid sign-in response. Please try again.')
      if (!tokenData.refresh_token) {
        throw new Error('Spotify did not return a refresh token. Please try again.')
      }
      this.tokens = {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token,
        expiresAt: Date.now() + tokenData.expires_in * 1000,
      }
      await this.saveTokens()

      try {
        const user = await this.request<SpotifyUser>('/me')
        return { displayName: user.display_name || 'Spotify listener' }
      } catch (error) {
        await this.clearSession()
        throw error
      }
    } finally {
      this.closeAuthServer()
    }
  }

  cancelConnect(): void {
    this.activeAuth?.reject(new Error('Spotify authorization was cancelled.'))
    this.closeAuthServer()
  }

  async disconnect(): Promise<void> {
    this.cancelConnect()
    await this.clearSession()
  }

  async getCurrentTrack(): Promise<SpotifyTrack | null> {
    try {
      const playback = await this.request<SpotifyPlayback | undefined>('/me/player')
      if (!playback?.item) return null
      return {
        name: playback.item.name,
        artists: playback.item.artists.map((artist) => artist.name),
        album: playback.item.album.name,
        artworkUrl: playback.item.album.images?.[0]?.url,
        isPlaying: playback.is_playing,
        ...(typeof playback.device?.volume_percent === 'number'
          ? { volumePercent: playback.device.volume_percent }
          : {}),
      }
    } catch (error) {
      if (isNoPlayback(error)) return null
      throw error
    }
  }

  async getMyPlaylists(): Promise<SpotifyPlaylist[]> {
    const playlists: SpotifyPlaylist[] = []
    let offset = 0

    try {
      while (true) {
        const page = await this.request<SpotifyPlaylistsPage>(
          `/me/playlists?limit=50&offset=${offset}`,
        )
        playlists.push(
          ...page.items.map((playlist) => ({
            id: playlist.id,
            uri: playlist.uri,
            name: playlist.name,
            description: playlist.description ?? '',
            artworkUrl: playlist.images?.[0]?.url,
          })),
        )
        offset += page.items.length
        if (page.items.length === 0 || offset >= page.total) break
      }
    } catch (error) {
      if (error instanceof SpotifyHttpError && error.status === 403) {
        throw new Error(
          'Spotify denied playlist access. Disconnect and reconnect to grant playlist permissions.',
        )
      }
      throw error
    }

    return playlists
  }

  async playPlaylist(playlistUri: string): Promise<void> {
    if (!/^spotify:playlist:[A-Za-z0-9]{22}$/.test(playlistUri)) {
      throw new Error('Choose a valid Spotify playlist.')
    }
    await this.playerCommand('PUT', '/me/player/play', {
      context_uri: playlistUri,
    })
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
    if (
      !Number.isInteger(volumePercent) ||
      volumePercent < 0 ||
      volumePercent > 100
    ) {
      throw new Error('Choose a volume between 0 and 100.')
    }
    await this.playerCommand(
      'PUT',
      `/me/player/volume?volume_percent=${volumePercent}`,
    )
  }

  private async playerCommand(
    method: 'PUT' | 'POST',
    path: string,
    body?: Record<string, string>,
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
      if (error instanceof SpotifyHttpError && error.status === 403) {
        if (error.message.toLowerCase().includes('premium')) {
          throw new Error('Spotify playback control requires a Premium account.')
        }
        throw new Error(
          'No Spotify playback device is available. Open Spotify on one of your devices and try again.',
        )
      }
      if (isNoPlayback(error)) {
        throw new Error(
          'No Spotify playback device is available. Open Spotify on one of your devices and try again.',
        )
      }
      throw error
    }
  }

  private async request<T = void>(
    path: string,
    init: RequestInit = {},
    responseMode: 'json' | 'none' = 'json',
  ): Promise<T> {
    const token = await this.getValidToken()
    const response = await fetch(`${API_ENDPOINT}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, ...init.headers },
    })
    if (response.status === 401) {
      await this.refreshToken()
      const retryToken = await this.getValidToken()
      const retry = await fetch(`${API_ENDPOINT}${path}`, {
        ...init,
        headers: { Authorization: `Bearer ${retryToken}`, ...init.headers },
      })
      if (!retry.ok) throw await spotifyError(retry)
      return responseMode === 'json' ? parseResponse<T>(retry) : (undefined as T)
    }
    if (!response.ok) throw await spotifyError(response)
    return responseMode === 'json' ? parseResponse<T>(response) : (undefined as T)
  }

  private async getValidToken(): Promise<string> {
    if (!this.tokens) throw new Error('Connect your Spotify account to continue.')
    if (this.tokens.expiresAt <= Date.now() + 60_000) await this.refreshToken()
    if (!this.tokens) throw new Error('Your Spotify session has expired. Connect again.')
    return this.tokens.accessToken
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
    if (!this.tokens) throw new Error('Connect your Spotify account to continue.')
    const response = await fetch(TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.clientId,
        grant_type: 'refresh_token',
        refresh_token: this.tokens.refreshToken,
      }),
    })
    if (!response.ok) {
      if (response.status === 400 || response.status === 401) await this.clearSession()
      throw await spotifyError(response)
    }
    const data = await parseJsonResponse<{
      access_token: string
      refresh_token?: string
      expires_in: number
    }>(
      response,
      'Spotify returned an invalid token refresh response. Reconnect your Spotify account.',
    )
    this.tokens = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? this.tokens.refreshToken,
      expiresAt: Date.now() + data.expires_in * 1000,
    }
    await this.saveTokens()
  }

  private async saveTokens(): Promise<void> {
    if (!this.tokens) return
    if (!safeStorage.isEncryptionAvailable()) {
      this.tokens = null
      throw new Error('Secure token storage is unavailable on this device.')
    }
    if (
      process.platform === 'linux' &&
      safeStorage.getSelectedStorageBackend() === 'basic_text'
    ) {
      this.tokens = null
      throw new Error('The system keychain is unavailable; Spotify tokens were not saved.')
    }
    await writeFile(
      this.tokenPath,
      safeStorage.encryptString(JSON.stringify(this.tokens)),
      { mode: 0o600 },
    )
  }

  private async clearSession(): Promise<void> {
    this.tokens = null
    await this.deleteTokenFile()
  }

  private async deleteTokenFile(): Promise<void> {
    try {
      await unlink(this.tokenPath)
    } catch (error) {
      if (!isMissingFile(error)) throw error
    }
  }

  private startCallbackServer(
    expectedState: string,
  ): Promise<{ server: Server; redirectUri: string }> {
    return new Promise((resolve, reject) => {
      const server = createServer((request, response) => {
        const requestUrl = new URL(request.url ?? '/', 'http://127.0.0.1')
        if (request.method !== 'GET' || requestUrl.pathname !== '/callback') {
          response.writeHead(404).end('Not found')
          return
        }
        const returnedState = requestUrl.searchParams.get('state')
        if (returnedState !== expectedState) {
          response.writeHead(400).end('Authorization state did not match. Return to PomoPlay.')
          return
        }
        const error = requestUrl.searchParams.get('error')
        const code = requestUrl.searchParams.get('code')
        if (error || !code) {
          response.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' })
            .end('<p>Spotify authorization was not completed. You can close this tab.</p>')
          this.activeAuth?.reject(new Error(error ?? 'Spotify did not return an authorization code.'))
          return
        }
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          .end('<p>Spotify connected. You can return to PomoPlay.</p>')
        this.activeAuth?.resolve({ code })
      })

      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        const address = server.address()
        if (!address || typeof address === 'string') {
          server.close()
          reject(new Error('Could not start Spotify sign-in.'))
          return
        }
        resolve({
          server,
          redirectUri: `http://127.0.0.1:${address.port}/callback`,
        })
      })
    })
  }

  private waitForAuthorization(
    server: Server,
    authorizationUrl: string,
  ): Promise<{ code: string }> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('Spotify sign-in timed out. Please try again.'))
        this.closeAuthServer()
      }, CALLBACK_TIMEOUT_MS)
      this.activeAuth = {
        server,
        resolve: (value) => {
          clearTimeout(timer)
          resolve(value)
        },
        reject: (error) => {
          clearTimeout(timer)
          reject(error)
        },
      }
      void import('electron').then(({ shell }) =>
        shell.openExternal(authorizationUrl).catch((error: Error) => {
          this.activeAuth?.reject(
            new Error(`Could not open your browser: ${error.message}`),
          )
          this.closeAuthServer()
        }),
      )
    })
  }

  private closeAuthServer(): void {
    const active = this.activeAuth
    this.activeAuth = null
    active?.server.close()
  }
}

async function parseResponse<T>(response: Response): Promise<T> {
  if (response.status === 204) return undefined as T
  const body = await response.text()
  if (!body.trim()) return undefined as T
  return parseJsonBody<T>(
    body,
    `Spotify returned an invalid response (${response.status}).`,
  )
}

async function parseJsonResponse<T>(
  response: Response,
  errorMessage: string,
): Promise<T> {
  return parseJsonBody<T>(await response.text(), errorMessage)
}

function parseJsonBody<T>(body: string, errorMessage: string): T {
  try {
    return JSON.parse(body) as T
  } catch {
    throw new Error(errorMessage)
  }
}

class SpotifyHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = 'SpotifyHttpError'
  }
}

async function spotifyError(response: Response): Promise<Error> {
  const body = await response.text()
  let detail = ''
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } | string }
    detail =
      typeof parsed.error === 'string'
        ? parsed.error
        : (parsed.error?.message ?? '')
  } catch {
    detail = ''
  }
  return new SpotifyHttpError(
    detail || `Spotify request failed (${response.status}).`,
    response.status,
  )
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

function isUnauthorized(error: unknown): boolean {
  return error instanceof SpotifyHttpError && error.status === 401
}

function isNoPlayback(error: unknown): boolean {
  return error instanceof SpotifyHttpError && error.status === 404
}
