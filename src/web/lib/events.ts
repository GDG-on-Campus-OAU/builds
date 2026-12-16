import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { EventDetail } from "../../shared/events";
import type { MySubmissionResponse, TeamSubmission } from "../../shared/projects";
import type { InvitePreview, MyRegistration, RegistrationStats } from "../../shared/registrations";
import { api, ApiError } from "./api";

const base = (slug: string) => `/events/${encodeURIComponent(slug)}`;
const noRetryOn404 = (count: number, err: unknown) => !(err instanceof ApiError && err.status === 404) && count < 2;

/** The event the site is about right now. Every page uses this; there are no per-event URLs. */
export function useCurrentEvent() {
  return useQuery({
    queryKey: ["event", "current"],
    queryFn: () => api<{ event: EventDetail }>("/events/current").then((r) => r.event),
    staleTime: 5 * 60_000,
    retry: noRetryOn404,
  });
}

export function useStats(slug: string) {
  return useQuery({
    queryKey: ["stats", slug],
    queryFn: () => api<{ stats: RegistrationStats }>(`${base(slug)}/registration/stats`).then((r) => r.stats),
    staleTime: 60_000,
  });
}

export function useMyRegistration(slug: string, enabled: boolean) {
  return useQuery({
    queryKey: ["registration", slug],
    queryFn: () => api<{ registration: MyRegistration }>(`${base(slug)}/registration`).then((r) => r.registration),
    enabled,
  });
}

export function useInvite(slug: string, code: string, enabled: boolean) {
  return useQuery({
    queryKey: ["invite", slug, code],
    queryFn: () => api<{ invite: InvitePreview }>(`${base(slug)}/registration/invite/${encodeURIComponent(code)}`).then((r) => r.invite),
    enabled,
    retry: noRetryOn404,
  });
}

/** Every registration change refreshes the person's status and the public counts. */
function useRegistrationAction<T>(slug: string, path: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: T) =>
      api(`${base(slug)}/registration${path}`, { method: "POST", body: body instanceof FormData ? body : JSON.stringify(body) }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["registration", slug] });
      void client.invalidateQueries({ queryKey: ["stats", slug] });
      // A new screenshot can lift the hold on the team's final submission.
      void client.invalidateQueries({ queryKey: ["submission", slug] });
    },
    // A 409 usually means an earlier try worked but its reply was lost: reload so the page moves on.
    onError: (err) => {
      if (err instanceof ApiError && err.status === 409) void client.invalidateQueries({ queryKey: ["registration", slug] });
    },
  });
}

export const useRegister = (slug: string) => useRegistrationAction<FormData>(slug, "");
export const useReplaceProof = (slug: string) => useRegistrationAction<FormData>(slug, "/proof");
export const useCreateTeam = (slug: string) => useRegistrationAction<{ name: string }>(slug, "/team");
export const useJoinTeam = (slug: string) => useRegistrationAction<{ code: string }>(slug, "/join");

/** Optimistically clears the team immediately on Leave / Delete so the UI feels instant, rolling back on error. */
export function useLeaveTeam(slug: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, never>) => api(`${base(slug)}/registration/leave`, { method: "POST", body: JSON.stringify(body) }),
    onMutate: async () => {
      await client.cancelQueries({ queryKey: ["registration", slug] });
      const prev = client.getQueryData<MyRegistration>(["registration", slug]);
      client.setQueryData<MyRegistration>(["registration", slug], (cur) => (cur ? { ...cur, team: null } : cur));
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) client.setQueryData(["registration", slug], ctx.prev);
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ["registration", slug] });
      void client.invalidateQueries({ queryKey: ["stats", slug] });
    },
  });
}

export function useMySubmission(slug: string, enabled: boolean) {
  return useQuery({
    queryKey: ["submission", slug],
    queryFn: () => api<MySubmissionResponse>(`${base(slug)}/submission`),
    enabled,
    // While a teammate's screenshot holds the team, check every 20 s, so Final submission opens as soon as it's fixed.
    // Only while the team could still submit: after the deadline nothing can change.
    refetchInterval: (query) => (query.state.data?.onHold && query.state.data.canSubmit ? 20_000 : false),
    // Coming back to the page always asks for the newest saved version in the background. If a teammate saved
    // meanwhile, the server refuses a save from the older copy and the form offers "Load their version".
    refetchOnMount: "always",
  });
}

/**
 * What to reload after a refused save. Signed out meanwhile: the sign-in card (typed answers stay on the device).
 * Locked by a teammate, closed, or on hold: the real state, so the page shows it. This also covers a final
 * submission that went through but whose reply was lost: the retry gets 409 and the page shows it as submitted.
 */
export function refreshAfterSubmitError(err: unknown, slug: string): string[][] {
  if (!(err instanceof ApiError)) return [];
  if (err.status === 401) return [["me"]];
  // 0 = no answer: the save may have landed (even a final one), so look rather than leave the page guessing.
  if (err.status === 0 || err.status === 403 || err.status === 409) return [["submission", slug]];
  return [];
}

/** Lets the page keep the form on screen while a save is still uploading (see SubmitFlow). */
export const submitKey = (slug: string) => ["submit", slug] as const;

export function useSubmitProject(slug: string) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: submitKey(slug),
    mutationFn: (body: FormData) => api<{ submission: TeamSubmission }>(`${base(slug)}/submission`, { method: "POST", body }),
    onError: (err) => {
      for (const queryKey of refreshAfterSubmitError(err, slug)) void client.invalidateQueries({ queryKey });
    },
    // Write the returned submission straight into cache so the UI updates without waiting for a second GET.
    onSuccess: ({ submission }) => {
      client.setQueryData<MySubmissionResponse>(["submission", slug], (cur) =>
        cur
          ? {
              ...cur,
              submission,
              canSubmit: submission.finalizedAt ? false : cur.canSubmit,
              reason: submission.finalizedAt ? "already_finalized" : cur.reason,
            }
          : cur,
      );
    },
  });
}

export const submissionScreenshotUrl = (slug: string, cacheKey?: string) =>
  `/api${base(slug)}/submission/screenshot${cacheKey ? `?v=${encodeURIComponent(cacheKey)}` : ""}`;
