import { useSyncExternalStore } from "react";
import { ModuleSession } from "@/apps/forge/module/ModuleSession";
import { useForgeStore } from "@/apps/forge/store/forgeStore";

const empty = { labels: [] as string[], cursor: 0 };
const emptySnapshot = () => empty;
const emptySubscribe = () => () => {};

export function useSceneHistory() {
  const moduleData = useForgeStore(state => state.moduleData);
  const playMode = useForgeStore(state => state.playMode);
  const history = moduleData && !playMode ? ModuleSession.current?.history : undefined;
  const { labels, cursor } = useSyncExternalStore(
    history?.subscribe ?? emptySubscribe,
    history?.getSnapshot ?? emptySnapshot,
  );
  return { history, labels, cursor };
}
