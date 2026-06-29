import { pathParse } from "@/apps/forge/helpers/PathParse";

describe("pathParse", () => {
  it("parses a simple unix module path", () => {
    const p = pathParse("/games/kotor/modules/end_m01aa.mod");
    expect(p.name).toBe("end_m01aa");
    expect(p.ext).toBe("mod");
    expect(p.base).toBe("end_m01aa.mod");
    expect(p.dir).toBe("/games/kotor/modules/");
    expect(p.root).toBe("/");
    expect(p.isWin32Path).toBe(false);
  });

  it("parses a windows path with drive letter", () => {
    const p = pathParse("C:\\Program Files\\KotOR\\modules\\danm13.rim");
    expect(p.name).toBe("danm13");
    expect(p.ext).toBe("rim");
    expect(p.isWin32Path).toBe(true);
    expect(p.root).toBe("C:");
  });

  it("detects protocols", () => {
    const p = pathParse("file:///games/kotor/chitin.key");
    expect(p.hasProtocol).toBe(true);
    expect(p.protocol).toBe("file");
    expect(p.name).toBe("chitin");
    expect(p.ext).toBe("key");
  });

  it("treats everything after the first dot as the extension", () => {
    const p = pathParse("c_drdastro.utc");
    expect(p.name).toBe("c_drdastro");
    expect(p.ext).toBe("utc");
  });
});
