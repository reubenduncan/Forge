import * as KotOR from "@/KotOR";
import type { ArchiveReader, ArchiveEntry, ArchiveType } from "@/apps/forge/fs/archiveTypes";

export class RealArchiveReader implements ArchiveReader {
  private archiveCache = new Map<string, KotOR.BIFObject | KotOR.ERFObject | KotOR.RIMObject>();

  async listContents(archivePath: string, archiveType: ArchiveType): Promise<ArchiveEntry[]> {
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
    const archive = this.archiveCache.get(entry.archivePath);
    if (!archive) return new Uint8Array(0);

    if (archive instanceof KotOR.BIFObject) {
      const res = (archive.resources ?? []).find(
        (r: any) => r.Id === entry.resId && r.resType === entry.resType
      );
      if (!res) return new Uint8Array(0);
      return archive.getResourceBuffer(res);
    }

    if (archive instanceof KotOR.ERFObject) {
      const res = archive.resources[entry.resId];
      return archive.getResourceBuffer(res);
    }

    if (archive instanceof KotOR.RIMObject) {
      const res = (archive.resources ?? []).find(
        (r: any) => r.resRef === entry.resRef && r.resType === entry.resType
      );
      if (!res) return new Uint8Array(0);
      return archive.getResourceBuffer(res);
    }

    return new Uint8Array(0);
  }

  private async listBif(archivePath: string): Promise<ArchiveEntry[]> {
    const bif = await this.getOrLoadBif(archivePath);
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
    const erf = await this.getOrLoadErf(archivePath);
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
    const rim = await this.getOrLoadRim(archivePath);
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

  private async getOrLoadBif(path: string): Promise<KotOR.BIFObject> {
    let archive = this.archiveCache.get(path);
    if (!archive) {
      const bif = new KotOR.BIFObject(path);
      await bif.load();
      this.archiveCache.set(path, bif);
      archive = bif;
    }
    return archive as KotOR.BIFObject;
  }

  private async getOrLoadErf(path: string): Promise<KotOR.ERFObject> {
    let archive = this.archiveCache.get(path);
    if (!archive) {
      const erf = new KotOR.ERFObject(path);
      await erf.load();
      this.archiveCache.set(path, erf);
      archive = erf;
    }
    return archive as KotOR.ERFObject;
  }

  private async getOrLoadRim(path: string): Promise<KotOR.RIMObject> {
    let archive = this.archiveCache.get(path);
    if (!archive) {
      const rim = new KotOR.RIMObject(path);
      await rim.load();
      this.archiveCache.set(path, rim);
      archive = rim;
    }
    return archive as KotOR.RIMObject;
  }
}
