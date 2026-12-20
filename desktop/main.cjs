const { app, BrowserWindow, session, dialog, ipcMain, Menu } = require('electron')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')
const { writeFile } = require('node:fs/promises')

const reportPage = pathToFileURL(join(__dirname, 'EasyFinancial.html')).href
let win
app.setName('EasyFinancial')
app.commandLine.appendSwitch('disable-background-networking')
app.commandLine.appendSwitch('lang', 'zh-CN')
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.focus()
  })
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null)
    const local = session.defaultSession
    local.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
    local.webRequest.onBeforeRequest(
      { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
      (_details, done) => done({ cancel: true }),
    )
    win = new BrowserWindow({
      width: 1380,
      height: 920,
      minWidth: 900,
      minHeight: 620,
      show: false,
      title: '简财报',
      backgroundColor: '#f5f7fb',
      webPreferences: {
        preload: join(__dirname, 'preload.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false,
      },
    })
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    win.webContents.on('will-prevent-unload', (e) => {
      const choice = dialog.showMessageBoxSync(win, {
        type: 'warning',
        buttons: ['继续编辑', '放弃并关闭'],
        message: '有未保存的数据，请先保存或备份。',
        cancelId: 0,
      })
      if (choice === 1) e.preventDefault()
    })
    win.on('closed', () => {
      win = null
      app.quit()
    })
    ipcMain.handle('save-report-pdf', async (event) => {
      if (event.senderFrame !== win.webContents.mainFrame || event.senderFrame.url !== reportPage)
        throw Error('无效请求')
      const { filePath, canceled } = await dialog.showSaveDialog(win, {
        title: '保存财务报表',
        defaultPath: '财务报表.pdf',
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
      })
      if (canceled) return false
      const data = await win.webContents.printToPDF({ pageSize: 'A4', preferCSSPageSize: true })
      await writeFile(filePath, data)
      return true
    })
    await win.loadURL(reportPage)
    win.show()
  })
}
