import { useQuery, useQueryClient } from "@tanstack/react-query";
import { roleHasPermission, type MyRole, type Permission } from "../../shared/access";
import { api } from "./api";
import { clearAllLocalDrafts, deviceStore } from "./localDraft";

export type Me = { id: string; name: string; email: string; image: string | null; roles: MyRole[] };

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: () =>
      api<{ user: Omit<Me, "roles"> | null; roles: MyRole[] }>("/me").then((r) => (r.user ? { ...r.user, roles: r.roles } : null)),
    staleTime: 60_000,
  });
}

/** For showing or hiding buttons only. The server checks every action again. */
export function hasPermission(me: Me | null | undefined, permission: Permission, eventSlug?: string): boolean {
  return (me?.roles ?? []).some(
    (r) => (r.eventSlug === null || r.eventSlug === eventSlug) && roleHasPermission(r.role, permission),
  );
}

const SIGN_IN_FAILED = "Sign-in is temporarily unavailable. Try again in a moment.";

/** Google's sign-in page, or this site (local test login). Never anywhere else, whatever the server says. */
function isTrustedSignInUrl(url: URL): boolean {
  if (url.origin === window.location.origin) return true;
  if (url.protocol === "https:" && url.hostname === "accounts.google.com") return true;
  return url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
}

/**
 * Starts Google sign-in with one POST (no auth client library in the bundle). Returns a plain message if the
 * server cannot start OAuth.
 */
export async function signInWithGoogle(): Promise<string | null> {
  const next = window.location.pathname + window.location.search;
  const callbackURL = `/auth/done?next=${encodeURIComponent(next)}`;
  try {
    const res = await fetch("/api/auth/sign-in/social", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "google", callbackURL }),
    });
    const body = res.ok ? ((await res.json().catch(() => null)) as { url?: unknown } | null) : null;
    if (typeof body?.url !== "string") return res.status === 429 ? "Too many sign-in attempts right now. Wait a moment and try again." : SIGN_IN_FAILED;
    const target = new URL(body.url, window.location.origin);
    if (!isTrustedSignInUrl(target)) return SIGN_IN_FAILED;
    window.location.assign(target.href);
    return null;
  } catch {
    return "Couldn't reach sign-in right now. Check your connection and try again.";
  }
}

const PRIVATE_QUERY_KEYS = ["registration", "submission", "participants", "admin-teams", "staff"] as const;

/**
 * Optimistic instant logout: clears local UI state and all private caches in 0ms,
 * while immediately revoking all server sessions and stored OAuth tokens via POST /api/auth/logout.
 */
export function useSignOut() {
  const client = useQueryClient();
  return async () => {
    client.setQueryData(["me"], null);
    clearAllLocalDrafts(deviceStore());
    for (const key of PRIVATE_QUERY_KEYS) {
      client.removeQueries({ queryKey: [key] });
    }
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        keepalive: true,
      });
    } catch {
      // Local state is already cleared; cookie expires if offline once network returns.
    }
  };
}
