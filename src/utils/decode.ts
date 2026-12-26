/**
 * Decode text files whose encoding is unknown. Arabic Excel exports are often
 * windows-1256 or UTF-16; reading those as UTF-8 silently loses every Arabic letter.
 */
export function createTextDecoder(): { decode: (bytes: Uint8Array, last: boolean) => string } {
  let decoder: TextDecoder | null = null;
  let settled = false;

  return {
    decode(bytes, last) {
      if (!decoder) {
        const [a, b] = bytes;
        const utf16 = a === 0xff && b === 0xfe ? 'utf-16le' : a === 0xfe && b === 0xff ? 'utf-16be' : null;
        decoder = new TextDecoder(utf16 ?? 'utf-8');
        settled = utf16 !== null;
      }
      if (!settled && bytes.some((byte) => byte > 127)) {
        settled = true;
        const sample = new TextDecoder('utf-8').decode(bytes, { stream: true });
        const broken = sample.match(/\uFFFD/g)?.length ?? 0;
        const nonAscii = sample.match(/[\u0080-\uFFFF]/g)?.length ?? 0;
        // One damaged byte in a UTF-8 file is normal; mostly damaged means it was never UTF-8.
        if (broken > nonAscii * 0.1) decoder = new TextDecoder('windows-1256');
      }
      return decoder.decode(bytes, { stream: !last });
    },
  };
}

export function decodeText(buffer: ArrayBuffer): string {
  return createTextDecoder().decode(new Uint8Array(buffer), true);
}
