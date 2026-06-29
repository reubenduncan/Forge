import { ModuleSession } from "@/apps/forge/module/ModuleSession";

/** Minimal GFF-like stub: RootNode.hasField + getFieldByLabel -> { childStructs }. */
function fakeGff(lists: Record<string, any[]>) {
  return {
    RootNode: { hasField: (l: string) => l in lists },
    getFieldByLabel: (l: string) => ({ childStructs: lists[l] || [] }),
  };
}

describe("ModuleSession.getComponentStruct", () => {
  it("reads instances from the matching GIT list", () => {
    const c0 = { id: "c0" };
    const c1 = { id: "c1" };
    const session = new ModuleSession({ name: "m", components: [] }, {
      git: fakeGff({ "Creature List": [c0, c1], "Door List": [{ id: "d0" }] }),
    });

    expect(session.getComponentStruct("creature", 0)).toBe(c0);
    expect(session.getComponentStruct("creature", 1)).toBe(c1);
    expect(session.getComponentStruct("door", 0)).toEqual({ id: "d0" });
  });

  it("reads rooms from the ARE Rooms list", () => {
    const r0 = { RoomName: "r0" };
    const session = new ModuleSession({ name: "m", components: [] }, {
      are: fakeGff({ Rooms: [r0] }),
    });
    expect(session.getComponentStruct("room", 0)).toBe(r0);
  });

  it("returns undefined when GFFs are absent (preview)", () => {
    const session = new ModuleSession({ name: "m", components: [] }, { mock: true });
    expect(session.getComponentStruct("creature", 0)).toBeUndefined();
    expect(session.getComponentStruct("room", 0)).toBeUndefined();
  });

  it("exposes module GFFs via getModuleGFF", () => {
    const ifo = fakeGff({});
    const session = new ModuleSession({ name: "m", components: [] }, { ifo });
    expect(session.getModuleGFF("ifo")).toBe(ifo);
    expect(session.getModuleGFF("are")).toBeUndefined();
  });
});
