// Reading numbers out of bytes that came from outside (an upload). Every read
// is bounds-checked and gives `undefined` past the end, so a reader built on
// these can never read outside what it was given, whatever a header declares.

export type Bytes = Uint8Array;

export function u8(data: Bytes, at: number): number | undefined {
  return at >= 0 && at < data.length ? data[at] : undefined;
}

const fits = (data: Bytes, at: number, size: number): boolean =>
  Number.isSafeInteger(at) && at >= 0 && at + size <= data.length;

export function u16be(data: Bytes, at: number): number | undefined {
  if (!fits(data, at, 2)) return undefined;
  return ((data[at] as number) << 8) | (data[at + 1] as number);
}

export function u16le(data: Bytes, at: number): number | undefined {
  if (!fits(data, at, 2)) return undefined;
  return (data[at] as number) | ((data[at + 1] as number) << 8);
}

export function u24le(data: Bytes, at: number): number | undefined {
  if (!fits(data, at, 3)) return undefined;
  return (data[at] as number) | ((data[at + 1] as number) << 8) | ((data[at + 2] as number) << 16);
}

export function u32be(data: Bytes, at: number): number | undefined {
  if (!fits(data, at, 4)) return undefined;
  return (
    (data[at] as number) * 0x1000000 +
    (((data[at + 1] as number) << 16) | ((data[at + 2] as number) << 8) | (data[at + 3] as number))
  );
}

export function u32le(data: Bytes, at: number): number | undefined {
  if (!fits(data, at, 4)) return undefined;
  return (
    (data[at + 3] as number) * 0x1000000 +
    (((data[at + 2] as number) << 16) | ((data[at + 1] as number) << 8) | (data[at] as number))
  );
}

/** `size` bytes at `at` read as Latin-1 text, or undefined past the end. */
export function ascii(data: Bytes, at: number, size: number): string | undefined {
  if (!fits(data, at, size)) return undefined;
  let text = "";
  for (let index = at; index < at + size; index += 1) {
    text += String.fromCharCode(data[index] as number);
  }
  return text;
}

/** Whether the bytes at `at` are exactly `expected`. */
export function startsWith(data: Bytes, expected: readonly number[], at = 0): boolean {
  if (!fits(data, at, expected.length)) return false;
  return expected.every((byte, index) => data[at + index] === byte);
}
