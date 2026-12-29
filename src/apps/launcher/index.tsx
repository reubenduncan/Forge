import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { FolderOpen, ArrowUpRight } from "lucide-react";
import type { RecentForgeProject } from "@/electron/recentProjectTypes";
import forgeIcon from "@/assets/icons/forge/icon.png";
import "./projects.scss";

function Launcher() {
  const desktop = !!window.electron;
  const [projects, setProjects] = useState<RecentForgeProject[]>([]);
  const [game, setGame] = useState<RecentForgeProject["game"]>("kotor");
  const [gameDirectory, setGameDirectory] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!desktop) return;
    const refresh = () => {
      void window.electron.getRecentForgeProjects().then(setProjects)
        .catch(reason => setError(reason instanceof Error ? reason.message : String(reason)));
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [desktop]);

  useEffect(() => {
    if (!desktop) return;
    let active = true;
    setGameDirectory(undefined);
    void window.electron.getGameDirectory(game)
      .then(directory => { if (active) setGameDirectory(directory); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : String(reason)); });
    return () => { active = false; };
  }, [desktop, game]);

  const run = async (action: () => Promise<void>) => {
    setError("");
    setBusy(true);
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  const openFolder = () => run(async () => {
    const choice = await window.dialog.showOpenDialog({
      title: "Open or Create Forge Project",
      properties: ["openDirectory", "createDirectory"],
    });
    if (!choice.canceled && choice.filePaths[0]) {
      await window.electron.launchForge(choice.filePaths[0], game);
    }
  });

  return <main className="forge-launcher">
    <header className="forge-launcher-brand">
      <img src={forgeIcon} alt="" width={44} height={44} />
      <h1>KotOR Forge</h1>
    </header>
    <div className="forge-launcher-actions">
      <label>Game for new projects
        <select disabled={busy} value={game} onChange={event => setGame(event.currentTarget.value as RecentForgeProject["game"])}>
          <option value="kotor">Knights of the Old Republic</option>
          <option value="tsl">The Sith Lords</option>
        </select>
      </label>
      {desktop ? <>
        <button type="button" className="primary" disabled={busy} onClick={() => void openFolder()}><FolderOpen size={16} /> Open Project Folder</button>
        <button type="button" disabled={busy} onClick={() => void run(() => window.electron.launchForge(undefined, game))}>Open Forge</button>
        <button type="button" disabled={busy} title={gameDirectory} onClick={() => void run(async () => {
          const directory = await window.electron.locate_game_directory({ key: game });
          if (directory) setGameDirectory(directory);
        })}>Game Directory…</button>
      </> : <a className="primary" href={`../forge/?key=${game}`}>Open Forge <ArrowUpRight size={16} /></a>}
    </div>
    {error && <p role="alert">{error}</p>}
    {desktop && <section aria-labelledby="recent-projects">
      <h2 id="recent-projects">Recent Projects</h2>
      {projects.length ? <ul className="forge-launcher-projects">
        {projects.map(project => <li key={project.path}>
          <button type="button" disabled={busy} onClick={() => void run(() => window.electron.launchForge(project.path))}>
            <FolderOpen size={18} />
            <span className="project-details"><strong>{project.name}</strong><span title={project.path}>{project.path}</span></span>
            <span className="project-game">{project.game === "tsl" ? "TSL" : "KotOR"}</span>
          </button>
        </li>)}
      </ul> : <p className="empty-projects">Open a project folder to get started.</p>}
    </section>}
  </main>;
}

createRoot(document.getElementById("root")!).render(<Launcher />);
