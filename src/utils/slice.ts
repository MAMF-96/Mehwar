const SLICE_MS = 12;

/**
 * For loops over very many items on the UI thread: await the returned function now and then, and
 * it lets the browser draw and take input whenever a slice of time is used up.
 */
export function createPauser(signal?: AbortSignal): () => Promise<void> {
  const { scheduler } = globalThis as { scheduler?: { yield?: () => Promise<void> } };
  let sliceEnd = performance.now() + SLICE_MS;
  return async () => {
    if (performance.now() < sliceEnd) return;
    await (scheduler?.yield ? scheduler.yield() : new Promise((resolve) => setTimeout(resolve)));
    signal?.throwIfAborted();
    sliceEnd = performance.now() + SLICE_MS;
  };
}
