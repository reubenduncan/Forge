import React, { useState } from "react";
import { Sparkles } from "lucide-react";
import * as Popover from "@radix-ui/react-popover";
import { AudioLoader } from "@/audio/AudioLoader";
import * as KotOR from "@/KotOR";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { ProjectSession, findResourceFile, refreshResourceIndex, validResref } from "@/apps/forge/project/projectData";
import { saveProjectAsset } from "@/apps/forge/project/projectWorkflow";
import { fetchElevenLabsVoices, generateElevenLabsSpeech, useElevenLabsConfigured } from "@/apps/forge/settings/elevenLabsSettings";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { Button } from "@/apps/forge/ui/button";
import type { ElevenLabsVoice } from "@/electron/elevenLabsApi";
import { encodeVoiceWav, generateLip, serializeLip } from "./dialogueLip";
import type { DialogueSource } from "./dialogueSource";

const field = "w-full rounded border border-border bg-background p-1.5";
const defaults = { stability: 0.5, similarity_boost: 0.75, style: 0, speed: 1, use_speaker_boost: true };

export function GenerateVoiceButton({ getText, resref, source, suggestedRef, onGenerated }: {
  getText: () => string;
  resref: string;
  source: DialogueSource;
  suggestedRef: string;
  onGenerated: (ref: string) => void;
}) {
  const configured = useElevenLabsConfigured();
  const projectPath = useForgeStore(state => state.projectPath);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [output, setOutput] = useState("");
  const [voices, setVoices] = useState<ElevenLabsVoice[]>();
  const [voice, setVoice] = useState("");
  const [model, setModel] = useState("eleven_multilingual_v2");
  const [custom, setCustom] = useState(false);
  const [settings, setSettings] = useState(defaults);
  const [replace, setReplace] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const module = source.session?.payload.projectModule ? source.session.data.name : undefined;
  const expressive = model === "eleven_v3";

  if (!configured) return null;
  if (!projectPath || (source.session && !module)) {
    return <Button type="button" size="icon" variant="outline" aria-label="Generate VO" disabled
      title={projectPath ? "Save the module first." : "Open a project first."}><Sparkles aria-hidden size={16} /></Button>;
  }

  function changeOpen(next: boolean) {
    if (busy) return;
    if (next) {
      setText(getText());
      setOutput(resref || suggestedRef);
      setReplace(false);
      setError("");
      setVoices(undefined);
      void fetchElevenLabsVoices().then(options => {
        setVoices(options);
        setVoice(current => options.some(option => option.voice_id === current) ? current : options[0]?.voice_id ?? "");
        if (!options.length) setError("No voices are available on this ElevenLabs account.");
      }).catch(error => setError(String(error)));
    }
    setOpen(next);
  }

  async function generate() {
    const project = ProjectSession.current;
    if (!project || busy) return;
    const ref = output.trim().toLowerCase();
    const types = KotOR.ResourceTypes;
    const checkContext = () => {
      if (ProjectSession.current !== project || (source.session && ModuleSession.current !== source.session)) {
        throw new Error("The active project or module changed.");
      }
    };
    const destination = () => {
      const shared = [types.wav, types.mp3, types.lip].some(type => findResourceFile(project, ref, type));
      const existing = shared || (!!module && [types.wav, types.mp3, types.lip].some(type => findResourceFile(project, ref, type, module)));
      if (existing && !replace) throw new Error(`Project assets already use "${ref}". Choose another ResRef or allow replacement.`);
      return shared ? undefined : module;
    };
    setError("");
    setBusy(true);
    try {
      checkContext();
      await refreshResourceIndex(project);
      checkContext();
      destination();
      const audio = await generateElevenLabsSpeech({
        voiceId: voice, text: text.trim(), modelId: model,
        settings: custom ? (expressive ? { stability: settings.stability } : settings) : undefined,
      });
      const decoded = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(AudioLoader.toArrayBuffer(audio));
      const lip = await generateLip(decoded);
      checkContext();
      await refreshResourceIndex(project);
      checkContext();
      const scope = destination();
      await saveProjectAsset(ref, types.wav, encodeVoiceWav(decoded), scope);
      checkContext();
      await saveProjectAsset(ref, types.lip, serializeLip(lip), scope);
      checkContext();
      onGenerated(ref);
      setOpen(false);
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return <Popover.Root open={open} onOpenChange={changeOpen}>
    <Popover.Trigger asChild><Button type="button" size="icon" variant="outline" aria-label="Generate VO" title="Generate VO"><Sparkles aria-hidden size={16} /></Button></Popover.Trigger>
    <Popover.Portal>
      <Popover.Content align="end" sideOffset={5} aria-label="Generate ElevenLabs voice-over"
        className="z-50 grid w-80 max-w-[calc(100vw-1rem)] gap-2 overflow-auto rounded-md border border-border bg-popover p-3 text-xs text-popover-foreground shadow-lg"
        style={{ maxHeight: "var(--radix-popover-content-available-height)" }}>
        <fieldset disabled={busy} className="grid min-w-0 gap-2">
          <label className="grid gap-1">Text<textarea className={field + " min-h-20 resize-y"} value={text}
            onChange={event => setText(event.currentTarget.value)} /></label>
          <label className="grid gap-1">Voice<select className={field} value={voice}
            onChange={event => setVoice(event.currentTarget.value)}>
            {!voices?.length && <option value="">{error || voices ? "No voices loaded" : "Loading voices…"}</option>}
            {voices?.map(option => <option key={option.voice_id} value={option.voice_id}>{option.name}</option>)}
          </select></label>
          <label className="grid gap-1">Model<select className={field} value={model}
            onChange={event => {
              setModel(event.currentTarget.value);
              setSettings(defaults);
            }}>
            <option value="eleven_multilingual_v2">Eleven Multilingual v2</option>
            <option value="eleven_v3">Eleven v3 · audio tags</option>
            <option value="eleven_flash_v2_5">Eleven Flash v2.5</option>
          </select></label>
          <label className="grid gap-1">Output ResRef<input className={field} value={output} maxLength={16}
            onChange={event => setOutput(event.currentTarget.value.toLowerCase())} /></label>
          <label className="flex gap-2"><input type="checkbox" checked={replace}
            onChange={event => setReplace(event.currentTarget.checked)} />Replace matching project voice assets</label>
          <label className="flex gap-2"><input type="checkbox" checked={custom}
            onChange={event => setCustom(event.currentTarget.checked)} />Customize voice settings</label>
          {custom && (expressive ? <label className="grid gap-1">Stability<select className={field}
            value={settings.stability} onChange={event => setSettings({ ...settings, stability: Number(event.currentTarget.value) })}>
            <option value={0}>Creative</option><option value={0.5}>Natural</option><option value={1}>Robust</option>
          </select></label> : <>
            {([["stability", "Stability", 0, 1], ["similarity_boost", "Similarity", 0, 1], ["style", "Style", 0, 1],
              ["speed", "Speed", 0.7, 1.2]] as const).map(([name, label, min, max]) =>
              <label key={name} className="grid gap-1">{label} · {settings[name].toFixed(2)}
                <input type="range" min={min} max={max} step={0.01} value={settings[name]}
                  onChange={event => setSettings({ ...settings, [name]: event.currentTarget.valueAsNumber })} />
              </label>)}
            <label className="flex gap-2"><input type="checkbox" checked={settings.use_speaker_boost}
              onChange={event => setSettings({ ...settings, use_speaker_boost: event.currentTarget.checked })} />Speaker boost</label>
          </>)}
          <Button type="button" size="sm" disabled={!voices?.some(option => option.voice_id === voice) || !text.trim() || !validResref(output.trim())}
            onClick={() => void generate()}>{busy ? "Generating…" : "Generate WAV and LIP"}</Button>
        </fieldset>
        {error && <p role="alert" className="text-destructive">{error}</p>}
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}
