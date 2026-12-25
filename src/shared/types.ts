export interface SpotifyProfile {
  displayName: string
}

export interface SpotifyConnection {
  connected: boolean
  configured: boolean
  clientId?: string
  profile?: SpotifyProfile
}

export interface SpotifyTrack {
  name: string
  artists: string[]
  album: string
  artworkUrl?: string
  isPlaying: boolean
}

export interface SpotifyApi {
  getConnection(): Promise<SpotifyConnection>
  setClientId(clientId: string): Promise<void>
  connect(): Promise<SpotifyProfile>
  cancelConnect(): Promise<void>
  disconnect(): Promise<void>
  getCurrentTrack(): Promise<SpotifyTrack | null>
  play(): Promise<void>
  pause(): Promise<void>
  next(): Promise<void>
  previous(): Promise<void>
}
