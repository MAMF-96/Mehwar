import { useEffect, useState } from 'react';

/**
 * Runs `work` and gives its latest result. `done` is false while the result is from an earlier
 * `work`, or missing. Wrap `work` in useCallback: a new function starts it again and aborts the old run.
 */
export function useAsync<T>(work: (signal: AbortSignal) => Promise<T>): { value: T | undefined; done: boolean } {
  const [result, setResult] = useState<{ work: typeof work; value: T }>();
  useEffect(() => {
    const abort = new AbortController();
    work(abort.signal).then(
      (value) => {
        if (!abort.signal.aborted) setResult({ work, value });
      },
      (err) => {
        // Thrown while rendering, so that the error boundary shows it.
        if (!abort.signal.aborted)
          setResult(() => {
            throw err;
          });
      }
    );
    return () => abort.abort();
  }, [work]);
  return { value: result?.value, done: result?.work === work };
}
