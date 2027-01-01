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
    pomoplayBasePath?: string
    spotify: SpotifyApi
    workItems: WorkItemsApi
    timerSettings: TimerSettingsApi
  }
}

export {}
