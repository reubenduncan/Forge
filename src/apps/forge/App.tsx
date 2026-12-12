import React from "react";
import { ForgeState } from "@/apps/forge/states/ForgeState";
import { useEffectOnce } from "@/apps/forge/helpers/UseEffectOnce";
import { useApp } from "@/apps/forge/context/AppContext";
import { ModalManager } from "@/apps/forge/components/modal/ModalManager";
import ModalGrantAccess from "@/apps/forge/components/modal/ModalGrantAccess";
import { LoadingScreen } from "@/apps/common/components/loadingScreen/LoadingScreen";
import { ForgeFloatingMiniPlayer } from "@/apps/forge/components/ForgeFloatingMiniPlayer";
import { ForgeShell } from "@/apps/forge/components/shell/ForgeShell";
import { useForgeStore } from "@/apps/forge/store/forgeStore";
import * as KotOR from "@/KotOR";

/**
 * Forge-first application root. Owns the engine init / grant-access / loading
 * lifecycle (unchanged from the legacy app) and renders the new shadcn shell.
 */
export const App = (_props: any) => {
  const appContext = useApp();
  const [appReady, setAppReady] = appContext.appReady;
  const [, setShowGrantModal] = appContext.showGrantModal;
  const [showLoadingScreen] = appContext.showLoadingScreen;
  const [loadingScreenMessage] = appContext.loadingScreenMessage;
  const [loadingScreenBackgroundURL] = appContext.loadingScreenBackgroundURL;
  const [loadingScreenLogoURL] = appContext.loadingScreenLogoURL;

  const setStoreReady = useForgeStore((s) => s.setAppReady);
  const setGameKey = useForgeStore((s) => s.setGameKey);
  const setGameDir = useForgeStore((s) => s.setGameDir);

  const syncProfileToStore = () => {
    setGameKey(
      KotOR.ApplicationProfile.GameKey === KotOR.GameEngineType.TSL
        ? "tsl"
        : "kotor"
    );
    const dir =
      KotOR.ApplicationProfile.directory ||
      (KotOR.ApplicationProfile.directoryHandle as any)?.name ||
      null;
    setGameDir(dir);
  };

  const onInitComplete = () => {
    const store = useForgeStore.getState();
    if (!store.openModule) {
      store.setOpenModule({ path: "new:untitled", name: "Untitled Scene", container: "new" });
      store.setSelection({ kind: "module", id: "module:untitled", label: "Untitled Scene" });
    }
    syncProfileToStore();
    setAppReady(true);
    setStoreReady(true);
    setTimeout(() => dispatchEvent(new Event("resize")), 100);
  };

  const beginInit = () => {
    syncProfileToStore();
    ForgeState.InitializeApp().then(() => onInitComplete());
  };

  const onUserGrant = () => {
    setShowGrantModal(false);
    beginInit();
  };

  const onUserCancel = () => {
    setShowGrantModal(true);
  };

  useEffectOnce(() => {
    // Dev/UI preview: render the shell without engine init or a game directory.
    // Useful for building/testing the UI without game files (e.g. ?ui=preview).
    if (new URLSearchParams(window.location.search).get("ui") === "preview") {
      syncProfileToStore();
      setShowGrantModal(false);
      setAppReady(true);
      setStoreReady(true);
      setTimeout(() => dispatchEvent(new Event("resize")), 100);
      return () => {};
    }

    ForgeState.VerifyGameDirectory(
      () => {
        setShowGrantModal(false);
        beginInit();
      },
      () => {
        console.warn("Game Directory", "not found");
        setShowGrantModal(true);
      }
    );
    return () => {};
  });

  return (
    <>
      <div id="app" className="h-full w-full" style={{ opacity: appReady ? 1 : 0 }}>
        {appReady && <ForgeShell />}
      </div>
      <ForgeFloatingMiniPlayer />
      <ModalManager manager={ForgeState.modalManager} />
      <ModalGrantAccess onUserGrant={onUserGrant} onUserCancel={onUserCancel} />
      <LoadingScreen
        active={showLoadingScreen}
        message={loadingScreenMessage}
        backgroundURL={loadingScreenBackgroundURL}
        logoURL={loadingScreenLogoURL}
      />
    </>
  );
};
