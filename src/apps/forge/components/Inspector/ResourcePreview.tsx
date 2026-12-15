import React, { useCallback, useEffect, useState } from "react";
import * as KotOR from "@/KotOR";
import { AudioLoader } from "@/audio/AudioLoader";
import { TGALoader } from "@/loaders/TGALoader";
import { readModelPair, readSelectedResource, type ResourceEntry } from "@/apps/forge/fs/selectedResource";
import { TemplateModelPreview } from "./template/TemplateModelPreview";

const textTypes: Record<string, string> = {
  txi: "Texture instructions",
  lyt: "Room layout",
  vis: "Room visibility",
  nss: "NWScript source",
  ncs: "NWScript disassembly",
};

export function supportsResourcePreview(extension: string) {
  return ["mdl", "mdx", "tga", "wav", ...Object.keys(textTypes)].includes(extension.toLowerCase());
}

type Preview = { text: string; summary?: string } | { images: string[]; summary: string } | { audio: string };

function readText(bytes: Uint8Array) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function textPreview(bytes: Uint8Array, extension: string): Preview {
  if (extension === "ncs") {
    if (bytes.length < 13 || new TextDecoder().decode(bytes.subarray(0, 8)) !== "NCS V1.0") {
      throw new Error("Invalid NCS header.");
    }
    const script = new KotOR.NWScript(bytes);
    const instructions = Array.from(script.instructions.values());
    return {
      summary: `${instructions.length} instructions`,
      text: instructions.map(instruction => {
        const address = (instruction.address + 13).toString(16).padStart(6, "0");
        return `${address}  ${instruction.toAssemblyString()}`;
      }).join("\n"),
    };
  }
  const text = readText(bytes);
  if (extension === "lyt") {
    const layout = new KotOR.LYTObject(bytes);
    return { text, summary: `${layout.rooms.length} rooms · ${layout.doorhooks.length} door hooks · ${layout.tracks.length} tracks · ${layout.obstacles.length} obstacles` };
  }
  if (extension === "vis") {
    const visibility = new KotOR.VISObject(bytes);
    visibility.read();
    return { text, summary: `${visibility.rooms.size} rooms` };
  }
  return { text };
}

function FilePreview({ entry, extension }: { entry: ResourceEntry; extension: string }) {
  const [preview, setPreview] = useState<Preview>();
  const [status, setStatus] = useState("Loading preview…");

  useEffect(() => {
    let cancelled = false;
    let audioUrl: string | undefined;
    const load = async () => {
      const bytes = await readSelectedResource(entry);
      if (cancelled) return;
      if (!bytes?.length) throw new Error("This resource is empty.");
      if (extension === "tga") {
        if (bytes.length < 18) throw new Error("Invalid TGA header.");
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const width = view.getUint16(12, true);
        const height = view.getUint16(14, true);
        if (!width || !height || width * height > 16777216) throw new Error("Unsupported TGA dimensions.");
        const canvases = [new TGALoader().parse(bytes, entry.name)].flat();
        setPreview({ images: canvases.map(canvas => canvas.toDataURL()), summary: `${width} × ${height}` });
      } else if (extension === "wav") {
        const audio = await new KotOR.AudioFile(bytes).getPlayableByteStream();
        if (cancelled) return;
        if (!audio?.length) throw new Error("No playable audio was found.");
        const wave = new TextDecoder().decode(audio.subarray(0, 4)) === "RIFF";
        audioUrl = URL.createObjectURL(new Blob([AudioLoader.toArrayBuffer(audio)], { type: wave ? "audio/wav" : "audio/mpeg" }));
        setPreview({ audio: audioUrl });
      } else {
        setPreview(textPreview(bytes, extension));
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
    <h2 className="font-semibold">{textTypes[extension] ?? (extension === "wav" ? "Audio preview" : "Texture preview")}</h2>
    {status && <p role="status" className="text-muted-foreground">{status}</p>}
    {preview && "summary" in preview && <p className="text-muted-foreground">{preview.summary}</p>}
    {preview && "images" in preview && preview.images.map((image, index) =>
      <img key={index} src={image} alt={preview.images.length === 1 ? entry.name : `${entry.name} face ${index + 1}`}
        className="max-h-72 max-w-full object-contain" />)}
    {preview && "audio" in preview && <audio controls preload="metadata" aria-label={entry.name}
      className="w-full" src={preview.audio} onError={() => setStatus("This audio could not be played.")} />}
    {preview && "text" in preview && <pre tabIndex={0} aria-label={textTypes[extension]}
      className="max-h-96 overflow-auto rounded border border-border bg-background p-2 text-[11px] leading-relaxed">{preview.text}</pre>}
  </section>;
}

export function ResourcePreview({ entry }: { entry: ResourceEntry }) {
  const extension = entry.ext.toLowerCase();
  const loadModel = useCallback(() => readModelPair(entry), [entry]);
  if (extension === "mdl" || extension === "mdx") {
    return <TemplateModelPreview modelResref={entry.name} loadModel={loadModel} />;
  }
  return <FilePreview key={entry.path} entry={entry} extension={extension} />;
}
