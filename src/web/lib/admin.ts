import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Role } from "../../shared/access";
import type { AdminTeamsResponse } from "../../shared/projects";
import type { BulkEmail, ParticipantRow } from "../../shared/registrations";
import { api, ApiError } from "./api";

const regBase = (slug: string) => `/events/${encodeURIComponent(slug)}/registration`;
const subBase = (slug: string) => `/events/${encodeURIComponent(slug)}/submission`;
const staffBase = (slug: string) => `/events/${encodeURIComponent(slug)}/staff`;

export type StaffMember = { userId: string; name: string; email: string; image: string | null; role: Role };
export type PendingStaffMember = { email: string; role: Role; grantedAt: string };
export type StaffResponse = { staff: StaffMember[]; pending: PendingStaffMember[] };

const noAuthRetry = (count: number, err: unknown) =>
  !(err instanceof ApiError && (err.status === 401 || err.status === 403 || err.status === 404)) && count < 2;

/** Organizer views. The server checks permission on every call; a 403 means this person isn't staff. */
export function useParticipants(slug: string, enabled = true) {
  return useQuery({
    queryKey: ["participants", slug],
    enabled: enabled && slug !== "",
    queryFn: () => api<{ participants: ParticipantRow[] }>(`${regBase(slug)}/participants`).then((r) => r.participants),
    retry: noAuthRetry,
  });
}

export function useAdminTeams(slug: string, enabled = true) {
  return useQuery({
    queryKey: ["admin-teams", slug],
    enabled: enabled && slug !== "",
    queryFn: () => api<AdminTeamsResponse>(`${subBase(slug)}/teams`),
    retry: noAuthRetry,
  });
}

/** Optimistically updates proof status across both Registrations and Teams views in 0ms, rolling back on error. */
export function useReviewProof(slug: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status, proofVersion }: { id: string; status: "approved" | "rejected"; proofVersion: string | null }) =>
      api(`${regBase(slug)}/proofs/${encodeURIComponent(id)}/review`, { method: "POST", body: JSON.stringify({ status, proofVersion }) }),
    onMutate: async ({ id, status }) => {
      await Promise.all([
        client.cancelQueries({ queryKey: ["participants", slug] }),
        client.cancelQueries({ queryKey: ["admin-teams", slug] }),
      ]);
      const prevParticipants = client.getQueryData<ParticipantRow[]>(["participants", slug]);
      const prevTeams = client.getQueryData<AdminTeamsResponse>(["admin-teams", slug]);

      client.setQueryData<ParticipantRow[]>(["participants", slug], (rows) =>
        rows?.map((r) => (r.id === id ? { ...r, proofStatus: status } : r)),
      );
      client.setQueryData<AdminTeamsResponse>(["admin-teams", slug], (prev) => {
        if (!prev) return prev;
        const wasPending = prev.teams.some((t) => t.members.some((m) => m.id === id && m.proofStatus === "pending"));
        const teams = prev.teams.map((t) => ({
          ...t,
          members: t.members.map((m) => (m.id === id ? { ...m, proofStatus: status } : m)),
        }));
        return {
          ...prev,
          stats: { ...prev.stats, pendingProofs: Math.max(0, prev.stats.pendingProofs - (wasPending ? 1 : 0)) },
          teams,
        };
      });

      return { prevParticipants, prevTeams };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prevParticipants) client.setQueryData(["participants", slug], ctx.prevParticipants);
      if (ctx?.prevTeams) client.setQueryData(["admin-teams", slug], ctx.prevTeams);
    },
    onSettled: () => {
      // Refresh both views: a 409 means the participant uploaded a new screenshot, which must be shown.
      void client.invalidateQueries({ queryKey: ["admin-teams", slug] });
      void client.invalidateQueries({ queryKey: ["participants", slug] });
    },
  });
}

export function useStaff(slug: string, enabled = true) {
  return useQuery({
    queryKey: ["staff", slug],
    enabled: enabled && slug !== "",
    queryFn: () => api<StaffResponse>(staffBase(slug)),
    retry: noAuthRetry,
  });
}

export function useGrantStaff(slug: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { email: string; role: Role }) =>
      api<{ pending: boolean }>(staffBase(slug), { method: "POST", body: JSON.stringify(body) }),
    onMutate: async ({ email, role }) => {
      await client.cancelQueries({ queryKey: ["staff", slug] });
      const prev = client.getQueryData<StaffResponse>(["staff", slug]);
      const normalized = email.trim().toLowerCase();
      client.setQueryData<StaffResponse>(["staff", slug], (cur) => {
        if (!cur) return cur;
        const alreadyActive = cur.staff.some((s) => s.email === normalized && s.role === role);
        const alreadyPending = cur.pending.some((p) => p.email === normalized && p.role === role);
        if (alreadyActive || alreadyPending) return cur;
        return {
          ...cur,
          pending: [...cur.pending, { email: normalized, role, grantedAt: new Date().toISOString() }],
        };
      });
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) client.setQueryData(["staff", slug], ctx.prev);
    },
    onSettled: () => void client.invalidateQueries({ queryKey: ["staff", slug] }),
  });
}

export function useRevokeStaff(slug: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { userId: string; role: Role }) =>
      api(`${staffBase(slug)}/revoke`, { method: "POST", body: JSON.stringify(body) }),
    onMutate: async ({ userId, role }) => {
      await client.cancelQueries({ queryKey: ["staff", slug] });
      const prev = client.getQueryData<StaffResponse>(["staff", slug]);
      client.setQueryData<StaffResponse>(["staff", slug], (cur) =>
        cur ? { ...cur, staff: cur.staff.filter((s) => !(s.userId === userId && s.role === role)) } : cur,
      );
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) client.setQueryData(["staff", slug], ctx.prev);
    },
    onSettled: () => void client.invalidateQueries({ queryKey: ["staff", slug] }),
  });
}

export function useRevokePendingStaff(slug: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { email: string; role: Role }) =>
      api(`${staffBase(slug)}/revoke-pending`, { method: "POST", body: JSON.stringify(body) }),
    onMutate: async ({ email, role }) => {
      await client.cancelQueries({ queryKey: ["staff", slug] });
      const prev = client.getQueryData<StaffResponse>(["staff", slug]);
      client.setQueryData<StaffResponse>(["staff", slug], (cur) =>
        cur ? { ...cur, pending: cur.pending.filter((p) => !(p.email === email && p.role === role)) } : cur,
      );
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) client.setQueryData(["staff", slug], ctx.prev);
    },
    onSettled: () => void client.invalidateQueries({ queryKey: ["staff", slug] }),
  });
}

export type SheetsStatusResponse = { configured: boolean; sheetUrl: string | null };

export function useSheetsStatus(slug: string, enabled = true) {
  return useQuery({
    queryKey: ["sheets-status", slug],
    enabled: enabled && slug !== "",
    queryFn: () => api<SheetsStatusResponse>(`${subBase(slug)}/sheets`),
    retry: noAuthRetry,
  });
}

/** The exact screenshot version is part of the URL, so what an organizer sees is what they approve. */
export const proofUrl = (slug: string, id: string, version: string | null) =>
  `/api${regBase(slug)}/proofs/${encodeURIComponent(id)}${version ? `?v=${encodeURIComponent(version)}` : ""}`;
export const exportUrl = (slug: string) => `/api${regBase(slug)}/export.csv`;
export const exportZipUrl = (slug: string, scope: "submitted" | "all" = "all") =>
  `/api${subBase(slug)}/export.zip?scope=${scope}`;
export const adminSubmissionScreenshotUrl = (slug: string, id: string, cacheKey?: string) =>
  `/api${subBase(slug)}/${encodeURIComponent(id)}/screenshot${cacheKey ? `?v=${encodeURIComponent(cacheKey)}` : ""}`;

/** The deadline email as this admin would get it, in a new tab. */
export const deadlinePreviewUrl = (slug: string, kind: BulkEmail) => `/api${regBase(slug)}/deadline-email/preview?kind=${kind}`;

/** Emails the countdown to everyone registered, or with `test` only to the person sending. */
export function useSendDeadlineEmail(slug: string) {
  return useMutation({
    mutationFn: ({ test, kind }: { test: boolean; kind: BulkEmail }) =>
      api<{ ok: true; sent: number }>(`${regBase(slug)}/deadline-email`, { method: "POST", body: JSON.stringify({ test, kind }) }),
  });
}
