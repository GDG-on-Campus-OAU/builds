import { describe, expect, it } from "vitest";
import { cleanMarkInput, compareRanked, judgeLabel, middleOf, placesOf, type ResultRow } from "./judging";

const row = (id: string, average: number | null, middle: number | null = average): ResultRow => ({
  id,
  teamName: id,
  projectName: id,
  liveUrl: "https://example.com",
  average,
  middle,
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

  it("splits an equal average by the middle judge score", () => {
    // The real Builders Jam tie: Kobo 92/64/76 and CampusShift 68/90/74 both average 77.33.
    const kobo = row("kobo", 77.33, middleOf([92, 64, 76]));
    const campus = row("campus", 77.33, middleOf([68, 90, 74]));
    const ranked = [campus, kobo].sort(compareRanked);
    expect(ranked.map((r) => r.id)).toEqual(["kobo", "campus"]);
    const places = placesOf(ranked);
    expect(places.get("kobo")).toBe(1);
    expect(places.get("campus")).toBe(2);
  });

  it("gives no place to a project nobody has scored", () => {
    const places = placesOf([row("a", 90), row("b", null)]);
    expect(places.has("b")).toBe(false);
  });
});

describe("middleOf", () => {
  it("takes the middle total, or the halfway point of the two middle ones", () => {
    expect(middleOf([92, 64, 76])).toBe(76);
    expect(middleOf([80, 70])).toBe(75);
    expect(middleOf([])).toBeNull();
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
