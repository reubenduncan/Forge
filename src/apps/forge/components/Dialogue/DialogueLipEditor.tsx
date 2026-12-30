import React, { useEffect, useState } from "react";
import * as KotOR from "@/KotOR";
import { AudioLoader } from "@/audio/AudioLoader";
import { LIPShapeLabels } from "@/apps/forge/data/LIPShapeLabels";
import { parseLip } from "@/apps/forge/helpers/parseLip";
import { resourceKey, validNativeResref } from "@/apps/forge/module/moduleResource";
import { ProjectSession, findResourceFile, readAsset, refreshResourceIndex } from "@/apps/forge/project/projectData";
import { saveProjectAsset } from "@/apps/forge/project/projectWorkflow";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import { Button } from "@/apps/forge/ui/button";
import type { DialogueSource } from "./dialogueSource";
import { DialogueWaveform } from "./DialogueWaveform";
import { loadVoice } from "./dialogueVoice";

import { generateLip, lipDraftKey, serializeLip, type LipDraft } from "./dialogueLip";

const input = "w-full rounded border border-border bg-background p-1";

async function readLip(ref: string, project: ProjectSession | undefined, source: DialogueSource) {
  const type = KotOR.ResourceTypes.lip;
  const session = source.session;
  if (project) {
    const module = session?.data.name;
    const file = findResourceFile(project, ref, type) ?? (module ? findResourceFile(project, ref, type, module) : undefined);
    if (file) return (await readAsset(project.target, file.file)).buffer;
  }
  const override = await KotOR.ResourceLoader.searchOverride(type, ref);
  if (override) return override;
  const imported = session?.importedResources.get(resourceKey(ref, type));
  if (imported) return imported.buffer;
  const module = session?.data.name ?? source.gameModule;
  for (const file of [...(module ? [`lips/${module}_loc.mod`] : []), "lips/localization.mod"]) {
    const archive = await new KotOR.ERFObject(file).load().catch((): undefined => undefined);
    if (archive?.hasResource(ref, type)) return archive.getResourceBufferByResRef(ref, type);
  }
  return KotOR.ResourceLoader.loadResource(type, ref).catch((): undefined => undefined);
}

export function DialogueLipEditor({ resref, source, drafts }: {
  resref: string;
  source: DialogueSource;
  drafts: Map<string, LipDraft>;
}) {
  const ref = resref.trim().toLowerCase();
  const projectPath = useForgeStore(state => state.projectPath);
  const project = projectPath ? ProjectSession.current : undefined;
  const [audio, setAudio] = useState<Uint8Array>();
  const [audioStatus, setAudioStatus] = useState("");
  const [status, setStatus] = useState("");
  const [savingStatus, setSavingStatus] = useState("");
  const [working, setWorking] = useState(false);
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState<string>();
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const sceneModule = source.session?.payload.projectModule ? source.session.data.name : undefined;
  const draftKey = lipDraftKey(projectPath, source, ref);
  const [draft, setDraft] = useState<LipDraft>(() => drafts.get(draftKey));
  const canSave = !!project && (!source.session || !!sceneModule);

  function updateDraft(value: LipDraft) {
    value = { ...value, duration: duration || value.duration };
    drafts.set(draftKey, value);
    setDraft(value);
    setStatus("");
    if (!canSave) return;
    const module = findResourceFile(project, ref, KotOR.ResourceTypes.lip) ? undefined : sceneModule;
    setSavingStatus("Saving…");
    void saveProjectAsset(ref, KotOR.ResourceTypes.lip, serializeLip(value), module).then(() => {
      if (drafts.get(draftKey) !== value) return;
      drafts.delete(draftKey);
      setSavingStatus(`Saved ${ref}.lip`);
    }).catch(error => {
      if (drafts.get(draftKey) === value) setSavingStatus(`Could not save ${ref}.lip. ${String(error)}`);
    });
  }

  useEffect(() => {
    if (!validNativeResref(ref)) return;
    let cancelled = false;
    setAudio(undefined);
    setAudioStatus("Loading voice-over…");
    const indexed = project ? refreshResourceIndex(project) : Promise.resolve();
    void indexed.then(() => loadVoice(ref, project, sceneModule)).then(bytes => {
      if (cancelled) return;
      setAudio(bytes?.length ? bytes : undefined);
      setAudioStatus(bytes?.length ? "" : `Voice-over "${ref}" was not found.`);
    }).catch(() => {
      if (!cancelled) setAudioStatus(`Could not load voice-over "${ref}".`);
    });
    if (!drafts.has(draftKey)) {
      setDraft(undefined);
      setStatus("Loading lip sync…");
      void indexed.then(() => readLip(ref, project, source)).then(bytes => {
        if (cancelled || drafts.has(draftKey)) return;
        const lip = bytes && parseLip(bytes);
        setDraft(lip ? { duration: lip.duration, frames: lip.keyframes } : { duration: 0, frames: [] });
        setSelected(undefined);
        setStatus(lip ? "" : "No LIP file exists for this voice line.");
      }).catch(error => { if (!cancelled) setStatus(String(error)); });
    }
    return () => { cancelled = true; };
  }, [project, ref, source, sceneModule, drafts, draftKey, reload]);

  async function run(task: () => Promise<void>) {
    setWorking(true);
    setStatus("");
    try { await task(); }
    catch (error) { setStatus(error instanceof Error ? error.message : String(error)); }
    finally { setWorking(false); }
  }

  if (!validNativeResref(ref)) return <p className="text-muted-foreground">Set a voice-over or sound ResRef to edit lip sync.</p>;
  const frame = draft?.frames.find(entry => entry.uuid === selected);
  const limit = duration || draft?.duration || 0;
  const patchFrame = (values: Partial<NonNullable<typeof frame>>) => {
    if (!frame || !draft) return;
    updateDraft({ ...draft, frames: draft.frames.map(entry => entry === frame ? { ...entry, ...values } : entry) });
  };

  return <section className="grid gap-2" aria-label="Dialogue lip sync">
    <h3 className="font-semibold">Lip Sync · {ref}.lip{drafts.has(draftKey) && " *"}</h3>
    <DialogueWaveform audio={audio} frames={draft?.frames ?? []} selected={selected}
      lipDuration={draft?.duration ?? 0} onSelect={entry => setSelected(entry.uuid)}
      onTime={setTime} onDuration={setDuration} />
    {audioStatus && <p role="status" className="text-muted-foreground">{audioStatus}</p>}
    <div className="flex flex-wrap items-center gap-2">
      {project && <Button type="button" size="sm" variant="outline" disabled={working || savingStatus === "Saving…"}
        onClick={() => setReload(value => value + 1)}>Reload Project Files</Button>}
      <Button type="button" size="sm" variant="outline" disabled={!audio || !draft || working}
        onClick={() => void run(async () => {
          if (!audio) return;
          const decoded = await KotOR.AudioEngine.GetAudioEngine().audioCtx.decodeAudioData(AudioLoader.toArrayBuffer(audio));
          const next = await generateLip(decoded);
          if (!next.frames.length) throw new Error("No speech shapes were detected in this audio.");
          setSelected(next.frames[0].uuid);
          updateDraft(next);
          setStatus(`Generated ${next.frames.length} keyframes.`);
        })}>Generate Phonemes + Shapes</Button>
    </div>
    {draft && <>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" disabled={working} onClick={() => {
          const next = { uuid: crypto.randomUUID(), time: Math.min(time, limit), shape: frame?.shape ?? 11 };
          setSelected(next.uuid);
          updateDraft({ duration: limit, frames: [...draft.frames, next] });
        }}>Add Keyframe</Button>
        {frame && <>
          <label>Phoneme <select className="rounded border border-border bg-background p-1" disabled={working}
            value={frame.shape} onChange={event => patchFrame({ shape: Number(event.currentTarget.value) })}>
            {LIPShapeLabels.map((label, shape) => <option key={shape} value={shape}>{label.trim()}</option>)}
          </select></label>
          <label>Time (s) <input key={frame.uuid + frame.time} className={input + " max-w-24"} type="number" min={0}
            max={limit} step="any" defaultValue={frame.time} disabled={working}
            onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
            onBlur={event => {
              const seconds = event.currentTarget.valueAsNumber;
              if (event.currentTarget.validity.valid && Number.isFinite(seconds) && seconds !== frame.time) patchFrame({ time: seconds });
              else event.currentTarget.value = String(frame.time);
            }} /></label>
          <Button type="button" size="sm" variant="outline" disabled={working} onClick={() => {
            setSelected(undefined);
            updateDraft({ ...draft, frames: draft.frames.filter(entry => entry !== frame) });
          }}>Remove Keyframe</Button>
        </>}
        <Button type="button" size="sm" variant="outline" disabled={working} onClick={() => {
          const download = document.createElement("a");
          const objectUrl = URL.createObjectURL(new Blob([AudioLoader.toArrayBuffer(serializeLip({ ...draft, duration: limit }))]));
          download.href = objectUrl;
          download.download = `${ref}.lip`;
          download.click();
          window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
        }}>Download LIP</Button>
        {savingStatus.startsWith("Could not save") && <Button type="button" size="sm" variant="outline"
          onClick={() => updateDraft({ ...draft })}>Retry Save</Button>}
      </div>
    </>}
    {status && <p role="status" className="text-muted-foreground">{status}</p>}
    {savingStatus && <p role="status" className="text-muted-foreground">{savingStatus}</p>}
  </section>;
}
