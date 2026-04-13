const path = require('path');
const { app, BrowserWindow, ipcMain, screen } = require('electron');

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);
const MIN_WIDGET_SIZE = 120;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function createWindow() {
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width: screenWidth, height: screenHeight } = primaryDisplay.workAreaSize;

  const win = new BrowserWindow({
    width: 300,
    height: 300,
    minWidth: MIN_WIDGET_SIZE,
    minHeight: MIN_WIDGET_SIZE,
    useContentSize: true,
    resizable: true,
    frame: false,
    transparent: true,
    hasShadow: false,
    thickFrame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setSkipTaskbar(false);

  if (isDev) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL);
    win.webContents.openDevTools({ mode: 'detach' });
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  // Keep window on-screen when changed via IPC.
  ipcMain.removeHandler('chimera:resize');
  ipcMain.handle('chimera:resize', (_event, payload = {}) => {
    const bounds = win.getBounds();
    const nextWidth = clamp(Number(payload.width) || bounds.width, MIN_WIDGET_SIZE, screenWidth);
    const nextHeight = clamp(Number(payload.height) || bounds.height, MIN_WIDGET_SIZE, screenHeight);
    win.setSize(nextWidth, nextHeight, true);
    return win.getBounds();
  });

  ipcMain.removeHandler('chimera:get-window-context');
  ipcMain.handle('chimera:get-window-context', (event) => {
    const target = BrowserWindow.fromWebContents(event.sender);
    if (!target) return null;
    const bounds = target.getBounds();
    const display = screen.getDisplayMatching(bounds);
    return {
      bounds,
      workArea: display.workArea,
      scaleFactor: display.scaleFactor,
    };
  });

  ipcMain.removeHandler('chimera:resize-by-delta');
  ipcMain.handle('chimera:resize-by-delta', (event, payload = {}) => {
    const target = BrowserWindow.fromWebContents(event.sender);
    if (!target) return null;

    const startBounds = payload.startBounds || target.getBounds();
    const edge = String(payload.edge || '').toLowerCase();
    const deltaX = Number(payload.deltaX || 0);
    const deltaY = Number(payload.deltaY || 0);
    const minWidth = MIN_WIDGET_SIZE;
    const minHeight = MIN_WIDGET_SIZE;

    let nextX = startBounds.x;
    let nextY = startBounds.y;
    let nextWidth = startBounds.width;
    let nextHeight = startBounds.height;

    if (edge.includes('e')) {
      nextWidth = Math.max(minWidth, startBounds.width + deltaX);
    }
    if (edge.includes('s')) {
      nextHeight = Math.max(minHeight, startBounds.height + deltaY);
    }
    if (edge.includes('w')) {
      const rawWidth = startBounds.width - deltaX;
      nextWidth = Math.max(minWidth, rawWidth);
      nextX = startBounds.x + (startBounds.width - nextWidth);
    }
    if (edge.includes('n')) {
      const rawHeight = startBounds.height - deltaY;
      nextHeight = Math.max(minHeight, rawHeight);
      nextY = startBounds.y + (startBounds.height - nextHeight);
    }

    target.setBounds(
      {
        x: Math.round(nextX),
        y: Math.round(nextY),
        width: Math.round(nextWidth),
        height: Math.round(nextHeight),
      },
      true,
    );

    return target.getBounds();
  });

  ipcMain.removeHandler('chimera:set-window-bounds');
  ipcMain.handle('chimera:set-window-bounds', (event, payload = {}) => {
    const target = BrowserWindow.fromWebContents(event.sender);
    if (!target) return null;
    const current = target.getBounds();
    const width = clamp(Number(payload.width) || current.width, MIN_WIDGET_SIZE, screenWidth);
    const height = clamp(Number(payload.height) || current.height, MIN_WIDGET_SIZE, screenHeight);
    const x = Number.isFinite(Number(payload.x)) ? Math.round(Number(payload.x)) : current.x;
    const y = Number.isFinite(Number(payload.y)) ? Math.round(Number(payload.y)) : current.y;
    target.setBounds({ x, y, width, height }, true);
    return target.getBounds();
  });

  ipcMain.removeHandler('chimera:move-by-delta');
  ipcMain.handle('chimera:move-by-delta', (event, payload = {}) => {
    const target = BrowserWindow.fromWebContents(event.sender);
    if (!target) return null;
    const startBounds = payload.startBounds || target.getBounds();
    const deltaX = Number(payload.deltaX || 0);
    const deltaY = Number(payload.deltaY || 0);
    target.setPosition(Math.round(startBounds.x + deltaX), Math.round(startBounds.y + deltaY), true);
    return target.getBounds();
  });
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
