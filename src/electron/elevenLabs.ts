import type { IpcMain } from "electron";
import { createApiKeyStore } from "./apiKeyStore";
import { createElevenLabsSpeech, listElevenLabsVoices, type ElevenLabsSpeech } from "./elevenLabsApi";

const credentials = createApiKeyStore("elevenlabs");

export function initElevenLabsIPC(ipc: IpcMain) {
  ipc.handle("forge-elevenlabs-configured", async () => !!(await credentials.get()));
  ipc.handle("forge-elevenlabs-save-key", (_event, value: string) => credentials.save(value));
  ipc.handle("forge-elevenlabs-voices", async () => listElevenLabsVoices(await credentials.get()));
  ipc.handle("forge-elevenlabs-speech", async (_event, speech: ElevenLabsSpeech) => createElevenLabsSpeech(await credentials.get(), speech));
}
