import { describe, expect, it, jest } from "@jest/globals";
jest.mock("@/utility/GameFileSystem", () => ({ GameFileSystem: {} }));
jest.mock("@/managers/TLKManager", () => ({ TLKManager: { TLKStrings: [] as unknown[] } }));

import { GFFObject } from "@/resource/GFFObject";
import { GFFField } from "@/resource/GFFField";
import { GFFStruct } from "@/resource/GFFStruct";
import { GFFDataType as DT } from "@/enums/resource/GFFDataType";
import { CExoLocString } from "@/resource/CExoLocString";
import { CExoLocSubString } from "@/resource/CExoLocSubString";
import { fromProjectGff, toProjectGff } from "./gffJson";

describe("project GFF serialization", () => {
  it("preserves typed fields and nested structures through JSON and binary", () => {
    const gff = new GFFObject();
    gff.FileType = "UTC ";
    const root = gff.RootNode;
    root.addField(new GFFField(DT.RESREF, "TemplateResRef", "test_creature"));
    root.addField(new GFFField(DT.CHAR, "Character", "A"));
    root.addField(new GFFField(DT.INT, "Signed", -17));
    root.addField(new GFFField(DT.FLOAT, "Bearing", -0));
    root.addField(new GFFField(DT.VECTOR, "Position").setVector({x: 1, y: 2, z: 3}));
    root.addField(new GFFField(DT.ORIENTATION, "Orientation").setOrientation({x: 0, y: 0, z: 0, w: 1}));
    root.addField(new GFFField(DT.VOID, "Blob").setData(Uint8Array.of(0, 255, 42)));
    const loc = new CExoLocString(-1).addSubString(new CExoLocSubString(0, "Name"))
      .addSubString(new CExoLocSubString(3, "Nom"));
    root.addField(new GFFField(DT.CEXOLOCSTRING, "FirstName").setCExoLocString(loc));
    const child = new GFFStruct(7);
    child.addField(new GFFField(DT.WORD, "Class", 2));
    const list = new GFFField(DT.LIST, "ClassList");
    list.addChildStruct(child);
    root.addField(list);

    const original = toProjectGff(new GFFObject(gff.getExportBuffer()));
    const decoded = fromProjectGff(JSON.parse(JSON.stringify(original)));
    expect(toProjectGff(new GFFObject(decoded.getExportBuffer()))).toEqual(original);
    expect(decoded.RootNode.getFieldByLabel("Character").getValue()).toBe("A");
  });
});
