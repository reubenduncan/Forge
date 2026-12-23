import * as KotOR from "@/KotOR";
import { ForgeFileSystem } from "@/apps/forge/ForgeFileSystem";
import { exportJournalYaml } from "@/apps/forge/components/Journal/journalYaml";
import { isBinaryGff, toProjectGff } from "@/apps/forge/project/gffJson";
import { mapExtToSelectionKind } from "@/apps/forge/fs/resourceKinds";
import { readSelectedResource, type ResourceEntry } from "@/apps/forge/fs/selectedResource";
import { fileExists, writeFile, type ExportTarget } from "./AssetExtraction";
import { extractGameModel } from "./extractGameModel";
import { extractGameTexture } from "./extractGameTexture";

export type ExtractionFormat = "native" | "json" | "csv" | "yaml" | "model" | "tga" | "tpc" | "audio";
interface ExtractOption { format: ExtractionFormat; label: string }

export function extractionOptions(entry: ResourceEntry): ExtractOption[] {
  const ext = entry.ext.toLowerCase();
  const native: ExtractOption = { format: "native", label: `Extract original${ext ? ` (.${ext})` : ""}…` };
  if (ext === "mdl" || ext === "mdx") return [{ format: "model", label: "Extract model pack (.zip)…" }];
  if (["tga", "tpc", "dds"].includes(ext)) return [
    ...(ext === "dds" ? [native] : []), { format: "tpc", label: "Extract TPC…" }, { format: "tga", label: "Extract TGA…" },
  ];
  if (["wav", "mp3", "bmu"].includes(ext)) return [{ format: "audio", label: "Extract audio (WAV/MP3)…" }];
  if (ext === "2da") return [native, { format: "csv", label: "Extract CSV…" }];
  if (ext === "jrl") return [native, { format: "json", label: "Extract JSON…" }, { format: "yaml", label: "Extract YAML…" }];
  if (["res", "bti", "btc", "btt", "bts", "bte", "btd", "btp", "btm", "btg", "utg", "dtf"].includes(ext) || ["gff", "creature", "door", "encounter", "item", "store", "placeable", "sound", "trigger", "waypoint"].includes(mapExtToSelectionKind(ext))) {
    return [native, { format: "json", label: "Extract JSON…" }];
  }
  return [native];
}

export async function prepareGameExtraction(entry: ResourceEntry, format: ExtractionFormat) {
  const base = entry.name.replace(/\.[^.]+$/, "");
  let missing: string[] = [];
  let assetCount: number | undefined;
  let files: { name: string; data: Uint8Array }[];
  const encode = (value: string) => new TextEncoder().encode(value);
  if (format === "model") {
    const pack = await extractGameModel(entry);
    files = [{ name: `${base}.zip`, data: pack.buffer }];
    missing = pack.missing;
    assetCount = pack.assetCount;
  } else {
    const bytes = await readSelectedResource(entry);
    switch (format) {
      case "json":
      case "yaml": {
        if (!isBinaryGff(bytes)) throw new Error("This resource is not a binary GFF file.");
        const gff = new KotOR.GFFObject(bytes);
        files = format === "json"
          ? [{ name: `${entry.name}.json`, data: encode(JSON.stringify(toProjectGff(gff), null, 2) + "\n") }]
          : [{ name: `${base}.yaml`, data: encode(exportJournalYaml(gff)) }];
        break;
      }
      case "csv":
        files = [{ name: `${base}.csv`, data: encode(new KotOR.TwoDAObject(bytes).toCSV()) }];
        break;
      case "tpc":
      case "tga":
        files = await extractGameTexture(entry, bytes, format);
        break;
      case "audio": {
        const stream = new TextDecoder().decode(bytes.subarray(0, 8)) === "BMU V1.0" ? bytes.subarray(8) : bytes;
        const data = await new KotOR.AudioFile(stream).getPlayableByteStream();
        const wave = new TextDecoder().decode(data.subarray(0, 4)) === "RIFF" && new TextDecoder().decode(data.subarray(8, 12)) === "WAVE";
        const mp3 = new TextDecoder().decode(data.subarray(0, 3)) === "ID3" || (data[0] === 255 && (data[1] & 224) === 224);
        if (!wave && !mp3) throw new Error("Could not decode the audio as WAV or MP3.");
        files = [{ name: `${base}.${wave ? "wav" : "mp3"}`, data }];
        break;
      }
      default:
        files = [{ name: entry.name, data: bytes }];
    }
  }
  return { files, missing, assetCount };
}

export async function extractGameResource(entry: ResourceEntry, format: ExtractionFormat, onWorking: () => void) {
  const directory = await ForgeFileSystem.showOpenDirectoryDialog({ title: "Choose extraction directory" });
  if (!directory?.path && !directory?.handle) return;
  onWorking();
  const target: ExportTarget = directory.handle
    ? { type: "browser", handle: directory.handle as FileSystemDirectoryHandle }
    : { type: "electron", path: directory.path };
  const result = await prepareGameExtraction(entry, format);
  const existing = await Promise.all(result.files.map(async file => await fileExists(file.name, target) ? file.name : undefined));
  const conflicts = existing.filter(Boolean);
  if (conflicts.length && !window.confirm(`Replace ${conflicts.join(", ")}?`)) return;
  for (const file of result.files) await writeFile(file.name, file.data, target);
  return result;
}
