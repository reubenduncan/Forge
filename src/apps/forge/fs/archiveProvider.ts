import type { ArchiveReader } from "@/apps/forge/fs/archiveTypes";
import { isPreviewMode } from "@/apps/forge/fs/provider";

let provider: ArchiveReader | null = null;

export function getArchiveProvider(): ArchiveReader {
  if (!provider) {
    if (isPreviewMode()) {
      const { MockArchiveReader } = require("@/apps/forge/fs/MockArchiveReader");
      provider = new MockArchiveReader();
    } else {
      const { RealArchiveReader } = require("@/apps/forge/fs/RealArchiveReader");
      provider = new RealArchiveReader();
    }
  }
  return provider;
}
