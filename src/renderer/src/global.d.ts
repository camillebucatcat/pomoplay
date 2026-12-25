import type {
  AlarmSettingsApi,
  SpotifyApi,
  TimerSettingsApi,
  WorkItemsApi,
} from '../../shared/types'

declare global {
  interface Window {
    alarmSettings: AlarmSettingsApi
    spotify: SpotifyApi
    workItems: WorkItemsApi
    timerSettings: TimerSettingsApi
  }
}

export {}
