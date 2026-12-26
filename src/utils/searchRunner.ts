import { BigSearchHit, BigSearchQueryMode, ExternalDbFileMeta } from '../types/schema';
import type { SearchJob, SearchMessage } from '../workers/bigSearch.worker';

export interface SearchOptions {
  query: string;
  mode: BigSearchQueryMode;
  columnFilter: string;
  workerCount: number;
  maxHitsPerFile: number;
  globalHitCap: number;
}

export interface SearchProgress {
  running: boolean;
  filesTotal: number;
  filesDone: number;
  bytesRead: number;
  bytesTotal: number;
  rowsScanned: number;
  elapsedMs: number;
  /** Files the browser may no longer read until the user links them again */
  skipped: string[];
  failed: string[];
  /** Files that hold more matches than were collected */
  truncated: string[];
  hitCapReached: boolean;
  cancelled: boolean;
}

const UI_INTERVAL_MS = 100;

/** Returns a function that stops the search at once. onUpdate is not called after it. */
export function startSearch(
  targets: ExternalDbFileMeta[],
  options: SearchOptions,
  resolveFile: (meta: ExternalDbFileMeta) => Promise<File | null>,
  onUpdate: (progress: SearchProgress, hits: BigSearchHit[]) => void
): () => void {
  const startedAt = performance.now();
  const workers = new Set<Worker>();
  const queue = [...targets];
  let hits: BigSearchHit[] = [];
  let stopped = false;
  const progress: SearchProgress = {
    running: true,
    filesTotal: targets.length,
    filesDone: 0,
    bytesRead: 0,
    bytesTotal: targets.reduce((sum, f) => sum + f.sizeBytes, 0),
    rowsScanned: 0,
    elapsedMs: 0,
    skipped: [],
    failed: [],
    truncated: [],
    hitCapReached: false,
    cancelled: false,
  };

  const update = () => {
    progress.elapsedMs = performance.now() - startedAt;
    onUpdate({ ...progress }, hits);
  };
  const timer = setInterval(update, UI_INTERVAL_MS);

  const finish = (patch: Partial<SearchProgress>) => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    workers.forEach((w) => w.terminate());
    workers.clear();
    Object.assign(progress, patch, { running: false });
    update();
  };

  const searchFile = (worker: Worker, meta: ExternalDbFileMeta, file: File) =>
    new Promise<'ok' | 'crashed'>((resolve) => {
      worker.onmessage = ({ data }: MessageEvent<SearchMessage>) => {
        if (data.type === 'progress') {
          progress.bytesRead += data.deltaBytes;
          progress.rowsScanned += data.deltaRows;
          if (data.hits.length === 0) return;
          const room = options.globalHitCap - hits.length;
          hits = hits.concat(data.hits.slice(0, room));
          if (data.hits.length > room) finish({ hitCapReached: true });
        } else {
          if (data.type === 'error') progress.failed.push(`${meta.name} (${data.error})`);
          else if (data.truncated) progress.truncated.push(meta.name);
          resolve('ok');
        }
      };
      worker.onerror = () => {
        progress.failed.push(meta.name);
        resolve('crashed');
      };
      const job: SearchJob = {
        fileId: meta.id,
        relativePath: meta.relativePath,
        file,
        query: options.query,
        mode: options.mode,
        columnFilter: options.columnFilter,
        maxHits: options.maxHitsPerFile,
      };
      worker.postMessage(job);
    });

  const runLane = async () => {
    let worker: Worker | null = null;
    for (let meta = queue.shift(); meta && !stopped; meta = queue.shift()) {
      const file = await resolveFile(meta).catch(() => null);
      if (stopped) return;
      if (!file) {
        progress.skipped.push(meta.name);
        progress.bytesRead += meta.sizeBytes;
      } else {
        if (!worker) {
          worker = new Worker(new URL('../workers/bigSearch.worker.ts', import.meta.url), { type: 'module' });
          workers.add(worker);
        }
        if ((await searchFile(worker, meta, file)) === 'crashed') {
          worker.terminate();
          workers.delete(worker);
          worker = null;
        }
      }
      progress.filesDone++;
    }
  };

  const lanes = Math.max(1, Math.min(options.workerCount, targets.length));
  void Promise.all(Array.from({ length: lanes }, runLane)).then(() => finish({}));

  return () => finish({ cancelled: true });
}
