/**
 * Keeps what a team typed on the submit form on this device until it is saved.
 * Low-end phones often reload the tab after the photo picker or another app opens, and a session can run out
 * while someone types: without this, every answer is gone. Only project text is kept, never the screenshot or
 * anything secret, and it is removed once the server has it and on sign-out.
 */

import { normalizeLineBreaks } from "../../shared/projects";

export const DRAFT_FIELDS = ["projectName", "about", "why", "partnerIntegration", "liveUrl", "presentationUrl", "githubUrl"] as const;
export type DraftFields = Record<(typeof DRAFT_FIELDS)[number], string>;
/** `base` is the server version (its updatedAt) the typing started from; null before the first save. */
type Stored = { savedAt: number; base: string | null; fields: DraftFields };

const PREFIX = "builds:submit-draft:";
const MAX_AGE_MS = 7 * 24 * 60 * 60_000;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

/** localStorage, or null where the browser refuses it (private mode, storage turned off). */
export function deviceStore(): Store | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

const keyFor = (slug: string, userId: string) => `${PREFIX}${slug}:${userId}`;

export function saveLocalDraft(
  store: Store | null,
  slug: string,
  userId: string,
  base: string | null,
  fields: DraftFields,
  now = Date.now(),
): void {
  try {
    store?.setItem(keyFor(slug, userId), JSON.stringify({ savedAt: now, base, fields } satisfies Stored));
  } catch {
    // Storage full or refused: the form still works, it just can't survive a reload.
  }
}

/**
 * The kept answers, only if nobody has saved since they were typed (the server still has the version they were
 * typed on), so they are the newest text. If anyone saved since, from another phone or a laptop, the saved text
 * wins: an old copy must never quietly replace it and then be locked by Final submission. Versions are compared,
 * not clocks: many phones' clocks are minutes off.
 */
export function loadLocalDraft(
  store: Store | null,
  slug: string,
  userId: string,
  server: DraftFields,
  serverUpdatedAt: string | null,
  now = Date.now(),
): DraftFields | null {
  let stored: Stored;
  try {
    const raw = store?.getItem(keyFor(slug, userId));
    if (!raw) return null;
    stored = JSON.parse(raw) as Stored;
  } catch {
    return null;
  }
  if (typeof stored?.savedAt !== "number" || typeof stored.fields !== "object" || stored.fields === null) return null;
  if (now - stored.savedAt > MAX_AGE_MS) return null;
  if ((stored.base ?? null) !== serverUpdatedAt) return null;

  const fields = {} as DraftFields;
  for (const name of DRAFT_FIELDS) {
    const value = stored.fields[name];
    fields[name] = typeof value === "string" ? value : server[name];
  }
  return typedSinceSave(fields, server) ? fields : null;
}

export function clearLocalDraft(store: Store | null, slug: string, userId: string): void {
  try {
    store?.removeItem(keyFor(slug, userId));
  } catch {
    // Nothing to do.
  }
}

/** On sign-out: no one else using this device should see a team's answers. */
export function clearAllLocalDrafts(store: Store | null): void {
  try {
    if (!store) return;
    const keys: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (key?.startsWith(PREFIX)) keys.push(key);
    }
    for (const key of keys) store.removeItem(key);
  } catch {
    // Nothing to do.
  }
}

/**
 * True if what is on screen differs from what the server just saved: text typed while the save was uploading.
 * Line breaks and outer spaces are compared the way the server stores them.
 */
export function typedSinceSave(onScreen: DraftFields, saved: DraftFields): boolean {
  const same = (x: string) => normalizeLineBreaks(x).trim();
  return DRAFT_FIELDS.some((name) => same(onScreen[name]) !== same(saved[name]));
}
