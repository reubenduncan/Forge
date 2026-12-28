import { showToast } from "@/apps/common/notifications/toast";
import React, { useState } from "react";
import { KotORModal } from "@/apps/game/components/modal/modal";
import { useApp } from "@/apps/game/context/AppContext";
import { EULA_VERSION, EULA } from "@/apps/game/eula";
export const ModalEULA = () => {
  const appContext = useApp();
  const [appState] = appContext.appState;
  const [gameKey] = appContext.gameKey;
  const [showEULAModal] = appContext.showEULAModal;

  const [quitting, setQuitting] = useState(false);

  const onCancel = () => {
    setQuitting(true);
    showToast('You must accept the Usage Notice to play this game. We are sorry to see you go.', {
      dismissLabel: "Quit",
      onDismiss: () => {
        window.close();
        setQuitting(false);
      },
    });
  }

  const onOk = () => {
    console.log("onOk");
    const gameEULAConfig = {
      key: gameKey,
      accepted: true,
      date: new Date().toISOString(),
      version: EULA_VERSION
    };
    const eulaState: any = Object.assign({}, JSON.parse(window.localStorage.getItem('acceptEULA') as string));
    eulaState[gameKey] = gameEULAConfig;
    window.localStorage.setItem('acceptEULA', JSON.stringify(eulaState));
    appState.acceptEULA();
  }

  return (
    <KotORModal 
      title="EULA" 
      show={showEULAModal} 
      className="forge-style-modal eula-modal"
      enableOk={!quitting}
      enableCancel={!quitting}
      onCancel={onCancel} 
      onOk={onOk}
    >
      <EULA />
    </KotORModal>
  );
};
