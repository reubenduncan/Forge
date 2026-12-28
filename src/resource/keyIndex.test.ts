import { keyBifIndex, readKeyIndex } from "./keyIndex";

function keyFixture() {
  const bytes = new Uint8Array(128).subarray(7, 115);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const encoder = new TextEncoder();
  bytes.set(encoder.encode("KEY V1  "));
  view.setUint32(8, 1, true);
  view.setUint32(12, 1, true);
  view.setUint32(16, 64, true);
  view.setUint32(20, 86, true);
  view.setUint32(64, 13000, true);
  view.setUint32(68, 76, true);
  view.setUint16(72, 10, true);
  view.setUint16(74, 1, true);
  bytes.set(encoder.encode("data\\a.bi\0"), 76);
  bytes.set(encoder.encode("appearance"), 86);
  view.setUint16(102, 2017, true);
  view.setUint32(104, 42, true);
  return { bytes, view };
}

it("reads BIF and resource entries from a KEY buffer with a byte offset", () => {
  const index = readKeyIndex(keyFixture().bytes);
  expect(index.FileVersion).toBe("V1  ");
  expect(index.bifs).toEqual([{ filename: "data\\a.bi", filenameOffset: 76, filenameSize: 10, fileSize: 13000, drives: 1 }]);
  expect(index.keys).toEqual([{ resRef: "appearance", resType: 2017, resId: 42 }]);
  expect(keyBifIndex(index.keys[0].resId)).toBe(0);
  expect(keyBifIndex(0xfff00001)).toBe(4095);
});

it("rejects tables and archive names outside the KEY data", () => {
  const { bytes, view } = keyFixture();
  expect(() => readKeyIndex(bytes.subarray(0, -1))).toThrow("resource table");
  view.setUint32(68, 100, true);
  expect(() => readKeyIndex(bytes)).toThrow("BIF filename");
});
