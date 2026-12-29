import { BrowserWindow } from "electron";
import * as path from "path";
import { WindowManager } from "./WindowManager";
import Main from "./Main";
import { forgeIcon } from "./forgeIcon";
import type { RecentForgeProject } from "./recentProjectTypes";

export class ApplicationWindow {

  browserWindow: BrowserWindow;
  constructor(game: RecentForgeProject["game"], projectPath?: string) {
    this.browserWindow = new BrowserWindow({
      width: 1200,
      height: 800,
      frame: true,
      title: "KotOR Forge",
      icon: forgeIcon(Main.ApplicationPath),
      backgroundColor: "#1c1c1c",
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(Main.ApplicationPath, 'dist/electron/preload.js'),
        webviewTag: false,
        nodeIntegration: false,
        // enableRemoteModule: false,
        //worldSafeExecuteJavaScript: true,
        contextIsolation: true,
        sandbox: false,
        experimentalFeatures: true,
      }
    });

    this.browserWindow.removeMenu();
    const query = projectPath ? { key: game, project: projectPath } : { key: game };
    void this.browserWindow.loadFile(path.join(Main.ApplicationPath, "dist", "forge", "index.html"), { query });

    this.browserWindow.webContents.on("will-prevent-unload", () => {
      WindowManager.quitting = false;
    });

    this.browserWindow.on("closed", () => {
      WindowManager.removeWindow(this);
      if (!WindowManager.quitting && !WindowManager.windows.length) WindowManager.createLauncherWindow();
    });

    this.browserWindow.webContents.on("did-create-window", (window, details) => {
      if(details.url.indexOf(`debugger/index.html`) !== -1){
        // window.webContents.once("dom-ready", () => window.webContents.openDevTools());
        console.log('Debugger: Launched!');
      }
    });

    this.browserWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (url.indexOf(`debugger/index.html`) !== -1) {
        console.log('Debugger: Launching...');
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            frame: true,
            fullscreenable: false,
            backgroundColor: 'black',
            webPreferences: {
              preload: path.join(Main.ApplicationPath, 'dist/electron/preload.js'),
              devTools: true,
            }
          }
        }
      }
      return { action: 'deny' }
    })

    WindowManager.hideLauncher();
    WindowManager.addWindow(this);
  }
  
  send(event: string, data: any) {
    if(this.browserWindow)
      this.browserWindow.webContents.send(event, data);
  }

}
