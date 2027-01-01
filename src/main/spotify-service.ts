import { createHash, randomBytes } from 'node:crypto'
import { createServer, type Server, type ServerResponse } from 'node:http'
import { readFile, writeFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { app, safeStorage } from 'electron'
import type {
  SpotifyDevice,
  SpotifyDevicesResponse,
  SpotifyPlaylist,
  SpotifyPlaylistsPage,
  SpotifyProfile,
  SpotifyTrack,
} from '../shared/types'
import {
  DEFAULT_SPOTIFY_CLIENT_ID,
  isValidSpotifyClientId,
} from '../shared/types'

declare const __POMOPLAY_SPOTIFY_CLIENT_ID__: string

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
    external_urls?: { spotify?: string }
    artists: Array<{ name: string }>
    album: {
      name: string
      external_urls?: { spotify?: string }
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
const callbackPageHeaders = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Content-Security-Policy':
    "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
}

export class SpotifyService {
  private readonly tokenPath: string
  private readonly settingsPath: string
  private tokens: TokenSet | null = null
  private clientId = ''
  private configurationError = ''
  private refreshPromise: Promise<void> | null = null
  private activeAuth: {
    server: Server
    resolve: (value: { code: string; response: ServerResponse }) => void
    reject: (error: Error) => void
  } | null = null

  constructor(private readonly dataPath: string) {
    this.tokenPath = join(dataPath, 'spotify-token')
    this.settingsPath = join(dataPath, 'spotify-settings.json')
  }

  async initialize(): Promise<void> {
    let shouldReEncrypt = false
    let savedClientId = ''
    try {
      const settings = JSON.parse(await readFile(this.settingsPath, 'utf8')) as {
        clientId?: string
      }
      savedClientId = settings.clientId ?? ''
    } catch (error) {
      if (!isMissingFile(error)) throw error
    }

    const configuredClientId =
      process.env.POMOPLAY_SPOTIFY_CLIENT_ID?.trim() ||
      __POMOPLAY_SPOTIFY_CLIENT_ID__.trim() ||
      savedClientId.trim() ||
      DEFAULT_SPOTIFY_CLIENT_ID
    if (isValidSpotifyClientId(configuredClientId)) {
      this.clientId = configuredClientId
    } else {
      this.configurationError =
        'The Spotify client ID configuration is invalid. Set POMOPLAY_SPOTIFY_CLIENT_ID to a 32-character client ID.'
    }

    try {
      const encrypted = await readFile(this.tokenPath)
      if (!(await safeStorage.isAsyncEncryptionAvailable())) {
        throw new Error('Secure token storage is unavailable on this device.')
      }
      const decrypted = await safeStorage.decryptStringAsync(encrypted)
      this.tokens = JSON.parse(decrypted.result) as TokenSet
      shouldReEncrypt = decrypted.shouldReEncrypt
    } catch (error) {
      if (isMissingFile(error)) return
      this.tokens = null
      await this.deleteTokenFile()
      throw new Error('Could not read the encrypted Spotify session.', { cause: error })
    }

    // Outside the try above so a failed re-save does not delete a readable session.
    if (shouldReEncrypt) await this.saveTokens()
  }

  async getConnection(): Promise<{
    connected: boolean
    configured: boolean
    configurationError?: string
    clientId?: string
    profile?: SpotifyProfile
  }> {
    if (this.configurationError) {
      return {
        connected: false,
        configured: false,
        configurationError: this.configurationError,
      }
    }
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
    if (!isValidSpotifyClientId(normalized)) {
      throw new Error('Enter a valid Spotify client ID.')
    }
    this.clientId = normalized
    this.configurationError = ''
    await writeFile(this.settingsPath, JSON.stringify({ clientId: normalized }), {
      mode: 0o600,
    })
  }

  async connect(): Promise<SpotifyProfile> {
    if (this.configurationError) throw new Error(this.configurationError)
    if (!this.clientId) throw new Error('Spotify client ID configuration is unavailable.')
    if (this.activeAuth) throw new Error('Spotify authorization is already in progress.')

    const verifier = randomBytes(32).toString('base64url')
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const state = randomBytes(24).toString('base64url')
    const appIcon = await readFile(join(app.getAppPath(), 'build', 'icons', 'pomoplay.png'))
    const appIconDataUrl = `data:image/png;base64,${appIcon.toString('base64')}`
    const { server, redirectUri } = await this.startCallbackServer(state, appIconDataUrl)
    let callbackResponse: ServerResponse | null = null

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
      const { code, response: browserResponse } = await this.waitForAuthorization(
        server,
        authorizationUrl.toString(),
      )
      callbackResponse = browserResponse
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
        this.finishCallbackPage(browserResponse, 'success')
        return { displayName: user.display_name || 'Spotify listener' }
      } catch (error) {
        await this.clearSession()
        throw error
      }
    } catch (error) {
      if (callbackResponse) this.finishCallbackPage(callbackResponse, 'error')
      throw error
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
        trackUrl: playback.item.external_urls?.spotify,
        albumUrl: playback.item.album.external_urls?.spotify,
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
      if (error instanceof SpotifyHttpError && error.status === 403) {
        if (error.message.toLowerCase().includes('premium')) {
          throw new Error('Spotify playback control requires a Premium account.')
        }
        throw new Error('Spotify doesn’t allow that action right now on this device or for this content.')
      }
      if (isNoPlayback(error)) {
        throw new Error(
          'No active Spotify device. Choose one in the player, or open Spotify on a device and try again.',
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
    const response = await reachSpotify(`${API_ENDPOINT}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, ...init.headers },
    })
    if (response.status === 401) {
      await this.refreshToken()
      const retryToken = await this.getValidToken()
      const retry = await reachSpotify(`${API_ENDPOINT}${path}`, {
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
    const tokens = this.tokens
    if (!tokens) return
    if (!(await safeStorage.isAsyncEncryptionAvailable())) {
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
    const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(tokens))
    // The session may have been cleared or replaced while encrypting.
    if (this.tokens !== tokens) return
    await writeFile(this.tokenPath, encrypted, { mode: 0o600 })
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
    appIconDataUrl: string,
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
          response
            .writeHead(400, callbackPageHeaders)
            .end(
              renderCallbackErrorPage(
                appIconDataUrl,
                'This sign-in link could not be verified. Return to PomoPlay and try again.',
              ),
            )
          return
        }
        const error = requestUrl.searchParams.get('error')
        const code = requestUrl.searchParams.get('code')
        if (error || !code) {
          response
            .writeHead(400, callbackPageHeaders)
            .end(
              renderCallbackErrorPage(
                appIconDataUrl,
                error === 'access_denied'
                  ? 'Spotify sign-in was cancelled. Return to PomoPlay to try again.'
                  : 'Spotify could not complete sign-in. Return to PomoPlay and try again.',
              ),
            )
          this.activeAuth?.reject(new Error(error ?? 'Spotify did not return an authorization code.'))
          return
        }
        if (!this.activeAuth) {
          response
            .writeHead(400, callbackPageHeaders)
            .end(
              renderCallbackErrorPage(
                appIconDataUrl,
                'This sign-in session has expired. Return to PomoPlay and try again.',
              ),
            )
          return
        }
        response.writeHead(200, callbackPageHeaders)
        response.write(renderCallbackConnectingPage(appIconDataUrl))
        this.activeAuth.resolve({ code, response })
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
  ): Promise<{ code: string; response: ServerResponse }> {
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

  private finishCallbackPage(
    response: ServerResponse,
    state: 'success' | 'error',
  ): void {
    if (response.destroyed || response.writableEnded) return
    response.end(`
      <script>
        const state = '${state}';
        const success = state === 'success';
        document.body.dataset.state = state;
        document.title = success ? 'Spotify connected · PomoPlay' : 'Spotify connection · PomoPlay';
        document.getElementById('callback-title').textContent = success
          ? 'Spotify connected successfully!'
          : 'Spotify couldn’t connect';
        document.getElementById('callback-message').textContent = success
          ? 'Your Spotify account is ready. You can return to PomoPlay.'
          : 'Return to PomoPlay to review the error and try again.';
        document.getElementById('return-button').hidden = false;
      </script>
      </body>
      </html>
    `)
  }
}

function renderCallbackConnectingPage(appIconDataUrl: string): string {
  return `<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Connecting to Spotify · PomoPlay</title>
        <style>
          :root {
            color: #353a32;
            background: #f8f6f1;
            font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
            font-synthesis: none;
            text-rendering: optimizeLegibility;
            -webkit-font-smoothing: antialiased;
            -moz-osx-font-smoothing: grayscale;
          }
          * { box-sizing: border-box; }
          body {
            min-width: 320px;
            min-height: 100vh;
            margin: 0;
            background:
              radial-gradient(ellipse at 2% 5%, rgba(233, 227, 208, .38), transparent 34%),
              radial-gradient(ellipse at 97% 88%, rgba(219, 228, 211, .42), transparent 40%),
              #f8f6f1;
          }
          .callback-shell { display: grid; min-height: 100vh; place-items: center; padding: 24px; }
          .callback-card {
            width: min(100%, 410px);
            padding: 34px 30px 30px;
            border: 1px solid rgba(230, 228, 219, .9);
            border-radius: 24px;
            background: rgba(255, 255, 255, .82);
            box-shadow: 0 16px 52px rgba(56, 61, 48, .08);
            text-align: center;
            animation: arrive .35s ease both;
          }
          .brand { display: inline-flex; align-items: center; gap: 10px; color: #353a32; text-decoration: none; }
          .brand img { width: 42px; height: 42px; border-radius: 12px; object-fit: contain; }
          .brand-name { font-size: 19px; font-weight: 690; letter-spacing: -.8px; }
          .brand-name span { color: #87917a; font-weight: 470; }
          .status-icon {
            display: grid;
            width: 48px;
            height: 48px;
            place-items: center;
            margin: 28px auto 16px;
            border: 1px solid #e8e9e1;
            border-radius: 16px;
            background: #f2f3ed;
            color: #6b7a62;
            transition: border-color .25s ease, background .25s ease, color .25s ease;
          }
          .spinner { width: 20px; height: 20px; border: 2px solid #dfe4d8; border-top-color: #718067; border-radius: 50%; animation: spin .8s linear infinite; }
          .status-success, .status-error { display: none; font-size: 21px; font-weight: 650; }
          body[data-state="success"] .status-success, body[data-state="error"] .status-error { animation: status-enter .25s ease both; }
          body[data-state="success"] .status-icon { border-color: #dce5d5; background: #f1f5ed; color: #65765a; }
          body[data-state="success"] .spinner, body[data-state="error"] .spinner { display: none; }
          body[data-state="success"] .status-success, body[data-state="error"] .status-error { display: block; }
          body[data-state="error"] .status-icon { border-color: #ead8cf; background: #fff5f0; color: #9a6252; }
          h1 { margin: 0 0 9px; color: #50564b; font-size: 21px; font-weight: 590; letter-spacing: -.5px; }
          p { margin: 0; color: #929489; font-size: 13px; line-height: 1.65; }
          .return-button {
            min-height: 40px;
            margin-top: 21px;
            padding: 0 17px;
            border: 0;
            border-radius: 11px;
            background: #6b7a62;
            color: white;
            font: inherit;
            font-size: 12px;
            font-weight: 620;
            cursor: pointer;
          }
          .return-button:hover { background: #5b6d52; }
          .return-button[hidden] { display: none; }
          @keyframes spin { to { transform: rotate(360deg); } }
          @keyframes status-enter { from { opacity: 0; transform: scale(.8); } to { opacity: 1; transform: scale(1); } }
          @keyframes arrive { from { opacity: 0; transform: translateY(5px); } to { opacity: 1; transform: translateY(0); } }
          @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: .01ms !important; animation-iteration-count: 1 !important; scroll-behavior: auto !important; } }
        </style>
      </head>
      <body data-state="connecting">
        <main class="callback-shell">
          <section class="callback-card" aria-live="polite">
            <a class="brand" aria-label="PomoPlay">
              <img src="${appIconDataUrl}" alt="">
              <span class="brand-name">pomo<span>play</span></span>
            </a>
            <div class="status-icon" aria-hidden="true">
              <span class="spinner"></span>
              <span class="status-success">✓</span>
              <span class="status-error">!</span>
            </div>
            <h1 id="callback-title">Connecting to Spotify...</h1>
            <p id="callback-message">Please wait while PomoPlay completes the secure sign-in.</p>
            <button id="return-button" class="return-button" type="button" hidden>
              Return to PomoPlay
            </button>
          </section>
        </main>
        <script>
          document.getElementById('return-button').addEventListener('click', () => {
            window.close();
            document.getElementById('callback-message').textContent =
              'Switch back to the PomoPlay app window.';
          });
        </script>
  `
}

function renderCallbackErrorPage(appIconDataUrl: string, message: string): string {
  const page = renderCallbackConnectingPage(appIconDataUrl)
  return `${page}
    <script>
      document.body.dataset.state = 'error';
      document.title = 'Spotify connection · PomoPlay';
      document.getElementById('callback-title').textContent = 'Spotify sign-in wasn’t completed';
      document.getElementById('callback-message').textContent = ${JSON.stringify(message)};
      document.getElementById('return-button').hidden = false;
    </script>
    </body>
    </html>
  `
}

async function reachSpotify(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init)
  } catch (cause) {
    throw new Error('Couldn’t reach Spotify. Check your internet connection and try again.', { cause })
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
