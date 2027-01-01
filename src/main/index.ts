import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeImage,
  shell,
  type IpcMainInvokeEvent,
} from 'electron'
import { join } from 'node:path'
import { AlarmSettingsService } from './alarm-settings-service'
import { getSpotifyAppStatus, openSpotifyApp } from './spotify-app'
import { SpotifyService } from './spotify-service'
import { TimerSettingsService } from './timer-settings-service'
import { WorkItemsService } from './work-items-service'
import type { PomodoroTaskInput } from '../shared/types'

let mainWindow: BrowserWindow | null = null
let alarmSettings: AlarmSettingsService
let spotify: SpotifyService
let timerSettings: TimerSettingsService
let workItems: WorkItemsService

function createWindow(): void {
  const appIconPath = join(app.getAppPath(), 'build', 'icons', 'pomoplay.png')
  const appIcon = nativeImage.createFromPath(appIconPath)
  if (appIcon.isEmpty()) throw new Error(`Could not load app icon: ${appIconPath}`)
  if (process.platform === 'darwin') app.dock?.setIcon(appIcon)

  mainWindow = new BrowserWindow({
    width: 1100,
    height: 900,
    minWidth: 350,
    minHeight: 700,
    title: 'PomoPlay',
    icon: appIcon,
    backgroundColor: '#f8f6f1',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(join(import.meta.dirname, '../renderer/index.html'))
  }
}

function registerSpotifyHandlers(): void {
  handleAppIpc('spotify:get-connection', () => spotify.getConnection())
  handleAppIpc('spotify:set-client-id', (clientId) => {
    if (typeof clientId !== 'string') throw new Error('Invalid Spotify client ID.')
    return spotify.setClientId(clientId)
  })
  handleAppIpc('spotify:connect', async () => {
    try {
      return await spotify.connect()
    } finally {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore()
        mainWindow.show()
        mainWindow.focus()
      }
    }
  })
  handleAppIpc('spotify:cancel-connect', () => spotify.cancelConnect())
  handleAppIpc('spotify:disconnect', () => spotify.disconnect())
  handleAppIpc('spotify:get-current-track', () => spotify.getCurrentTrack())
  handleAppIpc('spotify:get-my-playlists', () => spotify.getMyPlaylists())
  handleAppIpc('spotify:play-playlist', (playlistUri) => {
    if (typeof playlistUri !== 'string') {
      throw new Error('Choose a valid Spotify playlist.')
    }
    return spotify.playPlaylist(playlistUri)
  })
  handleAppIpc('spotify:play', () => spotify.play())
  handleAppIpc('spotify:pause', () => spotify.pause())
  handleAppIpc('spotify:next', () => spotify.next())
  handleAppIpc('spotify:previous', () => spotify.previous())
  handleAppIpc('spotify:set-volume', (volumePercent) => {
    if (typeof volumePercent !== 'number') {
      throw new Error('Choose a volume between 0 and 100.')
    }
    return spotify.setVolume(volumePercent)
  })
  handleAppIpc('spotify:get-devices', () => spotify.getDevices())
  handleAppIpc('spotify:transfer-playback', (deviceId) => {
    if (typeof deviceId !== 'string' || !deviceId) {
      throw new Error('Choose a valid Spotify device.')
    }
    return spotify.transferPlayback(deviceId)
  })
  handleAppIpc('spotify:get-app-status', () => getSpotifyAppStatus())
  handleAppIpc('spotify:open-app', (activate) => openSpotifyApp(activate === true))
}

function registerWorkItemsHandlers(): void {
  handleAppIpc('work-items:get-data', () => workItems.getData())
  handleAppIpc('work-items:reorder-projects', (ids) =>
    workItems.reorderProjects(parseIdList(ids)),
  )
  handleAppIpc('work-items:reorder-tasks', (ids) =>
    workItems.reorderTasks(parseIdList(ids)),
  )
  handleAppIpc('work-items:create-project', (name) => {
    if (typeof name !== 'string') throw new Error('Enter a valid project name.')
    return workItems.createProject(name)
  })
  handleAppIpc('work-items:update-project', (id, name) => {
    if (typeof id !== 'string' || typeof name !== 'string') {
      throw new Error('Enter valid project details.')
    }
    return workItems.updateProject(id, name)
  })
  handleAppIpc('work-items:delete-project', (id) => {
    if (typeof id !== 'string') throw new Error('Choose a valid project.')
    return workItems.deleteProject(id)
  })
  handleAppIpc('work-items:create-task', (input) =>
    workItems.createTask(parseTaskInput(input)),
  )
  handleAppIpc('work-items:update-task', (id, input) => {
    if (typeof id !== 'string') throw new Error('Choose a valid task.')
    return workItems.updateTask(id, parseTaskInput(input))
  })
  handleAppIpc('work-items:complete-pomodoro', (id) => {
    if (typeof id !== 'string') throw new Error('Choose a valid task.')
    return workItems.completePomodoro(id)
  })
  handleAppIpc('work-items:clear-completed-tasks', () =>
    workItems.clearCompletedTasks(),
  )
  handleAppIpc('work-items:toggle-task', (id) => {
    if (typeof id !== 'string') throw new Error('Choose a valid task.')
    return workItems.toggleTask(id)
  })
  handleAppIpc('work-items:delete-task', (id) => {
    if (typeof id !== 'string') throw new Error('Choose a valid task.')
    return workItems.deleteTask(id)
  })
}

function registerTimerSettingsHandlers(): void {
  handleAppIpc('timer-settings:get', () => timerSettings.getSettings())
  handleAppIpc('timer-settings:save', (settings) =>
    timerSettings.saveSettings(settings),
  )
}

function registerAlarmSettingsHandlers(): void {
  handleAppIpc('alarm-settings:get', () => alarmSettings.getSettings())
  handleAppIpc('alarm-settings:save', (settings) =>
    alarmSettings.saveSettings(settings),
  )
}

function parseIdList(ids: unknown): string[] {
  if (!Array.isArray(ids) || !ids.every((id): id is string => typeof id === 'string')) {
    throw new Error('Enter a valid order.')
  }
  return ids
}

function parseTaskInput(input: unknown): PomodoroTaskInput {
  if (
    typeof input !== 'object' ||
    input === null ||
    !('name' in input) ||
    !('estimatedPomodoros' in input) ||
    !('notes' in input) ||
    !('projectId' in input) ||
    typeof input.name !== 'string' ||
    typeof input.estimatedPomodoros !== 'number' ||
    typeof input.notes !== 'string' ||
    (input.projectId !== null && typeof input.projectId !== 'string')
  ) {
    throw new Error('Enter valid task details.')
  }
  return {
    name: input.name,
    estimatedPomodoros: input.estimatedPomodoros,
    notes: input.notes,
    projectId: input.projectId,
  }
}

function handleAppIpc(
  channel: string,
  handler: (...args: unknown[]) => unknown,
): void {
  ipcMain.handle(channel, (event, ...args) => {
    assertTrustedRenderer(event)
    return handler(...args)
  })
}

function assertTrustedRenderer(event: IpcMainInvokeEvent): void {
  if (
    !mainWindow ||
    event.sender !== mainWindow.webContents ||
    event.senderFrame !== mainWindow.webContents.mainFrame
  ) {
    throw new Error('Rejected an IPC request from an untrusted renderer.')
  }
}

app.whenReady().then(async () => {
  spotify = new SpotifyService(app.getPath('userData'))
  try {
    await spotify.initialize()
  } catch (error) {
    console.error('Could not restore the Spotify session:', error)
  }
  workItems = new WorkItemsService(app.getPath('userData'))
  try {
    await workItems.initialize()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    dialog.showErrorBox('PomoPlay could not load saved work', message)
    app.quit()
    return
  }
  timerSettings = new TimerSettingsService(app.getPath('userData'))
  try {
    await timerSettings.initialize()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    dialog.showErrorBox('PomoPlay could not load timer settings', message)
    app.quit()
    return
  }
  alarmSettings = new AlarmSettingsService(app.getPath('userData'))
  try {
    await alarmSettings.initialize()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    dialog.showErrorBox('PomoPlay could not load alarm settings', message)
    app.quit()
    return
  }
  registerSpotifyHandlers()
  registerWorkItemsHandlers()
  registerTimerSettingsHandlers()
  registerAlarmSettingsHandlers()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  if (spotify) spotify.cancelConnect()
})
