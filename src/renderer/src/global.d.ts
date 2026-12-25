import type { SpotifyApi, WorkItemsApi } from '../../shared/types'

declare global {
  interface Window {
    spotify: SpotifyApi
    workItems: WorkItemsApi
  }
}

export {}
