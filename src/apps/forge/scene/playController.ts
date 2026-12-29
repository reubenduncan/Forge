import type { GameplayGlobal, GameplayVariables } from "./gameplayVariables";
import * as KotOR from "@/KotOR";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { ProjectSession } from "@/apps/forge/project/projectData";
import { readProjectFile } from "@/apps/forge/project/projectDisk";
import { buildProject, saveProjectScene } from "@/apps/forge/project/projectWorkflow";

export interface GameplayTestBuild {
  name: string;
  files: [string, Uint8Array][];
  variables?: GameplayVariables;
  readModuleBuild?: (module: string) => Promise<[string, Uint8Array][]>;
}

export async function buildGameplayTest(): Promise<GameplayTestBuild | undefined> {
  const project = ProjectSession.current;
  const session = ModuleSession.current;
  if (!project || !session) throw new Error("Open a project module before starting a gameplay test.");
  if (!(await saveProjectScene())) return undefined;
  if (ModuleSession.current !== session || ProjectSession.current !== project) throw new Error("The scene changed during save.");
  await buildProject();
  if (ModuleSession.current !== session || ProjectSession.current !== project) throw new Error("The scene changed during build.");
  const name = session.data.name;
  const outputs = project.settings.buildOutputs;
  const readBuildFiles = (paths: string[]) => Promise.all(paths.map(async file =>
    [file.slice(6), await readProjectFile(project.target, file)] as [string, Uint8Array]));
  const readModuleBuild = (module: string) => {
    const names = [`${module}.mod`, `${module}.rim`, `${module}_s.rim`, `${module}_dlg.erf`];
    const paths = names.map(file => `build/modules/${file}`).filter(file => outputs.includes(file));
    return readBuildFiles(paths);
  };
  const archives = await readModuleBuild(name);
  if (!archives.some(([path]) => path === `modules/${name}.mod` || path === `modules/${name}.rim`)) {
    throw new Error("The module build produced no playable archive.");
  }
  const overrides = outputs.filter(file => file.startsWith("build/override/") || /^build\/dialogf?\.tlk$/i.test(file));
  return { name, files: [...archives, ...await readBuildFiles(overrides)], readModuleBuild };
}

export interface GameplayTestOptions extends GameplayTestBuild {
  game: KotOR.GameEngineType;
  directory?: string;
  directoryHandle?: FileSystemDirectoryHandle;
  electron: boolean;
  status(message: string): void;
  failed(message: string): void;
}

export type GameplayRuntimeWindow = Window & {
  fs?: Window["fs"];
  setForgeGameplayGlobals?: (globals: GameplayGlobal[]) => void;
  startForgeGameplayTest?: (options: GameplayTestOptions) => Promise<void>;
};

/** An iframe gives the game its own managers, renderer, input, and lifetime. */
export async function launchGameplayTest(frame: HTMLIFrameElement, build: GameplayTestBuild, signal: AbortSignal,
  status: GameplayTestOptions["status"], failed: GameplayTestOptions["failed"]) {
  const runtime = frame.contentWindow as GameplayRuntimeWindow;
  const document = frame.contentDocument;
  if (!runtime || !document?.body) throw new Error("The gameplay viewport is unavailable.");
  const electron = KotOR.ApplicationProfile.ENV === KotOR.ApplicationEnvironment.ELECTRON;
  if (electron) {
    // Runtime archive loaders need only the read side of the desktop bridge.
    const fs = window.fs;
    runtime.fs = {
      readFile: fs.readFile, readdir: fs.readdir, stat: fs.stat, read: fs.read, close: fs.close,
      open: (file: Parameters<Window["fs"]["open"]>[0], callback: Parameters<Window["fs"]["open"]>[1]) => fs.open(file, callback),
    } as Window["fs"];
  }
  for (const source of ["../three.min.js", "../KotOR.js", "./forge-playtest.js"]) {
    signal.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = new URL(source, window.location.href).href;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error(`Could not load the gameplay runtime (${source}).`));
      document.head.append(script);
    });
  }
  signal.throwIfAborted();
  if (!runtime.startForgeGameplayTest) throw new Error("The gameplay runtime did not initialize.");
  await runtime.startForgeGameplayTest({
    ...build, electron, game: KotOR.ApplicationProfile.GameKey,
    directory: KotOR.ApplicationProfile.directory, directoryHandle: KotOR.ApplicationProfile.directoryHandle,
    status, failed,
  });
}
