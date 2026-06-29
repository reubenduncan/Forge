import * as KotOR from "@/KotOR";
import { GameInitializer } from "@/apps/game/GameInitializer";

/**
 * In-process play-test controller.
 *
 * Mounts the real game engine (`GameState`) into the Forge center pane and loads
 * the open module, mirroring the standalone game app's `AppState.beginGame`
 * sequence. The engine is initialized once and then re-attached/paused on
 * subsequent play/stop toggles (the RAF loop has no hard stop, so Stop pauses
 * via `EngineState.PAUSED` and detaches the canvas).
 *
 * NOTE: this path requires real game files and is exercised outside the
 * `?ui=preview` dev mode. Forge already runs `ForgeInitializer.Init`, but
 * gameplay needs the fuller `GameInitializer.Init` (GUI textures, menus, 2DA/TLK),
 * so we run it once here, guarded by `engineInited`.
 */
let engineInited = false;
let initPromise: Promise<void> | null = null;

async function ensureEngineInit(container: HTMLElement): Promise<void> {
  if (engineInited) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    KotOR.GameState.GameKey = KotOR.ApplicationProfile.GameKey;
    (KotOR as any).TextureLoader.GameKey = KotOR.GameState.GameKey;

    await GameInitializer.Init(KotOR.GameState.GameKey);

    (KotOR as any).GUIListBox?.InitTextures?.();
    (KotOR as any).OdysseyWalkMesh?.Init?.();

    KotOR.GameState.setDOMElement(container);
    await KotOR.GameState.Init();

    engineInited = true;
  })();

  return initPromise;
}

/** Re-parents the engine canvas into the given container if needed. */
function attachCanvas(container: HTMLElement) {
  const canvas = KotOR.GameState.canvas;
  if (canvas && canvas.parentElement !== container) {
    container.appendChild(canvas);
  }
}

/** Starts (or resumes) play-testing of `moduleName` inside `container`. */
export async function startPlay(
  container: HTMLElement,
  moduleName: string
): Promise<void> {
  KotOR.GameState.setDOMElement(container);
  await ensureEngineInit(container);
  attachCanvas(container);

  KotOR.GameState.State = (KotOR as any).EngineState.RUNNING;
  try {
    (KotOR.GameState as any).Start?.();
  } catch (e) {
    console.warn("playController: GameState.Start failed", e);
  }

  await KotOR.GameState.LoadModule(moduleName);
  // Engine manages its own sizing; nudge a resize so it fills the container.
  setTimeout(() => dispatchEvent(new Event("resize")), 50);
}

/** Pauses play-testing and detaches the engine canvas. */
export function stopPlay(): void {
  try {
    if (engineInited) {
      KotOR.GameState.State = (KotOR as any).EngineState.PAUSED;
    }
    const canvas = KotOR.GameState.canvas;
    if (canvas && canvas.parentElement) {
      canvas.parentElement.removeChild(canvas);
    }
  } catch (e) {
    console.error("playController: stopPlay failed", e);
  }
}

export function isEngineInitialized(): boolean {
  return engineInited;
}
