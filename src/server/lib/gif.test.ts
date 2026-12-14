import { describe, expect, it } from "vitest";
import { assembleGif, frame, imageData, lzwEncode } from "./gif";

/** A plain GIF LZW decoder that widens codes the way browsers do, to check the encoder against. */
function lzwDecode(data: Uint8Array, minCodeSize = 8): number[] {
  const clear = 1 << minCodeSize;
  const end = clear + 1;
  let size = minCodeSize + 1;
  let dict: number[][] = [];
  const resetDict = () => {
    dict = Array.from({ length: clear + 2 }, (_, i) => (i < clear ? [i] : []));
    size = minCodeSize + 1;
  };
  resetDict();
  const out: number[] = [];
  let bitPos = 0;
  let prev: number[] | null = null;
  const read = () => {
    let code = 0;
    for (let i = 0; i < size; i++, bitPos++) code |= ((data[bitPos >> 3]! >> (bitPos & 7)) & 1) << i;
    return code;
  };
  for (;;) {
    const code = read();
    if (code === clear) {
      resetDict();
      prev = null;
      continue;
    }
    if (code === end) break;
    let entry: number[];
    if (code < dict.length) entry = dict[code]!;
    else if (prev && code === dict.length) entry = [...prev, prev[0]!];
    else throw new Error(`bad code ${code}`);
    out.push(...entry);
    if (prev) {
      if (dict.length < 4096) dict.push([...prev, entry[0]!]);
      if (dict.length === 1 << size && size < 12) size++;
    }
    prev = entry;
  }
  return out;
}

describe("GIF encoder", () => {
  it("compresses pixels so a decoder gets them back exactly, through table resets", () => {
    let seed = 7;
    const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % 256;
    const cases = [
      new Uint8Array(0),
      new Uint8Array([5]),
      new Uint8Array(70_000).fill(3),
      Uint8Array.from({ length: 30_000 }, rand),
      Uint8Array.from({ length: 50_000 }, (_, i) => (i % 97 < 40 ? 1 : (i * 7) % 16)),
    ];
    for (const pixels of cases) expect(lzwDecode(lzwEncode(pixels))).toEqual([...pixels]);
  });

  it("writes a GIF89a that plays once: header, palette, frames, trailer, no loop block", () => {
    const px = new Uint8Array(4 * 3).fill(1);
    const gif = assembleGif(4, 3, [[255, 255, 255], [0, 0, 0]], [frame({ left: 0, top: 0, width: 4, height: 3 }, 100, imageData(px))]);
    expect(new TextDecoder().decode(gif.subarray(0, 6))).toBe("GIF89a");
    expect(gif[6]! | (gif[7]! << 8)).toBe(4);
    expect(gif[8]! | (gif[9]! << 8)).toBe(3);
    expect(gif[gif.length - 1]).toBe(0x3b);
    expect(new TextDecoder("latin1").decode(gif)).not.toContain("NETSCAPE2.0");
  });
});
