import React, { useEffect, useState } from "react";
import * as KotOR from "@/KotOR";
import { AudioLoader } from "@/audio/AudioLoader";

async function loadVoice(ref: string) {
  const type = KotOR.ResourceTypes.wav;
  const packaged = await KotOR.ResourceLoader.loadResource(type, ref).catch((): undefined => undefined);
  if (packaged?.length) return new KotOR.AudioFile(packaged).getPlayableByteStream();
  const indexed = await AudioLoader.LoadStreamWave(ref).catch((): undefined => undefined);
  if (indexed?.length) return indexed;
  const loose = await AudioLoader.loadWavFromGamePaths(ref);
  if (loose?.length) return loose;

  // Retail installs can use mixed-case filenames and nested voice folders.
  const folders = ["streamwaves", "streamvoice", "streamsounds"];
  const paths = await Promise.all(folders.map(folder =>
    KotOR.GameFileSystem.readdir(folder, { recursive: true }).catch(() => [] as string[])
  ));
  const file = paths.flat().find(path => path.split(/[\\/]/).pop()?.toLowerCase() === `${ref}.wav`);
  if (file) {
    const bytes = await KotOR.GameFileSystem.readFile(file);
    return new KotOR.AudioFile(bytes).getPlayableByteStream();
  }
}

export function DialogueVoicePreview({ resref, active }: { resref: string; active: boolean }) {
  const ref = resref.trim().toLowerCase();
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState("");
  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | undefined;
    setUrl("");
    setStatus("");
    if (!active || !/^[a-z0-9_]{1,16}$/.test(ref)) return;
    setStatus("Loading voice-over…");
    void loadVoice(ref).then(bytes => {
      if (cancelled) return;
      if (!bytes?.length) {
        setStatus(`Voice-over "${ref}" was not found.`);
        return;
      }
      const wave = bytes[0] === 82 && bytes[1] === 73 && bytes[2] === 70 && bytes[3] === 70;
      objectUrl = URL.createObjectURL(new Blob([AudioLoader.toArrayBuffer(bytes)], { type: wave ? "audio/wav" : "audio/mpeg" }));
      setUrl(objectUrl);
      setStatus("");
    }).catch(() => { if (!cancelled) setStatus(`Could not load voice-over "${ref}".`); });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [active, ref]);

  if (!ref || !active) return null;
  return <div className="grid gap-1">
    {url && <audio key={url} controls preload="metadata" aria-label={`Voice-over preview for ${ref}`}
      className="h-9 w-full" src={url} onError={() => setStatus(`Could not play voice-over "${ref}".`)} />}
    {status && <p role="status" className="text-muted-foreground">{status}</p>}
  </div>;
}
