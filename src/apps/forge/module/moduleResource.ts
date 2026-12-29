import type { ResourcePart } from "./sceneFolder";

export interface ModuleResource {
  resref: string;
  type: number;
  buffer: Uint8Array;
  part: ResourcePart;
}

// Native archives contain stock script ResRefs with these punctuation characters.
export const nativeResrefPattern = /[a-z0-9_!+-]{1,16}/i.source;

export function validNativeResref(name: string) {
  return new RegExp(`^${nativeResrefPattern}$`, "i").test(name);
}

export function resourceKey(resref: string, type: number) {
  return `${type}:${resref.toLowerCase()}`;
}
