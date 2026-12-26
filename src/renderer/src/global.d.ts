import type {
  AlarmSettingsApi,
  SpotifyApi,
  TimerSettingsApi,
  WorkItemsApi,
} from '../../shared/types'

declare global {
  interface Window {
    alarmSettings: AlarmSettingsApi
    pomoplayWebApp?: boolean
    spotify: SpotifyApi
    workItems: WorkItemsApi
    timerSettings: TimerSettingsApi
  }
}

export {}
