import React, { useState } from "react";
import { chooseGameDirectory } from "@/apps/forge/settings/gameSettings";
import { ForgeState } from "@/apps/forge/states/ForgeState";
import { useApp } from "@/apps/forge/context/AppContext";
import GrantAccessModalContent from "@/apps/common/components/grantAccess/GrantAccessModalContent";

import * as KotOR from "@/apps/forge/KotOR";

export interface ModalGrantAccessProps {
  onUserGrant: Function,
  onUserCancel: Function
}

export const ModalGrantAccess = function(props: ModalGrantAccessProps){

  const appContext = useApp();
  const [showGrantModal, setShowGrantModal] = appContext.showGrantModal;

  const [error, setError] = useState("");
  const desktop = KotOR.ApplicationProfile.ENV === KotOR.ApplicationEnvironment.ELECTRON;

  const onBtnGrant = async () => {
    if (desktop) {
      setError("");
      try {
        if ((await chooseGameDirectory()).ok) props.onUserGrant();
      } catch (error) {
        setError(error instanceof Error ? error.message : String(error));
      }
      return;
    }
    let handle = await KotOR.GameFileSystem.showRequestDirectoryDialog();
    if(handle){
      KotOR.ApplicationProfile.directoryHandle = handle;
      KotOR.ApplicationProfile.profile.directory_handle = handle;
      KotOR.ConfigClient.set(`Profiles.${KotOR.ApplicationProfile.profile.key}.directory_handle`, handle);
      

      ForgeState.VerifyGameDirectory(() => {
        console.log('Game Directory', 'verified');
        setShowGrantModal(false);
        props.onUserGrant();
      }, () => {
        console.warn('Game Directory', 'not found');
        // setShowGrantModal(true);
      });
    }
  }

  const onBtnClose = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    setShowGrantModal(false);
    props.onUserCancel();
  }

  return (
    <div id="modal-grant-access" className={`modal-grant-access-wrapper ${(showGrantModal ? 'show': '' )}`}>
      <div className="modal-grant-access">
        <div className="modal-content-wrapper">
          <h1>Grant Access</h1>
          {desktop ? <p>Choose the game installation folder that contains chitin.key.</p> :
            <GrantAccessModalContent gameKey={KotOR.ApplicationProfile.GameKey} />}
          {error && <p role="alert">{error}</p>}
        </div>
        <div className="modal-button-wrapper">
          <button id="btn-grant-access" className="modal-button grant" onClick={onBtnGrant}>{desktop ? "Choose Game Folder…" : "Grant Access"}</button>
          <button id="btn-quit" className="modal-button quit" onClick={onBtnClose}>Quit</button>
        </div>
      </div>
    </div>
  );

}

export default ModalGrantAccess;