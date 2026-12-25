import { app, BrowserWindow, ipcMain, shell, type IpcMainInvokeEvent } from 'electron'
import { join } from 'node:path'
import { SpotifyService } from './spotify-service'

let mainWindow: BrowserWindow | null = null
let spotify: SpotifyService

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 900,
    minWidth: 350,
    minHeight: 700,
    title: 'PomoPlay',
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
  handleSpotify('spotify:get-connection', () => spotify.getConnection())
  handleSpotify('spotify:set-client-id', (clientId) => {
    if (typeof clientId !== 'string') throw new Error('Invalid Spotify client ID.')
    return spotify.setClientId(clientId)
  })
  handleSpotify('spotify:connect', () => spotify.connect())
  handleSpotify('spotify:cancel-connect', () => spotify.cancelConnect())
  handleSpotify('spotify:disconnect', () => spotify.disconnect())
  handleSpotify('spotify:get-current-track', () => spotify.getCurrentTrack())
  handleSpotify('spotify:play', () => spotify.play())
  handleSpotify('spotify:pause', () => spotify.pause())
  handleSpotify('spotify:next', () => spotify.next())
  handleSpotify('spotify:previous', () => spotify.previous())
}

function handleSpotify(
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
  registerSpotifyHandlers()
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
