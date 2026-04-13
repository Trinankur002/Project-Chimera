const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('chimeraDesktop', {
  resizeWindow: (width, height) => ipcRenderer.invoke('chimera:resize', { width, height }),
  getWindowContext: () => ipcRenderer.invoke('chimera:get-window-context'),
  resizeWindowByDelta: (edge, startBounds, deltaX, deltaY) =>
    ipcRenderer.invoke('chimera:resize-by-delta', { edge, startBounds, deltaX, deltaY }),
  setWindowBounds: (bounds) => ipcRenderer.invoke('chimera:set-window-bounds', bounds),
  moveWindowByDelta: (startBounds, deltaX, deltaY) =>
    ipcRenderer.invoke('chimera:move-by-delta', { startBounds, deltaX, deltaY }),
});
