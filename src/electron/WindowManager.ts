import { createApiKeyStore } from "./apiKeyStore";
import { initElevenLabsIPC } from "./elevenLabs";
import { app, BrowserWindow, dialog } from "electron";
import { ApplicationWindow } from "./ApplicationWindow";
import { LauncherWindow } from "./LauncherWindow";
import * as path from "path";
import { existsSync } from "fs";
import { readFile, writeFile } from "fs/promises";
import { spawn } from "child_process";
import { inspectForgeProject, listRecentProjects, rememberRecentProject } from "./recentProjects";

function gameDirectoryPreference(key: unknown) {
  if (key === 'kotor' || key === 'tsl') return path.join(app.getPath('userData'), `game-directory-${key}.txt`);
}

async function readGameDirectory(key: unknown) {
  const preference = gameDirectoryPreference(key);
  if (!preference) return undefined;
  try {
    return await readFile(preference, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return undefined;
  }
}

export class WindowManager {

  static launcherWindow: LauncherWindow;
  static windows: ApplicationWindow[] = [];
  static quitting = false;

  static createLauncherWindow(){
    if (!WindowManager.launcherWindow || WindowManager.launcherWindow.browserWindow.isDestroyed()) {
      WindowManager.launcherWindow = new LauncherWindow();
    }
    WindowManager.launcherWindow.show();
  }

  static focusForgeWindow() {
    const window = WindowManager.windows.find(entry => !entry.browserWindow.isDestroyed())?.browserWindow;
    if (!window) return false;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    return true;
  }

  static addWindow(window: ApplicationWindow){
    let index = WindowManager.windows.indexOf(window);
    if(index < 0){
      WindowManager.windows.push(window);
    }
  }

  static removeWindow(window: ApplicationWindow){
    let index = WindowManager.windows.indexOf(window);
    if(index >= 0){
      WindowManager.windows.splice(index, 1);
    }
  }

  static hideLauncher(){
    if(WindowManager.launcherWindow){
      WindowManager.launcherWindow.hide();
    }
  }

  static initIPC(ipcMain: Electron.IpcMain) {
    ipcMain.on('config-changed', (event, data) => {
      for(let i = 0, len = WindowManager.windows.length; i < len; i++){
        WindowManager.windows[i].send('config-changed', data);
      }
      if(WindowManager.launcherWindow instanceof LauncherWindow){
        WindowManager.launcherWindow.send('config-changed', data);
      }
    });
    
    ipcMain.handle('win-minimize', (event, data) => {
      let win = BrowserWindow.getFocusedWindow();
      if(win){
        win.minimize();
        return true;
      }
      return false;
    });
    
    ipcMain.handle('win-maximize', (event, data) => {
      let win = BrowserWindow.getFocusedWindow();
      if(win){
        console.log(win.isMaximized());
        if(win.isMaximized()){
          win.unmaximize();
          return true;
        }else{
          win.maximize();
          return true;
        } 
      }
      return false;
    });
    
    ipcMain.handle('get-game-directory', (_event, key: unknown) => readGameDirectory(key));

    ipcMain.handle('locate-game-directory', async (_event, profile?: { key?: string; directory?: string }) => {
      const result = await dialog.showOpenDialog({
        title: 'KotOR Game Install Folder',
        properties: ['openDirectory'],
        defaultPath: await readGameDirectory(profile?.key) ?? profile?.directory ?? undefined,
      });
      const directory = result.filePaths[0];
      if (result.canceled || !directory) return undefined;
      if (!existsSync(path.join(directory, 'chitin.key'))) {
        throw new Error('Select the game installation folder that contains chitin.key.');
      }
      const preference = gameDirectoryPreference(profile?.key);
      if (preference) await writeFile(preference, directory, 'utf8');
      return directory;
    });

    ipcMain.handle('forge-open-blender', (_event, script: string, blendFile?: string) => new Promise<void>((resolve, reject) => {
      if (typeof script !== 'string' || !path.isAbsolute(script) || !['forge_room.py', 'forge_module.py'].includes(path.basename(script)) ||
          (blendFile !== undefined && !/^[a-z0-9_]{1,16}\.blend$/.test(blendFile))) {
        reject(new Error('Invalid Forge Blender exchange path.'));
        return;
      }
      const cwd = path.dirname(script);
      const project = path.join(cwd, blendFile ?? 'room.blend');
      const args = existsSync(project) ? [project, '--python', script] : ['--python', script];
      const child = spawn('blender', args, { cwd, detached: true, stdio: 'ignore' });
      child.once('error', error => reject(new Error(
        (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'Forge could not find Blender on PATH.' : error.message
      )));
      child.once('spawn', () => {
        child.unref();
        resolve();
      });
    }));

    ipcMain.handle('open-file-dialog', (event, data: Electron.OpenDialogOptions) => {
      return new Promise( (resolve, reject) => {
        dialog.showOpenDialog(data).then(result => {
          resolve(result);
        }).catch(err => {
          reject(err)
        });
      });
    });
    
    ipcMain.handle('save-file-dialog', (event, data: Electron.SaveDialogOptions) => {
      return new Promise( (resolve, reject) => {
        console.log('save-file-dialog2', event, data[0]);
        dialog.showSaveDialog(data[0]).then(result => {
          resolve(result);
        }).catch(err => {
          reject(err)
        });
      });
    });
    
    initElevenLabsIPC(ipcMain);
    const falCredentials = createApiKeyStore("fal");
    ipcMain.handle("forge-fal-configured", async () => !!(await falCredentials.get()));
    ipcMain.handle("forge-fal-save-key", (_event, key: string) => falCredentials.save(key));
    ipcMain.handle("forge-recent-projects", () => listRecentProjects());
    ipcMain.handle("forge-remember-project", (_event, directory: string) => rememberRecentProject(directory));
    ipcMain.handle("forge-launch", async (_event, directory?: string, game?: "kotor" | "tsl") => {
      if (game !== undefined && game !== "kotor" && game !== "tsl") throw new Error("Invalid Forge game profile.");
      const project = directory === undefined ? undefined : await inspectForgeProject(directory, game);
      new ApplicationWindow(project?.game ?? game ?? "kotor", project?.path);
    });
  }
}
