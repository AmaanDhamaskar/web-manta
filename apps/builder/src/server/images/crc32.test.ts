// @vitest-environment node
import { describe, expect, it } from "vitest";

import { crc32 } from "./crc32";

describe("CRC-32", () => {
  it("gives the known values", () => {
    const text = (value: string) => new TextEncoder().encode(value);
    expect(crc32(new Uint8Array(0))).toBe(0);
    expect(crc32(text("123456789"))).toBe(0xcbf43926);
    expect(crc32(text("The quick brown fox jumps over the lazy dog"))).toBe(0x414fa339);
    // A PNG's IEND chunk: its type and no data.
    expect(crc32(text("IEND"))).toBe(0xae426082);
    expect(crc32(new Uint8Array(32).fill(0xff))).toBe(0xff6cab0b);
  });
});
