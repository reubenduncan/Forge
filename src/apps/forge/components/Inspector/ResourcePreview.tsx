import { tpcToTga } from "@/apps/forge/helpers/extractGameTexture";
import { LipResourceInspector, TalkTableInspector } from "./IndexedResourcePreviews";
import { KeyResourceInspector } from "./KeyResourceInspector";
import { TextResourceInspector } from "./TextResourceInspector";
import { isTextResource } from "./textResourceTypes";
import React, { useCallback, useEffect, useState } from "react";
import * as KotOR from "@/KotOR";
import { AudioLoader } from "@/audio/AudioLoader";
import { TGALoader } from "@/loaders/TGALoader";
import { readModelPair, readSelectedResource, type ResourceEntry } from "@/apps/forge/fs/selectedResource";
import { TemplateModelPreview } from "./template/TemplateModelPreview";

export function supportsResourcePreview(extension: string, name = "") {
  const ext = extension.toLowerCase();
  return ["key", "tlk", "lip", "mdl", "mdx", "tga", "tpc", "wav"].includes(ext) || isTextResource(ext, name);
}

type Preview = { images: string[]; summary: string } | { audio: string };

function FilePreview({ entry, extension }: { entry: ResourceEntry; extension: string }) {
  const [preview, setPreview] = useState<Preview>();
  const [status, setStatus] = useState("Loading preview…");

  useEffect(() => {
    let cancelled = false;
    let audioUrl: string | undefined;
    const load = async () => {
      let bytes = await readSelectedResource(entry);
      if (cancelled) return;
      if (!bytes?.length) throw new Error("This resource is empty.");
      if (extension === "tpc") {
        if (bytes.length < 128) throw new Error("Invalid TPC header.");
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const width = view.getUint16(8, true);
        const height = view.getUint16(10, true);
        if (!width || !height || width * height > 16777216) throw new Error("Unsupported TPC dimensions.");
        const tpc = new KotOR.TPCObject({ filename: entry.name, file: bytes, pack: 0 });
        bytes = tpcToTga(tpc);
      }
      if (extension === "tga" || extension === "tpc") {
        if (bytes.length < 18) throw new Error("Invalid TGA header.");
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const width = view.getUint16(12, true);
        const height = view.getUint16(14, true);
        if (!width || !height || width * height > 16777216) throw new Error("Unsupported TGA dimensions.");
        const canvases = [new TGALoader().parse(bytes, entry.name)].flat();
        setPreview({ images: canvases.map(canvas => canvas.toDataURL()), summary: canvases.length > 1 ? `${canvases[0].width} × ${canvases[0].height} · ${canvases.length} faces` : `${width} × ${height}` });
      } else if (extension === "wav") {
        const audio = await new KotOR.AudioFile(bytes).getPlayableByteStream();
        if (cancelled) return;
        if (!audio?.length) throw new Error("No playable audio was found.");
        const wave = new TextDecoder().decode(audio.subarray(0, 4)) === "RIFF";
        audioUrl = URL.createObjectURL(new Blob([AudioLoader.toArrayBuffer(audio)], { type: wave ? "audio/wav" : "audio/mpeg" }));
        setPreview({ audio: audioUrl });
      }
      setStatus("");
    };
    void load().catch(error => {
      if (!cancelled) setStatus(error instanceof Error ? error.message : String(error));
    });
    return () => {
      cancelled = true;
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [entry, extension]);

  return <section className="grid gap-2 border-t border-border p-3 text-xs">
    <h2 className="font-semibold">{extension === "wav" ? "Audio preview" : "Texture preview"}</h2>
    {status && <p role="status" className="text-muted-foreground">{status}</p>}
    {preview && "summary" in preview && <p className="text-muted-foreground">{preview.summary}</p>}
    {preview && "images" in preview && preview.images.map((image, index) =>
      <img key={index} src={image} alt={preview.images.length === 1 ? entry.name : `${entry.name} face ${index + 1}`}
        className="max-h-72 max-w-full object-contain" />)}
    {preview && "audio" in preview && <audio controls preload="metadata" aria-label={entry.name}
      className="w-full" src={preview.audio} onError={() => setStatus("This audio could not be played.")} />}
  </section>;
}

export function ResourcePreview({ entry }: { entry: ResourceEntry }) {
  const extension = entry.ext.toLowerCase();
  const loadModel = useCallback(() => readModelPair(entry), [entry]);
  if (isTextResource(extension, entry.name)) return <TextResourceInspector key={entry.path} entry={entry} />;
  if (extension === "tlk") return <TalkTableInspector key={entry.path} entry={entry} />;
  if (extension === "lip") return <LipResourceInspector key={entry.path} entry={entry} />;
  if (extension === "key") return <KeyResourceInspector key={entry.path} entry={entry} />;
  if (extension === "mdl" || extension === "mdx") {
    return <TemplateModelPreview modelResref={entry.name} loadModel={loadModel} />;
  }
  return <FilePreview key={entry.path} entry={entry} extension={extension} />;
}
