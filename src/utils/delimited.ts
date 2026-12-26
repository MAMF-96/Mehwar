/** Shared CSV/TSV reading for the importer (whole text) and the big-file worker (streamed lines). */

const MAX_RECORD_LINES = 50;

export function detectDelimiter(headerLine: string): string {
  let best = ',';
  let bestCount = 0;
  for (const delim of ['\t', ',', ';', '|']) {
    const count = headerLine.split(delim).length - 1;
    if (count > bestCount) {
      bestCount = count;
      best = delim;
    }
  }
  return best;
}

export function parseDelimitedLine(line: string, delimiter: string): string[] {
  if (!line.includes('"')) return line.split(delimiter).map((v) => v.trim());
  const out: string[] = [];
  let current = '';
  let inQuotes = false;
  let closed = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch !== '"') current += ch;
      else if (line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = false;
        closed = true;
      }
    } else if (ch === delimiter) {
      out.push(current.trim());
      current = '';
      closed = false;
    } else if (ch === '"' && !closed && !current.trim()) {
      // A quote only opens a field at its start: 5" screen is plain text.
      inQuotes = true;
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current.trim());
  return out;
}

/** Does a quoted field still wait for its closing quote at the end of this line? */
function endsInsideQuotes(line: string, open: boolean, delimiter: string): boolean {
  let i = 0;
  for (;;) {
    const q = line.indexOf('"', i);
    if (q < 0) return open;
    if (open) {
      if (line[q + 1] === '"') {
        i = q + 2;
        continue;
      }
      open = false;
    } else {
      let k = q - 1;
      while (k >= 0 && line[k] === ' ') k--;
      open = k < 0 || line[k] === delimiter;
    }
    i = q + 1;
  }
}

/** Joins physical lines into records, so a line break inside quotes does not split a row. */
export function createRecordAssembler(delimiter: string, onRecord: (record: string) => void) {
  let buffer: string[] = [];
  let open = false;

  // An unclosed quote must not swallow the file: give up on it and re-read the rest normally.
  const giveUp = () => {
    const [first, ...rest] = buffer;
    buffer = [];
    open = false;
    onRecord(first);
    rest.forEach(push);
  };

  function push(line: string) {
    if (!open && !line.includes('"')) {
      onRecord(line);
      return;
    }
    buffer.push(line);
    open = endsInsideQuotes(line, open, delimiter);
    if (!open) {
      const record = buffer.join('\n');
      buffer = [];
      onRecord(record);
    } else if (buffer.length > MAX_RECORD_LINES) {
      giveUp();
    }
  }

  return {
    push,
    /** Inside a quoted field that goes on in the next line */
    isOpen: () => open,
    end() {
      while (buffer.length > 0) giveUp();
    },
  };
}

/** Name blank headers and number repeated ones, so no column overwrites another. */
export function uniqueHeaders(raw: string[]): string[] {
  const used = new Set<string>();
  return raw.map((h, i) => {
    const base = h.trim() || `عمود_${i + 1}`;
    let name = base;
    for (let n = 2; used.has(name); n++) name = `${base}_${n}`;
    used.add(name);
    return name;
  });
}
