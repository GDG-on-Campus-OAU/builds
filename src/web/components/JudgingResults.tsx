import { ArrowDown01Icon, ArrowUp01Icon, Download04Icon } from "@hugeicons/core-free-icons";
import { Fragment, useState } from "react";
import type { EventDetail } from "../../shared/events";
import { DISAGREEMENT_POINTS, rubricMax, type ResultRow, type ResultsResponse, type Rubric } from "../../shared/judging";
import { safeErrorMessage } from "../lib/api";
import { useResults, useSetJudgingClosed } from "../lib/judging";
import { ConfirmDialog } from "./ConfirmDialog";
import { Icon } from "./Icon";

const points = (n: number | null) => (n === null ? "–" : Number.isInteger(n) ? String(n) : n.toFixed(1));
const disagree = (r: ResultRow) => r.judgeCount > 1 && r.spread >= DISAGREEMENT_POINTS;

/** A spreadsheet cell that can't run as a formula when opened (=, +, - or @ at the start). */
const cell = (v: string | number | null) => {
  const s = v === null ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

function downloadCsv(eventSlug: string, rubric: Rubric, data: ResultsResponse) {
  const head = ["Rank", "Team", "Project", ...rubric.criteria.map((c) => `${c.label} (/${c.max})`), `Final (/${rubricMax(rubric)})`, "Judges"];
  const rows = data.projects.map((p, i) => [
    p.average === null ? "" : i + 1,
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

function Chart({ rows, max }: { rows: ResultRow[]; max: number }) {
  const scored = rows.filter((r) => r.average !== null);
  if (scored.length === 0) return <p className="text-ink-muted">No scores yet. Results show here as judges score.</p>;
  return (
    <ol className="grid gap-2" aria-label="Final scores, highest first">
      {scored.map((r, i) => (
        <li key={r.id} className="grid grid-cols-[1.75rem_minmax(0,9rem)_1fr_3.5rem] items-center gap-2 sm:grid-cols-[2rem_minmax(0,14rem)_1fr_4rem] sm:gap-3">
          <span className="font-mono text-xs text-ink-muted tabular-nums sm:text-sm">{i + 1}</span>
          <span className="truncate text-xs font-bold sm:text-sm" title={`${r.projectName} (${r.teamName})`}>
            {r.projectName}
          </span>
          <span className="h-5 border-2 border-ink bg-surface sm:h-6">
            <span className={`block h-full ${i < 3 ? "bg-gdg-blue" : "bg-pastel-blue"}`} style={{ width: `${Math.max(0, Math.min(100, ((r.average ?? 0) / max) * 100))}%` }} />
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

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm sm:text-base">
          <span className={`mr-2 inline-flex items-center rounded-full border-2 border-ink px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase ${closed ? "bg-wait-bg" : "bg-ok-bg text-ok"}`}>
            {closed ? "Closed" : data.state === "open" ? "Judging open" : "Not open yet"}
          </span>
          Final score is the average of the judges who scored each project. Nobody can edit scores here.
        </p>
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

      <section className="panel p-4 sm:p-6">
        <h2 className="text-lg font-bold sm:text-2xl">Final scores</h2>
        <p className="mt-1 text-sm text-ink-muted">Out of {max}. Top three in blue.</p>
        <div className="mt-4">
          <Chart rows={data.projects} max={max} />
        </div>
      </section>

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

      <section>
        <h2 className="text-lg font-bold sm:text-2xl">Every project</h2>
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
              {data.projects.map((r, i) => {
                const isOpen = openRow === r.id;
                return (
                  <Fragment key={r.id}>
                    <tr className="cursor-pointer border-t border-ink/15 hover:bg-pastel-yellow/30" onClick={() => setOpenRow(isOpen ? null : r.id)}>
                      <td className="px-3 py-2.5 font-mono text-ink-muted tabular-nums">{r.average === null ? "–" : i + 1}</td>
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
