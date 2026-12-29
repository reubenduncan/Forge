import * as KotOR from "@/KotOR";
import { GameInitializer } from "@/apps/game/GameInitializer";
import type { GameplayGlobal, GameplayVariables } from "./gameplayVariables";
import type { GameplayRuntimeWindow, GameplayTestOptions } from "./playController";

function isolateWrites() {
  const scratch = new Map<string, Uint8Array>();
  const key = (name: string) => name.toLowerCase();
  KotOR.CurrentGame.CleanGameInProgressFolder = async () => { scratch.clear(); return true; };
  KotOR.CurrentGame.WriteFile = async (name, bytes) => { scratch.set(key(name), bytes); };
  KotOR.CurrentGame.IsModuleSaved = async name => scratch.has(key(`${name}.sav`));
  KotOR.CurrentGame.GetModuleRim = async name => {
    const bytes = scratch.get(key(`${name}.sav`));
    if (!bytes) throw new Error("No temporary module state exists.");
    return new KotOR.ERFObject(bytes).load();
  };
  KotOR.SaveGame.GetSaveGames = async () => {};
  KotOR.SaveGame.SaveCurrentGame = async () => { throw new Error("Gameplay tests do not write saved games."); };
  KotOR.ConfigClient.save = () => {};
  KotOR.INIConfig.prototype.save = async () => {};
  const readFile = KotOR.GameFileSystem.readFile.bind(KotOR.GameFileSystem);
  KotOR.GameFileSystem.readFile = (file, options) => {
    const progress = /^gameinprogress[\\/](.+)$/i.exec(file);
    if (!progress) return readFile(file, options);
    const bytes = scratch.get(key(progress[1]));
    return bytes ? Promise.resolve(bytes) : Promise.reject(new Error(`No temporary file: ${file}`));
  };
  const exists = KotOR.GameFileSystem.exists.bind(KotOR.GameFileSystem);
  KotOR.GameFileSystem.exists = file => {
    const progress = /^gameinprogress[\\/](.+)$/i.exec(file);
    return progress ? Promise.resolve(scratch.has(key(progress[1]))) : exists(file);
  };
  KotOR.GameFileSystem.writeFile = async (file, bytes) => {
    const progress = /^gameinprogress[\\/](.+)$/i.exec(file);
    if (!progress) return false;
    scratch.set(key(progress[1]), bytes);
    return true;
  };
  KotOR.GameFileSystem.mkdir = async () => false;
  KotOR.GameFileSystem.rmdir = async () => false;
  KotOR.GameFileSystem.unlink = async () => {};
}

function loadBuild(options: GameplayTestOptions) {
  const { name } = options;
  // Archive readers identify buffers with instanceof in the game window.
  const files = options.files.map(([file, bytes]) => [file, new Uint8Array(bytes)] as const);
  const readFile = KotOR.GameFileSystem.readFile.bind(KotOR.GameFileSystem);
  const rootFiles = new Map(files.filter(([file]) => /^dialogf?\.tlk$/i.test(file)));
  KotOR.GameFileSystem.readFile = (file, options) => {
    const bytes = rootFiles.get(file.toLowerCase());
    return bytes ? Promise.resolve(bytes) : readFile(file, options);
  };

  const initCache = KotOR.ResourceLoader.InitCache.bind(KotOR.ResourceLoader);
  KotOR.ResourceLoader.InitCache = () => {
    initCache();
    for (const [file, bytes] of files) {
      const match = /^override\/([^.]+)\.([^.]+)$/i.exec(file);
      if (!match) continue;
      const resType = KotOR.ResourceTypes[match[2].toLowerCase()];
      if (typeof resType === "number") {
        KotOR.ResourceLoader.setCache(KotOR.CacheScope.PROJECT, resType, match[1].toLowerCase(), bytes);
      }
    }
  };

  const originalArchives = KotOR.Module.GetModuleArchives.bind(KotOR.Module);
  KotOR.Module.GetModuleArchives = async module => {
    const key = module.toLowerCase();
    const built = key === name.toLowerCase()
      ? files.filter(([file]) => file.startsWith("modules/"))
      : (await options.readModuleBuild?.(key) ?? []).map(([file, bytes]) => [file, new Uint8Array(bytes)] as const);
    if (!built.some(([file]) => file === `modules/${key}.mod` || file === `modules/${key}.rim`)) return originalArchives(module);
    const archives: Awaited<ReturnType<typeof originalArchives>> = [];
    const saved = await KotOR.CurrentGame.IsModuleSaved(module) ? await KotOR.CurrentGame.GetModuleRim(module) : undefined;
    if (saved) archives.push(saved);
    for (const [file, bytes] of built) {
      archives.push(await (file.endsWith(".rim") ? new KotOR.RIMObject(bytes) : new KotOR.ERFObject(bytes)).load());
    }
    for (const read of [() => KotOR.Module.GetModuleLips(module), () => KotOR.Module.GetModuleLipsLoc()]) {
      const archive = await read();
      if (archive) archives.push(archive);
    }
    return archives;
  };
}

function setGlobals(globals: GameplayGlobal[], area = KotOR.GameState.module?.area) {
  const manager = KotOR.GlobalVariableManager;
  for (const { key: name, kind, value } of globals) {
    const key = name.toLocaleLowerCase();
    switch (kind) {
      case "boolean":
        manager.Globals.Boolean.set(key, { name, value: Boolean(value) });
        break;
      case "number":
        manager.Globals.Number.set(key, { name, value: Number(value) });
        break;
      case "string":
        manager.Globals.String.set(key, { name, value: String(value) });
        break;
      case "location": {
        if (typeof value !== "object") break;
        const location = manager.GetGlobalLocation(name);
        location.setPosition(value.position.x, value.position.y, value.position.z);
        const radians = value.bearing * Math.PI / 180;
        location.setRotation(Math.cos(radians), -Math.sin(radians), 0);
        location.setArea(area);
        manager.Globals.Location.set(key, { name, value: location });
        break;
      }
    }
  }
}

function seedStartupVariables(name: string, variables: GameplayVariables) {
  const initScripts = KotOR.Module.prototype.initScripts;
  KotOR.Module.prototype.initScripts = function (this: KotOR.Module) {
    if (this.filename === name) {
      KotOR.Module.prototype.initScripts = initScripts;
      setGlobals(variables.globals, this.area);
      for (const { group, index, slot, kind, value } of variables.locals) {
        const object = this.area[group][index];
        if (kind === "boolean") object?.setLocalBoolean(slot, Boolean(value));
        else object?.setLocalNumber(slot, value);
      }
    }
    return initScripts.call(this);
  };
}

async function start(options: GameplayTestOptions) {
  KotOR.ApplicationProfile.ENV = options.electron ? KotOR.ApplicationEnvironment.ELECTRON : KotOR.ApplicationEnvironment.BROWSER;
  KotOR.ApplicationProfile.directory = options.directory;
  KotOR.ApplicationProfile.directoryHandle = options.directoryHandle;
  KotOR.ApplicationProfile.GameKey = options.game;
  KotOR.GameState.GameKey = options.game;
  KotOR.TextureLoader.GameKey = options.game;
  isolateWrites();
  loadBuild(options);
  if (options.variables) seedStartupVariables(options.name, options.variables);

  const reportBootFailure = (event: PromiseRejectionEvent) => {
    // The engine may reject background audio decoding on otherwise playable maps.
    if (event.reason?.name !== "EncodingError") options.failed(String(event.reason));
  };
  window.addEventListener("unhandledrejection", reportBootFailure);
  GameInitializer.AddEventListener("on-loader-message", options.status);
  await GameInitializer.Init(options.game);
  KotOR.GUIListBox.InitTextures();
  KotOR.OdysseyWalkMesh.Init();
  KotOR.GameState.setDOMElement(document.body);
  // Init normally starts the logo movies and main menu. Boot directly into the build.
  KotOR.GameState.Start = () => {};
  await KotOR.GameState.Init();
  if (!KotOR.GameState.Ready) throw new Error("KotOR.js could not initialize the gameplay test.");
  KotOR.VideoManager.movieQueue.length = 0;
  const player = KotOR.PartyManager.GeneratePlayerTemplate();
  player.RootNode.getFieldByLabel("FirstName")?.getCExoLocString()?.addSubString("Forge Test Player", 0);
  KotOR.GameState.State = KotOR.EngineState.RUNNING;
  KotOR.GameState.Update();
  options.status("Entering the module…");
  await KotOR.GameState.LoadModule(options.name);
  while (KotOR.GameState.loadingModule) await new Promise(resolve => setTimeout(resolve, 50));
  if (!KotOR.GameState.getCurrentPlayer()?.model || !KotOR.GameState.module?.readyToProcessEvents) {
    throw new Error("KotOR.js could not spawn the test player.");
  }
  window.removeEventListener("unhandledrejection", reportBootFailure);
  window.dispatchEvent(new Event("resize"));
  options.status("");
}

const runtime = window as GameplayRuntimeWindow;
runtime.startForgeGameplayTest = start;
runtime.setForgeGameplayGlobals = setGlobals;
