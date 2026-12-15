import React, { useEffect, useMemo, useState } from "react";
import { ApplicationEnvironment } from "@/enums/ApplicationEnvironment";
import { ApplicationProfile } from "@/utility/ApplicationProfile";
import { ConfigClient } from "@/utility/ConfigClient";
import { useApp } from "@/apps/launcher/context/AppContext";

export interface ProfileLaunchButtonsProps {
  profile: any
}

export const ProfileLaunchButtons = function(props: ProfileLaunchButtonsProps) {
  const profile = props.profile;
  const appContext = useApp();
  const [profileCategoriesValue] = appContext.profileCategories;
  const isForge = profile.name == "KotOR Forge";

  const desktop = ApplicationProfile.ENV === ApplicationEnvironment.ELECTRON;
  const [savedDirectory, setSavedDirectory] = useState<{ key: string; path: string }>();
  const [directoryError, setDirectoryError] = useState("");
  const [selectValue, setSelectValue] = useState<any>("js");
  const [forgeSelectValue, setForgeSelectValue] = useState<any>();
  const forgeCompatibleProfiles = useMemo(
    () => (profileCategoriesValue?.game?.profiles || []).filter((p: any) => p.isForgeCompatible),
    [profileCategoriesValue?.game?.profiles]
  );

  useEffect(() => {
    if (!isForge || !forgeCompatibleProfiles.length) return;
    if (forgeSelectValue == null || forgeSelectValue === "") {
      setForgeSelectValue(forgeCompatibleProfiles[0].key);
    }
  }, [isForge, forgeCompatibleProfiles, forgeSelectValue]);

  const forgeGame = forgeCompatibleProfiles.find((game: any) => game.key === forgeSelectValue) ?? forgeCompatibleProfiles[0];
  const gameProfile = isForge ? forgeGame : profile;
  const gameKey = gameProfile?.key;
  const canChooseDirectory = desktop && isForge && (gameKey === "kotor" || gameKey === "tsl");
  const directory = canChooseDirectory && savedDirectory?.key === gameKey ? savedDirectory?.path : gameProfile?.directory;

  useEffect(() => {
    setDirectoryError("");
    if (!canChooseDirectory) return;
    let active = true;
    const refresh = async () => {
      try {
        const path = await window.electron.getGameDirectory(gameKey);
        if (active) setSavedDirectory(path ? { key: gameKey, path } : undefined);
      } catch (error) {
        if (active) setDirectoryError(error instanceof Error ? error.message : String(error));
      }
    };
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
    };
  }, [canChooseDirectory, gameKey]);

  const isLocateRequired = desktop && !!profile.locate_required && !directory;

  const launchLabel = profile.category == 'game' ? 'PLAY' : 'OPEN';

  const hasExecutableSupport = (ApplicationProfile.ENV == ApplicationEnvironment.ELECTRON && profile.executable) ? true: false;

  const onSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setSelectValue(e.target.value);
  }

  const onForgeSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setForgeSelectValue(e.target.value);
  }

  const onLocateClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    btnLocate();
  };

  const onLaunchClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    btnLaunch();
  };

  const btnLocate = async () => {
    setDirectoryError("");
    try {
      const path = await window.electron.locate_game_directory({ key: gameKey, directory });
      if (!path) return;
      gameProfile.directory = path;
      ConfigClient.set(`Profiles.${gameKey}.directory`, path);
      setSavedDirectory({ key: gameKey, path });
    } catch (error) {
      setDirectoryError(error instanceof Error ? error.message : String(error));
    }
  };

  const btnLaunch = () => {
    let clean_profile = Object.assign({}, profile);
    if(isForge){
      if (!gameKey) return;
      if(ApplicationProfile.ENV == ApplicationEnvironment.ELECTRON){
        clean_profile.key = gameKey;
        window.electron.launchProfile(clean_profile);
      }else{
        window.open(`/${clean_profile.launch.path}?key=${gameKey}`);
      }
    }else{
      if(hasExecutableSupport && selectValue == 'executable'){
        //TODO: Add EXE/APP Support
      }else{
        if(ApplicationProfile.ENV == ApplicationEnvironment.ELECTRON){
          window.electron.launchProfile(clean_profile);
        }else{
          window.open(`/${clean_profile.launch.path}?key=${clean_profile.key}`);
        }
      }
    }
  };

  const directoryMessage = directoryError && <span role="alert" className="launch-directory-error">{directoryError}</span>;

  if(isLocateRequired){
    return (
      <div className="launch-btns">
        <a href="#" className="btn-launch locate" key="launch-btn-locate" onClick={onLocateClick}>LOCATE</a>
        {directoryMessage}
      </div>
    );
  }else{
    return (
      <>
        { hasExecutableSupport ?
          <div className="launch-select">
            <select className="select" onChange={onSelectChange} value={selectValue}>
              <option value="js">{profile.name} - JS</option>
              <option value="executable">{profile.name} - Retail</option>
            </select>
          </div> : isForge ? (
            <div className="launch-select">
              <select className="select" onChange={onForgeSelectChange} value={forgeSelectValue ?? forgeCompatibleProfiles[0]?.key ?? ""}>
                {forgeCompatibleProfiles.map((p: any, index: number) => {
                    return (
                      <option key={p.name} value={p.key}>{p.name}</option>
                    )
                  }
                )}
              </select>
            </div>
          ) : <></>
        }
        <div className="launch-btns">
          <a href="#" className="btn-launch" key="launch-btn-launch" onClick={onLaunchClick}>{launchLabel}</a>
          {canChooseDirectory && (
            <button className="launch-directory-button" type="button" title={directory}
              onClick={() => void btnLocate()}>
              {directory ? "Change Game Folder…" : "Choose Game Folder…"}
            </button>
          )}
          {directoryMessage}
        </div>
      </>  
    );
  }
};