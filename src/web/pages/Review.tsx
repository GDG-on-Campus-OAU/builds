import {
  ArrowDown01Icon,
  ArrowUpRight01Icon,
  Cancel01Icon,
  Download04Icon,
  LockIcon,
  Mail01Icon,
  Search01Icon,
  JusticeScale01Icon,
  Tick02Icon,
  Undo02Icon,
  UserAdd01Icon,
} from "@hugeicons/core-free-icons";
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ROLE_LABELS, type Role } from "../../shared/access";
import { deadlineEnd, type EventDetail } from "../../shared/events";
import type { AdminTeamOverview } from "../../shared/projects";
import type { BulkEmail, ParticipantRow, ProofStatus } from "../../shared/registrations";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { CustomSelect, type SelectOption } from "../components/CustomSelect";
import { GoogleG } from "../components/GoogleG";
import { Icon } from "../components/Icon";
import { JudgingResults } from "../components/JudgingResults";
import {
  adminSubmissionScreenshotUrl,
  deadlinePreviewUrl,
  exportUrl,
  exportZipUrl,
  proofUrl,
  useAdminTeams,
  useGrantStaff,
  useParticipants,
  useReviewProof,
  useRevokePendingStaff,
  useRevokeStaff,
  useSendDeadlineEmail,
  useSheetsStatus,
  useStaff,
  type PendingStaffMember,
  type StaffMember,
} from "../lib/admin";
import { ApiError, safeErrorMessage } from "../lib/api";
import { useSetScreenedOut } from "../lib/judging";
import { useCurrentEvent } from "../lib/events";
import { formatDay, formatTime } from "../lib/format";
import { hasPermission, useMe } from "../lib/session";
import { useRequestSignIn } from "../lib/signInContext";
import { NotFound } from "./NotFound";

type AdminTab = "teams" | "registrations" | "admins" | "results";
type TeamFilter = "all" | "finalized" | "draft" | "none" | "full" | "incomplete";
type ProofFilter = ProofStatus | "all";

const PROOF_STATUS: Record<ProofStatus, { text: string; tone: string }> = {
  pending: { text: "Waiting", tone: "bg-wait-bg text-wait" },
  approved: { text: "Approved", tone: "bg-ok-bg text-ok" },
  rejected: { text: "Rejected", tone: "bg-bad-bg text-bad" },
};

function ProofChip({ status }: { status: ProofStatus }) {
  return (
    <span className={`rounded-full border border-ink/20 px-2.5 py-0.5 text-xs font-bold whitespace-nowrap ${PROOF_STATUS[status].tone}`}>
      {PROOF_STATUS[status].text}
    </span>
  );
}

function SubmissionChip({ team }: { team: AdminTeamOverview }) {
  if (team.submission?.finalizedAt) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border-2 border-ink bg-ok-bg px-2.5 py-0.5 font-mono text-[11px] font-bold text-ok uppercase">
        <Icon icon={LockIcon} size={12} />
        Finalized
      </span>
    );
  }
  if (team.submission) {
    return (
      <span className="inline-flex items-center rounded-full border-2 border-ink bg-pastel-blue px-2.5 py-0.5 font-mono text-[11px] font-bold text-ink uppercase">
        Draft
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full border border-ink/25 bg-surface px-2.5 py-0.5 font-mono text-[11px] font-bold text-ink-muted uppercase">
      Not submitted
    </span>
  );
}

/**
 * The small box beside a final project's badge. Removes the project from judging or puts it back; a project a judge
 * has scored shows a lock-style mark instead and can't be removed (the server refuses too).
 */
function JudgingToggle({ slug, team, size = "box" }: { slug: string; team: AdminTeamOverview; size?: "box" | "button" }) {
  const set = useSetScreenedOut(slug);
  const { data: me } = useMe();
  const judging = team.judging;
  if (!judging || !team.submission || !hasPermission(me, "judging:manage", slug)) return null;
  const project = team.submission.projectName;
  const busy = set.isPending;

  if (judging.scored > 0) {
    const label = `Being judged (${judging.scored} ${judging.scored === 1 ? "score" : "scores"}). It stays with the judges.`;
    return size === "box" ? (
      <span title={label} aria-label={label} className="grid size-8 place-items-center border-2 border-ink bg-ok-bg text-ok">
        <Icon icon={JusticeScale01Icon} size={16} />
      </span>
    ) : (
      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold tracking-wider text-ok uppercase">
        <Icon icon={JusticeScale01Icon} size={14} />
        Being judged · {judging.scored}
      </span>
    );
  }

  const label = judging.removed ? `Put ${project} back for judging` : `Remove ${project} from judging`;
  const toggle = () => set.mutate({ id: team.submission!.id, removed: !judging.removed });
  return (
    <span className="inline-flex flex-col items-end">
      {size === "box" ? (
        <button
          type="button"
          title={label}
          aria-label={label}
          disabled={busy}
          onClick={toggle}
          className={`grid size-8 cursor-pointer place-items-center border-2 border-ink transition-colors disabled:cursor-wait ${
            judging.removed ? "bg-bad-bg text-bad hover:bg-white" : "bg-white text-ink hover:bg-bad-bg hover:text-bad"
          }`}
        >
          <Icon icon={judging.removed ? Undo02Icon : Cancel01Icon} size={16} />
        </button>
      ) : (
        <button type="button" disabled={busy} onClick={toggle} className="btn-quiet min-h-9 px-3 text-sm">
          <Icon icon={judging.removed ? Undo02Icon : Cancel01Icon} size={16} />
          {judging.removed ? "Put back for judging" : "Remove from judging"}
        </button>
      )}
      {set.error ? (
        <span role="alert" className="mt-1 max-w-56 text-right text-xs text-bad">
          {safeErrorMessage(set.error)}
        </span>
      ) : null}
    </span>
  );
}

function matchesParticipant(row: ParticipantRow, query: string) {
  if (!query) return true;
  const q = query.toLowerCase();
  return [row.fullName, row.googleEmail, row.partnerEmail, row.team ?? "", row.phone].some((v) => v.toLowerCase().includes(q));
}

function matchesTeam(team: AdminTeamOverview, query: string) {
  if (!query) return true;
  const q = query.toLowerCase();
  const hay = [
    team.name,
    team.submission?.projectName ?? "",
    team.submission?.about ?? "",
    ...team.members.flatMap((m) => [m.fullName, m.googleEmail, m.partnerEmail, m.phone]),
  ];
  return hay.some((v) => v.toLowerCase().includes(q));
}

/** Custom download dropdown for Super Admins (Submitted projects vs Everything). */
function DownloadZipMenu({ slug, submittedCount, totalCount }: { slug: string; submittedCount: number; totalCount: number }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="btn-primary"
      >
        <Icon icon={Download04Icon} size={18} />
        Download (.zip)
        <Icon icon={ArrowDown01Icon} size={16} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open ? (
        <div
          role="menu"
          className="absolute left-0 z-30 mt-2 w-72 max-w-[calc(100vw-2rem)] border-2 border-ink bg-white py-1 shadow-gdg sm:right-0 sm:left-auto"
        >
          <a
            role="menuitem"
            href={exportZipUrl(slug, "submitted")}
            download
            onClick={() => setOpen(false)}
            className="flex flex-col gap-0.5 px-4 py-3 text-left transition-colors hover:bg-pastel-yellow/50"
          >
            <span className="text-sm font-bold text-ink">Submitted projects ({submittedCount})</span>
            <span className="text-xs text-ink-muted">Only teams that have submitted so far</span>
          </a>
          <a
            role="menuitem"
            href={exportZipUrl(slug, "all")}
            download
            onClick={() => setOpen(false)}
            className="flex flex-col gap-0.5 border-t border-ink/15 px-4 py-3 text-left transition-colors hover:bg-pastel-yellow/50"
          >
            <span className="text-sm font-bold text-ink">All teams &amp; proofs ({totalCount})</span>
            <span className="text-xs text-ink-muted">Every registered team, member and screenshot</span>
          </a>
        </div>
      ) : null}
    </div>
  );
}

/** The signup screenshot viewer with approve and reject. Keys: A approve, R reject, Esc close. */
function ProofViewer({
  event,
  row,
  onClose,
  onDone,
}: {
  event: EventDetail;
  row: {
    id: string;
    fullName: string;
    team: string | null;
    googleEmail: string;
    partnerEmail: string;
    proofStatus: ProofStatus;
    hasProof: boolean;
    proofVersion: string | null;
  };
  onClose: () => void;
  onDone: () => void;
}) {
  const dialog = useRef<HTMLDialogElement | null>(null);
  const review = useReviewProof(event.slug);
  const [brokenId, setBrokenId] = useState<string | null>(null);
  const broken = brokenId === row.id;
  // Same rule as the server: after the deadline a rejection is only recorded. Read once when the panel opens.
  const [pastDeadline] = useState(() => event.endsAt !== null && Date.now() > deadlineEnd(new Date(event.endsAt)));

  function attachDialog(el: HTMLDialogElement | null) {
    dialog.current = el;
    if (el && !el.open) el.showModal();
  }

  function decide(status: "approved" | "rejected") {
    if (review.isPending) return;
    review.mutate({ id: row.id, status, proofVersion: row.proofVersion }, { onSuccess: onDone });
  }

  function onKey(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === "a" || e.key === "A") decide("approved");
    if (e.key === "r" || e.key === "R") decide("rejected");
  }

  const partner = event.partnerSignup?.name ?? "partner";

  return (
    <dialog
      ref={attachDialog}
      onClose={onClose}
      onKeyDown={onKey}
      aria-labelledby="viewer-title"
      className="m-auto h-dvh max-h-none w-full max-w-none bg-transparent p-0 text-ink backdrop:bg-black/80 sm:h-[min(90dvh,900px)] sm:max-w-5xl"
    >
      <div className="panel grid h-full overflow-hidden sm:grid-cols-[1fr_320px]">
        <div className="flex min-h-0 items-center justify-center bg-black/40 p-3">
          {row.hasProof && !broken ? (
            <img
              key={row.id}
              src={proofUrl(event.slug, row.id, row.proofVersion)}
              alt={`${partner} account screenshot from ${row.fullName}`}
              onError={() => setBrokenId(row.id)}
              className="max-h-full max-w-full object-contain"
            />
          ) : (
            <p className="text-ink-muted">{row.hasProof ? "The screenshot couldn't load. Try again." : "No screenshot uploaded."}</p>
          )}
        </div>

        <div className="flex flex-col gap-5 border-t border-ink/15 bg-white p-5 sm:border-t-0 sm:border-l">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="viewer-title" className="text-xl font-bold">
                {row.fullName}
              </h2>
              <p className="text-sm text-ink-muted">{row.team ?? "No team yet"}</p>
            </div>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              className="grid size-10 cursor-pointer place-items-center border-2 border-transparent text-ink-muted hover:border-ink hover:text-ink"
              aria-label="Close"
            >
              <Icon icon={Cancel01Icon} />
            </button>
          </div>

          <div>
            <p className="text-sm text-ink-muted">The screenshot should show</p>
            <p className="mt-1 font-mono text-base font-bold break-all text-ink">{row.partnerEmail}</p>
            {row.partnerEmail !== row.googleEmail ? (
              <p className="mt-2 text-sm text-ink-muted">
                Signed in with <span className="break-all">{row.googleEmail}</span>
              </p>
            ) : null}
          </div>

          <p className="text-sm">
            Now: <ProofChip status={row.proofStatus} />
          </p>

          <div className="mt-auto grid grid-cols-2 gap-3">
            <button type="button" disabled={review.isPending} onClick={() => decide("rejected")} className="btn-quiet">
              <Icon icon={Cancel01Icon} />
              Reject
            </button>
            <button type="button" disabled={review.isPending} onClick={() => decide("approved")} className="btn-primary">
              <Icon icon={Tick02Icon} />
              Approve
            </button>
          </div>
          {review.error ? (
            <p role="alert" className="text-sm text-bad">
              {safeErrorMessage(review.error, "That didn't save. Try again.")}
            </p>
          ) : (
            <p className="text-xs text-ink-muted">
              {pastDeadline
                ? "The deadline has passed, so a rejection is only recorded: no email, and final submissions stay locked."
                : "Rejecting emails their team and holds their submission, even a final one."}
              <span className="hidden sm:inline"> Press A to approve, R to reject.</span>
            </p>
          )}
        </div>
      </div>
    </dialog>
  );
}

/** Full team inspection modal: shows project submission answers, links, screenshot, and every member + their proof. */
function TeamDetailDialog({
  event,
  team,
  onClose,
}: {
  event: EventDetail;
  team: AdminTeamOverview;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement | null>(null);
  const [inspectMemberId, setInspectMemberId] = useState<string | null>(null);
  const review = useReviewProof(event.slug);
  const partnerName = event.partnerSignup?.name ?? "the partner";
  const sub = team.submission;

  function attachDialog(el: HTMLDialogElement | null) {
    dialog.current = el;
    if (el && !el.open) el.showModal();
  }

  const inspectMember = team.members.find((m) => m.id === inspectMemberId) ?? null;

  return (
    <dialog
      ref={attachDialog}
      onClose={onClose}
      aria-labelledby="team-modal-title"
      className="m-auto h-dvh max-h-none w-full max-w-none bg-transparent p-0 text-ink backdrop:bg-ink/70 sm:h-[min(92dvh,920px)] sm:max-w-4xl"
    >
      <div className="panel flex h-full flex-col overflow-hidden bg-white">
        <div className="flex items-start justify-between gap-4 border-b-2 border-ink bg-pastel-yellow/35 px-4 py-3 sm:px-7 sm:py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <SubmissionChip team={team} />
              <JudgingToggle slug={event.slug} team={team} size="button" />
            </div>
            <h2 id="team-modal-title" className="mt-1.5 truncate text-xl font-bold tracking-tight sm:text-3xl">
              {team.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            aria-label="Close team details"
            className="grid size-9 shrink-0 cursor-pointer place-items-center border-2 border-ink bg-white text-ink hover:bg-surface sm:size-11"
          >
            <Icon icon={Cancel01Icon} size={18} />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-4 sm:space-y-7 sm:p-7">
          <section>
            <p className="eyebrow">Project</p>
            {sub ? (
              <div className="mt-2 space-y-4 sm:space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-bold tracking-tight sm:text-2xl">{sub.projectName}</h3>
                    <p className="mt-1 text-xs font-medium text-ink-muted">
                      {sub.finalizedAt
                        ? `Finalized ${formatDay(sub.finalizedAt)}, ${formatTime(sub.finalizedAt)}`
                        : `Draft last updated ${formatDay(sub.updatedAt)}, ${formatTime(sub.updatedAt)}`}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm font-bold">
                  <a href={sub.liveUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1 text-link hover:underline">
                    Project link
                    <Icon icon={ArrowUpRight01Icon} size={14} />
                  </a>
                  <a href={sub.presentationUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1 text-link hover:underline">
                    Demo
                    <Icon icon={ArrowUpRight01Icon} size={14} />
                  </a>
                  {sub.githubUrl ? (
                    <a href={sub.githubUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1 text-link hover:underline">
                      GitHub
                      <Icon icon={ArrowUpRight01Icon} size={14} />
                    </a>
                  ) : (
                    <span className="inline-flex min-h-9 items-center font-medium text-ink-muted">No GitHub link</span>
                  )}
                </div>

                <dl className="space-y-4">
                  <div>
                    <dt className="font-mono text-xs font-bold tracking-wider text-ink-muted uppercase">1. About the project</dt>
                    <dd className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-ink">{sub.about}</dd>
                  </div>
                  <div>
                    <dt className="font-mono text-xs font-bold tracking-wider text-ink-muted uppercase">2. Why this project?</dt>
                    <dd className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-ink">{sub.why}</dd>
                  </div>
                  <div>
                    <dt className="font-mono text-xs font-bold tracking-wider text-ink-muted uppercase">3. How they used {partnerName}</dt>
                    <dd className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-ink">{sub.partnerIntegration}</dd>
                  </div>
                </dl>

                {sub.hasScreenshot ? (
                  <div className="border-t-2 border-ink/10 pt-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="eyebrow">Screenshot</p>
                      <a
                        href={adminSubmissionScreenshotUrl(event.slug, sub.id, sub.updatedAt)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-bold text-link hover:underline"
                      >
                        Open full size
                        <Icon icon={ArrowUpRight01Icon} size={14} />
                      </a>
                    </div>
                    <div className="mt-2 overflow-hidden border-2 border-ink bg-surface">
                      <img
                        src={adminSubmissionScreenshotUrl(event.slug, sub.id, sub.updatedAt)}
                        alt={`${sub.projectName} screenshot`}
                        className="max-h-96 w-full object-contain"
                      />
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="mt-2 text-sm text-ink-muted">
                No project submitted yet.
              </p>
            )}
          </section>

          <section>
            <p className="eyebrow">
              Members ({team.members.length}/{event.teamSize})
            </p>
            <div className="mt-1">
              {team.members.map((m) => {
                const open = inspectMember?.id === m.id;
                return (
                  <div key={m.id} className="border-t-2 border-ink/10 py-3 first:border-t-0">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-ink">{m.fullName}</span>
                          {m.isLeader ? (
                            <span className="rounded-full border border-ink/25 bg-pastel-yellow px-2 py-0.5 font-mono text-[10px] font-bold uppercase">
                              Leader
                            </span>
                          ) : null}
                          <ProofChip status={m.proofStatus} />
                        </div>
                        <p className="mt-1 text-xs text-ink-muted">
                          <span className="font-mono">{m.googleEmail}</span> · {m.phone}
                        </p>
                        {event.partnerSignup ? (
                          <p className="mt-0.5 text-xs text-ink-muted">
                            {partnerName} email: <span className="font-mono font-bold text-ink">{m.partnerEmail}</span>
                          </p>
                        ) : null}
                      </div>

                      {m.hasProof ? (
                        <button
                          type="button"
                          onClick={() => setInspectMemberId(open ? null : m.id)}
                          className="btn-quiet min-h-10 px-3.5 text-xs"
                        >
                          {open ? "Hide screenshot" : `Check ${partnerName} proof`}
                        </button>
                      ) : null}
                    </div>

                    {open ? (
                      <div className="mt-4 space-y-3 border-t border-ink/15 pt-4">
                        <div className="overflow-hidden border-2 border-ink bg-surface">
                          <img
                            src={proofUrl(event.slug, m.id, m.proofVersion)}
                            alt={`${partnerName} proof from ${m.fullName}`}
                            className="max-h-80 w-full object-contain"
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={review.isPending}
                            onClick={() => review.mutate({ id: m.id, status: "approved", proofVersion: m.proofVersion })}
                            className="btn-primary min-h-10 px-4 text-xs"
                          >
                            <Icon icon={Tick02Icon} size={15} />
                            Approve proof
                          </button>
                          <button
                            type="button"
                            disabled={review.isPending}
                            onClick={() => review.mutate({ id: m.id, status: "rejected", proofVersion: m.proofVersion })}
                            className="btn-quiet min-h-10 px-4 text-xs"
                          >
                            <Icon icon={Cancel01Icon} size={15} />
                            Reject proof
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </dialog>
  );
}

function TeamsGrid({ event, teams, isSuperAdmin }: { event: EventDetail; teams: AdminTeamOverview[]; isSuperAdmin: boolean }) {
  const [filter, setFilter] = useState<TeamFilter>("all");
  const [query, setQuery] = useState("");
  const [openTeamId, setOpenTeamId] = useState<string | null>(null);

  const counts = useMemo(() => {
    const c: Record<TeamFilter, number> = { all: teams.length, finalized: 0, draft: 0, none: 0, full: 0, incomplete: 0 };
    for (const t of teams) {
      if (t.submission?.finalizedAt) c.finalized += 1;
      else if (t.submission) c.draft += 1;
      else c.none += 1;
      if (t.isFull) c.full += 1;
      else c.incomplete += 1;
    }
    return c;
  }, [teams]);

  const filterOptions: SelectOption<TeamFilter>[] = isSuperAdmin
    ? [
        { value: "all", label: "All teams", count: counts.all },
        { value: "finalized", label: "Finalized", count: counts.finalized },
        { value: "draft", label: "Draft", count: counts.draft },
        { value: "none", label: "Not submitted", count: counts.none },
        { value: "full", label: "Complete", count: counts.full },
        { value: "incomplete", label: "Incomplete", count: counts.incomplete },
      ]
    : [
        { value: "all", label: "All submitted", count: counts.all },
        { value: "finalized", label: "Finalized", count: counts.finalized },
        { value: "draft", label: "Draft", count: counts.draft },
      ];

  const visible = useMemo(
    () =>
      teams.filter((t) => {
        if (filter === "finalized" && !t.submission?.finalizedAt) return false;
        if (filter === "draft" && !(t.submission && !t.submission.finalizedAt)) return false;
        if (filter === "none" && t.submission) return false;
        if (filter === "full" && !t.isFull) return false;
        if (filter === "incomplete" && t.isFull) return false;
        return matchesTeam(t, query.trim());
      }),
    [teams, filter, query],
  );

  const openTeam = teams.find((t) => t.id === openTeamId) ?? null;

  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="relative flex-1">
          <span className="sr-only">Search by team, project, member or email</span>
          <Icon icon={Search01Icon} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-ink-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search teams or people"
            className="field pl-11"
          />
        </label>

        <CustomSelect
          value={filter}
          options={filterOptions}
          onChange={setFilter}
          ariaLabel="Filter teams"
          className="w-full shrink-0 sm:w-56"
        />
      </div>

      {visible.length === 0 ? (
        <p className="mt-8 border-2 border-dashed border-ink/25 bg-surface/50 p-5 text-center sm:p-8 text-sm font-medium text-ink-muted">
          {teams.length === 0
            ? isSuperAdmin
              ? "No teams created yet."
              : "No projects have been submitted yet."
            : "No teams match that filter."}
        </p>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:mt-6 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
          {visible.map((team) => {
            const approvedCount = team.members.filter((m) => m.proofStatus === "approved").length;
            const waitingCount = team.members.filter((m) => m.proofStatus === "pending").length;
            return (
              <div key={team.id} className="relative min-w-0">
              <button
                type="button"
                onClick={() => setOpenTeamId(team.id)}
                className={`panel flex h-full w-full min-w-0 cursor-pointer flex-col p-3.5 text-left transition-colors hover:bg-pastel-yellow/20 sm:p-5 ${
                  team.judging?.removed ? "opacity-55" : ""
                }`}
              >
                <div className={`flex items-start justify-between gap-2 ${team.judging ? "pr-10" : ""}`}>
                  <h3 className="min-w-0 truncate text-base font-bold tracking-tight text-ink sm:text-lg">{team.name}</h3>
                  <SubmissionChip team={team} />
                </div>

                {team.submission ? (
                  <div className="mt-3 flex-1">
                    <p className="truncate text-sm font-bold text-link">{team.submission.projectName}</p>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-muted">{team.submission.about}</p>
                  </div>
                ) : (
                  <p className="mt-3 flex-1 text-xs font-medium text-ink-muted">No project submitted yet.</p>
                )}

                <div className="mt-4 border-t border-ink/15 pt-3">
                  <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                    <span>
                      {team.members.length}/{event.teamSize} members
                    </span>
                    <span className="font-mono text-[11px]">
                      {waitingCount > 0
                        ? `${waitingCount} ${waitingCount === 1 ? "proof" : "proofs"} waiting`
                        : `${approvedCount}/${team.members.length} verified`}
                    </span>
                  </div>
                  <p className="mt-1.5 truncate text-xs text-ink">{team.members.map((m) => m.fullName).join(", ") || "No members"}</p>
                </div>
              </button>
              <span className="absolute top-3 right-3 sm:top-4 sm:right-4">
                <JudgingToggle slug={event.slug} team={team} />
              </span>
              </div>
            );
          })}
        </div>
      )}

      {openTeam ? <TeamDetailDialog event={event} team={openTeam} onClose={() => setOpenTeamId(null)} /> : null}
    </>
  );
}

function RegistrationsQueue({ event }: { event: EventDetail }) {
  const { data: rows, isPending, error } = useParticipants(event.slug);
  const [filter, setFilter] = useState<ProofFilter>("pending");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const counts = useMemo(() => {
    const c: Record<ProofFilter, number> = { pending: 0, approved: 0, rejected: 0, all: rows?.length ?? 0 };
    for (const r of rows ?? []) c[r.proofStatus] += 1;
    return c;
  }, [rows]);

  const filterOptions: SelectOption<ProofFilter>[] = [
    { value: "pending", label: "Waiting", count: counts.pending },
    { value: "rejected", label: "Rejected", count: counts.rejected },
    { value: "approved", label: "Approved", count: counts.approved },
    { value: "all", label: "Everyone", count: counts.all },
  ];

  const visible = useMemo(
    () => (rows ?? []).filter((r) => (filter === "all" || r.proofStatus === filter) && matchesParticipant(r, query.trim())),
    [rows, filter, query],
  );

  if (isPending) return <p className="text-ink-muted">Loading registrations…</p>;
  if (error) return <p className="text-bad">{safeErrorMessage(error, "Couldn't load registrations.")}</p>;

  const all = rows ?? [];
  const open = all.find((r) => r.id === openId) ?? null;

  function next() {
    const waiting = all.filter((r) => r.proofStatus === "pending" && r.id !== openId && matchesParticipant(r, query.trim()));
    setOpenId(waiting[0]?.id ?? null);
  }

  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="relative flex-1">
          <span className="sr-only">Search by name, email, team or phone</span>
          <Icon icon={Search01Icon} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-ink-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search people"
            className="field pl-11"
          />
        </label>

        <div className="flex items-center gap-2 sm:shrink-0">
          <CustomSelect
            value={filter}
            options={filterOptions}
            onChange={setFilter}
            ariaLabel="Filter by screenshot status"
            className="flex-1 sm:w-48"
          />
          <a href={exportUrl(event.slug)} download className="btn-quiet shrink-0 text-sm">
            <Icon icon={Download04Icon} size={17} />
            CSV
          </a>
        </div>
      </div>

      <div className="mt-6 border-t border-ink/15">
        {visible.length === 0 ? (
          <p className="py-8 text-ink-muted">
            {filter === "pending" && !query ? "Nothing waiting. Every screenshot has been checked." : "Nobody matches that."}
          </p>
        ) : null}
        <ul>
          {visible.map((r) => (
            <li key={r.id} className="border-b border-ink/15">
              <button
                type="button"
                onClick={() => setOpenId(r.id)}
                className="grid w-full cursor-pointer grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-1 py-4 text-left transition-colors hover:bg-pastel-yellow/50 sm:grid-cols-[1.2fr_1.4fr_1fr_auto] sm:px-3"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{r.fullName}</span>
                  <span className="block truncate text-sm text-ink-muted">{r.phone}</span>
                </span>
                <span className="col-span-2 row-start-2 min-w-0 truncate font-mono text-sm sm:col-span-1 sm:row-start-auto">
                  {r.partnerEmail}
                </span>
                <span className="hidden min-w-0 truncate text-sm text-ink-muted sm:block">
                  {r.team ? `${r.team}${r.isLeader ? " (leader)" : ""}` : "No team"}
                </span>
                <span className="col-start-2 row-start-1 sm:col-start-auto sm:row-start-auto">
                  <ProofChip status={r.proofStatus} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      {open ? <ProofViewer event={event} row={open} onClose={() => setOpenId(null)} onDone={next} /> : null}
    </>
  );
}

type UnifiedAdminRow =
  | { kind: "active"; key: string; person: StaffMember }
  | { kind: "pending"; key: string; invite: PendingStaffMember };

function AdminsManager({ event }: { event: EventDetail }) {
  const { data: me } = useMe();
  const { data, isPending, error } = useStaff(event.slug);
  const grant = useGrantStaff(event.slug);
  const revoke = useRevokeStaff(event.slug);
  const revokePending = useRevokePendingStaff(event.slug);
  const [email, setEmail] = useState("");
  const canGrantSuper = hasPermission(me, "role:grant_admin");
  const [role, setRole] = useState<Role>(canGrantSuper ? "organizer" : "organizer");
  const [notice, setNotice] = useState<string | null>(null);
  const [removing, setRemoving] = useState<UnifiedAdminRow | null>(null);

  const roleOptions: SelectOption<Role>[] = [
    ...(canGrantSuper ? [{ value: "super_admin" as const, label: "Super admin" }] : []),
    { value: "organizer", label: "Organizer" },
    { value: "judge", label: "Judge" },
  ];

  const rows: UnifiedAdminRow[] = useMemo(() => {
    if (!data) return [];
    return [
      ...data.staff.map((person) => ({ kind: "active" as const, key: `a:${person.userId}:${person.role}`, person })),
      ...data.pending.map((invite) => ({ kind: "pending" as const, key: `p:${invite.email}:${invite.role}`, invite })),
    ];
  }, [data]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    const cleaned = email.trim().toLowerCase();
    if (!cleaned) return;
    grant.mutate(
      { email: cleaned, role },
      {
        onSuccess: () => {
          setEmail("");
          setNotice(`Added ${cleaned} as ${ROLE_LABELS[role]}. Once they sign in with Google, their name will update automatically.`);
        },
      },
    );
  }

  return (
    <div className="space-y-6">
      <section className="panel p-4 sm:p-6">
        <h2 className="text-lg font-bold tracking-tight sm:text-xl">Add an admin by Gmail</h2>
        <p className="mt-1 text-sm text-ink-muted">
          They get access the first time they sign in with Google.
        </p>

        <form onSubmit={onSubmit} className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="block flex-1">
            <span className="text-[13px] font-medium sm:text-sm">Google email</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="teammate@gmail.com"
              className="field mt-1.5"
            />
          </label>
          <div className="sm:w-64">
            <span className="block text-sm font-medium">Role</span>
            <CustomSelect value={role} options={roleOptions} onChange={setRole} ariaLabel="Select role" className="mt-1.5" />
          </div>
          <button type="submit" disabled={grant.isPending} className="btn-primary w-full shrink-0 sm:w-auto">
            <Icon icon={UserAdd01Icon} size={17} />
            {grant.isPending ? "Adding…" : "Add admin"}
          </button>
        </form>

        {notice ? (
          <p role="status" className="mt-4 flex items-center gap-2 border-2 border-ink bg-ok-bg px-4 py-2.5 text-sm font-bold text-ok">
            <Icon icon={Tick02Icon} size={16} />
            {notice}
          </p>
        ) : null}
        {grant.error ? (
          <p role="alert" className="mt-3 text-sm text-bad">
            {safeErrorMessage(grant.error, "Couldn't add that account. Try again.")}
          </p>
        ) : null}
      </section>

      {isPending ? <p className="text-ink-muted">Loading admins…</p> : null}
      {error ? <p className="text-bad">{safeErrorMessage(error, "Couldn't load admins.")}</p> : null}

      {data ? (
        <section className="panel p-4 sm:p-6">
          <h3 className="text-lg font-bold tracking-tight">Admins ({rows.length})</h3>
          <ul className="mt-4 divide-y divide-ink/15">
            {rows.map((row) => {
              const rowRole = row.kind === "active" ? row.person.role : row.invite.role;
              const canRemove = rowRole !== "super_admin" || canGrantSuper;
              return (
                <li key={row.key} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                  <div className="min-w-0">
                    {row.kind === "active" ? (
                      <>
                        <p className="truncate font-bold text-ink">{row.person.name}</p>
                        <p className="truncate font-mono text-xs text-ink-muted">{row.person.email}</p>
                      </>
                    ) : (
                      <>
                        <p className="truncate font-mono text-sm font-bold text-ink">{row.invite.email}</p>
                        <p className="text-xs text-ink-muted">Name updates on first Google sign-in</p>
                      </>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span
                      className={`inline-flex min-w-[108px] items-center justify-center rounded-full border border-ink/25 px-3 py-0.5 font-mono text-[11px] font-bold ${
                        rowRole === "super_admin" ? "bg-pastel-green" : "bg-pastel-yellow"
                      }`}
                    >
                      {ROLE_LABELS[rowRole]}
                    </span>
                    {canRemove ? (
                      <button
                        type="button"
                        onClick={() => setRemoving(row)}
                        className="cursor-pointer text-xs font-bold text-bad hover:underline"
                      >
                        Remove
                      </button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
          {revoke.error || revokePending.error ? (
            <p role="alert" className="mt-3 text-sm text-bad">
              {safeErrorMessage(revoke.error ?? revokePending.error, "Couldn't remove that admin.")}
            </p>
          ) : null}
        </section>
      ) : null}

      <ConfirmDialog
        open={Boolean(removing)}
        title="Remove admin access?"
        description={
          removing
            ? removing.kind === "active"
              ? `Remove ${ROLE_LABELS[removing.person.role]} access from ${removing.person.name} (${removing.person.email})?`
              : `Remove ${ROLE_LABELS[removing.invite.role]} access for ${removing.invite.email}?`
            : ""
        }
        confirmLabel="Yes, remove"
        busyLabel="Removing…"
        busy={revoke.isPending || revokePending.isPending}
        tone="danger"
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return;
          try {
            if (removing.kind === "active") {
              await revoke.mutateAsync({ userId: removing.person.userId, role: removing.person.role });
            } else {
              await revokePending.mutateAsync({ email: removing.invite.email, role: removing.invite.role });
            }
          } catch {
            // Surfaced via revoke.error / revokePending.error
          }
        }}
      />
    </div>
  );
}

const BULK_EMAIL_COPY: Record<BulkEmail, { label: string; title: string; about: string }> = {
  deadline: { label: "Deadline", title: "Send the deadline email?", about: "a live countdown to the deadline and a link to submit" },
  cheer: { label: "Keep building", title: "Send the keep-building email?", about: "the countdown, quick tips and when winners are announced" },
  lastday: { label: "Last day", title: "Send the last-day email?", about: "the countdown and a reminder that drafts don't submit themselves" },
};

/** Super admins email everyone registered (the deadline countdown or the keep-building nudge), after a preview or a test. */
function DeadlineEmailButton({ event }: { event: EventDetail }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<BulkEmail>("deadline");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const send = useSendDeadlineEmail(event.slug);
  if (!event.endsAt) return null;
  const copy = BULK_EMAIL_COPY[kind];

  async function run(test: boolean) {
    setNote(null);
    try {
      const result = await send.mutateAsync({ test, kind });
      setNote({ ok: true, text: test ? "Test sent. Check your inbox." : `Sent to ${result.sent} people.` });
    } catch (err) {
      setNote({ ok: false, text: safeErrorMessage(err) });
    }
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="btn-quiet">
        <Icon icon={Mail01Icon} size={17} />
        Email everyone
      </button>
      {note && !open ? (
        <p role="status" className={`w-full text-sm font-medium sm:w-auto ${note.ok ? "text-ok" : "text-bad"}`}>
          {note.text}
        </p>
      ) : null}
      <ConfirmDialog
        open={open}
        title={copy.title}
        description={`Everyone registered gets ${copy.about}, except teams that already made their final submission. Each email can go out once every 12 hours.`}
        confirmLabel="Send"
        cancelLabel="Not yet"
        busyLabel="Sending…"
        busy={send.isPending}
        onClose={() => setOpen(false)}
        onConfirm={() => run(false)}
      >
        <div role="radiogroup" aria-label="Which email" className="mt-4 grid grid-cols-2 border-2 border-ink">
          {(Object.keys(BULK_EMAIL_COPY) as BulkEmail[]).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              disabled={send.isPending}
              onClick={() => {
                setKind(k);
                setNote(null);
              }}
              className={`min-h-11 cursor-pointer px-3 text-sm font-bold ${kind === k ? "bg-ink text-white" : "bg-white text-ink hover:bg-surface"}`}
            >
              {BULK_EMAIL_COPY[k].label}
            </button>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm font-bold">
          <a href={deadlinePreviewUrl(event.slug, kind)} target="_blank" rel="noopener noreferrer" className="text-link underline-offset-2 hover:underline">
            Preview
          </a>
          <button
            type="button"
            disabled={send.isPending}
            onClick={() => void run(true)}
            className="cursor-pointer text-link underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:opacity-60"
          >
            Send me a test
          </button>
        </div>
        {note && open ? (
          <p role="status" className={`mt-3 text-sm font-medium ${note.ok ? "text-ok" : "text-bad"}`}>
            {note.text}
          </p>
        ) : null}
      </ConfirmDialog>
    </>
  );
}

/** Judging Sheet, Email everyone and Download (.zip) at the top of the dashboard. */
const SHOW_HEADER_ACTIONS = false;

export function Review() {
  const { data: event, isPending: eventPending, error: eventError } = useCurrentEvent();
  const { data: me, isPending: mePending } = useMe();
  const requestSignIn = useRequestSignIn();
  const [tab, setTab] = useState<AdminTab>("teams");
  const { data: overview, isPending: teamsPending, error: teamsError } = useAdminTeams(event?.slug ?? "", Boolean(me) && Boolean(event));
  const { data: sheets } = useSheetsStatus(event?.slug ?? "", Boolean(me) && Boolean(event) && Boolean(overview));

  if (eventPending || mePending) return <p className="wrap py-10 text-ink-muted">Loading…</p>;
  if (eventError instanceof ApiError && eventError.status === 404) return <NotFound />;
  if (eventError || !event) {
    return <p className="wrap py-10 text-bad">{safeErrorMessage(eventError)}</p>;
  }

  if (!me) {
    return (
      <div className="wrap py-6 sm:py-14">
        <section className="panel mx-auto max-w-lg p-5 sm:p-8">
          <span className="eyebrow">{event.name}</span>
          <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">Admin sign in</h1>
          <p className="mt-2 text-sm text-ink-muted sm:text-base">Use your Google admin email.</p>
          <button type="button" onClick={requestSignIn} className="btn-primary mt-6">
            <GoogleG className="size-4 shrink-0" />
            Sign in with Google
          </button>
        </section>
      </div>
    );
  }

  if (teamsError instanceof ApiError && teamsError.status === 403) {
    return (
      <div className="wrap py-6 sm:py-14">
        <section className="panel mx-auto max-w-lg p-5 sm:p-8">
          <h1 className="text-2xl font-bold tracking-tight">Admins only</h1>
          <p className="mt-2 text-ink-muted">
            Your account (<span className="font-mono text-ink">{me.email}</span>) doesn&apos;t have admin access yet. Ask an admin to add
            your Google email.
          </p>
        </section>
      </div>
    );
  }

  const stats = overview?.stats;
  const isSuperAdmin = hasPermission(me, "role:grant_admin");
  const seesResults = hasPermission(me, "judging:results", event.slug);
  const tabs: Array<{ key: AdminTab; label: string; count: number | undefined }> = [
    { key: "teams", label: "Teams", count: stats?.teams },
    ...(isSuperAdmin
      ? [
          { key: "registrations" as const, label: "People", count: stats?.participants },
          { key: "admins" as const, label: "Admins", count: undefined },
        ]
      : []),
    ...(seesResults ? [{ key: "results" as const, label: "Results", count: undefined }] : []),
  ];

  return (
    <div className="wrap py-5 sm:py-14">
      <span className="eyebrow">{event.name}</span>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-4xl">{isSuperAdmin ? "Admin dashboard" : "Submitted projects"}</h1>
        </div>

        {/* Hidden to keep the dashboard simple (owner, 17 Dec 2026). Set SHOW_HEADER_ACTIONS to true to bring them back. */}
        {SHOW_HEADER_ACTIONS ? (
        <div className="flex flex-wrap items-center gap-2.5">
          {sheets?.configured && sheets.sheetUrl ? (
            <a href={sheets.sheetUrl} target="_blank" rel="noopener noreferrer" className="btn-quiet">
              Judging Sheet
              <Icon icon={ArrowUpRight01Icon} size={16} />
            </a>
          ) : null}
          {hasPermission(me, "email:send") ? <DeadlineEmailButton event={event} /> : null}
          {isSuperAdmin ? (
            <DownloadZipMenu slug={event.slug} submittedCount={stats?.submittedTeams ?? 0} totalCount={stats?.teams ?? 0} />
          ) : (
            <a href={exportZipUrl(event.slug, "submitted")} download className="btn-primary">
              <Icon icon={Download04Icon} size={18} />
              Download submitted (.zip)
            </a>
          )}
        </div>
        ) : null}
      </div>

      {stats ? (
        isSuperAdmin ? (
          <div className="mt-4 grid grid-cols-3 gap-1.5 sm:mt-6 sm:grid-cols-5 sm:gap-3">
            {[
              { label: "Participants", value: stats.participants },
              { label: "Full teams", value: `${stats.fullTeams}/${stats.teams}`, hint: "complete" },
              { label: "Finalized", value: stats.finalizedTeams },
              { label: "Drafts", value: stats.submittedTeams - stats.finalizedTeams },
              { label: "Pending proofs", value: stats.pendingProofs },
            ].map((item) => (
              <div key={item.label} className="flex flex-col justify-between border-2 border-ink bg-white px-2 py-1.5 shadow-gdg-sm sm:px-4 sm:py-3">
                <p className="font-mono text-[9px] leading-tight font-bold tracking-wider text-ink-muted uppercase sm:text-[11px]">{item.label}</p>
                <p className="mt-1 text-right font-mono text-lg font-bold tabular-nums text-ink sm:mt-2 sm:text-2xl">
                  {item.hint ? <span className="mr-1 hidden font-sans text-xs font-medium text-ink-muted sm:inline">{item.hint}</span> : null}
                  {item.value}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-1.5 sm:mt-6 sm:max-w-md sm:gap-3">
            {[
              { label: "Submitted", value: stats.submittedTeams },
              { label: "Finalized", value: stats.finalizedTeams },
            ].map((item) => (
              <div key={item.label} className="flex flex-col justify-between border-2 border-ink bg-white px-2 py-1.5 shadow-gdg-sm sm:px-4 sm:py-3">
                <p className="font-mono text-[9px] leading-tight font-bold tracking-wider text-ink-muted uppercase sm:text-[11px]">{item.label}</p>
                <p className="mt-1 text-right font-mono text-lg font-bold tabular-nums text-ink sm:mt-2 sm:text-2xl">{item.value}</p>
              </div>
            ))}
          </div>
        )
      ) : null}

      {tabs.length > 1 ? (
        <div className="mt-5 border-b-2 border-ink pb-3 sm:mt-8 sm:pb-4">
          <div
            role="tablist"
            aria-label="Admin sections"
            className={`grid gap-1.5 sm:inline-grid sm:gap-2.5 ${tabs.length > 2 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2"}`}
          >
            {tabs.map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={tab === item.key}
                onClick={() => setTab(item.key)}
                className={`inline-flex min-h-9 min-w-0 cursor-pointer items-center justify-between gap-1.5 border-2 border-ink px-2.5 py-1.5 text-xs font-bold transition-colors sm:min-h-11 sm:min-w-[176px] sm:gap-3 sm:px-4 sm:py-2 sm:text-sm ${
                  tab === item.key ? "bg-ink text-white shadow-gdg-blue" : "bg-white text-ink hover:bg-pastel-yellow/50"
                }`}
              >
                <span>{item.label}</span>
                {item.count !== undefined ? (
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      tab === item.key ? "text-white/80" : "text-ink-muted"
                    }`}
                  >
                    {item.count}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="mt-8 border-t-2 border-ink" />
      )}

      <div className="mt-6">
        {tab === "teams" ? (
          teamsPending ? (
            <p className="text-ink-muted">Loading teams…</p>
          ) : teamsError ? (
            <p className="text-bad">{safeErrorMessage(teamsError, "Couldn't load teams.")}</p>
          ) : (
            <TeamsGrid event={event} teams={overview?.teams ?? []} isSuperAdmin={isSuperAdmin} />
          )
        ) : null}
        {isSuperAdmin && tab === "registrations" ? <RegistrationsQueue event={event} /> : null}
        {isSuperAdmin && tab === "admins" ? <AdminsManager event={event} /> : null}
        {seesResults && tab === "results" ? <JudgingResults event={event} canManage={hasPermission(me, "judging:manage", event.slug)} /> : null}
      </div>
    </div>
  );
}
