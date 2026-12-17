import { ArrowDown01Icon, ArrowUp01Icon, CrownIcon, Download04Icon, LockIcon, Search01Icon } from "@hugeicons/core-free-icons";
import { Fragment, useState } from "react";
import type { EventDetail } from "../../shared/events";
import { DISAGREEMENT_POINTS, placesOf, rubricMax, type ResultRow, type ResultsResponse, type Rubric } from "../../shared/judging";
import { safeErrorMessage } from "../lib/api";
import { useResults, useSetJudgingClosed, useSetScreenedOut } from "../lib/judging";
import { ConfirmDialog } from "./ConfirmDialog";
import { podium } from "../lib/podium";
import { Icon } from "./Icon";
import { Place } from "./Place";

const points = (n: number | null) => (n === null ? "–" : Number.isInteger(n) ? String(n) : n.toFixed(1));
const disagree = (r: ResultRow) => r.judgeCount > 1 && r.spread >= DISAGREEMENT_POINTS;

/** The "Judging open" chip and the line about how the final score works. */
const SHOW_STATE_LINE = false;

/** The "Final scores" bar chart under the podium. */
const SHOW_CHART = false;

/** The row of judges with how many projects each has scored. */
const SHOW_JUDGES = false;

function Podium({ rows, places, max }: { rows: ResultRow[]; places: Map<string, number>; max: number }) {
  const top = rows.filter((r) => (places.get(r.id) ?? 99) <= 3);
  if (top.length === 0) return null;
  return (
    <ol className="grid gap-3 sm:grid-cols-3" aria-label="Top three">
      {top.map((r) => {
        const place = places.get(r.id);
        const p = podium(place)!;
        return (
          <li key={r.id} className={`border-2 border-ink p-4 shadow-gdg-sm sm:p-5 ${p.bg}`}>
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
            <p className="mt-3 truncate text-lg font-bold" title={r.projectName}>
              {r.projectName}
            </p>
            <p className="truncate text-sm text-ink-muted">{r.teamName}</p>
          </li>
        );
      })}
    </ol>
  );
}

/** A spreadsheet cell that can't run as a formula when opened (=, +, - or @ at the start). */
const cell = (v: string | number | null) => {
  const s = v === null ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

function downloadCsv(eventSlug: string, rubric: Rubric, data: ResultsResponse) {
  const head = ["Rank", "Team", "Project", ...rubric.criteria.map((c) => `${c.label} (/${c.max})`), `Final (/${rubricMax(rubric)})`, "Judges"];
  const places = placesOf(data.projects);
  const rows = data.projects.map((p) => [
    places.get(p.id) ?? "",
    p.teamName,
    p.projectName,
    ...rubric.criteria.map((c) => (p.average === null ? null : (p.criteriaAverage[c.id] ?? 0))),
    p.average,
    p.judgeCount,
  ]);
  const csv = [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${eventSlug}-results.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function Chart({ rows, places, max }: { rows: ResultRow[]; places: Map<string, number>; max: number }) {
  const scored = rows.filter((r) => r.average !== null);
  if (scored.length === 0) return <p className="text-ink-muted">No scores yet. Results show here as judges score.</p>;
  return (
    <ol className="grid gap-2" aria-label="Final scores, highest first">
      {scored.map((r) => (
        <li key={r.id} className="grid grid-cols-[3.25rem_minmax(0,8rem)_1fr_3.5rem] items-center gap-2 sm:grid-cols-[3.75rem_minmax(0,14rem)_1fr_4rem] sm:gap-3">
          <Place place={places.get(r.id)} />
          <span className="truncate text-xs font-bold sm:text-sm" title={`${r.projectName} (${r.teamName})`}>
            {r.projectName}
          </span>
          <span className="h-5 border-2 border-ink bg-surface sm:h-6">
            <span className={`block h-full ${podium(places.get(r.id))?.bar ?? "bg-pastel-blue"}`} style={{ width: `${Math.max(0, Math.min(100, ((r.average ?? 0) / max) * 100))}%` }} />
          </span>
          <span className="text-right font-mono text-sm font-bold tabular-nums">{points(r.average)}</span>
        </li>
      ))}
    </ol>
  );
}

function JudgeBreakdown({ row, rubric }: { row: ResultRow; rubric: Rubric }) {
  if (row.scores.length === 0) return <p className="px-4 py-3 text-sm text-ink-muted">No judge has scored this yet.</p>;
  return (
    <div className="overflow-x-auto bg-surface/60 px-3 py-3 sm:px-4">
      <table className="w-full min-w-[560px] text-sm">
        <thead>
          <tr className="text-left font-mono text-[11px] tracking-wider text-ink-muted uppercase">
            <th className="py-1 pr-3 font-bold">Judge</th>
            {rubric.criteria.map((c) => (
              <th key={c.id} className="py-1 pr-3 text-right font-bold">
                {c.label.split(" ")[0]} /{c.max}
              </th>
            ))}
            <th className="py-1 pr-3 text-right font-bold">Total</th>
            <th className="py-1 font-bold">Notes</th>
          </tr>
        </thead>
        <tbody>
          {row.scores.map((s) => (
            <tr key={s.judgeId} className="border-t border-ink/10 align-top">
              <td className="py-1.5 pr-3 font-bold">{s.judgeName}</td>
              {rubric.criteria.map((c) => (
                <td key={c.id} className="py-1.5 pr-3 text-right font-mono tabular-nums">
                  {points(s.marks[c.id] ?? 0)}
                </td>
              ))}
              <td className="py-1.5 pr-3 text-right font-mono font-bold tabular-nums">{points(s.total)}</td>
              <td className="py-1.5 whitespace-pre-line text-ink-muted">{s.notes || "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Organizers screen projects out of judging. Every final project goes to the judges unless it's removed here, and a
 * project a judge has already scored stays (the server refuses to remove it).
 */
function Screening({ slug, data }: { slug: string; data: ResultsResponse }) {
  const set = useSetScreenedOut(slug);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const byName = <T extends { projectName: string }>(a: T, b: T) => a.projectName.localeCompare(b.projectName);
  const rows = [
    ...[...data.projects].sort(byName).map((p) => ({ id: p.id, projectName: p.projectName, teamName: p.teamName, removed: false, scored: p.judgeCount })),
    ...[...data.screenedOut].sort(byName).map((p) => ({ id: p.id, projectName: p.projectName, teamName: p.teamName, removed: true, scored: 0 })),
  ].filter((r) => q === "" || r.projectName.toLowerCase().includes(q) || r.teamName.toLowerCase().includes(q));
  const busyId = set.isPending ? set.variables?.id : undefined;

  return (
    <section>
      <h2 className="text-lg font-bold sm:text-2xl">Screening</h2>
      <p className="mt-1 text-sm text-ink-muted">
        {data.projects.length} with the judges, {data.screenedOut.length} removed. Removed projects are hidden from the judges. Once a judge scores
        a project, it stays.
      </p>
      <label className="mt-3 flex max-w-md items-center gap-2 border-2 border-ink bg-white px-3 focus-within:bg-chip">
        <Icon icon={Search01Icon} size={18} />
        <span className="sr-only">Find a project</span>
        <input
          className="min-h-11 w-full bg-transparent text-sm outline-none"
          placeholder="Project or team"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <ul className="mt-3 divide-y divide-ink/10 border-2 border-ink bg-white shadow-gdg-sm">
        {rows.length === 0 ? <li className="px-4 py-4 text-sm text-ink-muted">No project matches that.</li> : null}
        {rows.map((r) => (
          <li key={r.id} className={`flex items-center gap-3 px-3 py-2.5 sm:px-4 ${r.removed ? "bg-surface" : ""}`}>
            <span className={`min-w-0 flex-1 ${r.removed ? "text-ink-muted" : ""}`}>
              <span className={`block truncate font-bold ${r.removed ? "line-through" : ""}`}>{r.projectName}</span>
              <span className="block truncate text-xs text-ink-muted">{r.teamName}</span>
            </span>
            {r.removed ? (
              <>
                <span className="hidden font-mono text-[11px] font-bold tracking-wider text-ink-muted uppercase sm:inline">Removed</span>
                <button
                  type="button"
                  className="btn-quiet min-h-10 shrink-0 px-3 text-sm"
                  disabled={busyId === r.id}
                  onClick={() => set.mutate({ id: r.id, removed: false })}
                >
                  Put back
                </button>
              </>
            ) : r.scored > 0 ? (
              <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[11px] font-bold tracking-wider text-ok uppercase">
                <Icon icon={LockIcon} size={14} />
                Being judged · {r.scored}
              </span>
            ) : (
              <button
                type="button"
                className="btn-quiet min-h-10 shrink-0 px-3 text-sm"
                disabled={busyId === r.id}
                onClick={() => set.mutate({ id: r.id, removed: true })}
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      {set.error ? (
        <p role="alert" className="mt-2 text-sm text-bad">
          {safeErrorMessage(set.error)}
        </p>
      ) : null}
    </section>
  );
}

export function JudgingResults({ event, canManage }: { event: EventDetail; canManage: boolean }) {
  const { data, isPending, error } = useResults(event.slug);
  const setClosed = useSetJudgingClosed(event.slug);
  const [confirm, setConfirm] = useState(false);
  const [openRow, setOpenRow] = useState<string | null>(null);

  if (isPending) return <p className="text-ink-muted">Loading results…</p>;
  if (error || !data) return <p className="text-bad">{safeErrorMessage(error, "Couldn't load the results.")}</p>;
  if (!data.rubric) return <p className="text-ink-muted">This event has no judging guide yet.</p>;

  const rubric = data.rubric;
  const max = rubricMax(rubric);
  const closed = data.state === "closed";
  const total = data.projects.length;
  const places = placesOf(data.projects);

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Hidden to keep the dashboard simple (owner, 17 Dec 2026). Set SHOW_STATE_LINE to true to bring it back. */}
        {SHOW_STATE_LINE ? (
        <p className="text-sm sm:text-base">
          <span className={`mr-2 inline-flex items-center rounded-full border-2 border-ink px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase ${closed ? "bg-wait-bg" : "bg-ok-bg text-ok"}`}>
            {closed ? "Closed" : data.state === "open" ? "Judging open" : "Not open yet"}
          </span>
          Final score is the average of the judges who scored each project. Nobody can edit scores here.
        </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-quiet" onClick={() => downloadCsv(event.slug, rubric, data)}>
            <Icon icon={Download04Icon} size={18} />
            Download (.csv)
          </button>
          {canManage ? (
            <button type="button" className={closed ? "btn-quiet" : "btn-primary"} onClick={() => setConfirm(true)}>
              {closed ? "Reopen judging" : "Close judging"}
            </button>
          ) : null}
        </div>
      </div>

      <Podium rows={data.projects} places={places} max={max} />

      {/* Hidden: the podium already shows the top three (owner, 17 Dec 2026). Set SHOW_CHART to true to bring it back. */}
      {SHOW_CHART ? (
      <section className="panel p-4 sm:p-6">
        <h2 className="text-lg font-bold sm:text-2xl">Final scores</h2>
        <p className="mt-1 text-sm text-ink-muted">Out of {max}. Places update as judges score. Equal scores share a place.</p>
        <div className="mt-4">
          <Chart rows={data.projects} places={places} max={max} />
        </div>
      </section>
      ) : null}

      {/* Hidden to keep results simple (owner, 17 Dec 2026). Set SHOW_JUDGES to true to bring it back. */}
      {SHOW_JUDGES ? (
      <section>
        <h2 className="text-lg font-bold sm:text-2xl">Judges</h2>
        {data.judges.length === 0 ? (
          <p className="mt-2 text-ink-muted">No judges yet. Add them in the Admins tab.</p>
        ) : (
          <ul className="mt-3 flex flex-wrap gap-2">
            {data.judges.map((j) => (
              <li key={j.id} className="border-2 border-ink bg-white px-3 py-1.5 text-sm shadow-gdg-sm">
                <span className="font-bold">{j.name}</span>
                <span className="ml-2 font-mono text-ink-muted tabular-nums">
                  {j.scored}/{total}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      ) : null}

      <section>
        <h2 className="text-lg font-bold sm:text-2xl">Projects with the judges</h2>
        <p className="mt-1 text-sm text-ink-muted">Tap a project to see each judge&apos;s scores and notes.</p>
        <div className="mt-3 overflow-x-auto border-2 border-ink bg-white shadow-gdg-sm">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="border-b-2 border-ink bg-surface">
              <tr className="text-left font-mono text-[11px] tracking-wider text-ink-muted uppercase">
                <th className="px-3 py-2 font-bold">#</th>
                <th className="px-3 py-2 font-bold">Project</th>
                {rubric.criteria.map((c) => (
                  <th key={c.id} className="px-3 py-2 text-right font-bold" title={c.label}>
                    {c.label.split(" ")[0]} /{c.max}
                  </th>
                ))}
                <th className="px-3 py-2 text-right font-bold">Final /{max}</th>
                <th className="px-3 py-2 text-right font-bold">Judges</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {data.projects.length === 0 ? (
                <tr>
                  <td colSpan={rubric.criteria.length + 5} className="px-3 py-4 text-ink-muted">
                    Every project is removed. Put some back under Screening.
                  </td>
                </tr>
              ) : null}
              {data.projects.map((r) => {
                const isOpen = openRow === r.id;
                return (
                  <Fragment key={r.id}>
                    <tr className="cursor-pointer border-t border-ink/15 hover:bg-pastel-yellow/30" onClick={() => setOpenRow(isOpen ? null : r.id)}>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <Place place={places.get(r.id)} />
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="block font-bold">{r.projectName}</span>
                        <span className="block text-xs text-ink-muted">
                          {r.teamName}
                          {disagree(r) ? <span className="ml-2 font-bold text-bad">Judges differ by {points(r.spread)}</span> : null}
                        </span>
                      </td>
                      {rubric.criteria.map((c) => (
                        <td key={c.id} className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {r.average === null ? "–" : points(r.criteriaAverage[c.id] ?? 0)}
                        </td>
                      ))}
                      <td className="px-3 py-2.5 text-right font-mono text-base font-bold tabular-nums">{points(r.average)}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {r.judgeCount}/{data.judges.length}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button type="button" aria-expanded={isOpen} aria-label={isOpen ? "Hide judges' scores" : "Show judges' scores"} className="cursor-pointer">
                          <Icon icon={isOpen ? ArrowUp01Icon : ArrowDown01Icon} size={16} />
                        </button>
                      </td>
                    </tr>
                    {isOpen ? (
                      <tr>
                        <td colSpan={rubric.criteria.length + 5} className="p-0">
                          <JudgeBreakdown row={r} rubric={rubric} />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {canManage ? <Screening slug={event.slug} data={data} /> : null}

      <ConfirmDialog
        open={confirm}
        title={closed ? "Reopen judging?" : "Close judging?"}
        description={closed ? "Judges will be able to change their scores again." : "Judges won't be able to change any score after this. You can reopen it."}
        confirmLabel={closed ? "Yes, reopen" : "Yes, close judging"}
        busyLabel={closed ? "Reopening…" : "Closing…"}
        onClose={() => setConfirm(false)}
        onConfirm={async () => {
          // A failure shows under the page; the dialog closes either way.
          await setClosed.mutateAsync(!closed).catch(() => undefined);
          setConfirm(false);
        }}
      />
      {setClosed.error ? (
        <p role="alert" className="text-bad">
          {safeErrorMessage(setClosed.error)}
        </p>
      ) : null}
    </div>
  );
}
