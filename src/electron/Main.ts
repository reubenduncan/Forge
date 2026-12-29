
import { globalShortcut, ipcMain } from 'electron';
import { existsSync } from 'fs';
import * as path from 'path';
import { forgeIcon } from './forgeIcon';
import { WindowManager } from "./WindowManager";

export default class Main {

  static application: Electron.App;
  static WindowManager: typeof WindowManager;
  static ApplicationPath: string;
  
  static setApplicationPath(path: string){
    Main.ApplicationPath = path;
  }
  
  private static onWindowAllClosed() {
    // On OS X it is common for applications and their menu bar
    // to stay active until the user quits explicitly with Cmd + Q
    if (process.platform !== 'darwin') {
      Main.application.quit();
    }
  }

  private static onReady() {
    if (process.platform === "win32") Main.application.setAppUserModelId("com.kotor.js");
    Main.application.dock?.setIcon(forgeIcon(Main.ApplicationPath));
    WindowManager.createLauncherWindow();
    globalShortcut.register("Alt+`", () => WindowManager.createLauncherWindow());
  }

  private static onActivate() {
    if (!WindowManager.focusForgeWindow()) WindowManager.createLauncherWindow();
  }

  static main(app: Electron.App) {
    // we pass the Electron.App object and the  
    // Electron.BrowserWindow into this function 
    // so this class has no dependencies. This 
    // makes the code easier to write tests for 
    Main.WindowManager = WindowManager;
    Main.application = app;
    if (app.isPackaged) {
      // Keep game directory preferences from installs using the old product name.
      const previous = path.join(app.getPath("appData"), "kotor-js");
      if (existsSync(previous) && !existsSync(app.getPath("userData"))) app.setPath("userData", previous);
    }

    // This method will be called when Electron has finished
    // initialization and is ready to create browser windows.
    // Some APIs can only be used after this event occurs.
    Main.application.on('ready', Main.onReady);


    // Quit when all windows are closed.
    Main.application.on('window-all-closed', Main.onWindowAllClosed);

    Main.application.on('activate', Main.onActivate);
    Main.application.on('before-quit', () => { WindowManager.quitting = true; });
    Main.application.on('will-quit', () => globalShortcut.unregisterAll());
    Main.WindowManager.initIPC(ipcMain);
  }

}