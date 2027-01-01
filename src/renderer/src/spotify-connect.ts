// Gets Spotify ready on this computer, if needed, and then starts playback.
import type { SpotifyApi, SpotifyDevice } from '../../shared/types'

export type SpotifyConnectPhase =
  | 'checking'
  | 'opening'
  | 'connecting'
  | 'starting'
  | 'playing'

export const SPOTIFY_PHASE_LABELS: Record<SpotifyConnectPhase, string> = {
  checking: 'Checking Spotify...',
  opening: 'Opening Spotify...',
  connecting: 'Connecting to Spotify...',
  starting: 'Starting playback...',
  playing: 'Playing',
}

export type LocalSpotifyApi = SpotifyApi &
  Required<Pick<SpotifyApi, 'getAppStatus' | 'openApp'>>

export function canOpenSpotifyApp(api: SpotifyApi): api is LocalSpotifyApi {
  return Boolean(api.getAppStatus && api.openApp)
}

interface StartPlaybackOptions {
  api: LocalSpotifyApi
  /** Omit to resume whatever Spotify last played. */
  playlistUri?: string
  onPhase: (phase: SpotifyConnectPhase) => void
  isCancelled: () => boolean
  wait?: (milliseconds: number) => Promise<void>
}

const POLL_MS = 1500
const DEVICE_ATTEMPTS = 20
const ACTIVATION_ATTEMPTS = 5
const PLAY_ATTEMPTS = 3

export class SpotifyConnectCancelled extends Error {}

export async function startSpotifyPlayback({
  api,
  playlistUri,
  onPhase,
  isCancelled,
  wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
}: StartPlaybackOptions): Promise<void> {
  const ensureActive = () => {
    if (isCancelled()) throw new SpotifyConnectCancelled()
  }
  const play = () => (playlistUri ? api.playPlaylist(playlistUri) : api.play())

  onPhase('checking')
  const [status, devices] = await Promise.all([api.getAppStatus(), api.getDevices()])
  ensureActive()

  // Keep playing on the device already in use. Spotify can briefly keep listing this
  // computer after the app has quit, so that entry only counts while it is running.
  const active = devices.find((device) => device.isActive && !device.isRestricted)
  if (active && (status.running || !isThisComputer(active, status.computerName))) {
    onPhase('starting')
    try {
      await play()
      onPhase('playing')
      return
    } catch (error) {
      // The listed device may be stale; anything else is a real failure.
      if (!errorMessage(error).includes('No active Spotify device')) throw error
      ensureActive()
    }
  }

  if (!status.running) {
    onPhase('opening')
    await api.openApp(false)
    ensureActive()
  }

  onPhase('connecting')
  // Computers listed before Spotify was running here belong to someone else.
  const otherComputers = new Set(
    status.running
      ? []
      : devices
          .filter((device) => !isThisComputer(device, status.computerName))
          .map((device) => device.id),
  )
  let local: SpotifyDevice | undefined
  for (let attempt = 0; attempt < DEVICE_ATTEMPTS && !local; attempt += 1) {
    if (attempt > 0) await wait(POLL_MS)
    ensureActive()
    local = findLocalDevice(await api.getDevices(), status.computerName, otherComputers)
  }
  ensureActive()
  if (!local) {
    throw new Error(
      'This computer didn’t show up in Spotify. Check that Spotify is open and signed in to the same account.',
    )
  }
  if (local.isRestricted) {
    throw new Error('Spotify doesn’t allow this computer to be controlled remotely.')
  }

  await api.transferPlayback(local.id)
  // The transfer takes a moment; playing before it lands fails.
  for (let attempt = 0; attempt < ACTIVATION_ATTEMPTS; attempt += 1) {
    await wait(POLL_MS)
    ensureActive()
    const id = local.id
    if ((await api.getDevices()).some((device) => device.id === id && device.isActive)) break
  }
  ensureActive()

  onPhase('starting')
  for (let attempt = 1; ; attempt += 1) {
    try {
      await play()
      break
    } catch (error) {
      ensureActive()
      // Resuming fails if the transfer already left music playing.
      if (!playlistUri && (await api.getCurrentTrack())?.isPlaying) break
      if (errorMessage(error).includes('Premium')) throw error
      if (attempt >= PLAY_ATTEMPTS) {
        if (playlistUri) throw error
        throw new Error('Spotify had nothing to resume. Choose a playlist to start listening.')
      }
      await wait(POLL_MS)
      ensureActive()
    }
  }
  onPhase('playing')
}

function findLocalDevice(
  devices: SpotifyDevice[],
  computerName: string,
  otherComputers: Set<string>,
): SpotifyDevice | undefined {
  const named = devices.find((device) => isThisComputer(device, computerName))
  if (named) return named
  // The names can differ. Only guess when there is a single candidate.
  const candidates = devices.filter(
    (device) => device.type === 'Computer' && !otherComputers.has(device.id),
  )
  return candidates.length === 1 ? candidates[0] : undefined
}

function isThisComputer(device: SpotifyDevice, computerName: string): boolean {
  return device.type === 'Computer' && normalizeName(device.name) === normalizeName(computerName)
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\.local$/, '').replace(/’/g, "'")
}

export function errorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  // Electron prefixes errors that cross IPC.
  return message.replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, '')
}
