// Searches one file at a time, off the UI thread. Text formats are streamed, so RAM stays low.
import { BigSearchHit, BigSearchQueryMode } from '../types/schema';
import { getFileExt, isBinaryDbFormat, readBinaryDatabase } from '../utils/bigDbFormats';
import { createTextDecoder } from '../utils/decode';
import { matchRow, prepareTerms } from '../utils/match';
import { createReaderFor } from '../utils/records';
import { normalizeText } from '../utils/text';

export interface SearchJob {
  fileId: string;
  relativePath: string;
  file: File;
  query: string;
  mode: BigSearchQueryMode;
  columnFilter: string;
  maxHits: number;
}

export type SearchMessage =
  | { type: 'progress'; hits: BigSearchHit[]; deltaBytes: number; deltaRows: number }
  /** truncated: the file holds more matches than maxHits */
  | { type: 'done'; truncated: boolean }
  | { type: 'error'; error: string };

const CHUNK_SIZE = 4 * 1024 * 1024;
const PROGRESS_INTERVAL_MS = 120;
const PREVIEW_CHARS = 600;

const ctx = self as unknown as {
  postMessage: (msg: SearchMessage) => void;
  onmessage: ((ev: MessageEvent<SearchJob>) => void) | null;
};

async function search({ fileId, relativePath, file, query, mode, columnFilter, maxHits }: SearchJob) {
  const terms = prepareTerms(query, mode);
  const column = normalizeText(columnFilter);
  let hits: BigSearchHit[] = [];
  let hitCount = 0;
  let rows = 0;
  let bytes = 0;
  let sentRows = 0;
  let sentBytes = 0;
  let lastReport = performance.now();
  let truncated = false;

  const report = () => {
    ctx.postMessage({ type: 'progress', hits, deltaBytes: bytes - sentBytes, deltaRows: rows - sentRows });
    hits = [];
    sentRows = rows;
    sentBytes = bytes;
    lastReport = performance.now();
  };

  const onRow = (fields: Record<string, string>, subSource: string | undefined, rowNumber: number) => {
    if (truncated) return false;
    rows++;
    const matchedColumn = matchRow(fields, terms, mode, column);
    if (matchedColumn !== null) {
      if (hitCount >= maxHits) {
        truncated = true;
        return false;
      }
      hitCount++;
      const preview = Object.entries(fields)
        .slice(0, 8)
        .map(([k, v]) => `${k}: ${v}`)
        .join(' | ');
      hits.push({
        id: `${fileId}-${subSource ?? ''}-${rows}`,
        fileId,
        fileName: file.name,
        relativePath,
        subSource,
        rowNumber,
        matchedColumn,
        rawLine: preview.length > PREVIEW_CHARS ? `${preview.slice(0, PREVIEW_CHARS)}…` : preview,
        fields,
      });
    }
    if (rows % 512 === 0 && performance.now() - lastReport > PROGRESS_INTERVAL_MS) report();
    return true;
  };

  if (isBinaryDbFormat(file.name)) {
    await readBinaryDatabase(file, onRow);
  } else {
    const decoder = createTextDecoder();
    const reader = createReaderFor(getFileExt(file.name), (fields, subSource) =>
      onRow(fields, subSource, rows + 1)
    );
    while (bytes < file.size && !truncated) {
      const end = Math.min(file.size, bytes + CHUNK_SIZE);
      const chunk = new Uint8Array(await file.slice(bytes, end).arrayBuffer());
      bytes = end;
      reader.push(decoder.decode(chunk, end === file.size));
      report();
    }
    if (!truncated) reader.end();
  }
  bytes = file.size;
  report();
  ctx.postMessage({ type: 'done', truncated });
}

ctx.onmessage = ({ data }) => {
  search(data).catch((err) => {
    ctx.postMessage({ type: 'error', error: err instanceof Error ? err.message : String(err) });
  });
};
