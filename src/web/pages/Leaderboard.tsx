import {
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowUpRight01Icon,
  CrownIcon,
} from "@hugeicons/core-free-icons";
import { useState } from "react";
import { Link } from "react-router";
import {
  placesOf,
  rubricMax,
  type LeaderboardReview,
  type LeaderboardRow,
  type Rubric,
} from "../../shared/judging";
import { Icon } from "../components/Icon";
import { Place } from "../components/Place";
import { ApiError, safeErrorMessage } from "../lib/api";
import { useCurrentEvent } from "../lib/events";
import { useLeaderboard } from "../lib/judging";
import { podium } from "../lib/podium";
import { NotFound } from "./NotFound";

const points = (n: number | null) => (n === null ? "–" : Number.isInteger(n) ? String(n) : n.toFixed(1));

function ProjectLink({ href, compact = false }: { href: string; compact?: boolean }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className={
        compact
          ? "inline-flex items-center gap-1 text-xs font-bold text-link underline underline-offset-4 hover:text-ink sm:text-sm"
          : "inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg border-2 border-ink bg-white px-2.5 text-xs font-bold text-ink transition-colors hover:bg-pastel-blue sm:min-h-9 sm:px-3 sm:text-sm"
      }
    >
      View project
      <Icon icon={ArrowUpRight01Icon} size={14} />
    </a>
  );
}

function Podium({ rows, places, max }: { rows: LeaderboardRow[]; places: Map<string, number>; max: number }) {
  const top = rows.filter((r) => (places.get(r.id) ?? 99) <= 3);
  if (top.length === 0) return null;

  return (
    <section aria-label="Top three">
      <ol className="grid gap-3 sm:grid-cols-3 sm:gap-4">
        {top.map((r) => {
          const place = places.get(r.id);
          const p = podium(place)!;
          return (
            <li key={r.id} className={`flex flex-col justify-between border-2 border-ink p-4 shadow-gdg-sm sm:p-5 ${p.bg}`}>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className={`inline-flex items-center gap-1.5 font-bold ${p.text}`}>
                    <Icon icon={CrownIcon} size={22} />
                    <span className="text-lg text-ink">{p.label}</span>
                  </span>
                  <span className="font-mono text-2xl font-bold tabular-nums">
                    {points(r.average)}
                    <span className="text-xs font-normal text-ink-muted">/{max}</span>
                  </span>
                </div>
                <p className="mt-3 truncate text-lg font-bold text-ink" title={r.projectName}>
                  {r.projectName}
                </p>
                <p className="truncate text-sm text-ink-muted">{r.teamName}</p>
              </div>
              <div className="mt-3 pt-2 border-t border-ink/15">
                <ProjectLink href={r.liveUrl} compact />
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function JudgeAccordion({ reviews, rubric, max }: { reviews: LeaderboardReview[]; rubric: Rubric; max: number }) {
  const [openJudge, setOpenJudge] = useState<number | null>(reviews.length > 0 ? 0 : null);

  if (reviews.length === 0) {
    return <p className="px-4 py-3 text-sm text-ink-muted">No judge reviews yet.</p>;
  }

  return (
    <div className="space-y-2 bg-surface/60 p-3 sm:p-4">
      <p className="font-mono text-[11px] font-bold tracking-wider text-ink-muted uppercase">
        Judge comments ({reviews.length})
      </p>
      <div className="space-y-2">
        {reviews.map((review, index) => {
          const isOpen = openJudge === index;
          return (
            <div key={review.label} className="overflow-hidden border-2 border-ink bg-white">
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpenJudge(isOpen ? null : index)}
                className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-pastel-yellow/35 sm:px-4"
              >
                <span className="text-sm font-bold text-ink sm:text-base">{review.label}</span>
                <span className="flex items-center gap-2.5">
                  <span className="font-mono text-xs font-bold tabular-nums text-ink sm:text-sm">
                    {points(review.total)}
                    <span className="font-normal text-ink-muted">/{max}</span>
                  </span>
                  <span
                    className={`grid size-6 shrink-0 place-items-center rounded-full border-2 border-ink bg-pastel-yellow transition-transform duration-150 ${
                      isOpen ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  >
                    <Icon icon={ArrowDown01Icon} size={13} />
                  </span>
                </span>
              </button>

              {isOpen ? (
                <div className="space-y-3 border-t-2 border-ink/10 px-3.5 py-3 sm:px-4 sm:py-3.5">
                  <div className="flex flex-wrap gap-1.5">
                    {rubric.criteria.map((c) => (
                      <span
                        key={c.id}
                        className="inline-flex items-center gap-1.5 rounded-full border border-ink/20 bg-surface px-2.5 py-0.5 font-mono text-[11px] text-ink"
                      >
                        <span className="text-ink-muted">{c.label.split(" ")[0]}</span>
                        <span className="font-bold tabular-nums">
                          {points(review.marks[c.id] ?? 0)}/{c.max}
                        </span>
                      </span>
                    ))}
                  </div>
                  <p className="text-sm leading-relaxed whitespace-pre-line text-ink">
                    {review.notes ? review.notes : <span className="text-ink-muted">No comment left.</span>}
                  </p>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ProjectCard({
  row,
  place,
  rubric,
  max,
  isOpen,
  onToggle,
}: {
  row: LeaderboardRow;
  place: number | undefined;
  rubric: Rubric;
  max: number;
  isOpen: boolean;
  onToggle: () => void;
}) {
  return (
    <article className="overflow-hidden border-2 border-ink bg-white shadow-gdg-sm">
      <div
        role="button"
        tabIndex={0}
        aria-expanded={isOpen}
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onToggle();
          }
        }}
        className="flex cursor-pointer flex-col gap-3 p-3.5 transition-colors hover:bg-pastel-yellow/25 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:p-5"
      >
        <div className="flex min-w-0 items-start gap-3 sm:items-center">
          <div className="w-12 shrink-0 pt-0.5 sm:pt-0">
            <Place place={place} />
          </div>
          <div className="min-w-0">
            <h3 className="truncate text-base font-bold text-ink sm:text-lg" title={row.projectName}>
              {row.projectName}
            </h3>
            <p className="truncate text-xs font-medium text-ink-muted sm:text-sm">{row.teamName}</p>
            {row.average !== null ? (
              <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[11px] text-ink-muted">
                {rubric.criteria.map((c) => (
                  <span key={c.id} className="tabular-nums">
                    {c.label.split(" ")[0]}: <b className="text-ink">{points(row.criteriaAverage[c.id] ?? 0)}</b>/{c.max}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 pl-15 sm:shrink-0 sm:justify-end sm:gap-3 sm:pl-0">
          <ProjectLink href={row.liveUrl} />

          <div className="flex items-center gap-2.5">
            <span className="font-mono text-lg font-bold tabular-nums text-ink sm:text-xl">
              {points(row.average)}
              <span className="text-xs font-normal text-ink-muted">/{max}</span>
            </span>
            <span
              className={`grid size-7 shrink-0 place-items-center rounded-full border-2 border-ink bg-white transition-transform duration-150 ${
                isOpen ? "rotate-180 bg-pastel-yellow" : ""
              }`}
              aria-hidden="true"
            >
              <Icon icon={ArrowDown01Icon} size={14} />
            </span>
          </div>
        </div>
      </div>

      {row.organizerNote ? (
        <p className="border-t-2 border-ink bg-bad-bg px-3.5 py-2.5 text-xs font-medium text-bad sm:px-5 sm:text-sm">
          <b>Organizers&apos; note:</b> {row.organizerNote}
        </p>
      ) : null}

      {isOpen ? (
        <div className="border-t-2 border-ink">
          <JudgeAccordion reviews={row.reviews} rubric={rubric} max={max} />
        </div>
      ) : null}
    </article>
  );
}

const SCREENING_REASONS = [
  {
    title: "Broken project URLs",
    detail: "Live links that failed to load, returned errors, or were unreachable during review.",
    dot: "bg-gdg-red",
  },
  {
    title: "Inaccessible demo links",
    detail: "Private or restricted links (such as locked Google Drive files or videos) that reviewers couldn't open.",
    dot: "bg-gdg-yellow",
  },
  {
    title: "Lack of Novac integration",
    detail: "Submissions without a working programmatic Novac payment integration.",
    dot: "bg-gdg-blue",
  },
  {
    title: "Lack of intentionality in the application",
    detail: "Incomplete prototypes, unadapted templates, or builds that didn't meaningfully address the brief.",
    dot: "bg-gdg-green",
  },
] as const;

function ScreenedNotice() {
  return (
    <section aria-label="Other submitted projects" className="relative pt-2">
      {/* Blurred placeholder rows behind the notice */}
      <div className="pointer-events-none space-y-3 select-none opacity-55 blur-[5px]" aria-hidden="true">
        {[1, 2, 3].map((n) => (
          <div
            key={n}
            className="flex items-center justify-between gap-4 border-2 border-ink/40 bg-surface/80 p-4 sm:p-5"
          >
            <div className="flex items-center gap-3">
              <span className="h-5 w-8 rounded bg-ink/20" />
              <div className="space-y-2">
                <span className="block h-4 w-36 rounded bg-ink/25 sm:w-52" />
                <span className="block h-3 w-24 rounded bg-ink/15 sm:w-32" />
              </div>
            </div>
            <div className="flex items-center gap-3">
              <span className="hidden h-8 w-24 rounded border-2 border-ink/25 bg-white sm:block" />
              <span className="h-5 w-14 rounded bg-ink/20" />
            </div>
          </div>
        ))}
      </div>

      {/* Frosted fade + centered explanation card */}
      <div className="relative -mt-44 bg-gradient-to-b from-white/20 via-white/85 to-white px-2 pt-8 pb-2 sm:-mt-52 sm:px-6 sm:pt-12">
        <div className="panel mx-auto max-w-3xl p-5 sm:p-8">
          <p className="eyebrow">Screening &amp; review</p>
          <h2 className="mt-1 text-xl font-bold tracking-tight sm:text-2xl">Other submitted projects</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted sm:text-base">
            All remaining submissions went through a rigorous screening process before final judging. Projects not listed above were screened out for one or more of the following reasons:
          </p>

          <ul className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3">
            {SCREENING_REASONS.map((reason) => (
              <li key={reason.title} className="flex items-start gap-2.5 border-2 border-ink/15 bg-surface/50 p-3">
                <span className={`mt-1.5 size-2.5 shrink-0 rounded-full border border-ink ${reason.dot}`} aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-ink">{reason.title}</p>
                  <p className="mt-0.5 text-xs leading-snug text-ink-muted">{reason.detail}</p>
                </div>
              </li>
            ))}
          </ul>

          <p className="mt-4 border-t-2 border-ink/10 pt-3.5 text-sm font-medium text-ink-muted">
            If you have any questions or concerns about your submission, please contact us at{" "}
            <a href="mailto:info@gdgoau.com" className="font-bold text-link underline underline-offset-4 hover:text-ink">
              info@gdgoau.com
            </a>
            .
          </p>
        </div>
      </div>
    </section>
  );
}

export function Leaderboard() {
  const { data: event, isPending: eventPending, error: eventError } = useCurrentEvent();
  const { data, isPending: boardPending, error: boardError } = useLeaderboard(event?.slug ?? "", Boolean(event));
  const [openProject, setOpenProject] = useState<string | null>(null);

  if (eventPending || (event && boardPending)) {
    return <p className="wrap py-16 text-center text-ink-muted">Loading leaderboard…</p>;
  }
  if (eventError instanceof ApiError && eventError.status === 404) return <NotFound />;
  if (eventError || !event) {
    return <p className="wrap py-16 text-center text-bad">{safeErrorMessage(eventError)}</p>;
  }
  if (boardError || !data) {
    return <p className="wrap py-16 text-center text-bad">{safeErrorMessage(boardError, "Couldn't load the leaderboard.")}</p>;
  }

  const rubric = data.rubric;
  const max = rubric ? rubricMax(rubric) : 100;
  const places = placesOf(data.projects);

  return (
    <>
      <section className="border-b-2 border-ink bg-pastel-yellow py-6 sm:py-12">
        <div className="wrap space-y-3">
          <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-bold text-ink hover:text-link sm:text-sm">
            <Icon icon={ArrowLeft01Icon} size={15} />
            Back to {event.name}
          </Link>
          <div className="text-center">
            <p className="eyebrow">{event.name}</p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-5xl">Leaderboard</h1>
            <p className="mx-auto mt-2 max-w-2xl text-sm font-medium text-ink/85 sm:text-base">
              Official read-only rankings. Open any project to visit the live build or read anonymized judge feedback.
            </p>
          </div>
        </div>
      </section>

      <div className="wrap space-y-8 py-6 sm:space-y-10 sm:py-12">
        {!rubric ? (
          <p className="panel p-6 text-center text-ink-muted">Leaderboard scores aren&apos;t available yet.</p>
        ) : data.projects.length === 0 ? (
          <p className="panel p-6 text-center text-ink-muted">No ranked projects yet. Check back soon.</p>
        ) : (
          <>
            <Podium rows={data.projects} places={places} max={max} />

            <section className="space-y-3">
              <div>
                <h2 className="text-xl font-bold tracking-tight sm:text-2xl">All projects</h2>
                <p className="mt-0.5 text-sm text-ink-muted">
                  Tap a project to open judge comments (Judge A, B, C…). Equal averages are split by the middle
                  judge&apos;s score.
                </p>
              </div>

              <div className="space-y-3">
                {data.projects.map((row) => (
                  <ProjectCard
                    key={row.id}
                    row={row}
                    place={places.get(row.id)}
                    rubric={rubric}
                    max={max}
                    isOpen={openProject === row.id}
                    onToggle={() => setOpenProject(openProject === row.id ? null : row.id)}
                  />
                ))}
              </div>
            </section>

            <ScreenedNotice />
          </>
        )}
      </div>
    </>
  );
}
