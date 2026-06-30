import { isModuleContainer, isArchiveContainer, mapExtToSelectionKind } from "@/apps/forge/fs/resourceKinds";

describe("isModuleContainer", () => {
  it("recognizes mod and rim (case-insensitive)", () => {
    expect(isModuleContainer("mod")).toBe(true);
    expect(isModuleContainer("RIM")).toBe(true);
    expect(isModuleContainer("utc")).toBe(false);
    expect(isModuleContainer("")).toBe(false);
  });
});

describe("isArchiveContainer", () => {
  it("recognizes bif, erf, mod, rim (case-insensitive)", () => {
    expect(isArchiveContainer("bif")).toBe(true);
    expect(isArchiveContainer("BIF")).toBe(true);
    expect(isArchiveContainer("erf")).toBe(true);
    expect(isArchiveContainer("ERF")).toBe(true);
    expect(isArchiveContainer("mod")).toBe(true);
    expect(isArchiveContainer("MOD")).toBe(true);
    expect(isArchiveContainer("rim")).toBe(true);
    expect(isArchiveContainer("utc")).toBe(false);
    expect(isArchiveContainer("")).toBe(false);
  });
});

describe("mapExtToSelectionKind", () => {
  it("maps templates", () => {
    expect(mapExtToSelectionKind("utc")).toBe("creature");
    expect(mapExtToSelectionKind("utd")).toBe("door");
    expect(mapExtToSelectionKind("utp")).toBe("placeable");
    expect(mapExtToSelectionKind("utt")).toBe("trigger");
  });
  it("maps gff / model / texture", () => {
    expect(mapExtToSelectionKind("ifo")).toBe("gff");
    expect(mapExtToSelectionKind("are")).toBe("gff");
    expect(mapExtToSelectionKind("mdl")).toBe("model");
    expect(mapExtToSelectionKind("tpc")).toBe("texture");
  });
  it("falls back to resource", () => {
    expect(mapExtToSelectionKind("xyz")).toBe("resource");
    expect(mapExtToSelectionKind("")).toBe("resource");
  });
});
