import { GFFObject } from "@/resource/GFFObject";
import { GFFField } from "@/resource/GFFField";
import { GFFStruct } from "@/resource/GFFStruct";
import { GFFDataType } from "@/enums/resource/GFFDataType";
import { ERFObject } from "@/resource/ERFObject";
import { RIMObject } from "@/resource/RIMObject";
import { ResourceTypes } from "@/resource/ResourceTypes";

jest.mock("@/utility/GameFileSystem", () => ({ GameFileSystem: {} }));

const resources = [
  { resref: "module", type: ResourceTypes.ifo, buffer: Uint8Array.of(23, 45, 67) },
  { resref: "test_area", type: ResourceTypes.git, buffer: Uint8Array.of(129) },
  { resref: "test_area", type: ResourceTypes.are, buffer: Uint8Array.of(32, 64) },
];

test("a MOD archive preserves every byte and the resource type for each key", async () => {
  const output = new ERFObject();
  for (const { resref, type, buffer } of resources) output.addResource(resref, type, buffer);
  const archive = await new ERFObject(output.getExportBuffer()).load();
  expect(archive.header.fileType).toBe("MOD ");
  for (const { resref, type, buffer } of resources) {
    expect(await archive.getResourceBufferByResRef(resref, type)).toEqual(buffer);
  }
});

test("a RIM uses 32-byte directory entries and preserves every resource byte", async () => {
  const output = RIMObject.build(resources);
  const archive = await new RIMObject(output).load();
  expect(archive.header.resourcesOffset).toBe(120);
  expect(archive.resources[0].offset).toBe(120 + resources.length * 32);
  for (const { resref, type, buffer } of resources) {
    expect(await archive.getResourceBufferByResRef(resref, type)).toEqual(buffer);
  }
});

test("GFF lists use valid count offsets for both empty and populated lists", () => {
  const source = new GFFObject();
  source.FileType = "GIT ";
  source.RootNode.addField(new GFFField(GFFDataType.LIST, "EmptyList"));
  const populated = source.RootNode.addField(new GFFField(GFFDataType.LIST, "PopulatedList"));
  populated.addChildStruct(new GFFStruct(7));

  const output = source.getExportBuffer();
  const view = new DataView(output.buffer, output.byteOffset, output.byteLength);
  const fieldOffset = view.getUint32(16, true);
  const listOffset = view.getUint32(48, true);
  const listSize = view.getUint32(52, true);
  const empty = view.getUint32(fieldOffset + 8, true);
  const populatedOffset = view.getUint32(fieldOffset + 20, true);

  expect(listSize).toBe(12);
  expect(empty).toBe(0);
  expect(view.getUint32(listOffset + empty, true)).toBe(0);
  expect(populatedOffset).toBe(4);
  expect(view.getUint32(listOffset + populatedOffset, true)).toBe(1);
  const parsed = new GFFObject(output);
  expect(parsed.RootNode.getFieldByLabel("EmptyList").getChildStructs()).toHaveLength(0);
  expect(parsed.RootNode.getFieldByLabel("PopulatedList").getChildStructs()).toHaveLength(1);
});
