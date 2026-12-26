// Zero-RAM streaming Web Worker for CSV, TSV, PSV, JSONL, SQL dumps, XML, and TXT/LOG files

export type WorkerQueryMode = 'any' | 'all' | 'exact' | 'compact';

export interface SearchJobPayload {
  type: 'search';
  jobId: string;
  fileId: string;
  fileName: string;
  relativePath: string;
  file: File;
  query: string;
  mode: WorkerQueryMode;
  columnFilter?: string;
  maxHits: number;
}

export interface CancelPayload {
  type: 'cancel';
  jobId?: string;
}

export type WorkerInboundMessage = SearchJobPayload | CancelPayload;

export interface WorkerHit {
  id: string;
  fileId: string;
  fileName: string;
  relativePath: string;
  subSource?: string;
  rowNumber: number;
  matchedColumn: string;
  rawLine: string;
  fields: Record<string, string>;
}

const CHUNK_SIZE = 4 * 1024 * 1024; // 4 MB streaming chunks -> constant low RAM even on multi-GB files
const PROGRESS_INTERVAL_MS = 120;

const ctx = self as unknown as {
  postMessage: (msg: unknown) => void;
  onmessage: ((ev: MessageEvent<WorkerInboundMessage>) => void) | null;
};

let cancelledJobs = new Set<string>();

function normalizeArabic(input: string): string {
  return (input || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي');
}

function compactDigits(input: string): string {
  return (input || '').replace(/[\s\-_()/\\.+]/g, '').toLowerCase();
}

function detectDelimiter(headerLine: string): string {
  const candidates = [',', '\t', ';', '|'];
  let best = ',';
  let bestCount = -1;
  for (const delim of candidates) {
    const count = headerLine.split(delim).length - 1;
    if (count > bestCount) {
      bestCount = count;
      best = delim;
    }
  }
  return bestCount > 0 ? best : ',';
}

function parseDelimitedLine(line: string, delimiter: string): string[] {
  if (!line.includes('"')) {
    return line.split(delimiter).map((v) => v.trim());
  }
  const out: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current.trim());
  return out;
}

/** Parse SQL tuple values inside parentheses: 'foo', 123, 'it''s', NULL */
function parseSqlValues(tupleContent: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < tupleContent.length; i++) {
    const ch = tupleContent[i];
    if (inSingle) {
      if (ch === '\\' && i + 1 < tupleContent.length) {
        cur += tupleContent[++i];
      } else if (ch === "'") {
        if (tupleContent[i + 1] === "'") {
          cur += "'";
          i++;
        } else {
          inSingle = false;
        }
      } else {
        cur += ch;
      }
    } else if (inDouble) {
      if (ch === '\\' && i + 1 < tupleContent.length) {
        cur += tupleContent[++i];
      } else if (ch === '"') {
        inDouble = false;
      } else {
        cur += ch;
      }
    } else if (ch === "'") {
      inSingle = true;
    } else if (ch === '"') {
      inDouble = true;
    } else if (ch === ',') {
      const t = cur.trim();
      out.push(t.toUpperCase() === 'NULL' ? '' : t);
      cur = '';
    } else {
      cur += ch;
    }
  }
  const t = cur.trim();
  out.push(t.toUpperCase() === 'NULL' ? '' : t);
  return out;
}

function parseSqlInsertLine(line: string): { table: string; fields: Record<string, string> } | null {
  const match = line.match(
    /^\s*INSERT\s+(?:OR\s+\w+\s+|IGNORE\s+)?INTO\s+[`"[\]]?([\w.\u0600-\u06FF]+)[`"[\]]?\s*(?:\(([^)]+)\))?\s*VALUES\s*\((.+)\)\s*;?\s*$/i
  );
  if (!match) return null;
  const table = match[1];
  const cols = match[2]
    ? match[2].split(',').map((c) => c.trim().replace(/^[`"[\]]+|[`"[\]]+$/g, ''))
    : [];
  const vals = parseSqlValues(match[3]);
  const fields: Record<string, string> = {};
  const maxLen = Math.max(cols.length, vals.length);
  for (let i = 0; i < maxLen; i++) {
    fields[cols[i] || `عمود_${i + 1}`] = vals[i] ?? '';
  }
  return { table, fields };
}

function parseSimpleXmlLine(line: string): Record<string, string> | null {
  const fields: Record<string, string> = {};
  const tagRegex = /<([A-Za-z0-9_:\-\u0600-\u06FF]+)(?:\s[^>]*)?>([^<]+)<\/\1>/g;
  let m: RegExpExecArray | null;
  let found = 0;
  while ((m = tagRegex.exec(line)) !== null) {
    fields[m[1]] = m[2].trim();
    found++;
  }
  return found > 0 ? fields : null;
}

function prepareTerms(query: string, mode: WorkerQueryMode): string[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  if (mode === 'exact') {
    return [normalizeArabic(trimmed)];
  }
  if (mode === 'compact') {
    const c = compactDigits(trimmed);
    return c ? [c] : [];
  }
  const parts = trimmed
    .split(/\s+(?:OR|or|أو)\s+|\s+/)
    .map((p) => normalizeArabic(p.trim()))
    .filter(Boolean);
  return parts.length > 0 ? parts : [normalizeArabic(trimmed)];
}

function lineMatches(
  rawLine: string,
  terms: string[],
  mode: WorkerQueryMode
): boolean {
  if (terms.length === 0) return false;
  if (mode === 'compact') {
    return compactDigits(rawLine).includes(terms[0]);
  }
  const haystack = normalizeArabic(rawLine);
  if (mode === 'exact') return haystack.includes(terms[0]);
  if (mode === 'all') return terms.every((t) => haystack.includes(t));
  return terms.some((t) => haystack.includes(t));
}

function findMatchedColumn(
  fields: Record<string, string>,
  terms: string[],
  mode: WorkerQueryMode
): string {
  for (const [col, val] of Object.entries(fields)) {
    const hay = mode === 'compact' ? compactDigits(val) : normalizeArabic(val);
    if (terms.some((t) => hay.includes(t))) {
      return col;
    }
  }
  return Object.keys(fields)[0] || 'السطر الكامل';
}

function parseLineToFields(
  rawLine: string,
  isJsonLike: boolean,
  isSql: boolean,
  isXml: boolean,
  headers: string[],
  delimiter: string
): { fields: Record<string, string>; subSource?: string } {
  if (isSql) {
    const parsed = parseSqlInsertLine(rawLine);
    if (parsed) {
      return { fields: parsed.fields, subSource: `جدول: ${parsed.table}` };
    }
    return { fields: { SQL: rawLine } };
  }

  if (isXml) {
    const parsed = parseSimpleXmlLine(rawLine);
    if (parsed) {
      return { fields: parsed, subSource: 'XML' };
    }
    return { fields: { XML: rawLine } };
  }

  if (isJsonLike) {
    try {
      const cleaned = rawLine.trim().replace(/,$/, '');
      const obj = JSON.parse(cleaned);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        const fields: Record<string, string> = {};
        for (const [k, v] of Object.entries(obj)) {
          fields[k] = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
        }
        return { fields };
      }
    } catch {
      // fall through
    }
    return { fields: { السطر: rawLine } };
  }

  if (headers.length > 0) {
    const vals = parseDelimitedLine(rawLine, delimiter);
    const fields: Record<string, string> = {};
    const maxLen = Math.max(headers.length, vals.length);
    for (let i = 0; i < maxLen; i++) {
      const key = headers[i] || `عمود_${i + 1}`;
      fields[key] = vals[i] ?? '';
    }
    return { fields };
  }

  return { fields: { النص: rawLine } };
}

async function runSearchJob(job: SearchJobPayload) {
  const { jobId, fileId, fileName, relativePath, file, query, mode, columnFilter, maxHits } = job;
  const terms = prepareTerms(query, mode);
  if (terms.length === 0) {
    ctx.postMessage({ type: 'file_done', jobId, fileId, rowsScanned: 0, bytesRead: file.size, hitsCount: 0 });
    return;
  }

  const lowerName = fileName.toLowerCase();
  const isJsonLike = lowerName.endsWith('.jsonl') || lowerName.endsWith('.ndjson') || lowerName.endsWith('.json');
  const isSql = lowerName.endsWith('.sql');
  const isXml = lowerName.endsWith('.xml');
  const isDelimited =
    lowerName.endsWith('.csv') || lowerName.endsWith('.tsv') || lowerName.endsWith('.psv');

  const normColFilter = columnFilter ? normalizeArabic(columnFilter.trim()) : '';

  const decoder = new TextDecoder('utf-8', { fatal: false });
  const totalBytes = file.size;
  let offset = 0;
  let leftover = '';
  let rowNumber = 0;
  let headers: string[] = [];
  let delimiter = lowerName.endsWith('.tsv') ? '\t' : ',';
  let hitsBatch: WorkerHit[] = [];
  let hitsCount = 0;
  let lastProgressAt = performance.now();
  let lastReportedBytes = 0;
  let lastReportedRows = 0;

  const flushHits = () => {
    if (hitsBatch.length > 0) {
      ctx.postMessage({ type: 'hits', jobId, fileId, hits: hitsBatch });
      hitsBatch = [];
    }
  };

  const reportProgress = (force = false) => {
    const now = performance.now();
    if (!force && now - lastProgressAt < PROGRESS_INTERVAL_MS) return;
    const deltaBytes = offset - lastReportedBytes;
    const deltaRows = rowNumber - lastReportedRows;
    lastProgressAt = now;
    lastReportedBytes = offset;
    lastReportedRows = rowNumber;
    ctx.postMessage({
      type: 'progress',
      jobId,
      fileId,
      deltaBytes,
      deltaRows,
      bytesRead: offset,
      totalBytes,
      rowsScanned: rowNumber,
    });
  };

  const processLine = (raw: string) => {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (!line) return;

    const cleanLine = rowNumber === 0 && line.charCodeAt(0) === 0xfeff ? line.slice(1) : line;

    if (isDelimited && rowNumber === 0 && !isJsonLike) {
      delimiter = lowerName.endsWith('.tsv') ? '\t' : detectDelimiter(cleanLine);
      headers = parseDelimitedLine(cleanLine, delimiter).map((h, i) => h || `عمود_${i + 1}`);
      rowNumber++;
      return;
    }

    rowNumber++;

    if (hitsCount >= maxHits) return;

    // Ultra-fast raw line pre-filter BEFORE any structured parsing
    if (!lineMatches(cleanLine, terms, mode)) return;

    const { fields, subSource } = parseLineToFields(cleanLine, isJsonLike, isSql, isXml, headers, delimiter);

    if (normColFilter) {
      const targetEntries = Object.entries(fields).filter(([col]) =>
        normalizeArabic(col).includes(normColFilter)
      );
      if (targetEntries.length === 0) return;
      if (!targetEntries.some(([, val]) => lineMatches(val, terms, mode))) return;
    }

    const matchedColumn = findMatchedColumn(fields, terms, mode);
    hitsCount++;
    hitsBatch.push({
      id: `${fileId}-${rowNumber}`,
      fileId,
      fileName,
      relativePath,
      subSource,
      rowNumber,
      matchedColumn,
      rawLine: cleanLine.length > 600 ? `${cleanLine.slice(0, 600)}…` : cleanLine,
      fields,
    });

    if (hitsBatch.length >= 25) flushHits();
  };

  while (offset < totalBytes) {
    if (cancelledJobs.has(jobId)) {
      flushHits();
      reportProgress(true);
      ctx.postMessage({ type: 'file_done', jobId, fileId, rowsScanned: rowNumber, bytesRead: offset, hitsCount, cancelled: true });
      return;
    }

    if (hitsCount >= maxHits) {
      const remaining = totalBytes - offset;
      offset = totalBytes;
      ctx.postMessage({
        type: 'progress',
        jobId,
        fileId,
        deltaBytes: remaining,
        deltaRows: 0,
        bytesRead: offset,
        totalBytes,
        rowsScanned: rowNumber,
      });
      break;
    }

    const end = Math.min(totalBytes, offset + CHUNK_SIZE);
    const buffer = await file.slice(offset, end).arrayBuffer();
    offset = end;

    const chunkText = decoder.decode(buffer, { stream: end < totalBytes });
    const combined = leftover + chunkText;
    const lines = combined.split('\n');
    leftover = end < totalBytes ? lines.pop() ?? '' : '';

    for (let i = 0; i < lines.length; i++) {
      processLine(lines[i]);
      if (hitsCount >= maxHits) break;
    }

    flushHits();
    reportProgress(false);
  }

  if (leftover && hitsCount < maxHits) {
    processLine(leftover);
  }

  flushHits();
  reportProgress(true);
  ctx.postMessage({
    type: 'file_done',
    jobId,
    fileId,
    rowsScanned: rowNumber,
    bytesRead: offset,
    hitsCount,
  });
}

ctx.onmessage = (event: MessageEvent<WorkerInboundMessage>) => {
  const msg = event.data;
  if (msg.type === 'cancel') {
    if (msg.jobId) cancelledJobs.add(msg.jobId);
    else cancelledJobs.clear();
    return;
  }
  if (msg.type === 'search') {
    cancelledJobs.delete(msg.jobId);
    runSearchJob(msg).catch((err) => {
      ctx.postMessage({
        type: 'file_error',
        jobId: msg.jobId,
        fileId: msg.fileId,
        fileName: msg.fileName,
        error: err instanceof Error ? err.message : 'تعذرت قراءة الملف',
      });
    });
  }
};
