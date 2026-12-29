import { app } from "electron";
import { readFile, realpath, rename, stat, writeFile } from "fs/promises";
import * as path from "path";
import type { RecentForgeProject } from "./recentProjectTypes";

const historyFile = () => path.join(app.getPath("userData"), "forge-recent-projects.json");

function isProject(entry: unknown): entry is RecentForgeProject {
  if (!entry || typeof entry !== "object") return false;
  const project = entry as Partial<RecentForgeProject>;
  return typeof project.path === "string" && path.isAbsolute(project.path) &&
    typeof project.name === "string" && (project.game === "kotor" || project.game === "tsl");
}

export async function listRecentProjects(): Promise<RecentForgeProject[]> {
  try {
    const entries: unknown = JSON.parse(await readFile(historyFile(), "utf8"));
    return Array.isArray(entries) ? entries.filter(isProject) : [];
  } catch (error) {
    if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export async function inspectForgeProject(directory: string, defaultGame?: RecentForgeProject["game"]): Promise<RecentForgeProject> {
  if (typeof directory !== "string" || !path.isAbsolute(directory)) throw new Error("Select a project folder.");
  let folder: string;
  try {
    folder = await realpath(directory);
    if (!(await stat(folder)).isDirectory()) throw new Error();
  } catch {
    throw new Error(`Project folder unavailable: ${directory}`);
  }
  try {
    const settings = JSON.parse(await readFile(path.join(folder, "forge-project.json"), "utf8"));
    const project = { path: folder, name: settings?.name, game: settings?.game };
    if (settings?.version !== 1 || !isProject(project)) throw new Error("Unsupported Forge project format.");
    return project;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    if (!defaultGame) throw new Error("This folder no longer contains a Forge project.");
    return { path: folder, name: path.basename(folder) || folder, game: defaultGame };
  }
}

let pendingWrite = Promise.resolve();

export function rememberRecentProject(directory: string): Promise<void> {
  const operation = pendingWrite.then(async () => {
    const project = await inspectForgeProject(directory);
    const pathKey = (file: string) => process.platform === "win32" ? file.toLowerCase() : file;
    const entries = (await listRecentProjects()).filter(entry => pathKey(entry.path) !== pathKey(project.path));
    const file = historyFile();
    await writeFile(`${file}.tmp`, JSON.stringify([project, ...entries].slice(0, 15)), "utf8");
    await rename(`${file}.tmp`, file);
  });
  pendingWrite = operation.catch(() => {});
  return operation;
}
