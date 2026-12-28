import type { IBIFEntry } from "@/interface/resource/IBIFEntry";
import type { IKEYEntry } from "@/interface/resource/IKEYEntry";

const headerSize = 64;
const bifEntrySize = 12;
const keyEntrySize = 22;

/** Read the tables in a KotOR KEY file without opening its BIF archives. */
export function readKeyIndex(bytes: Uint8Array) {
  if (bytes.length < headerSize) throw new Error("The KEY header is truncated.");

  const decoder = new TextDecoder("windows-1252");
  const text = (offset: number, size: number) => decoder.decode(bytes.subarray(offset, offset + size)).split("\0", 1)[0];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fileType = text(0, 4);
  const FileVersion = text(4, 4);
  if (fileType !== "KEY " || FileVersion !== "V1  ") throw new Error("Expected a KotOR KEY V1 file.");

  const bifCount = view.getUint32(8, true);
  const keyCount = view.getUint32(12, true);
  const offsetToFileTable = view.getUint32(16, true);
  const offsetToKeyTable = view.getUint32(20, true);
  const buildYear = view.getUint32(24, true);
  const buildDay = view.getUint32(28, true);
  const reserved = bytes.slice(32, headerSize);

  const checkRange = (offset: number, size: number, label: string) => {
    if (size && (offset < headerSize || offset + size > bytes.length)) {
      throw new Error(`The KEY ${label} is outside the file.`);
    }
  };
  checkRange(offsetToFileTable, bifCount * bifEntrySize, "BIF table");
  checkRange(offsetToKeyTable, keyCount * keyEntrySize, "resource table");

  const bifs: IBIFEntry[] = [];
  for (let i = 0; i < bifCount; i++) {
    const offset = offsetToFileTable + i * bifEntrySize;
    const filenameOffset = view.getUint32(offset + 4, true);
    const filenameSize = view.getUint16(offset + 8, true);
    checkRange(filenameOffset, filenameSize, "BIF filename");
    bifs.push({
      fileSize: view.getUint32(offset, true),
      filenameOffset,
      filenameSize,
      drives: view.getUint16(offset + 10, true),
      filename: text(filenameOffset, filenameSize),
    });
  }

  const keys: IKEYEntry[] = [];
  for (let i = 0; i < keyCount; i++) {
    const offset = offsetToKeyTable + i * keyEntrySize;
    keys.push({
      resRef: text(offset, 16),
      resType: view.getUint16(offset + 16, true),
      resId: view.getUint32(offset + 18, true),
    });
  }

  return { fileType, FileVersion, bifCount, keyCount, offsetToFileTable, offsetToKeyTable, buildYear, buildDay, reserved, bifs, keys };
}

export function keyBifIndex(resourceId: number) {
  return resourceId >>> 20;
}
