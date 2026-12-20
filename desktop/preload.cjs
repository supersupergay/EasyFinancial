const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('saveReportPdf', () => ipcRenderer.invoke('save-report-pdf'))
