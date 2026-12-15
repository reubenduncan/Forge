import { app, BrowserWindow, dialog } from "electron";
import { ApplicationWindow } from "./ApplicationWindow";
import { LauncherWindow } from "./LauncherWindow";
import * as path from "path";
import { existsSync } from "fs";
import { readFile, writeFile } from "fs/promises";
//exec & execFile are used for launching the original games from the launcher
import { execFile, exec, spawn } from "child_process";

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

  static createLauncherWindow(){
    if(!WindowManager.launcherWindow){
      WindowManager.launcherWindow = new LauncherWindow();
    }
    WindowManager.launcherWindow.show();
  }

  static toggleLauncherWindow(){
    if(!WindowManager.launcherWindow){
      this.createLauncherWindow();
    }else{
      WindowManager.launcherWindow.toggleWindow();
    }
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

  static showLauncher(){
    if(!WindowManager.launcherWindow){
      WindowManager.createLauncherWindow();
    }else{
      WindowManager.launcherWindow.show();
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

    ipcMain.handle('forge-open-blender', (_event, script: string) => new Promise<void>((resolve, reject) => {
      if (typeof script !== 'string' || !path.isAbsolute(script) || path.basename(script) !== 'forge_room.py') {
        reject(new Error('Invalid Forge Blender exchange path.'));
        return;
      }
      const cwd = path.dirname(script);
      const project = path.join(cwd, 'room.blend');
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
    
    ipcMain.on('launch_profile', (event, profile) => {
      const window = new ApplicationWindow(profile);
      WindowManager.addWindow(window);
      WindowManager.hideLauncher();
    });
    
    ipcMain.on('launch_executable', (event, exe_path) => {
      WindowManager.hideLauncher();
      let cwd = path.parse(exe_path);
      if(process.platform == 'linux'){
        //Attempt to find wine so we can run the exe
        exec(`which wine`, (error) => {
          if(error){
            dialog.showMessageBoxSync({
              type: 'error',
              title: 'Error',
              message: 'Wine not found!',
              buttons: ['Ok']
            });
            WindowManager.showLauncher();
          }else{
            //Attempt to launch with wine
            exec(`cd ${cwd.dir} && wine ./${cwd.base}`, (error, stdout, stderr) => {
              console.error(error);
              console.error(stdout);
              console.error(stderr);
              WindowManager.showLauncher();
            });
          }
        });
      }else{
        console.log('Launching', exe_path, 'in', cwd.dir);
        execFile(exe_path, [], {cwd:cwd.dir}, (error, stdout, stderr) => {
          console.error(error);
          console.error(stdout);
          console.error(stderr);
          WindowManager.showLauncher();
        });
      }
    });
  }

}