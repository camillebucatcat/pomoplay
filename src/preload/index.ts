import { contextBridge, ipcRenderer } from 'electron'
import type { SpotifyApi } from '../shared/types'

const spotify: SpotifyApi = {
  getConnection: () => ipcRenderer.invoke('spotify:get-connection'),
  setClientId: (clientId) => ipcRenderer.invoke('spotify:set-client-id', clientId),
  connect: () => ipcRenderer.invoke('spotify:connect'),
  cancelConnect: () => ipcRenderer.invoke('spotify:cancel-connect'),
  disconnect: () => ipcRenderer.invoke('spotify:disconnect'),
  getCurrentTrack: () => ipcRenderer.invoke('spotify:get-current-track'),
  play: () => ipcRenderer.invoke('spotify:play'),
  pause: () => ipcRenderer.invoke('spotify:pause'),
  next: () => ipcRenderer.invoke('spotify:next'),
  previous: () => ipcRenderer.invoke('spotify:previous'),
}

contextBridge.exposeInMainWorld('spotify', spotify)
