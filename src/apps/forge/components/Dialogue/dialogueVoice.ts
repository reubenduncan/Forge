import * as KotOR from "@/KotOR";
import { AudioLoader } from "@/audio/AudioLoader";

import { ProjectSession, findResourceFile, readAsset } from "@/apps/forge/project/projectData";

export async function loadVoice(ref: string, project?: ProjectSession, module?: string) {
  if (project) {
    for (const scope of module ? [undefined, module] : [undefined]) {
      for (const type of [KotOR.ResourceTypes.wav, KotOR.ResourceTypes.mp3]) {
        const entry = findResourceFile(project, ref, type, scope);
        if (entry) {
          const { buffer } = await readAsset(project.target, entry.file);
          return new KotOR.AudioFile(buffer).getPlayableByteStream();
        }
      }
    }
  }
  const indexed = await AudioLoader.LoadStreamWave(ref).catch((): undefined => undefined);
  if (indexed?.length) return indexed;

  // Retail installs can use mixed-case filenames and nested voice folders.
  const folders = ["streamwaves", "streamvoice", "streamsounds"];
  const paths = await Promise.all(folders.map(folder =>
    KotOR.GameFileSystem.readdir(folder, { recursive: true }).catch(() => [] as string[])
  ));
  const file = paths.flat().find(path => path.split(/[\\/]/).pop()?.toLowerCase() === `${ref}.wav`);
  if (file) {
    const bytes = await KotOR.GameFileSystem.readFile(file);
    return new KotOR.AudioFile(bytes).getPlayableByteStream();
  }
}
