import { describe, expect, it } from "vitest";
import { cleanMarkInput, judgeLabel, placesOf, type ResultRow } from "./judging";

const row = (id: string, average: number | null): ResultRow => ({
  id,
  teamName: id,
  projectName: id,
  liveUrl: "https://example.com",
  average,
  criteriaAverage: {},
  judgeCount: average === null ? 0 : 1,
  spread: 0,
  scores: [],
});

describe("placesOf", () => {
  it("gives 1st, 2nd and 3rd from the highest final score", () => {
    const places = placesOf([row("a", 90), row("b", 84.5), row("c", 80), row("d", 70)]);
    expect([...places.values()]).toEqual([1, 2, 3, 4]);
  });

  it("lets equal scores share a place and skips the next one", () => {
    const places = placesOf([row("a", 90), row("b", 90), row("c", 80)]);
    expect(places.get("a")).toBe(1);
    expect(places.get("b")).toBe(1);
    expect(places.get("c")).toBe(3);
  });

  it("gives no place to a project nobody has scored", () => {
    const places = placesOf([row("a", 90), row("b", null)]);
    expect(places.has("b")).toBe(false);
  });
});

describe("cleanMarkInput", () => {
  it("never goes over the max", () => {
    expect(cleanMarkInput("99", 50)).toBe("50");
    expect(cleanMarkInput("50.5", 50)).toBe("50");
    expect(cleanMarkInput("50", 50)).toBe("50");
    expect(cleanMarkInput("11", 10)).toBe("10");
  });

  it("keeps normal and half-typed scores", () => {
    expect(cleanMarkInput("", 50)).toBe("");
    expect(cleanMarkInput("7", 50)).toBe("7");
    expect(cleanMarkInput("7.", 50)).toBe("7.");
    expect(cleanMarkInput("7.5", 50)).toBe("7.5");
    expect(cleanMarkInput("7,5", 50)).toBe("7.5");
  });

  it("drops letters, minus signs, extra dots and extra decimals", () => {
    expect(cleanMarkInput("-5", 50)).toBe("5");
    expect(cleanMarkInput("4a2", 50)).toBe("42");
    expect(cleanMarkInput("7.5.5", 50)).toBe("7.5");
    expect(cleanMarkInput("7.25", 50)).toBe("7.2");
  });
});

describe("judgeLabel", () => {
  it("labels judges alphabetically without revealing names", () => {
    expect(judgeLabel(0)).toBe("Judge A");
    expect(judgeLabel(1)).toBe("Judge B");
    expect(judgeLabel(2)).toBe("Judge C");
    expect(judgeLabel(25)).toBe("Judge Z");
    expect(judgeLabel(26)).toBe("Judge AA");
  });
});
