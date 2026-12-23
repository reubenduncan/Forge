import * as KotOR from "@/KotOR";
import type { ArchiveReader, ArchiveEntry, ArchiveType } from "@/apps/forge/fs/archiveTypes";

export class RealArchiveReader implements ArchiveReader {
  private archiveCache = new Map<string, Promise<KotOR.BIFObject | KotOR.ERFObject | KotOR.RIMObject>>();

  async listContents(archivePath: string, archiveType: ArchiveType, refresh = false): Promise<ArchiveEntry[]> {
    if (refresh) this.archiveCache.delete(archivePath);
    switch (archiveType) {
      case "bif":
        return this.listBif(archivePath);
      case "erf":
      case "mod":
        return this.listErf(archivePath);
      case "rim":
        return this.listRim(archivePath);
    }
  }

  async readResource(entry: ArchiveEntry): Promise<Uint8Array> {
    const archive = await this.archiveCache.get(entry.archivePath);
    if (!archive) return new Uint8Array(0);

    const resource = archive instanceof KotOR.BIFObject
      ? archive.resources.find(res => res.Id === entry.resId && res.resType === entry.resType)
      : archive.getResourceInfo(entry.resRef, entry.resType);
    if (!resource?.size) return new Uint8Array(0);

    // Reads own their file handle so refreshing the archive cannot close an
    // in-flight read or leave a handle attached to an evicted archive.
    const fd = await KotOR.GameFileSystem.open(entry.archivePath, "r");
    try {
      const buffer = new Uint8Array(resource.size);
      await KotOR.GameFileSystem.read(fd, buffer, 0, buffer.length, resource.offset);
      return buffer;
    } finally {
      await KotOR.GameFileSystem.close(fd);
    }
  }

  private async listBif(archivePath: string): Promise<ArchiveEntry[]> {
    const bif = await this.getOrLoad(archivePath, KotOR.BIFObject);
    const key = KotOR.KEYManager.Key;
    return (bif.resources ?? []).map((res: any) => {
      const keyEntry = key?.getFileKeyByRes?.(res);
      const resRef = keyEntry?.resRef ?? `unknown_${res.Id}`;
      const ext = (KotOR.ResourceTypes as any).getKeyByValue?.(res.resType) || "res";
      const name = `${resRef}.${ext}`;
      return {
        archivePath,
        archiveType: "bif",
        resRef,
        ext,
        name,
        path: `${archivePath}/${name}`,
        resType: res.resType,
        resId: res.Id,
        offset: res.offset,
        size: res.size,
      };
    });
  }

  private async listErf(archivePath: string): Promise<ArchiveEntry[]> {
    const erf = await this.getOrLoad(archivePath, KotOR.ERFObject);
    return (erf.keyList ?? []).map((key: any, i: number) => {
      const resRef = (key.resRef ?? "").replace(/\0.*$/, "").trim().toLowerCase();
      const ext = (KotOR.ResourceTypes as any).getKeyByValue?.(key.resType) || "res";
      const name = `${resRef || `unknown_${i}`}.${ext}`;
      const resInfo = erf.resources?.[key.resId];
      return {
        archivePath,
        archiveType: (erf.header?.fileType?.trim().toLowerCase() === "mod ") ? "mod" : "erf",
        resRef,
        ext,
        name,
        path: `${archivePath}/${name}`,
        resType: key.resType,
        resId: key.resId,
        offset: resInfo?.offset ?? 0,
        size: resInfo?.size ?? 0,
      };
    });
  }

  private async listRim(archivePath: string): Promise<ArchiveEntry[]> {
    const rim = await this.getOrLoad(archivePath, KotOR.RIMObject);
    return (rim.resources ?? []).map((res: any) => {
      const resRef = (res.resRef ?? "").replace(/\0.*$/, "").trim().toLowerCase();
      const ext = (KotOR.ResourceTypes as any).getKeyByValue?.(res.resType) || "res";
      const name = `${resRef || `unknown_${res.resId}`}.${ext}`;
      return {
        archivePath,
        archiveType: "rim",
        resRef,
        ext,
        name,
        path: `${archivePath}/${name}`,
        resType: res.resType,
        resId: res.resId,
        offset: res.offset,
        size: res.size,
      };
    });
  }

  private getOrLoad<T extends KotOR.BIFObject | KotOR.ERFObject | KotOR.RIMObject>(
    path: string, Archive: new (path: string) => T,
  ): Promise<T> {
    const cached = this.archiveCache.get(path);
    if (cached) return cached as Promise<T>;
    const archive = new Archive(path);
    const request = archive.load().then(() => archive).catch(error => {
      if (this.archiveCache.get(path) === request) this.archiveCache.delete(path);
      throw error;
    });
    this.archiveCache.set(path, request);
    return request;
  }
}
