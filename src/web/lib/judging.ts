import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { JudgingResponse, LeaderboardResponse, MyScore, ResultsResponse } from "../../shared/judging";
import { api, ApiError } from "./api";

const base = (slug: string) => `/events/${encodeURIComponent(slug)}/judging`;

const noAuthRetry = (count: number, err: unknown) =>
  !(err instanceof ApiError && (err.status === 401 || err.status === 403 || err.status === 404)) && count < 2;

/** The projects a judge scores, each with only their own score. */
export function useJudging(slug: string, enabled = true) {
  return useQuery({
    queryKey: ["judging", slug],
    enabled: enabled && slug !== "",
    queryFn: () => api<JudgingResponse>(base(slug)),
    retry: noAuthRetry,
  });
}

export function useSaveScore(slug: string) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: ["save-score", slug],
    mutationFn: ({ id, marks, notes }: { id: string; marks: Record<string, number>; notes: string }) =>
      api<{ total: number; updatedAt: string }>(`${base(slug)}/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify({ marks, notes }),
      }),
    onSuccess: (saved, { id, marks, notes }) => {
      const myScore: MyScore = { marks, notes: notes.trim(), total: saved.total, updatedAt: saved.updatedAt };
      client.setQueryData<JudgingResponse>(["judging", slug], (prev) =>
        prev ? { ...prev, projects: prev.projects.map((p) => (p.id === id ? { ...p, myScore } : p)) } : prev,
      );
    },
    // Closed or gone: show what is true now instead of a stale form.
    onError: (err) => {
      if (err instanceof ApiError && (err.status === 404 || err.status === 409)) void client.invalidateQueries({ queryKey: ["judging", slug] });
    },
  });
}

/** Public read-only leaderboard with anonymized judge reviews (Judge A, B, C...). */
export function useLeaderboard(slug: string, enabled = true) {
  return useQuery({
    queryKey: ["leaderboard", slug],
    enabled: enabled && slug !== "",
    queryFn: () => api<LeaderboardResponse>(`${base(slug)}/leaderboard`),
    retry: noAuthRetry,
  });
}

/** Organizers' read-only results: every judge's score and each project's average. */
export function useResults(slug: string, enabled = true) {
  return useQuery({
    queryKey: ["judging-results", slug],
    enabled: enabled && slug !== "",
    queryFn: () => api<ResultsResponse>(`${base(slug)}/results`),
    retry: noAuthRetry,
    // Judges keep scoring while organizers watch.
    refetchInterval: 30_000,
  });
}

export function useSetJudgingClosed(slug: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (closed: boolean) => api(`${base(slug)}/state`, { method: "POST", body: JSON.stringify({ closed }) }),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ["judging-results", slug] });
      void client.invalidateQueries({ queryKey: ["judging", slug] });
    },
  });
}

/** Screen a final project out of judging, or put it back. Judges only see projects that aren't screened out. */
export function useSetScreenedOut(slug: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, removed }: { id: string; removed: boolean }) =>
      api(`${base(slug)}/screening`, { method: "POST", body: JSON.stringify({ submissionId: id, removed }) }),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ["judging-results", slug] });
      void client.invalidateQueries({ queryKey: ["judging", slug] });
      void client.invalidateQueries({ queryKey: ["admin-teams", slug] });
    },
  });
}
