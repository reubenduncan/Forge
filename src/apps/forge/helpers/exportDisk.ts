import * as fs from "fs";
import * as path from "path";

export type ExportTarget =
  | { type: 'electron'; path: string }
  | { type: 'browser'; handle: FileSystemDirectoryHandle };

export async function writeFile(filename: string, buffer: Uint8Array, target: ExportTarget): Promise<void> {
  if (target.type === 'electron') {
    const fullpath = path.join(target.path, filename);
    const dirpath = path.dirname(fullpath);
    await new Promise<void>((resolve, reject) => {
      fs.mkdir(dirpath, { recursive: true }, err => err ? reject(err) : resolve());
    });
    await new Promise<void>((resolve, reject) => {
      fs.writeFile(fullpath, buffer, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  } else {
    const normalized = filename.replace(/\\/g, '/').replace(/^\/+/, '');
    const parts = normalized.split('/').filter(Boolean);
    const fileName = parts.pop();
    if (!fileName) {
      throw new Error(`Invalid filename '${filename}'`);
    }

    let dirHandle = target.handle;
    for (const segment of parts) {
      dirHandle = await dirHandle.getDirectoryHandle(segment, { create: true });
    }

    const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
    const ws: FileSystemWritableFileStream = await fileHandle.createWritable();
    await ws.write(buffer as any);
    await ws.close();
  }
}
