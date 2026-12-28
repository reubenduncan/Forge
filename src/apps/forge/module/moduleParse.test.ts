import { buildComponents } from "@/apps/forge/module/moduleParse";
import { groupComponents } from "@/apps/forge/module/moduleTypes";

describe("buildComponents", () => {
  it("builds rooms from names and instances from GIT lists", () => {
    const components = buildComponents({
      room: ["m01aa_01a", "m01aa_02a"],
      creature: [{ resref: "c_drd", tag: "DROID" }, { resref: "c_thug" }],
      door: [{ tag: "door01" }],
      camera: [{ cameraId: 5 }],
    });

    expect(components).toHaveLength(6);
    const room = components.find((c) => c.id === "room:0")!;
    expect(room.type).toBe("room");
    expect(room.label).toBe("m01aa_01a");

    // ResRef is used even when a tag is present
    expect(components.find((c) => c.id === "creature:0")!.label).toBe("c_drd");
    // ResRef is used without a tag too
    expect(components.find((c) => c.id === "creature:1")!.label).toBe("c_thug");
    // A missing ResRef gets a numbered label
    expect(components.find((c) => c.id === "door:0")!.label).toBe("Door 1");
    // camera uses cameraId
    expect(components.find((c) => c.id === "camera:0")!.label).toBe("Camera 5");
  });

  it("falls back to a numbered label when no ResRef exists", () => {
    const components = buildComponents({ placeable: [{}, {}] });
    expect(components.map((c) => c.label)).toEqual(["Placeable 1", "Placeable 2"]);
  });

  it("handles an empty module", () => {
    expect(buildComponents({})).toEqual([]);
  });
});

describe("groupComponents", () => {
  it("groups into ordered, non-empty groups", () => {
    const components = buildComponents({
      creature: [{ resref: "c1" }],
      room: ["r1"],
      door: [{ tag: "d1" }],
    });
    const groups = groupComponents(components);
    // order follows COMPONENT_GROUPS: room, creature, door, ...
    expect(groups.map((g) => g.type)).toEqual(["room", "creature", "door"]);
    expect(groups.map((g) => g.items.length)).toEqual([1, 1, 1]);
    expect(groups[1].label).toBe("Characters");
  });
});
