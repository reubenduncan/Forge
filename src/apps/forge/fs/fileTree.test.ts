import { deriveChildren, basename, extOf } from "@/apps/forge/fs/fileTree";

describe("basename / extOf", () => {
  it("returns the last segment", () => {
    expect(basename("modules/end_m01aa.mod")).toBe("end_m01aa.mod");
    expect(basename("swkotor/modules")).toBe("modules");
    expect(basename("foo\\bar\\baz")).toBe("baz");
    expect(basename("top")).toBe("top");
  });
  it("lowercases extensions", () => {
    expect(extOf("END_M01AA.MOD")).toBe("mod");
    expect(extOf("chitin.key")).toBe("key");
    expect(extOf("modules")).toBe("");
  });
});

describe("deriveChildren", () => {
  it("splits dirs and files at the game root (Electron-style, no prefix)", () => {
    const dirPaths = ["modules", "data", "override"];
    const allPaths = ["modules", "data", "override", "chitin.key", "dialog.tlk"];
    const { dirs, files } = deriveChildren("", dirPaths, allPaths);
    expect(dirs.map((d) => d.name)).toEqual(["data", "modules", "override"]);
    expect(files.map((f) => f.name)).toEqual(["chitin.key", "dialog.tlk"]);
    expect(dirs[0].path).toBe("data");
    expect(files[0].path).toBe("chitin.key");
  });

  it("normalizes the browser root-name prefix via basename", () => {
    // Browser readdir prefixes the granted root folder name at top level.
    const dirPaths = ["swkotor/modules", "swkotor/data"];
    const allPaths = ["swkotor/modules", "swkotor/data", "swkotor/chitin.key"];
    const { dirs, files } = deriveChildren("", dirPaths, allPaths);
    expect(dirs.map((d) => d.name)).toEqual(["data", "modules"]);
    expect(dirs.map((d) => d.path)).toEqual(["data", "modules"]);
    expect(files.map((f) => f.name)).toEqual(["chitin.key"]);
  });

  it("builds child paths relative to the parent directory", () => {
    const dirPaths: string[] = [];
    const allPaths = ["modules/end_m01aa.mod", "modules/danm13.rim"];
    const { dirs, files } = deriveChildren("modules", dirPaths, allPaths);
    expect(dirs).toHaveLength(0);
    expect(files.map((f) => f.path)).toEqual([
      "modules/danm13.rim",
      "modules/end_m01aa.mod",
    ]);
    expect(files.every((f) => f.ext === "mod" || f.ext === "rim")).toBe(true);
  });
});
