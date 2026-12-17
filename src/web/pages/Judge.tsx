import { ArrowLeft01Icon, ArrowRight01Icon, ArrowUpRight01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router";
import { NOTES_MAX, rubricMax, scoreSchema, type JudgeProject, type JudgingResponse, type Rubric, type RubricCriterion } from "../../shared/judging";
import { GoogleG } from "../components/GoogleG";
import { Icon } from "../components/Icon";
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

function Notice({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <section className="panel mx-auto max-w-lg p-5 sm:p-8">
      <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
      {children ? <div className="mt-2 text-ink-muted">{children}</div> : null}
    </section>
  );
}

function StatusChip({ project }: { project: JudgeProject }) {
  const chip = "inline-flex items-center rounded-full border-2 border-ink px-2.5 py-0.5 font-mono text-[11px] font-bold whitespace-nowrap uppercase";
  if (project.ownTeam) return <span className={`${chip} border-ink/25 bg-surface text-ink-muted`}>Your team</span>;
  if (project.myScore) return <span className={`${chip} bg-ok-bg text-ok`}>Scored</span>;
  return <span className={`${chip} bg-wait-bg text-wait`}>Not yet</span>;
}

function LinkButton({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-8 items-center gap-1 border-2 border-ink bg-white px-2.5 text-xs font-bold text-ink hover:bg-pastel-blue sm:min-h-9 sm:text-sm"
    >
      {label}
      <Icon icon={ArrowUpRight01Icon} size={14} />
    </a>
  );
}

function ProjectList({ data, onOpen }: { data: JudgingResponse; onOpen: (id: string) => void }) {
  const [filter, setFilter] = useState<Filter>("todo");
  const scorable = data.projects.filter((p) => !p.ownTeam);
  const done = scorable.filter((p) => p.myScore).length;
  const max = data.rubric ? rubricMax(data.rubric) : 100;
  const shown = data.projects.filter((p) =>
    filter === "all" ? true : filter === "done" ? Boolean(p.myScore) : !p.myScore && !p.ownTeam,
  );

  return (
    <>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-b-2 border-ink pb-3">
        <div role="tablist" aria-label="Which projects" className="inline-grid grid-cols-3 gap-1.5">
          {[
            { key: "todo" as const, label: "To score", count: scorable.length - done },
            { key: "done" as const, label: "Scored", count: done },
            { key: "all" as const, label: "All", count: data.projects.length },
          ].map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={filter === item.key}
              onClick={() => setFilter(item.key)}
              className={`inline-flex min-h-9 cursor-pointer items-center justify-between gap-2 border-2 border-ink px-3 text-xs font-bold sm:min-h-10 sm:min-w-[132px] sm:text-sm ${
                filter === item.key ? "bg-ink text-white shadow-gdg-blue" : "bg-white text-ink hover:bg-pastel-yellow/50"
              }`}
            >
              <span>{item.label}</span>
              <span className={`font-mono tabular-nums ${filter === item.key ? "text-white/80" : "text-ink-muted"}`}>{item.count}</span>
            </button>
          ))}
        </div>
        <p className="font-mono text-xs text-ink-muted sm:text-sm">
          {done} of {scorable.length} scored
        </p>
      </div>

      {shown.length === 0 ? (
        <p className="mt-6 text-ink-muted">{filter === "todo" ? "You've scored every project. Thank you." : "Nothing here yet."}</p>
      ) : (
        <div className="mt-4 border-2 border-ink bg-white shadow-gdg-sm">
          <div className="hidden grid-cols-[1.6fr_1fr_auto_auto] gap-4 border-b-2 border-ink bg-surface px-4 py-2 font-mono text-[11px] font-bold tracking-wider text-ink-muted uppercase sm:grid">
            <span>Project</span>
            <span>Links</span>
            <span className="w-20 text-right">My score</span>
            <span className="w-20">Status</span>
          </div>
          <ul>
            {shown.map((p) => (
              <li key={p.id} className="border-b border-ink/15 last:border-b-0">
                <div className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 px-3 py-3 sm:grid-cols-[1.6fr_1fr_auto_auto] sm:gap-4 sm:px-4">
                  <button type="button" onClick={() => onOpen(p.id)} className="min-w-0 cursor-pointer text-left">
                    <span className="block truncate font-bold text-ink hover:underline">{p.projectName}</span>
                    <span className="block truncate text-xs text-ink-muted sm:text-sm">{p.teamName}</span>
                  </button>
                  <div className="order-last col-span-2 flex flex-wrap gap-1.5 sm:order-none sm:col-span-1">
                    <LinkButton href={p.liveUrl} label="Project" />
                    <LinkButton href={p.presentationUrl} label="Demo" />
                    {p.githubUrl ? <LinkButton href={p.githubUrl} label="GitHub" /> : null}
                  </div>
                  <span className="text-right font-mono text-sm font-bold tabular-nums sm:w-20">
                    {p.myScore ? `${points(p.myScore.total)}/${max}` : "–"}
                  </span>
                  <span className="hidden sm:block sm:w-20">
                    <StatusChip project={p} />
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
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
  return (
    <div className="border-t-2 border-ink/10 pt-4 first:border-t-0 first:pt-0">
      <div className="flex items-start justify-between gap-3">
        <label htmlFor={`mark-${criterion.id}`} className="font-bold">
          {criterion.label}
        </label>
        <span className="flex shrink-0 items-center gap-2">
          <input
            id={`mark-${criterion.id}`}
            className="field w-20 text-right font-mono tabular-nums sm:w-24"
            inputMode="decimal"
            autoComplete="off"
            value={value}
            disabled={disabled}
            onChange={(e) => onChange(e.target.value)}
            placeholder="0"
          />
          <span className="w-10 font-mono text-sm text-ink-muted">/ {criterion.max}</span>
        </span>
      </div>
      <details className="group mt-2">
        <summary className="cursor-pointer text-sm text-link select-none">What to look for</summary>
        <p className="mt-2 text-sm text-ink-muted">{criterion.lookFor}</p>
        <dl className="mt-3 grid gap-2 sm:grid-cols-2">
          {criterion.bands.map((b) => (
            <div key={b.label} className="border-2 border-ink/15 p-2.5">
              <dt className="flex justify-between gap-2 text-xs font-bold">
                <span>{b.label}</span>
                <span className="font-mono text-ink-muted">{b.points}</span>
              </dt>
              <dd className="mt-1 text-xs text-ink-muted">{b.text}</dd>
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
    <form onSubmit={submit} noValidate className="panel p-4 sm:p-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-bold sm:text-2xl">Your score</h2>
        <p className="font-mono text-2xl font-bold tabular-nums sm:text-3xl" aria-live="polite">
          {points(total)}
          <span className="text-base text-ink-muted"> / {max}</span>
        </p>
      </div>
      <div className="mt-5 grid gap-4">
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
      <label className="mt-5 block">
        <span className="font-bold">Notes</span>
        <span className="mt-0.5 block text-sm text-ink-muted">Only organizers see these.</span>
        <textarea
          className="field mt-2 min-h-24"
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
        <p role="alert" className="mt-3 text-bad">
          {problem}
        </p>
      ) : save.error ? (
        <p role="alert" className="mt-3 text-bad">
          {safeErrorMessage(save.error)}
        </p>
      ) : null}

      {closed ? (
        <p className="mt-5 text-ink-muted">Judging is closed, so this score is final.</p>
      ) : (
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? "Saving…" : project.myScore ? "Save changes" : "Save score"}
          </button>
          {savedAt ? (
            <span role="status" className="inline-flex items-center gap-1 text-sm font-bold text-ok">
              <Icon icon={Tick02Icon} size={16} />
              Saved at {formatTime(savedAt)}
            </span>
          ) : null}
          {savedAt && onNext ? (
            <button type="button" className="btn-quiet" onClick={onNext}>
              Next project
              <Icon icon={ArrowRight01Icon} size={16} />
            </button>
          ) : null}
        </div>
      )}
    </form>
  );
}

function ProjectDetail({
  slug,
  data,
  project,
  onBack,
  onNext,
}: {
  slug: string;
  data: JudgingResponse;
  project: JudgeProject;
  onBack: () => void;
  onNext: (() => void) | null;
}) {
  const answers = [
    { q: "1. About the project", a: project.about },
    { q: "2. Why this project", a: project.why },
    { q: `3. How they used ${data.partnerName}`, a: project.partnerIntegration },
  ];
  return (
    <div className="mt-4">
      <button type="button" onClick={onBack} className="inline-flex min-h-9 cursor-pointer items-center gap-1 text-sm font-bold text-link">
        <Icon icon={ArrowLeft01Icon} size={16} />
        All projects
      </button>
      <div className="mt-3 grid gap-5 lg:grid-cols-[1fr_1.1fr] lg:items-start">
        <section className="panel p-4 sm:p-6">
          <p className="text-sm text-ink-muted">{project.teamName}</p>
          <h2 className="mt-1 text-xl font-bold sm:text-3xl">{project.projectName}</h2>
          <div className="mt-3 flex flex-wrap gap-1.5">
            <LinkButton href={project.liveUrl} label="Project" />
            <LinkButton href={project.presentationUrl} label="Demo" />
            {project.githubUrl ? <LinkButton href={project.githubUrl} label="GitHub" /> : null}
          </div>
          <dl className="mt-5 grid gap-4">
            {answers.map((item) => (
              <div key={item.q}>
                <dt className="text-sm font-bold">{item.q}</dt>
                <dd className="mt-1 text-sm whitespace-pre-line text-ink-muted">{item.a}</dd>
              </div>
            ))}
          </dl>
        </section>
        {project.ownTeam ? (
          <section className="panel p-4 sm:p-6">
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

  const page = (body: React.ReactNode) => <div className="wrap py-5 sm:py-14">{body}</div>;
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
        <p className="mt-2 text-sm text-ink-muted sm:text-base">Score each project on your own. Other judges can't see your scores.</p>
      )}
      {open ? (
        <ProjectDetail slug={event.slug} data={data} project={open} onBack={() => go(null)} onNext={nextUnscored ? () => go(nextUnscored.id) : null} />
      ) : (
        <ProjectList data={data} onOpen={(id) => go(id)} />
      )}
    </>,
  );
}
