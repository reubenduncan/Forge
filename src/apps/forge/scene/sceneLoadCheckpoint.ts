/** Let input and painting run between bounded slices of main-thread scene work. */
export function createSceneLoadCheckpoint(signal?: AbortSignal, budgetMs = 8) {
  let sliceStart = performance.now();
  return async (force = false) => {
    signal?.throwIfAborted();
    if (!force && performance.now() - sliceStart < budgetMs) return;
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    signal?.throwIfAborted();
    sliceStart = performance.now();
  };
}

export type SceneLoadCheckpoint = ReturnType<typeof createSceneLoadCheckpoint>;
