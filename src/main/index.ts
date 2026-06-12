import { app, BrowserWindow, shell } from 'electron'
import { join } from 'path'
import { currentProjectDir, disposeUiShots, registerIpc } from './ipc'
import { registerShotProtocol } from './screenshot'
import { disposeAllTerminals, registerTerminalIpc } from './terminal'

const isSmoke = process.argv.includes('--smoke')
let mainWindow: BrowserWindow | null = null

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1500,
    height: 940,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    title: 'tdex',
    backgroundColor: '#0c1017',
    autoHideMenuBar: true,
    // No OS title bar: the renderer's .titlebar is the real one. On Windows/Linux
    // the native min/max/close buttons are overlaid (keeps Win11 snap layouts);
    // on macOS the traffic lights are inset over the same strip.
    titleBarStyle: process.platform === 'darwin' ? ('hiddenInset' as const) : ('hidden' as const),
    ...(process.platform !== 'darwin'
      ? { titleBarOverlay: { color: '#11161f', symbolColor: '#8b95a5', height: 42 } }
      : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  win.on('ready-to-show', () => {
    if (!isSmoke) win.show()
  })

  // Stop the review-gate taskbar flash once the user comes back.
  win.on('focus', () => win.flashFrame(false))

  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return win
}

void app.whenReady().then(() => {
  registerShotProtocol()
  mainWindow = createWindow()
  registerIpc(() => mainWindow)
  registerTerminalIpc(() => mainWindow, currentProjectDir)

  if (isSmoke) {
    mainWindow.webContents.once('did-finish-load', () => {
      console.log('TDEX_SMOKE_OK')
      app.exit(0)
    })
    setTimeout(() => {
      console.error('TDEX_SMOKE_TIMEOUT')
      app.exit(1)
    }, 20000)
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  disposeAllTerminals()
  disposeUiShots()
})
