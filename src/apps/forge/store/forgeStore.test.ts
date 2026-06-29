import { useForgeStore } from "@/apps/forge/store/forgeStore";

const reset = () =>
  useForgeStore.setState({
    openModule: null,
    moduleData: null,
    selection: null,
    playMode: false,
    settingsOpen: false,
  });

describe("forgeStore", () => {
  beforeEach(reset);

  it("opening a module clears selection and prior module data", () => {
    const s = useForgeStore.getState();
    s.setSelection({ kind: "creature", id: "creature:0", label: "x" });
    s.setModuleData({ name: "old", components: [] } as any);

    useForgeStore.getState().setOpenModule({
      path: "modules/end.mod",
      name: "end",
      container: "mod",
    });

    const st = useForgeStore.getState();
    expect(st.openModule?.name).toBe("end");
    expect(st.selection).toBeNull();
    expect(st.moduleData).toBeNull();
  });

  it("togglePlay flips play mode", () => {
    expect(useForgeStore.getState().playMode).toBe(false);
    useForgeStore.getState().togglePlay();
    expect(useForgeStore.getState().playMode).toBe(true);
    useForgeStore.getState().togglePlay();
    expect(useForgeStore.getState().playMode).toBe(false);
  });

  it("clearSelection nulls the selection", () => {
    useForgeStore.getState().setSelection({ kind: "door", id: "door:1" });
    useForgeStore.getState().clearSelection();
    expect(useForgeStore.getState().selection).toBeNull();
  });
});
