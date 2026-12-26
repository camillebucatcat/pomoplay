import type {
  AlarmSettingsApi,
  SpotifyApi,
  TimerSettingsApi,
  WebPushApi,
  WorkItemsApi,
} from '../../shared/types'

declare global {
  interface Window {
    alarmSettings: AlarmSettingsApi
    pomoplayWebApp?: boolean
    webPush?: WebPushApi
    spotify: SpotifyApi
    workItems: WorkItemsApi
    timerSettings: TimerSettingsApi
  }
}

export {}
