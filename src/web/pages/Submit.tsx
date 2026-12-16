import { ArrowRight01Icon, ArrowUpRight01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { useIsMutating } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router";
import type { EventDetail } from "../../shared/events";
import { ANSWER_MAX, normalizeLineBreaks, SUBMISSION_MAX_BYTES, submissionProblem, submissionSchema, type MySubmissionResponse, type TeamSubmission } from "../../shared/projects";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { GoogleG } from "../components/GoogleG";
import { Icon } from "../components/Icon";
import { ApiError, safeErrorMessage } from "../lib/api";
import { submissionScreenshotUrl, submitKey, useCurrentEvent, useMySubmission, useSubmitProject } from "../lib/events";
import { formatDay, formatTime } from "../lib/format";
import { uploadNearDeadline } from "../lib/uploadHelp";
import { clearLocalDraft, deviceStore, DRAFT_FIELDS, loadLocalDraft, saveLocalDraft, typedSinceSave, type DraftFields } from "../lib/localDraft";
import { tapGuard } from "../lib/tapGuard";
import { prepareImageUpload } from "../lib/image";
import { useMe } from "../lib/session";
import { useRequestSignIn } from "../lib/signInContext";
import { NotFound } from "./NotFound";

const input = "field";

/** One section of the page frame, split from the one above by a thin line. No title: just the content, no line. */
function Card({ title, children }: { title?: string; children: ReactNode }) {
  if (!title) return <section>{children}</section>;
  return (
    <section className="border-t-2 border-ink/10 pt-5 first:border-t-0 first:pt-0 sm:pt-7">
      <h2 className="text-base font-bold sm:text-2xl sm:font-medium">{title}</h2>
      <div className="mt-3 sm:mt-5">{children}</div>
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="text-[13px] font-medium sm:text-base">{label}</span>
      {hint ? <span className="mt-0.5 block text-[11px] text-ink-muted sm:text-sm">{hint}</span> : null}
      <span className="mt-2 block">{children}</span>
    </label>
  );
}

function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="mt-3 text-bad">
      {typeof error === "string" ? error : safeErrorMessage(error)}
    </p>
  );
}


/** A long answer with a live count, so a team sees the limit before they hit it. */
function AnswerBox({ name, defaultValue, placeholder, className }: { name: string; defaultValue: string; placeholder: string; className: string }) {
  const [length, setLength] = useState(normalizeLineBreaks(defaultValue).length);
  const near = length > ANSWER_MAX - 100;
  return (
    <>
      <textarea
        name={name}
        required
        minLength={10}
        maxLength={ANSWER_MAX}
        rows={3}
        defaultValue={defaultValue}
        placeholder={placeholder}
        onChange={(e) => setLength(normalizeLineBreaks(e.target.value).length)}
        className={className}
      />
      <span className={`mt-1 block text-right text-[11px] tabular-nums sm:text-xs ${near ? "text-bad" : "text-ink-muted"}`}>
        {length} / {ANSWER_MAX}
      </span>
    </>
  );
}

async function prepareScreenshot(file: File): Promise<Blob | string> {
  return prepareImageUpload(file, SUBMISSION_MAX_BYTES);
}

function LockedSummary({ event, submission, userId }: { event: EventDetail; submission: TeamSubmission; userId: string }) {
  const partnerName = event.partnerSignup?.name ?? "the partner";
  const isFinal = Boolean(submission.finalizedAt);

  // Locked or closed: nothing typed on this phone can be saved any more, so don't keep it.
  useEffect(() => clearLocalDraft(deviceStore(), event.slug, userId), [event.slug, userId]);

  return (
    <div className="space-y-5 sm:space-y-7">
      <p role="status" className={`text-sm font-medium ${isFinal ? "text-ok" : "text-ink-muted"}`}>
        {isFinal && submission.finalizedAt
          ? `Submitted ${formatDay(submission.finalizedAt)}, ${formatTime(submission.finalizedAt)}. It's locked for judging.`
          : "Submissions are closed."}
      </p>

      <Card title={submission.projectName}>
        <dl className="space-y-4 sm:space-y-5">
          <div>
            <dt className="eyebrow">1. About your project</dt>
            <dd className="mt-1 text-[13px] whitespace-pre-wrap text-ink sm:text-base">{submission.about}</dd>
          </div>
          <div>
            <dt className="eyebrow">2. Why this project?</dt>
            <dd className="mt-1 text-[13px] whitespace-pre-wrap text-ink sm:text-base">{submission.why}</dd>
          </div>
          <div>
            <dt className="eyebrow">3. How you used {partnerName}</dt>
            <dd className="mt-1 text-[13px] whitespace-pre-wrap text-ink sm:text-base">{submission.partnerIntegration}</dd>
          </div>

          <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm font-bold">
            <a href={submission.liveUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1 text-link hover:underline">
              Project link
              <Icon icon={ArrowUpRight01Icon} size={14} />
            </a>
            <a href={submission.presentationUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1 text-link hover:underline">
              Demo
              <Icon icon={ArrowUpRight01Icon} size={14} />
            </a>
            {submission.githubUrl ? (
            <a href={submission.githubUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1 text-link hover:underline">
              GitHub
              <Icon icon={ArrowUpRight01Icon} size={14} />
            </a>
            ) : null}
          </div>

          {submission.hasScreenshot ? (
            <div>
              <dt className="eyebrow">Screenshot</dt>
              <dd className="mt-2 overflow-hidden border-2 border-ink bg-surface">
                <img
                  src={submissionScreenshotUrl(event.slug, submission.updatedAt)}
                  alt={`${submission.projectName} screenshot`}
                  className="max-h-72 w-full object-contain"
                />
              </dd>
            </div>
          ) : null}
        </dl>
      </Card>
    </div>
  );
}

/** "Kemi", "Kemi and Tunde": who still has to fix their signup screenshot. */
function holdText(onHold: NonNullable<MySubmissionResponse["onHold"]>, partner: string): ReactNode {
  if (onHold.you) {
    return (
      <>
        Final submission opens once you upload a new {partner} screenshot.{" "}
        <Link to="/register" className="font-bold whitespace-nowrap text-link underline underline-offset-4">
          Fix it now
        </Link>
      </>
    );
  }
  const names = onHold.others.map((n) => n.split(/\s+/)[0]).join(" and ");
  return `Final submission opens once ${names} ${onHold.others.length === 1 ? "uploads" : "upload"} a new ${partner} screenshot.`;
}

function fieldsOf(existing: TeamSubmission | null): DraftFields {
  return {
    projectName: existing?.projectName ?? "",
    about: existing?.about ?? "",
    why: existing?.why ?? "",
    partnerIntegration: existing?.partnerIntegration ?? "",
    liveUrl: existing?.liveUrl ?? "",
    presentationUrl: existing?.presentationUrl ?? "",
    githubUrl: existing?.githubUrl ?? "",
  };
}

/** The text fields as they are on screen now (line breaks as the browser sends them are normalized on save). */
function readFields(el: HTMLFormElement): DraftFields {
  const data = new FormData(el);
  return Object.fromEntries(DRAFT_FIELDS.map((name) => [name, String(data.get(name) ?? "")])) as DraftFields;
}

function SubmissionForm({
  event,
  existing,
  onHold,
  userId,
  onLoadNewer,
  loadingNewer,
  newerFailed,
}: {
  event: EventDetail;
  existing: TeamSubmission | null;
  onHold: MySubmissionResponse["onHold"];
  userId: string;
  onLoadNewer: (openedOn: string | null) => void;
  loadingNewer: boolean;
  newerFailed: boolean;
}) {
  const submit = useSubmitProject(event.slug);
  const formRef = useRef<HTMLFormElement>(null);
  const [store] = useState(deviceStore);
  // The server version this form was opened on. It moves only with this person's own saves, so a teammate's newer
  // save (arriving on a background refetch) makes the kept copy stale instead of being overwritten by it.
  const baseRef = useRef(existing?.updatedAt ?? null);
  // What this phone kept from before a reload, only if nobody saved since (see lib/localDraft.ts).
  const [restored] = useState(() => loadLocalDraft(store, event.slug, userId, fieldsOf(existing), existing?.updatedAt ?? null));
  const typedRef = useRef<DraftFields | null>(null);
  const initial = restored ?? fieldsOf(existing);
  const [showRestored, setShowRestored] = useState(Boolean(restored));
  const keepTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Answers at once on tap (state lags a render), so a double tap can't send two uploads.
  const [guard] = useState(tapGuard);
  const [fileError, setFileError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmFinal, setConfirmFinal] = useState(false);
  const [submittingMode, setSubmittingMode] = useState<"draft" | "final" | null>(null);
  const partnerName = event.partnerSignup?.name ?? "the partner";
  const deadlineText = event.endsAt ? `${formatDay(event.endsAt)}, ${formatTime(event.endsAt)}` : null;
  const busy = submit.isPending || submittingMode !== null;

  // If the form closes with a write still waiting (signed out mid-typing), write it now so nothing is lost.
  useEffect(
    () => () => {
      if (!keepTimer.current) return;
      clearTimeout(keepTimer.current);
      if (typedRef.current) saveLocalDraft(store, event.slug, userId, baseRef.current, typedRef.current);
    },
    [store, event.slug, userId],
  );

  /** Keeps the typed answers on this phone a moment after each change (see lib/localDraft.ts). */
  function keepTyping() {
    const el = formRef.current;
    if (!el) return;
    typedRef.current = readFields(el);
    if (keepTimer.current) clearTimeout(keepTimer.current);
    keepTimer.current = setTimeout(() => {
      keepTimer.current = null;
      if (typedRef.current) saveLocalDraft(store, event.slug, userId, baseRef.current, typedRef.current);
    }, 300);
  }

  /** The server has this version now, so the copy on this phone is no longer needed. */
  function forgetKept(saved: TeamSubmission) {
    if (keepTimer.current) clearTimeout(keepTimer.current);
    keepTimer.current = null;
    typedRef.current = null;
    baseRef.current = saved.updatedAt;
    // Text typed while the save was uploading didn't reach the server: keep that, on top of the new version.
    const el = formRef.current;
    const onScreen = el ? readFields(el) : null;
    if (onScreen && typedSinceSave(onScreen, fieldsOf(saved))) {
      saveLocalDraft(store, event.slug, userId, saved.updatedAt, onScreen);
    } else {
      clearLocalDraft(store, event.slug, userId);
    }
    setShowRestored(false);
  }

  /** The browser's own checks, then ours, so a team sees which field to fix before anything is sent. */
  function checkForm(el: HTMLFormElement): boolean {
    setFileError(null);
    setFormError(null);
    setSavedNotice(false);
    if (!el.reportValidity()) return false;
    const parsed = submissionSchema.safeParse(Object.fromEntries(new FormData(el)));
    if (parsed.success) return true;
    setFormError(submissionProblem(parsed.error).message);
    return false;
  }

  async function buildFormData(finalize: boolean): Promise<FormData | null> {
    const el = formRef.current;
    if (!el) return null;
    if (!checkForm(el)) return null;

    const form = new FormData(el);
    const file = form.get("screenshot");
    if (file instanceof File && file.size > 0) {
      const prepared = await prepareScreenshot(file);
      if (typeof prepared === "string") {
        setFileError(prepared);
        return null;
      }
      form.set("screenshot", prepared, "screenshot.jpg");
    } else if (!existing) {
      setFileError("Add a screenshot of your project.");
      return null;
    } else {
      form.delete("screenshot");
    }
    form.set("finalize", finalize ? "true" : "false");
    // The version this form was opened on, so the server can refuse to replace a teammate's newer save.
    form.set("base", baseRef.current ?? "");
    return form;
  }

  async function onSaveDraft(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!guard.start()) return;
    // Busy from the tap: shrinking a screenshot can take seconds on a low-end phone.
    setSubmittingMode("draft");
    const form = await buildFormData(false);
    if (!form) {
      guard.end();
      setSubmittingMode(null);
      return;
    }
    submit.mutate(form, {
      onSuccess: ({ submission }) => {
        forgetKept(submission);
        setSavedNotice(true);
      },
      onSettled: () => {
        guard.end();
        setSubmittingMode(null);
      },
    });
  }

  function requestFinalSubmit() {
    const el = formRef.current;
    if (!el) return;
    if (!checkForm(el)) return;
    const file = new FormData(el).get("screenshot");
    if (!(file instanceof File && file.size > 0) && !existing) {
      setFileError("Add a screenshot of your project.");
      return;
    }
    setConfirmFinal(true);
  }

  async function onConfirmFinal() {
    if (!guard.start()) return;
    setSubmittingMode("final");
    try {
      const form = await buildFormData(true);
      if (!form) return;
      forgetKept((await submit.mutateAsync(form)).submission);
    } catch {
      // Surfaced via submit.error
    } finally {
      guard.end();
      setSubmittingMode(null);
    }
  }

  return (
    <div className="space-y-6">
      {savedNotice ? (
        <div role="status" className="flex items-center gap-2 border-2 border-ink bg-ok-bg px-4 py-3 text-sm font-bold text-ok">
          <Icon icon={Tick02Icon} size={18} />
          Draft saved.
        </div>
      ) : null}

      {showRestored ? (
        <p role="status" className="text-xs font-medium text-ink sm:text-sm">
          We brought back what you typed on this phone but didn&apos;t save. Save it so your team sees it.
        </p>
      ) : null}

      {existing ? (
        <p className="text-xs text-ink-muted sm:text-sm">
          Last saved {formatDay(existing.updatedAt)}, {formatTime(existing.updatedAt)}. Any teammate can edit
          {deadlineText ? ` until ${deadlineText}` : ""}.
        </p>
      ) : (
        <p className="text-xs text-ink-muted sm:text-sm">
          Save a draft and keep editing{deadlineText ? ` until ${deadlineText}` : ""}. <b>Final submission</b> locks it for good.
        </p>
      )}

      <Card title="Your project">
        <form ref={formRef} onSubmit={onSaveDraft} onInput={keepTyping} className="space-y-5">
          <Field label="Project name">
            <input
              name="projectName"
              required
              minLength={2}
              maxLength={80}
              defaultValue={initial.projectName}
              placeholder="e.g. CampusPay"
              className={input}
            />
          </Field>

          <Field label="1. About your project" hint="What did your team build?">
            <AnswerBox name="about" defaultValue={initial.about} placeholder="Explain what your project does and how students use it." className={input} />
          </Field>

          <Field label="2. Why this project?" hint="Why it matters on campus.">
            <AnswerBox name="why" defaultValue={initial.why} placeholder="Describe the campus problem you saw and why your build solves it." className={input} />
          </Field>

          <Field label={`3. How you used ${partnerName}`} hint={`Which ${partnerName} features you used.`}>
            <AnswerBox name="partnerIntegration" defaultValue={initial.partnerIntegration} placeholder={`Which ${partnerName} endpoints or payment flows did you integrate?`} className={input} />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2 sm:gap-5">
            <Field label="Project link" hint="Where it runs live.">
              <input
                name="liveUrl"
                type="url"
                required
                defaultValue={initial.liveUrl}
                placeholder="https://your-project.com"
                className={input}
              />
            </Field>

            <Field label="Project demo" hint="A video or slides link.">
              <input
                name="presentationUrl"
                type="url"
                required
                defaultValue={initial.presentationUrl}
                placeholder="https://youtu.be/... or https://loom.com/..."
                className={input}
              />
            </Field>
          </div>

          <Field label="GitHub repository (optional)">
            <input
              name="githubUrl"
              type="url"
              defaultValue={initial.githubUrl}
              placeholder="https://github.com/your-team/project"
              className={input}
            />
          </Field>

          <div>
            <Field
              label="Project screenshot"
              hint={
                existing
                  ? "Only to replace the saved one."
                  : "PNG or JPG of your working product."
              }
            >
              <input
                name="screenshot"
                type="file"
                required={!existing}
                accept="image/png,image/jpeg"
                className="block w-full text-xs text-ink-muted file:mr-3 file:cursor-pointer file:rounded-full file:border-2 file:border-ink file:bg-white file:px-3 file:py-1 file:text-xs file:font-bold file:text-ink sm:text-sm sm:file:py-1.5 sm:file:text-sm"
              />
            </Field>
            {fileError ? (
              <p role="alert" className="mt-2 text-bad">
                {fileError}
              </p>
            ) : null}
            {existing?.hasScreenshot ? (
              <div className="mt-3 overflow-hidden border-2 border-ink bg-surface">
                <img
                  src={submissionScreenshotUrl(event.slug, existing.updatedAt)}
                  alt={`${existing.projectName} screenshot`}
                  className="max-h-64 w-full object-contain"
                />
              </div>
            ) : null}
          </div>

          <div className="border-t-2 border-ink/10 pt-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <button type="submit" disabled={busy} className="btn-quiet w-full sm:w-auto">
                {submittingMode === "draft" ? "Saving draft…" : existing ? "Save changes" : "Save draft"}
              </button>
              <button
                type="button"
                disabled={busy || Boolean(onHold)}
                onClick={requestFinalSubmit}
                className="btn-primary w-full sm:w-auto"
              >
                {submittingMode === "final" ? "Submitting…" : "Final submission"}
                <Icon icon={ArrowRight01Icon} size={18} />
              </button>
            </div>
            <p className={`mt-2.5 text-xs ${onHold ? "text-bad" : "text-ink-muted"}`}>
              {onHold ? holdText(onHold, partnerName) : (
                <>
                  <strong>Final submission</strong> locks your project for judging.
                </>
              )}
            </p>
            {formError ? (
              <p role="alert" className="mt-3 text-bad">
                {formError}
              </p>
            ) : (
              <ErrorText error={uploadNearDeadline(submit.error, event.endsAt) ?? submit.error} />
            )}
            {submit.error instanceof ApiError && submit.error.code === "changed" && (
              <button type="button" onClick={() => onLoadNewer(baseRef.current)} className="btn-quiet mt-3">
                {loadingNewer ? "Loading…" : "Load their version"}
              </button>
            )}
            {newerFailed && !loadingNewer && (
              <p role="alert" className="mt-2 text-sm text-bad">
                Couldn&apos;t load it. Check your connection and try again.
              </p>
            )}
          </div>
        </form>
      </Card>

      <ConfirmDialog
        open={confirmFinal}
        title="Lock final submission?"
        description="Nobody on your team can edit it after this."
        confirmLabel="Yes, submit final project"
        cancelLabel="Not yet"
        busyLabel="Locking submission…"
        busy={submit.isPending}
        onClose={() => setConfirmFinal(false)}
        onConfirm={onConfirmFinal}
      />
    </div>
  );
}

function SubmitFlow({ event }: { event: EventDetail }) {
  const { data: me, isPending: meLoading } = useMe();
  const { data, isPending, error, isFetching, refetch } = useMySubmission(event.slug, Boolean(me));
  // Bumped to rebuild the form from the newest saved version after "a teammate saved changes". Only when that
  // version actually arrived: rebuilding from the old one would bring back this person's own text instead.
  const [formVersion, setFormVersion] = useState(0);
  const [newerFailed, setNewerFailed] = useState(false);
  const rebuild = () => {
    setNewerFailed(false);
    setFormVersion((v) => v + 1);
  };
  const loadNewer = (openedOn: string | null) => {
    setNewerFailed(false);
    // Joins the refresh the refusal started (it began after the teammate's save, so it brings their version),
    // or starts one, and rebuilds only once a version newer than the one this form was opened on has arrived.
    // Not from the cache: it may hold this person's own earlier save whose reply was lost.
    void refetch({ cancelRefetch: false }).then((r) =>
      r.isSuccess && (r.data.submission?.updatedAt ?? null) !== openedOn ? rebuild() : setNewerFailed(true),
    );
  };
  const requestSignIn = useRequestSignIn();
  // Once a save starts, the form stays on screen even if a refresh after 11:59 pm says "closed": the upload
  // may still be accepted, and if not, its message must show next to the answers.
  const sending = useIsMutating({ mutationKey: submitKey(event.slug) }) > 0;
  const [sent, setSent] = useState(false);
  if (sending && !sent) setSent(true);

  if (meLoading) return <p className="text-ink-muted">Loading…</p>;
  if (!me) {
    return (
      <Card>
        <p className="text-[13px] sm:text-lg">Sign in to submit your team&apos;s project.</p>
        <button type="button" onClick={requestSignIn} className="btn-primary mt-4 sm:mt-5">
          <GoogleG className="size-4 shrink-0" />
          Continue with Google
        </button>
      </Card>
    );
  }
  if (isPending) return <p className="text-ink-muted">Loading…</p>;
  // A failed background refresh keeps the last data, so the form and its typing stay on screen.
  if (!data) {
    return (
      <>
        <ErrorText error={error} />
        <button type="button" className="btn-primary mt-4" disabled={isFetching} onClick={() => void refetch()}>
          {isFetching ? "Loading…" : "Try again"}
        </button>
      </>
    );
  }

  if (data.reason === "not_in_team") {
    return (
      <Card title="Join a team first">
        <p className="text-[13px] sm:text-lg">Only complete teams of {event.teamSize} can submit a project.</p>
        <Link to="/register" className="btn-primary mt-5">
          Go to registration
          <Icon icon={ArrowRight01Icon} size={18} />
        </Link>
      </Card>
    );
  }

  if (data.reason === "team_not_full") {
    return (
      <Card title={`${data.teamName ?? "Your team"} isn't full yet`}>
        <p className="text-[13px] sm:text-lg">You can submit once all {event.teamSize} members have joined.</p>
        <Link to="/register" className="btn-primary mt-5">
          Go to your team
          <Icon icon={ArrowRight01Icon} size={18} />
        </Link>
      </Card>
    );
  }

  if (sent && !data.submission?.finalizedAt) {
    return <SubmissionForm key={formVersion} event={event} existing={data.submission} onHold={data.onHold} userId={me.id} onLoadNewer={loadNewer} loadingNewer={isFetching} newerFailed={newerFailed} />;
  }

  if (data.submission && (data.submission.finalizedAt || !data.canSubmit)) {
    return <LockedSummary event={event} submission={data.submission} userId={me.id} />;
  }

  if (!data.canSubmit) {
    return (
      <Card title="Submissions are closed">
        <p className="text-[13px] sm:text-lg">The submission window for {event.name} has closed.</p>
      </Card>
    );
  }

  return <SubmissionForm key={formVersion} event={event} existing={data.submission} onHold={data.onHold} userId={me.id} onLoadNewer={loadNewer} loadingNewer={isFetching} newerFailed={newerFailed} />;
}

export function Submit() {
  const { data: event, isPending, error } = useCurrentEvent();

  if (isPending) return <p className="wrap py-10 text-ink-muted">Loading…</p>;
  if (error instanceof ApiError && error.status === 404) return <NotFound />;
  if (error || !event) {
    return <p className="wrap py-10 text-bad">{safeErrorMessage(error)}</p>;
  }

  return (
    <div className="min-h-screen bg-surface py-5 sm:py-14">
      <div className="mx-auto max-w-3xl px-4 sm:px-6">
        <div className="space-y-5 border-2 border-ink bg-white p-4 shadow-gdg sm:space-y-7 sm:p-10">
          <div>
            <h1 className="text-xl font-bold tracking-tight sm:text-3xl">Project submission</h1>
          </div>
          <SubmitFlow event={event} />
        </div>
      </div>
    </div>
  );
}
