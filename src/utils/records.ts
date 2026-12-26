/**
 * Streaming readers: push decoded text in chunks of any size, get whole records out.
 * A record may span many lines or chunks (pretty JSON, multi-row SQL INSERT, indented XML).
 */
import {
  createRecordAssembler,
  detectDelimiter,
  parseDelimitedLine,
  uniqueHeaders,
} from './delimited';

export type RowHandler = (fields: Record<string, string>, subSource?: string) => void;

export interface RecordReader {
  push(text: string): void;
  end(): void;
}

/** A damaged file must not make a reader collect the whole file in memory. */
const MAX_PENDING_CHARS = 8 * 1024 * 1024;

function toText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

function createLineReader(onLine: (line: string) => void): RecordReader {
  let rest = '';
  return {
    push(text) {
      const lines = (rest + text).split('\n');
      rest = lines.pop() ?? '';
      if (rest.length > MAX_PENDING_CHARS) {
        lines.push(rest);
        rest = '';
      }
      for (const line of lines) onLine(line.endsWith('\r') ? line.slice(0, -1) : line);
    },
    end() {
      if (rest) onLine(rest);
      rest = '';
    },
  };
}

export function createPlainReader(onRow: RowHandler): RecordReader {
  return createLineReader((line) => {
    if (line) onRow({ النص: line });
  });
}

/** Long numbers in the first row mean the file has no header row. */
export function readHeaders(cells: string[]): { headers: string[]; isData: boolean } {
  const isData = cells.some((c) => /[\d٠-٩]{5}/.test(c));
  return { headers: uniqueHeaders(isData ? cells.map(() => '') : cells), isData };
}

export function createDelimitedReader(onRow: RowHandler, fixedDelimiter?: string): RecordReader {
  let headers: string[] | null = null;
  let delimiter = fixedDelimiter ?? ',';
  let assembler: ReturnType<typeof createRecordAssembler> | null = null;

  const onRecord = (record: string) => {
    if (!record.trim()) return;
    const cells = parseDelimitedLine(record, delimiter);
    if (!headers) {
      const first = readHeaders(cells);
      headers = first.headers;
      if (!first.isData) return;
    }
    const fields: Record<string, string> = {};
    const width = Math.max(headers.length, cells.length);
    for (let i = 0; i < width; i++) fields[headers[i] ?? `عمود_${i + 1}`] = cells[i] ?? '';
    onRow(fields);
  };

  const lines = createLineReader((line) => {
    if (!assembler) {
      if (!line.trim()) return;
      delimiter = fixedDelimiter ?? detectDelimiter(line);
      assembler = createRecordAssembler(delimiter, onRecord);
    }
    assembler.push(line);
  });

  return {
    push: lines.push,
    end() {
      lines.end();
      assembler?.end();
    },
  };
}

/** Reads JSON lines, arrays of objects, and objects that wrap such arrays, in any formatting. */
export function createJsonReader(onRow: RowHandler): RecordReader {
  let buffer = '';
  let pos = 0;
  let inString = false;
  const stack: Array<{ open: '{' | '['; start: number; hadRecords: boolean }> = [];
  /** Index in the stack of the object being collected, or -1. */
  let recordDepth = -1;

  const emit = (text: string) => {
    try {
      const obj = JSON.parse(text) as Record<string, unknown>;
      onRow(Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, toText(v)])));
    } catch {
      onRow({ السطر: text });
    }
  };

  const scan = () => {
    const token = /["{}[\]]/g;
    while (pos < buffer.length) {
      if (inString) {
        const quote = buffer.indexOf('"', pos);
        if (quote < 0) {
          // Leave trailing backslashes for the next chunk, they may escape its first quote.
          let end = buffer.length;
          while (end > pos && buffer[end - 1] === '\\') end--;
          pos = end;
          return;
        }
        let slashes = 0;
        while (quote - 1 - slashes >= pos && buffer[quote - 1 - slashes] === '\\') slashes++;
        pos = quote + 1;
        if (slashes % 2 === 0) inString = false;
        continue;
      }
      token.lastIndex = pos;
      const m = token.exec(buffer);
      if (!m) {
        pos = buffer.length;
        return;
      }
      pos = m.index + 1;
      const ch = m[0];
      if (ch === '"') inString = true;
      else if (ch === '{' || ch === '[') {
        stack.push({ open: ch, start: m.index, hadRecords: false });
        if (ch === '{' && recordDepth < 0 && stack[stack.length - 2]?.open === '[') {
          recordDepth = stack.length - 1;
        }
      } else {
        const frame = stack.pop();
        if (!frame) continue;
        if (stack.length === recordDepth) {
          emit(buffer.slice(frame.start, pos));
          recordDepth = -1;
          stack.forEach((f) => (f.hadRecords = true));
        } else if (frame.open === '{' && stack.length === 0 && !frame.hadRecords && frame.start >= 0) {
          emit(buffer.slice(frame.start, pos));
        }
      }
    }
  };

  const compact = () => {
    // Keep text from the record being read, or from a root object that is still a candidate.
    const root = stack[0];
    let keepFrom = pos;
    if (recordDepth >= 0) keepFrom = stack[recordDepth].start;
    else if (root?.open === '{' && !root.hadRecords && root.start >= 0) keepFrom = root.start;
    if (pos - keepFrom > MAX_PENDING_CHARS) {
      if (recordDepth >= 0) onRow({ السطر: buffer.slice(keepFrom, pos) });
      recordDepth = -1;
      stack.length = 0;
      inString = false;
      keepFrom = pos;
    }
    buffer = buffer.slice(keepFrom);
    pos -= keepFrom;
    stack.forEach((f) => (f.start -= keepFrom));
  };

  return {
    push(text) {
      buffer += text;
      scan();
      compact();
    },
    end() {
      if (stack.length > 0 && buffer.trim()) onRow({ السطر: buffer });
      buffer = '';
    },
  };
}

/** One JSON value per line. A line that is not valid JSON is still searched as text. */
export function createJsonLinesReader(onRow: RowHandler): RecordReader {
  return createLineReader((line) => {
    if (!line.trim()) return;
    try {
      const value = JSON.parse(line) as unknown;
      if (value && typeof value === 'object') {
        onRow(Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toText(v)])));
        return;
      }
    } catch {
      // Searched as plain text below.
    }
    onRow({ السطر: line });
  });
}

const SQL_NAME = '(?:`[^`]+`|"[^"]+"|\\[[^\\]]+\\]|[\\w$\\u0600-\\u06FF]+)';
const SQL_TABLE = `${SQL_NAME}(?:\\s*\\.\\s*${SQL_NAME})*`;
const SQL_HEADER = new RegExp(
  `(?:\\bINSERT\\s+(?:(?:OR\\s+\\w+|IGNORE|DELAYED|LOW_PRIORITY|HIGH_PRIORITY)\\s+)*(?:INTO\\s+)?|\\bREPLACE\\s+INTO\\s+)` +
    `(${SQL_TABLE})\\s*(?:\\(([^)]*)\\))?\\s*(?:OVERRIDING\\s+\\w+\\s+VALUE\\s*)?VALUES\\s*(?=\\()` +
    `|\\bCOPY\\s+(${SQL_TABLE})\\s*(?:\\(([^)]*)\\))?\\s+FROM\\s+stdin\\b[^\\n]*\\n`,
  'i'
);
/** An INSERT header is short; past this the word was only part of some text. */
const MAX_SQL_HEADER = 64 * 1024;

const cleanSqlName = (name: string) =>
  name
    .split('.')
    .map((part) => part.trim().replace(/^[`"[]|[`"\]]$/g, ''))
    .join('.');

export function createSqlReader(onRow: RowHandler): RecordReader {
  let buffer = '';
  let table = '';
  let columns: string[] = [];
  let state: 'text' | 'values' | 'copy' = 'text';
  let mysql = false;

  const emit = (values: string[]) => {
    const fields: Record<string, string> = {};
    const width = Math.max(columns.length, values.length);
    for (let i = 0; i < width; i++) fields[columns[i] || `عمود_${i + 1}`] = values[i] ?? '';
    onRow(fields, `جدول: ${table}`);
  };

  const emitText = (text: string) => {
    for (const line of text.split('\n')) if (/[\p{L}\d]/u.test(line)) onRow({ SQL: line.trim() });
  };

  /** Reads one "(...)" from `start`. Returns the index after it, or -1 when it is incomplete. */
  const readTuple = (start: number): number => {
    const values: string[] = [];
    let current = '';
    let quoted = false;
    let depth = 0;
    let i = start + 1;
    const finish = () => {
      const v = quoted ? current : current.trim();
      values.push(!quoted && v.toUpperCase() === 'NULL' ? '' : v);
      current = '';
      quoted = false;
    };
    for (; i < buffer.length; i++) {
      const ch = buffer[i];
      if (ch === "'" || ch === '"') {
        // What precedes the text (N'..', CAST(N'..') is not part of it.
        if (!quoted) current = '';
        quoted = true;
        for (i++; i < buffer.length; i++) {
          const q = buffer[i];
          if (q === ch) {
            if (buffer[i + 1] !== ch) break;
            current += ch;
            i++;
          } else if (
            q === '\\' &&
            (mysql || (buffer[i + 1] === ch && !/^\s*[,)]/.test(buffer.slice(i + 2, i + 12))))
          ) {
            i++;
            current += buffer[i] === 'n' ? '\n' : buffer[i] === 't' ? '\t' : (buffer[i] ?? '');
          } else {
            current += q;
          }
        }
        if (i >= buffer.length) return -1;
      } else if (ch === '(') {
        depth++;
        if (!quoted) current += ch;
      } else if (ch === ')') {
        if (depth === 0) {
          finish();
          emit(values);
          return i + 1;
        }
        depth--;
        if (!quoted) current += ch;
      } else if (ch === ',' && depth === 0) {
        finish();
      } else if (!quoted) {
        // After a closing quote only casts such as "AS Date" can follow; they are not data.
        current += ch;
      }
    }
    return -1;
  };

  const step = (final: boolean): boolean => {
    if (state === 'copy') {
      const nl = buffer.indexOf('\n');
      if (nl < 0 && !final) return false;
      const line = (nl < 0 ? buffer : buffer.slice(0, nl)).replace(/\r$/, '');
      buffer = nl < 0 ? '' : buffer.slice(nl + 1);
      if (line === '\\.') state = 'text';
      else if (line) emit(line.split('\t').map((v) => (v === '\\N' ? '' : v.replace(/\\\\/g, '\\'))));
      return buffer.length > 0;
    }

    const m = SQL_HEADER.exec(buffer);
    if (m) {
      emitText(buffer.slice(0, m.index));
      mysql = m[0].includes('`');
      table = cleanSqlName(m[1] ?? m[3]);
      columns = (m[2] ?? m[4] ?? '').split(',').map((c) => cleanSqlName(c)).filter(Boolean);
      state = m[1] ? 'values' : 'copy';
      buffer = buffer.slice(m.index + m[0].length);
      return buffer.length > 0;
    }
    // Keep a header that may continue in the next chunk, else the last partial line.
    let keep = final ? buffer.length : buffer.lastIndexOf('\n') + 1;
    if (!final) {
      const word = buffer.slice(-MAX_SQL_HEADER).search(/\b(?:INSERT|REPLACE|COPY)\b(?![\s\S]*\b(?:INSERT|REPLACE|COPY)\b)/i);
      if (word >= 0) keep = Math.min(keep, Math.max(0, buffer.length - MAX_SQL_HEADER) + word);
      if (buffer.length - keep > MAX_PENDING_CHARS) keep = buffer.length;
    }
    emitText(buffer.slice(0, keep));
    buffer = buffer.slice(keep);
    return false;
  };

  const readValues = (final: boolean) => {
    let pos = 0;
    while (state === 'values') {
      while (pos < buffer.length && /[\s,]/.test(buffer[pos])) pos++;
      if (pos >= buffer.length) break;
      if (buffer[pos] !== '(') {
        state = 'text';
        break;
      }
      const next = readTuple(pos);
      if (next < 0) {
        // An unclosed quote: leave this statement and look for the next one.
        if (final || buffer.length - pos > MAX_PENDING_CHARS) state = 'text';
        break;
      }
      pos = next;
    }
    buffer = buffer.slice(pos);
  };

  const run = (final: boolean) => {
    for (;;) {
      if (state === 'values') {
        readValues(final);
        if (state === 'values') return;
      }
      if (!step(final)) return;
    }
  };

  return {
    push(text) {
      buffer += text;
      run(false);
    },
    end() {
      run(true);
    },
  };
}

const XML_NAME = '[A-Za-z_\\u0600-\\u06FF][\\w:.\\-\\u0600-\\u06FF]*';
const XML_TOKEN = new RegExp(
  `<!--[\\s\\S]*?-->|<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|<\\?[\\s\\S]*?\\?>|<![A-Za-z][^>]*>` +
    `|<(/?)(${XML_NAME})((?:"[^"]*"|'[^']*'|[^>"'])*?)(/?)>`,
  'g'
);
/** Past this an unclosed "<" is treated as a stray character. */
const MAX_XML_TOKEN = 1024 * 1024;
const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeXml(text: string): string {
  return text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (whole, hex, dec, name) => {
    if (name) return XML_ENTITIES[name] ?? whole;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/** An element whose children hold plain text is a record; so is one that only has attributes. */
export function createXmlReader(onRow: RowHandler): RecordReader {
  const MAX_FIELDS = 200;
  let buffer = '';
  interface Frame {
    name: string;
    text: string;
    hasChildren: boolean;
    attributes: Record<string, string>;
    fields: Record<string, string>;
    count: number;
  }
  const root = (): Frame => ({ name: 'XML', text: '', hasChildren: false, attributes: {}, fields: {}, count: 0 });
  let stack: Frame[] = [root()];

  const addField = (frame: Frame, name: string, value: string) => {
    let key = name;
    for (let n = 2; key in frame.fields; n++) key = `${name}_${n}`;
    frame.fields[key] = value;
    if (++frame.count >= MAX_FIELDS) flush(frame);
  };

  const flush = (frame: Frame) => {
    if (frame.count > 0) onRow({ ...frame.attributes, ...frame.fields }, `XML: ${frame.name}`);
    frame.fields = {};
    frame.count = 0;
  };

  const close = () => {
    const frame = stack.pop()!;
    const parent = stack[stack.length - 1];
    const text = decodeXml(frame.text).trim();
    if (frame.hasChildren) {
      flush(frame);
      return;
    }
    if (text) {
      addField(parent, frame.name, text);
      Object.entries(frame.attributes).forEach(([k, v]) => addField(parent, `${frame.name}@${k}`, v));
    } else if (Object.keys(frame.attributes).length > 0) {
      onRow(frame.attributes, `XML: ${frame.name}`);
    }
  };

  const scan = (final: boolean) => {
    XML_TOKEN.lastIndex = 0;
    let last = 0;
    for (let m = XML_TOKEN.exec(buffer); m; m = XML_TOKEN.exec(buffer)) {
      // A comment or tag cut by the chunk border: its inside must not be read as tags.
      const cut = buffer.slice(last, m.index).search(/<[!?/A-Za-z_\u0600-\u06FF]/);
      if (cut >= 0 && !final && buffer.length - last - cut < MAX_XML_TOKEN) break;
      const top = stack[stack.length - 1];
      top.text += buffer.slice(last, m.index);
      last = XML_TOKEN.lastIndex;
      if (m[1] !== undefined) top.text += m[1].replace(/&/g, '&amp;');
      if (!m[3]) continue;
      if (m[2]) {
        // Close up to the matching element, so one missing end tag does not break the rest.
        const at = stack.findLastIndex((f, i) => i > 0 && f.name === m[3]);
        while (at > 0 && stack.length > at) close();
        continue;
      }
      top.hasChildren = true;
      top.text = '';
      const attributes: Record<string, string> = {};
      for (const a of m[4].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        if (!a[1].startsWith('xmlns')) attributes[a[1]] = decodeXml(a[2] ?? a[3]);
      }
      stack.push({ ...root(), name: m[3], attributes });
      if (m[5]) close();
    }
    buffer = buffer.slice(last);
    if (buffer.length > MAX_PENDING_CHARS) {
      onRow({ XML: buffer });
      buffer = '';
    }
  };

  return {
    push(text) {
      buffer += text;
      scan(false);
    },
    end() {
      scan(true);
      while (stack.length > 1) close();
      flush(stack[0]);
      if (buffer.trim()) onRow({ XML: buffer.trim() });
      stack = [root()];
      buffer = '';
    },
  };
}

export function createReaderFor(ext: string, onRow: RowHandler): RecordReader {
  switch (ext) {
    case 'csv':
      return createDelimitedReader(onRow);
    case 'tsv':
      return createDelimitedReader(onRow, '\t');
    case 'psv':
      return createDelimitedReader(onRow, '|');
    case 'json':
      return createJsonReader(onRow);
    case 'jsonl':
    case 'ndjson':
      return createJsonLinesReader(onRow);
    case 'sql':
      return createSqlReader(onRow);
    case 'xml':
      return createXmlReader(onRow);
    default:
      return createPlainReader(onRow);
  }
}
