import { describe, expect, it } from "vitest";
import { clearAllLocalDrafts, clearLocalDraft, loadLocalDraft, saveLocalDraft, typedSinceSave, type DraftFields } from "./localDraft";

function memoryStore() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
    map,
  };
}

const EMPTY: DraftFields = { projectName: "", about: "", why: "", partnerIntegration: "", liveUrl: "", presentationUrl: "", githubUrl: "" };
const TYPED: DraftFields = { ...EMPTY, projectName: "CampusPay", about: "A checkout tool for campus vendors." };

describe("answers kept on the device", () => {
  it("brings back what was typed before the page reloaded", () => {
    const store = memoryStore();
    saveLocalDraft(store, "jam", "u1", null, TYPED, 1_000);
    expect(loadLocalDraft(store, "jam", "u1", EMPTY, null, 2_000)).toEqual(TYPED);
  });

  it("belongs to one person and one event", () => {
    const store = memoryStore();
    saveLocalDraft(store, "jam", "u1", null, TYPED, 1_000);
    expect(loadLocalDraft(store, "jam", "u2", EMPTY, null, 2_000)).toBeNull();
    expect(loadLocalDraft(store, "other", "u1", EMPTY, null, 2_000)).toBeNull();
  });

  it("works on versions, whatever the phone's clock says", () => {
    const store = memoryStore();
    // Typed on top of the 19:00 save, with a phone clock hours ahead.
    saveLocalDraft(store, "jam", "u1", "2026-12-16T19:00:00.000Z", TYPED, Date.parse("2026-12-17T03:00:00Z"));
    expect(loadLocalDraft(store, "jam", "u1", EMPTY, "2026-12-16T19:00:00.000Z", Date.parse("2026-12-17T03:01:00Z"))).toEqual(TYPED);
  });

  it("never brings back an old phone copy over a newer save, from a teammate or the same person elsewhere", () => {
    const store = memoryStore();
    // Typed on the phone on 10 Dec on top of v1, never saved there; the final text was then saved from a laptop.
    saveLocalDraft(store, "jam", "u1", "v1", { ...EMPTY, about: "Old idea from the phone." }, Date.parse("2026-12-10T10:00:00Z"));
    const laptop = { ...EMPTY, about: "The real final pitch written on the laptop." };
    expect(loadLocalDraft(store, "jam", "u1", laptop, "v5", Date.parse("2026-12-16T22:50:00Z"))).toBeNull();
  });

  it("ignores a copy that matches the server, is old, or is broken", () => {
    const store = memoryStore();
    saveLocalDraft(store, "jam", "u1", null, TYPED, 1_000);
    expect(loadLocalDraft(store, "jam", "u1", TYPED, null, 2_000)).toBeNull();
    expect(loadLocalDraft(store, "jam", "u1", EMPTY, null, 1_000 + 8 * 24 * 60 * 60_000)).toBeNull();
    store.setItem("builds:submit-draft:jam:u1", "{not json");
    expect(loadLocalDraft(store, "jam", "u1", EMPTY, null, 2_000)).toBeNull();
  });

  it("is removed once saved, and every copy goes on sign-out", () => {
    const store = memoryStore();
    saveLocalDraft(store, "jam", "u1", null, TYPED);
    saveLocalDraft(store, "jam", "u2", null, TYPED);
    store.setItem("unrelated", "keep");
    clearLocalDraft(store, "jam", "u1");
    expect(store.map.has("builds:submit-draft:jam:u1")).toBe(false);
    clearAllLocalDrafts(store);
    expect([...store.map.keys()]).toEqual(["unrelated"]);
  });

  it("never throws when the browser refuses storage", () => {
    const refusing = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("full");
      },
      removeItem: () => {
        throw new Error("denied");
      },
      key: () => null,
      length: 0,
    };
    expect(() => saveLocalDraft(refusing, "jam", "u1", null, TYPED)).not.toThrow();
    expect(loadLocalDraft(refusing, "jam", "u1", EMPTY, null)).toBeNull();
    expect(() => clearLocalDraft(null, "jam", "u1")).not.toThrow();
  });

  it("keeps text typed while a save was uploading, and only that", () => {
    const saved = { ...TYPED, about: "Line one\nLine two" };
    expect(typedSinceSave({ ...saved, about: "Line one\r\nLine two " }, saved)).toBe(false);
    expect(typedSinceSave({ ...saved, about: "Line one\nLine two, and more." }, saved)).toBe(true);
  });
});
