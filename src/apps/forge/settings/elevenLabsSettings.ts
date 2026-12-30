import { useEffect, useSyncExternalStore } from "react";
import { createElevenLabsSpeech, listElevenLabsVoices, type ElevenLabsSpeech } from "@/electron/elevenLabsApi";

let key = "";
let configured = false;
let initialized = false;
const listeners = new Set<() => void>();

function publish(value: boolean) {
  configured = value;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return (): void => { listeners.delete(listener); };
}

export function useElevenLabsConfigured() {
  useEffect(() => {
    if (initialized || !window.electron?.elevenLabsConfigured) return;
    initialized = true;
    void window.electron.elevenLabsConfigured().then(publish).catch(() => {});
  }, []);
  return useSyncExternalStore(subscribe, () => configured, () => false);
}

export async function saveElevenLabsKey(value: string) {
  const next = value.trim();
  if (window.electron) {
    if (!window.electron.saveElevenLabsKey) throw new Error("Restart the Forge desktop app to load ElevenLabs support.");
    try {
      const result = await window.electron.saveElevenLabsKey(next);
      publish(result.configured);
      return result;
    } catch (error) {
      if (/No handler registered for .*forge-elevenlabs-save-key/.test(String(error))) {
        throw new Error("Save your work and quit Forge and its launcher, then restart the desktop app to load ElevenLabs support.");
      }
      throw error;
    }
  }
  key = next;
  publish(!!key);
  return { configured: !!key, persistent: false };
}

export function fetchElevenLabsVoices() {
  return window.electron?.listElevenLabsVoices?.() ?? listElevenLabsVoices(key);
}

export function generateElevenLabsSpeech(speech: ElevenLabsSpeech) {
  return window.electron?.generateElevenLabsSpeech?.(speech) ?? createElevenLabsSpeech(key, speech);
}
