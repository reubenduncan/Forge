import { LIPObject } from "@/resource/LIPObject";

const decoder = new TextDecoder();

export function parseLip(bytes: Uint8Array) {
  if (bytes.length < 16 || decoder.decode(bytes.subarray(0, 8)) !== "LIP V1.0") {
    throw new Error("Expected a KotOR LIP V1.0 file.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(12, true);
  const duration = view.getFloat32(8, true);
  if (count > Math.floor((bytes.length - 16) / 5)) throw new Error("The LIP keyframe table is truncated.");
  if (!Number.isFinite(duration) || duration < 0) throw new Error("The LIP duration is invalid.");
  return new LIPObject(bytes.byteOffset ? bytes.slice() : bytes);
}
