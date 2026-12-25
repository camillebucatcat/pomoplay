import type { SpotifyApi } from '../../shared/types'

declare global {
  interface Window {
    spotify: SpotifyApi
  }
}

export {}
