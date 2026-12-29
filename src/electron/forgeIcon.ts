import * as path from "path";

export function forgeIcon(applicationPath: string) {
  const file = process.platform === "win32" ? "forge/icon.ico" : "forge/icon.png";
  return path.join(applicationPath, "dist", "assets", "icons", file);
}
