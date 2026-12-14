/**
 * A small GIF89a encoder: one 256-colour palette, LZW-compressed frames, played once (no loop block).
 * Used for images email clients must show without JavaScript, like the deadline countdown. No dependency (DATA-1).
 */

export type Rgb = readonly [number, number, number];

/** A rectangle of the image; pixels are palette indexes, row by row. */
export type Rect = { left: number; top: number; width: number; height: number };

class Bytes {
  private buf: Uint8Array;
  length = 0;

  constructor(size = 4096) {
    this.buf = new Uint8Array(size);
  }

  private room(n: number) {
    if (this.length + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.length + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.length));
    this.buf = next;
  }

  byte(v: number) {
    this.room(1);
    this.buf[this.length++] = v & 0xff;
  }

  u16(v: number) {
    this.byte(v);
    this.byte(v >> 8);
  }

  bytes(v: ArrayLike<number>) {
    this.room(v.length);
    this.buf.set(v, this.length);
    this.length += v.length;
  }

  result(): Uint8Array {
    return this.buf.slice(0, this.length);
  }
}

/**
 * The code table, keyed by (prefix code << 8 | next pixel). Shared by every call (this function never awaits,
 * so two calls can't interleave) and reset by clearing only the keys it set.
 */
const TABLE = new Uint16Array(4096 * 256);
const USED = new Int32Array(4096);

/**
 * LZW as GIF uses it: variable code width from minCodeSize + 1 up to 12 bits, packed least significant bit first.
 * Returns the raw code stream (not yet split into sub-blocks).
 */
export function lzwEncode(pixels: Uint8Array, minCodeSize = 8): Uint8Array {
  const clear = 1 << minCodeSize;
  const end = clear + 1;
  const out = new Bytes(Math.max(256, pixels.length >> 2));
  let acc = 0;
  let bits = 0;
  const emit = (code: number, size: number) => {
    acc |= code << bits;
    bits += size;
    while (bits >= 8) {
      out.byte(acc & 0xff);
      acc >>>= 8;
      bits -= 8;
    }
  };

  let size = minCodeSize + 1;
  let next = end + 1;
  let used = 0;
  const reset = () => {
    for (let i = 0; i < used; i++) TABLE[USED[i]!] = 0;
    used = 0;
  };

  emit(clear, size);
  if (pixels.length > 0) {
    let prefix = pixels[0]!;
    for (let i = 1; i < pixels.length; i++) {
      const k = pixels[i]!;
      const key = (prefix << 8) | k;
      const found = TABLE[key]!;
      if (found !== 0) {
        prefix = found;
        continue;
      }
      emit(prefix, size);
      if (next === 4096) {
        emit(clear, size);
        reset();
        size = minCodeSize + 1;
        next = end + 1;
      } else {
        if (next >= 1 << size) size += 1;
        TABLE[key] = next++;
        USED[used++] = key;
      }
      prefix = k;
    }
    emit(prefix, size);
    // Decoders add a table entry for that last code and widen their codes when the table reaches the next power
    // of two, so the end code must be written at the width they will read it with.
    if (next >= 1 << size && size < 12) size += 1;
  }
  emit(end, size);
  reset();
  if (bits > 0) out.byte(acc & 0xff);
  return out.result();
}

/** A frame's compressed pixels: minimum code size, LZW data in sub-blocks of at most 255 bytes, then a terminator. */
export function imageData(pixels: Uint8Array): Uint8Array {
  const data = lzwEncode(pixels, 8);
  const out = new Bytes(data.length + Math.ceil(data.length / 255) + 3);
  out.byte(8);
  for (let i = 0; i < data.length; i += 255) {
    const block = data.subarray(i, Math.min(i + 255, data.length));
    out.byte(block.length);
    out.bytes(block);
  }
  out.byte(0x00);
  return out.result();
}

/** One frame: graphic control (delay, keep previous pixels), image descriptor, then data from imageData(). */
export function frame(rect: Rect, delayCs: number, data: Uint8Array): Uint8Array {
  const out = new Bytes(data.length + 20);
  out.bytes([0x21, 0xf9, 0x04, 0x04]);
  out.u16(delayCs);
  out.bytes([0x00, 0x00]);
  out.byte(0x2c);
  out.u16(rect.left);
  out.u16(rect.top);
  out.u16(rect.width);
  out.u16(rect.height);
  out.byte(0x00);
  out.bytes(data);
  return out.result();
}

/** Joins a header, frames and the trailer into one GIF file. No loop block, so it plays once and stays on the last frame. */
export function assembleGif(width: number, height: number, palette: readonly Rgb[], frames: readonly Uint8Array[]): Uint8Array {
  if (palette.length > 256) throw new RangeError("a GIF palette holds at most 256 colours");
  let total = 13 + 768 + 1;
  for (const f of frames) total += f.length;
  const out = new Bytes(total);
  out.bytes([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
  out.u16(width);
  out.u16(height);
  out.bytes([0xf7, 0x00, 0x00]);
  for (let i = 0; i < 256; i++) {
    const [r, g, b] = palette[i] ?? [0, 0, 0];
    out.bytes([r, g, b]);
  }
  for (const f of frames) out.bytes(f);
  out.byte(0x3b);
  return out.result();
}
