import { ArrowDown01Icon, ArrowLeft01Icon, ArrowRight01Icon, ArrowUpRight01Icon, Tag01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router";
import { cleanMarkInput, NOTES_MAX, placesOf, rubricMax, scoreSchema, type JudgeProject, type JudgingResponse, type Rubric, type RubricCriterion } from "../../shared/judging";
import { GoogleG } from "../components/GoogleG";
import { Icon } from "../components/Icon";
import { Place } from "../components/Place";
import { ApiError, safeErrorMessage } from "../lib/api";
import { useCurrentEvent } from "../lib/events";
import { formatDay, formatTime } from "../lib/format";
import { useJudging, useSaveScore } from "../lib/judging";
import { useMe } from "../lib/session";
import { useRequestSignIn } from "../lib/signInContext";
import { tapGuard } from "../lib/tapGuard";
import { NotFound } from "./NotFound";

type Filter = "todo" | "done" | "all";

const points = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const position = (n: number) => String(n).padStart(2, "0");

function Notice({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <section className="panel mx-auto max-w-lg p-5 sm:p-8">
      <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
      {children ? <div className="mt-2 text-ink-muted">{children}</div> : null}
    </section>
  );
}

function LinkButton({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-9 items-center gap-1.5 border-2 border-ink bg-white px-3 text-sm font-bold text-ink hover:bg-pastel-blue"
    >
      {label}
      <Icon icon={ArrowUpRight01Icon} size={14} />
    </a>
  );
}

function Progress({ done, total }: { done: number; total: number }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="w-full sm:w-64">
      <div className="flex items-baseline justify-between font-mono text-xs text-ink-muted">
        <span>
          <span className="font-bold text-ink">{done}</span> of {total} scored
        </span>
        <span>{pct}%</span>
      </div>
      <div className="mt-1.5 h-2.5 border-2 border-ink bg-white" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
        <div className="h-full bg-gdg-green" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function RowEnd({ project, max }: { project: JudgeProject; max: number }) {
  if (project.ownTeam) return <span className="text-sm text-ink-muted">Your team</span>;
  if (project.myScore) {
    return (
      <span className="inline-flex items-center gap-2">
        <Icon icon={Tick02Icon} size={16} className="text-ok" />
        <span className="font-mono text-base font-bold tabular-nums">
          {points(project.myScore.total)}
          <span className="text-xs font-normal text-ink-muted">/{max}</span>
        </span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-sm font-bold text-ink">
      Score
      <Icon icon={ArrowRight01Icon} size={16} />
    </span>
  );
}

function ProjectList({ data, onOpen }: { data: JudgingResponse; onOpen: (id: string) => void }) {
  const [filter, setFilter] = useState<Filter>("todo");
  const scorable = data.projects.filter((p) => !p.ownTeam);
  const done = scorable.filter((p) => p.myScore).length;
  const max = data.rubric ? rubricMax(data.rubric) : 100;
  const numbered = data.projects.map((p, i) => ({ p, n: i + 1 }));
  // The Scored tab ranks this judge's own scores, highest first, so their 1st, 2nd and 3rd move as they score.
  const mine = numbered
    .filter(({ p }) => p.myScore)
    .sort((a, b) => (b.p.myScore?.total ?? 0) - (a.p.myScore?.total ?? 0));
  const places = placesOf(mine.map(({ p }) => ({ id: p.id, average: p.myScore?.total ?? null })));
  const shown = filter === "done" ? mine : numbered.filter(({ p }) => (filter === "all" ? true : !p.myScore && !p.ownTeam));
  const tabs = [
    { key: "todo" as const, label: "To score", count: scorable.length - done },
    { key: "done" as const, label: "Scored", count: done },
    { key: "all" as const, label: "All", count: data.projects.length },
  ];

  return (
    <>
      <div className="mt-6 flex flex-col-reverse gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div role="tablist" aria-label="Which projects" className="inline-flex border-2 border-ink bg-white">
          {tabs.map((item, i) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={filter === item.key}
              onClick={() => setFilter(item.key)}
              className={`inline-flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-2 px-4 text-sm font-bold sm:flex-none ${
                i > 0 ? "border-l-2 border-ink" : ""
              } ${filter === item.key ? "bg-ink text-white" : "text-ink hover:bg-surface"}`}
            >
              {item.label}
              <span className={`font-mono text-xs tabular-nums ${filter === item.key ? "text-white/70" : "text-ink-muted"}`}>{item.count}</span>
            </button>
          ))}
        </div>
        <Progress done={done} total={scorable.length} />
      </div>

      {data.projects.length === 0 ? (
        <div className="panel mt-4 p-6 text-center sm:p-10">
          <p className="font-bold">No projects to judge yet.</p>
          <p className="mt-1 text-sm text-ink-muted">Projects show here once the organizers are ready.</p>
        </div>
      ) : shown.length === 0 ? (
        <div className="panel mt-4 p-6 text-center sm:p-10">
          <p className="font-bold">{filter === "todo" ? "You've scored every project." : "Nothing here yet."}</p>
          {filter === "todo" ? <p className="mt-1 text-sm text-ink-muted">Thank you. You can still open any project to change your score.</p> : null}
        </div>
      ) : (
        <ul className="panel mt-4 divide-y divide-ink/10">
          {shown.map(({ p, n }) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => onOpen(p.id)}
                className="flex w-full cursor-pointer items-center gap-3 px-4 py-4 text-left hover:bg-surface sm:gap-6 sm:px-7 sm:py-5"
              >
                {filter === "done" ? (
                  <span className="w-12 shrink-0">
                    <Place place={places.get(p.id)} />
                  </span>
                ) : (
                  <span className="w-6 shrink-0 font-mono text-xs text-ink-muted tabular-nums">{position(n)}</span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-lg font-bold text-ink">{p.projectName}</span>
                  <span className="block truncate text-sm text-ink-muted">{p.teamName}</span>
                  {p.topic ? (
                    <span className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted">
                      <Icon icon={Tag01Icon} size={13} />
                      {p.topic}
                    </span>
                  ) : null}
                </span>
                <span className="shrink-0">
                  <RowEnd project={p} max={max} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function CriterionField({
  criterion,
  value,
  onChange,
  disabled,
}: {
  criterion: RubricCriterion;
  value: string;
  onChange: (v: string) => void;
  disabled: boolean;
}) {
  const n = Number(value.replace(",", "."));
  const pct = value.trim() !== "" && Number.isFinite(n) ? Math.max(0, Math.min(100, (n / criterion.max) * 100)) : 0;
  return (
    <div className="border-t border-ink/10 py-6 first:border-t-0 first:pt-0">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={`mark-${criterion.id}`} className="min-w-0 text-lg font-bold leading-snug">
          {criterion.label}
        </label>
        <span className="flex h-12 shrink-0 items-stretch border-2 border-ink bg-white focus-within:bg-chip">
          <input
            id={`mark-${criterion.id}`}
            className="w-20 bg-transparent px-2 text-right font-mono text-lg font-bold tabular-nums text-ink outline-none disabled:text-ink-muted"
            inputMode="decimal"
            autoComplete="off"
            value={value}
            disabled={disabled}
            onChange={(e) => onChange(cleanMarkInput(e.target.value, criterion.max))}
            aria-describedby={`max-${criterion.id}`}
          />
          <span id={`max-${criterion.id}`} className="flex items-center border-l-2 border-ink bg-surface px-2 font-mono text-sm text-ink-muted">
            /{criterion.max}
          </span>
        </span>
      </div>
      <div className="mt-3 h-1.5 bg-ink/10" aria-hidden="true">
        <div className="h-full bg-gdg-blue" style={{ width: `${pct}%` }} />
      </div>
      <details className="group mt-3">
        <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-sm text-ink-muted select-none hover:text-ink [&::-webkit-details-marker]:hidden">
          What to look for
          <Icon icon={ArrowDown01Icon} size={14} className="group-open:rotate-180" />
        </summary>
        <p className="mt-2 text-sm leading-6 text-ink-muted">{criterion.lookFor}</p>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2">
          {criterion.bands.map((b) => (
            <div key={b.label} className="border border-ink/20 bg-surface/60 p-3.5">
              <dt className="flex justify-between gap-2 text-xs font-bold">
                <span>{b.label}</span>
                <span className="font-mono text-ink-muted">{b.points}</span>
              </dt>
              <dd className="mt-1.5 text-[13px] leading-5 text-ink-muted">{b.text}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}

function ScoreForm({
  slug,
  rubric,
  project,
  closed,
  onNext,
}: {
  slug: string;
  rubric: Rubric;
  project: JudgeProject;
  closed: boolean;
  onNext: (() => void) | null;
}) {
  const save = useSaveScore(slug);
  const guard = useRef(tapGuard()).current;
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(rubric.criteria.map((c) => [c.id, project.myScore ? String(project.myScore.marks[c.id] ?? "") : ""])),
  );
  const [notes, setNotes] = useState(project.myScore?.notes ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const numbers = Object.fromEntries(rubric.criteria.map((c) => [c.id, values[c.id]?.trim() === "" ? NaN : Number(values[c.id]?.replace(",", "."))]));
  const total = Object.values(numbers).reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0);
  const max = rubricMax(rubric);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (closed || !guard.start()) return;
    setSavedAt(null);
    const parsed = scoreSchema(rubric).safeParse({ marks: numbers, notes });
    if (!parsed.success) {
      const missing = rubric.criteria.find((c) => !Number.isFinite(numbers[c.id]));
      setProblem(missing ? `Give a score for ${missing.label}.` : (parsed.error.issues[0]?.message ?? "Check your scores."));
      guard.end();
      return;
    }
    setProblem(null);
    save.mutate(
      { id: project.id, ...parsed.data },
      {
        onSuccess: (r) => setSavedAt(r.updatedAt),
        onSettled: () => guard.end(),
      },
    );
  }

  const busy = save.isPending;
  return (
    <form onSubmit={submit} noValidate className="panel lg:sticky lg:top-24 lg:max-h-[calc(100vh-7.5rem)] lg:overflow-y-auto">
      <div className="flex items-center justify-between gap-3 border-b-2 border-ink bg-ink px-5 py-4 text-white sm:px-8">
        <h2 className="text-lg font-bold">Your score</h2>
        <p className="font-mono text-3xl font-bold tabular-nums" aria-live="polite">
          {points(total)}
          <span className="text-sm font-normal text-white/60"> / {max}</span>
        </p>
      </div>
      <div className="p-5 sm:p-8">
        <div>
          {rubric.criteria.map((c) => (
            <CriterionField
              key={c.id}
              criterion={c}
              value={values[c.id] ?? ""}
              disabled={closed || busy}
              onChange={(v) => {
                setValues((prev) => ({ ...prev, [c.id]: v }));
                setSavedAt(null);
              }}
            />
          ))}
        </div>
        <p className="text-xs text-ink-muted">Whole or half points, like 7 or 7.5.</p>
        <label className="mt-4 block">
          <span className="text-sm font-bold">Notes</span>
          <span className="ml-1.5 text-xs text-ink-muted">Only organizers see these.</span>
          <textarea
            className="field mt-2 min-h-28 text-sm"
            maxLength={NOTES_MAX}
            value={notes}
            disabled={closed || busy}
            onChange={(e) => {
              setNotes(e.target.value);
              setSavedAt(null);
            }}
          />
        </label>

        {problem ? (
          <p role="alert" className="mt-3 text-sm font-bold text-bad">
            {problem}
          </p>
        ) : save.error ? (
          <p role="alert" className="mt-3 text-sm font-bold text-bad">
            {safeErrorMessage(save.error)}
          </p>
        ) : null}

        {closed ? (
          <p className="mt-4 text-sm text-ink-muted">Judging is closed, so this score is final.</p>
        ) : savedAt ? (
          <div className="mt-4 grid gap-2">
            <p role="status" className="inline-flex items-center gap-1.5 text-sm font-bold text-ok">
              <Icon icon={Tick02Icon} size={16} />
              Saved at {formatTime(savedAt)}
            </p>
            {onNext ? (
              <button type="button" className="btn-primary w-full" onClick={onNext}>
                Next project
                <Icon icon={ArrowRight01Icon} size={16} />
              </button>
            ) : (
              <p className="text-sm text-ink-muted">That was the last one to score. Thank you.</p>
            )}
          </div>
        ) : (
          <button type="submit" className="btn-primary mt-4 w-full" disabled={busy}>
            {busy ? "Saving…" : project.myScore ? "Save changes" : "Save score"}
          </button>
        )}
      </div>
    </form>
  );
}

function ProjectDetail({
  slug,
  data,
  project,
  onBack,
  onGo,
  onNext,
}: {
  slug: string;
  data: JudgingResponse;
  project: JudgeProject;
  onBack: () => void;
  onGo: (id: string) => void;
  onNext: (() => void) | null;
}) {
  const index = data.projects.findIndex((p) => p.id === project.id);
  const prev = data.projects[index - 1];
  const next = data.projects[index + 1];
  const answers = [
    { q: "About the project", a: project.about },
    { q: "Why this project", a: project.why },
    { q: `How they used ${data.partnerName}`, a: project.partnerIntegration },
  ];
  const step = "inline-flex size-10 cursor-pointer items-center justify-center border-2 border-ink bg-white hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <div className="mt-6">
      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={onBack} className="inline-flex min-h-10 cursor-pointer items-center gap-1 text-sm font-bold text-ink hover:underline">
          <Icon icon={ArrowLeft01Icon} size={16} />
          All projects
        </button>
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-ink-muted tabular-nums">
            {index + 1} of {data.projects.length}
          </span>
          <button type="button" className={step} disabled={!prev} onClick={() => prev && onGo(prev.id)} aria-label="Previous project">
            <Icon icon={ArrowLeft01Icon} size={16} />
          </button>
          <button type="button" className={step} disabled={!next} onClick={() => next && onGo(next.id)} aria-label="Next project">
            <Icon icon={ArrowRight01Icon} size={16} />
          </button>
        </div>
      </div>

      <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-start lg:gap-10">
        <article className="panel">
          <header className="border-b-2 border-ink p-5 sm:p-8">
            <p className="font-mono text-xs font-bold tracking-wider text-ink-muted uppercase">{project.teamName}</p>
            <h2 className="mt-1.5 text-2xl font-bold tracking-tight sm:text-4xl">{project.projectName}</h2>
            <div className="mt-4 flex flex-wrap gap-2">
              <LinkButton href={project.liveUrl} label="Open project" />
              <LinkButton href={project.presentationUrl} label="Demo" />
              {project.githubUrl ? <LinkButton href={project.githubUrl} label="GitHub" /> : null}
            </div>
          </header>
          <dl className="divide-y divide-ink/10">
            {answers.map((item) => (
              <div key={item.q} className="p-5 sm:p-8">
                <dt className="font-mono text-xs font-bold tracking-wider text-ink-muted uppercase">{item.q}</dt>
                <dd className="mt-3 max-w-[70ch] text-base leading-7 whitespace-pre-line text-ink">{item.a}</dd>
              </div>
            ))}
          </dl>
        </article>
        {project.ownTeam ? (
          <section className="panel p-4 sm:p-6 lg:sticky lg:top-24">
            <h2 className="text-lg font-bold">You're on this team</h2>
            <p className="mt-1 text-ink-muted">So you can't score it. The other judges will.</p>
          </section>
        ) : (
          <ScoreForm key={project.id} slug={slug} rubric={data.rubric!} project={project} closed={data.state === "closed"} onNext={onNext} />
        )}
      </div>
    </div>
  );
}

export function Judge() {
  const { data: event, isPending: eventPending, error: eventError } = useCurrentEvent();
  const { data: me, isPending: mePending } = useMe();
  const requestSignIn = useRequestSignIn();
  const { data, isPending, error, refetch } = useJudging(event?.slug ?? "", Boolean(me) && Boolean(event));
  const [params, setParams] = useSearchParams();
  const openId = params.get("p");

  const order = useMemo(() => data?.projects ?? [], [data]);
  if (eventPending || mePending) return <p className="wrap py-10 text-ink-muted">Loading…</p>;
  if (eventError instanceof ApiError && eventError.status === 404) return <NotFound />;
  if (eventError || !event) return <p className="wrap py-10 text-bad">{safeErrorMessage(eventError)}</p>;

  if (!me) {
    return (
      <div className="wrap py-6 sm:py-14">
        <section className="panel mx-auto max-w-lg p-5 sm:p-8">
          <span className="eyebrow">{event.name}</span>
          <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">Judge sign in</h1>
          <p className="mt-2 text-sm text-ink-muted sm:text-base">Use the Google email the organizers added.</p>
          <button type="button" onClick={requestSignIn} className="btn-primary mt-6">
            <GoogleG className="size-4 shrink-0" />
            Sign in with Google
          </button>
        </section>
      </div>
    );
  }

  const page = (body: React.ReactNode) => <div className="mx-auto w-full max-w-[1480px] px-4 py-5 sm:px-8 sm:py-14 xl:px-12">{body}</div>;
  if (error instanceof ApiError && error.status === 403) {
    return page(
      <Notice title="Judges only">
        Your account (<span className="font-mono text-ink">{me.email}</span>) isn&apos;t a judge for this event yet. Ask an organizer to add
        your Google email.
      </Notice>,
    );
  }
  if (isPending) return page(<p className="text-ink-muted">Loading projects…</p>);
  if (error || !data) {
    return page(
      <Notice title="Couldn't load the projects">
        <p>{safeErrorMessage(error)}</p>
        <button type="button" className="btn-quiet mt-4" onClick={() => void refetch()}>
          Try again
        </button>
      </Notice>,
    );
  }
  if (data.state === "not_ready") return page(<Notice title="Judging isn't set up yet">The organizers haven't added the scoring guide.</Notice>);
  if (data.state === "waiting") {
    const at = data.opensAt;
    return page(
      <Notice title="Judging opens soon">
        {at ? `Projects can change until submissions close. Judging opens ${formatDay(at)} at ${formatTime(at)}.` : "Projects can still change."}
      </Notice>,
    );
  }

  const open = openId ? order.find((p) => p.id === openId) : undefined;
  const go = (id: string | null) => {
    setParams(id ? { p: id } : {});
    window.scrollTo({ top: 0 });
  };
  const nextUnscored = open ? order.find((p) => p.id !== open.id && !p.myScore && !p.ownTeam) : undefined;

  return page(
    <>
      <span className="eyebrow">{event.name}</span>
      <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-4xl">Judging</h1>
      {data.state === "closed" ? (
        <p className="mt-2 border-2 border-ink bg-wait-bg px-3 py-2 text-sm font-bold sm:inline-block">Judging is closed. Scores are final.</p>
      ) : (
        <>
        <p className="mt-2 text-sm text-ink-muted sm:text-base">Score each project on your own. Other judges can't see your scores.</p>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted">
          <Icon icon={Tag01Icon} size={13} />
          The word under each team says what the project is about.
        </p>
        </>
      )}
      {open ? (
        <ProjectDetail slug={event.slug} data={data} project={open} onBack={() => go(null)} onGo={(id) => go(id)} onNext={nextUnscored ? () => go(nextUnscored.id) : null} />
      ) : (
        <ProjectList data={data} onOpen={(id) => go(id)} />
      )}
    </>,
  );
}
