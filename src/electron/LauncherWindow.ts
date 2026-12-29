import { BrowserWindow } from "electron";
import * as path from "path";
import Main from "./Main";
import { forgeIcon } from "./forgeIcon";

export class LauncherWindow {
  readonly browserWindow: BrowserWindow;

  constructor() {
    this.browserWindow = new BrowserWindow({
      width: 780,
      height: 560,
      minWidth: 440,
      minHeight: 340,
      title: "KotOR Forge",
      icon: forgeIcon(Main.ApplicationPath),
      backgroundColor: "#1c1c1c",
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(Main.ApplicationPath, "dist/electron/preload.js"),
        contextIsolation: true,
        sandbox: false,
      },
    });
    this.browserWindow.removeMenu();
    void this.browserWindow.loadFile(path.join(Main.ApplicationPath, "dist", "launcher", "index.html"));
  }

  show() {
    this.browserWindow.show();
    this.browserWindow.focus();
  }

  hide() {
    if (!this.browserWindow.isDestroyed()) this.browserWindow.hide();
  }

  send(event: string, data: unknown) {
    if (!this.browserWindow.isDestroyed()) this.browserWindow.webContents.send(event, data);
  }
}
