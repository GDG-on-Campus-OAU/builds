import { describe, expect, it } from "vitest";
import { countdownOptions, COUNTDOWN_DEFAULTS, renderCountdown, timeLeft } from "./countdown";

const query = (q: Record<string, string>) => (name: string) => q[name];
/** Counts the images in a GIF by walking its blocks. */
const frames = (gif: Uint8Array) => {
  let at = 13 + 768;
  let n = 0;
  const skipBlocks = () => {
    while (gif[at]! !== 0) at += gif[at]! + 1;
    at += 1;
  };
  for (;;) {
    const kind = gif[at]!;
    if (kind === 0x3b) return n;
    if (kind === 0x21) {
      at += 2;
      skipBlocks();
    } else if (kind === 0x2c) {
      n++;
      at += 10 + 1;
      skipBlocks();
    } else throw new Error(`unexpected block ${kind} at ${at}`);
  }
};

describe("countdown", () => {
  const deadline = Date.parse("2026-12-15T22:59:00Z");

  it("works out the time left from the absolute deadline, rounding seconds up", () => {
    expect(timeLeft(deadline, deadline - (86_400 + 3 * 3600 + 4 * 60 + 5) * 1000)).toEqual({ days: 1, hours: 3, minutes: 4, seconds: 5, total: 97_445 });
    expect(timeLeft(deadline, deadline - 500).seconds).toBe(1);
    expect(timeLeft(deadline, deadline).total).toBe(0);
    expect(timeLeft(deadline, deadline + 60_000).total).toBe(0);
  });

  it("only accepts options in range, so strangers can't make endless variants", () => {
    expect(countdownOptions(query({}))).toEqual(COUNTDOWN_DEFAULTS);
    expect(countdownOptions(query({ w: "99999", scale: "9" }))).toMatchObject({ width: 640, scale: 2 });
    expect(countdownOptions(query({ w: "511" }))).toMatchObject({ width: 520 });
    expect(countdownOptions(query({ w: "1" }))).toMatchObject({ width: 240 });
    expect(countdownOptions(query({ theme: "dark", labels: "0", sep: "0", expired: "closed", bg: "00ff00", ink: "red" }))).toMatchObject({
      theme: "dark",
      labels: false,
      separators: false,
      expired: "closed",
      colors: { bg: [0, 255, 0], ink: undefined },
    });
  });

  it("ticks for a minute, then stops on its last frame", () => {
    const { gif, width } = renderCountdown(deadline, deadline - 3 * 86_400_000, COUNTDOWN_DEFAULTS);
    expect(new TextDecoder().decode(gif.subarray(0, 6))).toBe("GIF89a");
    expect(gif[6]! | (gif[7]! << 8)).toBe(width * 2);
    expect(frames(gif)).toBe(60);
  });

  it("stops at the deadline and shows the expired state", () => {
    expect(frames(renderCountdown(deadline, deadline - 10_000, COUNTDOWN_DEFAULTS).gif)).toBe(11);
    expect(frames(renderCountdown(deadline, deadline + 5_000, COUNTDOWN_DEFAULTS).gif)).toBe(1);
    expect(frames(renderCountdown(deadline, deadline + 5_000, { ...COUNTDOWN_DEFAULTS, expired: "closed" }).gif)).toBe(1);
  });

  it("draws the same picture for the same moment, from memory the second time", () => {
    const a = renderCountdown(deadline, deadline - 4_000_000, { ...COUNTDOWN_DEFAULTS, theme: "dark" }).gif;
    const b = renderCountdown(deadline, deadline - 4_000_000, { ...COUNTDOWN_DEFAULTS, theme: "dark" }).gif;
    expect(b).toEqual(a);
  });
});
