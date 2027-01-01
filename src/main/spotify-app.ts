// Detects and opens the Spotify desktop app on this computer.
import { execFile } from 'node:child_process'
import { hostname } from 'node:os'
import { promisify } from 'node:util'
import { app, shell } from 'electron'
import type { SpotifyAppStatus } from '../shared/types'

const run = promisify(execFile)
const SPOTIFY_URI = 'spotify:'
const COMMAND_TIMEOUT_MS = 5000

export async function getSpotifyAppStatus(): Promise<SpotifyAppStatus> {
  const [running, computerName] = await Promise.all([
    isSpotifyRunning(),
    getComputerName(),
  ])
  return { running, computerName }
}

export async function openSpotifyApp(activate: boolean): Promise<void> {
  // Linux handler lookup is unreliable for Snap and Flatpak installs, so just try there.
  // Checking first stops Windows from showing a "find an app in the Store" dialog.
  if (process.platform !== 'linux' && !app.getApplicationNameForProtocol(SPOTIFY_URI)) {
    throw new Error('The Spotify desktop app doesn’t appear to be installed.')
  }
  // `activate` is macOS only: false keeps PomoPlay in front.
  await shell.openExternal(SPOTIFY_URI, { activate })
}

async function isSpotifyRunning(): Promise<boolean> {
  try {
    if (process.platform === 'win32') {
      const { stdout } = await run(
        'tasklist',
        ['/FI', 'IMAGENAME eq Spotify.exe', '/NH'],
        { timeout: COMMAND_TIMEOUT_MS, windowsHide: true },
      )
      return stdout.toLowerCase().includes('spotify.exe')
    }
    const name = process.platform === 'darwin' ? 'Spotify' : 'spotify'
    await run('pgrep', ['-x', name], { timeout: COMMAND_TIMEOUT_MS })
    return true
  } catch {
    // pgrep exits with 1 when nothing matches. If detection itself fails, opening
    // an already running Spotify is harmless.
    return false
  }
}

// Spotify names its Connect device after the computer.
async function getComputerName(): Promise<string> {
  if (process.platform === 'darwin') {
    try {
      const { stdout } = await run('scutil', ['--get', 'ComputerName'], {
        timeout: COMMAND_TIMEOUT_MS,
      })
      if (stdout.trim()) return stdout.trim()
    } catch {
      // Fall back to the host name.
    }
  }
  return hostname()
}
