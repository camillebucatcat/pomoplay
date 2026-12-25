import type {
  SpotifyApi,
  TimerSettingsApi,
  WorkItemsApi,
} from '../../shared/types'

declare global {
  interface Window {
    spotify: SpotifyApi
    workItems: WorkItemsApi
    timerSettings: TimerSettingsApi
  }
}

export {}
