import { showToast } from "@/apps/common/notifications/toast";
import React, { useState } from "react";
import { KotORModal } from "@/apps/game/components/modal/modal";
import { useApp } from "@/apps/game/context/AppContext";
import { ApplicationEnvironment } from "@/apps/game/KotOR";
import GrantAccessModalContent from "@/apps/common/components/grantAccess/GrantAccessModalContent";

export const ModalGrantAccess = () => {
  const appContext = useApp();
  const [appState] = appContext.appState;
  const [gameKey] = appContext.gameKey;

  const [quitting, setQuitting] = useState(false);

  const onCancel = (e: React.MouseEvent<HTMLButtonElement>) => {
    console.log("File System: access denied");
    setQuitting(true);
    showToast("You must grant access to your local game directory to continue.", {
      dismissLabel: "Quit",
      onDismiss: () => {
        window.close();
        setQuitting(false);
      },
    });
  }
  
  const showBrowserDirectoryPicker = async () => {
    let handle = await window.showDirectoryPicker({
      mode: "readwrite"
    });
    if(!handle) return;

    if (!(await appState.validateDirectoryHandle(handle))) {
      return;
    }

    return handle;
  }

  const showElectronDirectoryPicker = async () => {
    try{
      const directory = await(window as any).electron.locate_game_directory(appState.appProfile);
      if(directory){
        appState.attachDirectoryPath(directory);
        return directory;
      }
    }catch(e){
      appState.attachDirectoryPath('');
      console.error(e);
      showToast("Unable to access your local game directory. Please try again.", { kind: "error" });
    }
    return;
  }

  const onOk = async (e: React.MouseEvent<HTMLButtonElement>) => {
    console.log("File System: access granted");

    // Electron
    if(appState.env == ApplicationEnvironment.ELECTRON){
      await showElectronDirectoryPicker();
      return;
    }

    // Browser
    if(appState.env == ApplicationEnvironment.BROWSER){
      const handle = await showBrowserDirectoryPicker();
      if(!handle){
        console.log("File System: access denied");
        showToast("Unable to access your local game directory. Please try again.", { kind: "error" });
        return;
      }
      appState.attachDirectoryHandle(handle);
    }
  }

  return (
    <KotORModal 
      title="Grant Access" 
      show={true} 
      className="forge-style-modal grant-access-modal"
      enableOk={!quitting}
      enableCancel={!quitting}
      onCancel={onCancel} 
      onOk={onOk} 
      cancelText="QUIT" 
      okText="GRANT ACCESS"
    >
      <GrantAccessModalContent gameKey={gameKey} />
    </KotORModal>
  );
};
