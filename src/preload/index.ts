import { contextBridge, ipcRenderer } from 'electron'
import type {
  AlarmSettingsApi,
  SpotifyApi,
  TimerSettingsApi,
  WorkItemsApi,
} from '../shared/types'

const spotify: SpotifyApi = {
  getConnection: () => ipcRenderer.invoke('spotify:get-connection'),
  setClientId: (clientId) => ipcRenderer.invoke('spotify:set-client-id', clientId),
  connect: () => ipcRenderer.invoke('spotify:connect'),
  cancelConnect: () => ipcRenderer.invoke('spotify:cancel-connect'),
  disconnect: () => ipcRenderer.invoke('spotify:disconnect'),
  getCurrentTrack: () => ipcRenderer.invoke('spotify:get-current-track'),
  getMyPlaylists: () => ipcRenderer.invoke('spotify:get-my-playlists'),
  playPlaylist: (playlistUri) =>
    ipcRenderer.invoke('spotify:play-playlist', playlistUri),
  play: () => ipcRenderer.invoke('spotify:play'),
  pause: () => ipcRenderer.invoke('spotify:pause'),
  next: () => ipcRenderer.invoke('spotify:next'),
  previous: () => ipcRenderer.invoke('spotify:previous'),
  setVolume: (volumePercent) =>
    ipcRenderer.invoke('spotify:set-volume', volumePercent),
  getDevices: () => ipcRenderer.invoke('spotify:get-devices'),
  transferPlayback: (deviceId) =>
    ipcRenderer.invoke('spotify:transfer-playback', deviceId),
  getAppStatus: () => ipcRenderer.invoke('spotify:get-app-status'),
  openApp: (activate) => ipcRenderer.invoke('spotify:open-app', activate),
}

contextBridge.exposeInMainWorld('spotify', spotify)

const workItems: WorkItemsApi = {
  getData: () => ipcRenderer.invoke('work-items:get-data'),
  reorderProjects: (ids) => ipcRenderer.invoke('work-items:reorder-projects', ids),
  reorderTasks: (ids) => ipcRenderer.invoke('work-items:reorder-tasks', ids),
  createProject: (name) => ipcRenderer.invoke('work-items:create-project', name),
  updateProject: (id, name) =>
    ipcRenderer.invoke('work-items:update-project', id, name),
  deleteProject: (id) => ipcRenderer.invoke('work-items:delete-project', id),
  createTask: (input) => ipcRenderer.invoke('work-items:create-task', input),
  updateTask: (id, input) =>
    ipcRenderer.invoke('work-items:update-task', id, input),
  completePomodoro: (id) =>
    ipcRenderer.invoke('work-items:complete-pomodoro', id),
  clearCompletedTasks: () =>
    ipcRenderer.invoke('work-items:clear-completed-tasks'),
  toggleTask: (id) => ipcRenderer.invoke('work-items:toggle-task', id),
  deleteTask: (id) => ipcRenderer.invoke('work-items:delete-task', id),
}

contextBridge.exposeInMainWorld('workItems', workItems)

const timerSettings: TimerSettingsApi = {
  get: () => ipcRenderer.invoke('timer-settings:get'),
  save: (settings) => ipcRenderer.invoke('timer-settings:save', settings),
}

contextBridge.exposeInMainWorld('timerSettings', timerSettings)

const alarmSettings: AlarmSettingsApi = {
  get: () => ipcRenderer.invoke('alarm-settings:get'),
  save: (settings) => ipcRenderer.invoke('alarm-settings:save', settings),
}

contextBridge.exposeInMainWorld('alarmSettings', alarmSettings)
