import { describe, expect, it } from "vitest";
import { placesOf, type ResultRow } from "./judging";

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
