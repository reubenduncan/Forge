import * as KotOR from "@/KotOR";
import { EnergyWindowPhonemeService } from "@/apps/forge/states/tabs/tab-lip-editor/AudioPhonemeService";
import { convertTimedPhonemesToKeyframes } from "@/apps/forge/states/tabs/tab-lip-editor/PhonemeToLIPShape";
import type { DialogueSource } from "./dialogueSource";

export interface LipDraft {
  duration: number;
  frames: KotOR.LIPObject["keyframes"];
}

const phonemes = new EnergyWindowPhonemeService();

export async function generateLip(audio: AudioBuffer): Promise<LipDraft> {
  const result = await phonemes.extractTimedPhonemes(audio);
  const frames = convertTimedPhonemesToKeyframes(result.items)
    .filter(frame => frame.time <= audio.duration)
    .map(frame => ({ ...frame, uuid: crypto.randomUUID() }));
  return { duration: audio.duration, frames };
}

export function serializeLip(draft: LipDraft) {
  const lip = new KotOR.LIPObject(new Uint8Array(0));
  lip.duration = draft.duration;
  lip.keyframes = [...draft.frames].sort((a, b) => a.time - b.time);
  return lip.toExportBuffer();
}

export function lipDraftKey(projectPath: string | null, source: DialogueSource, ref: string) {
  return JSON.stringify([projectPath, source.session?.data.name ?? source.gameModule, ref]);
}

export function encodeVoiceWav(audio: AudioBuffer) {
  const samples = audio.length;
  const channels = Array.from({ length: audio.numberOfChannels }, (_, channel) => audio.getChannelData(channel));
  const bytes = new Uint8Array(44 + samples * 2);
  const writer = new DataView(bytes.buffer);
  bytes.set([82, 73, 70, 70], 0); // RIFF
  writer.setUint32(4, bytes.length - 8, true);
  bytes.set([87, 65, 86, 69, 102, 109, 116, 32], 8); // WAVEfmt
  writer.setUint32(16, 16, true);
  writer.setUint16(20, 1, true); // PCM
  writer.setUint16(22, 1, true); // Mono
  writer.setUint32(24, audio.sampleRate, true);
  writer.setUint32(28, audio.sampleRate * 2, true);
  writer.setUint16(32, 2, true);
  writer.setUint16(34, 16, true);
  bytes.set([100, 97, 116, 97], 36); // data
  writer.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i++) {
    const mixed = channels.reduce((sum, channel) => sum + channel[i], 0) / channels.length;
    writer.setInt16(44 + i * 2, Math.round(Math.min(1, Math.max(-1, mixed)) * 32767), true);
  }
  return bytes;
}
