const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktopAPI", {
  isDesktop: true,
  openExportsFolder: () => ipcRenderer.invoke("desktop:open-exports-folder"),
  revealFile: (filePath) => ipcRenderer.invoke("desktop:reveal-file", filePath),
});
