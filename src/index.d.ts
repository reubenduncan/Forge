import * as fs from "fs";
import {electron} from "electron";

// Add data types to window.navigator ambiently for implicit use in the entire project. See https://www.typescriptlang.org/docs/handbook/triple-slash-directives.html#-reference-types- for more info.
/// <reference types="user-agent-data-types" />

export {};

declare module '*.html' {
  const content: string;
  export default content;
}

interface ElectronContextBridge {
  falConfigured: () => Promise<boolean>;
  saveFalKey: (key: string) => Promise<{ configured: boolean; persistent: boolean }>;
  elevenLabsConfigured: () => Promise<boolean>;
  saveElevenLabsKey: (key: string) => Promise<{ configured: boolean; persistent: boolean }>;
  listElevenLabsVoices: () => Promise<import("./electron/elevenLabsApi").ElevenLabsVoice[]>;
  generateElevenLabsSpeech: (speech: import("./electron/elevenLabsApi").ElevenLabsSpeech) => Promise<Uint8Array>;
  openExternal: (url: string) => Promise<void>;
  openForgeRoomInBlender: (script: string, blendFile?: string) => Promise<void>;
  isMac: () => boolean;
  minimize: (profile?: any) => Promise<any>;
  maximize: (profile?: any) => Promise<any>;
  getGameDirectory: (key: string) => Promise<string | undefined>;
  locate_game_directory: (profile: any) => Promise<string | undefined>;
  launchForge: (project?: string, game?: "kotor" | "tsl") => Promise<void>;
  getRecentForgeProjects: () => Promise<import("./electron/recentProjectTypes").RecentForgeProject[]>;
  rememberForgeProject: (project: string) => Promise<void>;
}

interface DialogContextBridge extends Electron.Dialog {
  locateDirectoryDialog: (profile?: any) => Promise<string | undefined>
}

declare global {
  interface String {
    titleCase() : string;
    equalsIgnoreCase(value: string): boolean;
  }
}
declare global {
  interface Window { 
    electron: ElectronContextBridge;
    dialog: DialogContextBridge;
    fs: typeof fs;
  }
}
