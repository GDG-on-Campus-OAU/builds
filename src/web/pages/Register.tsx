import { ArrowRight01Icon, ArrowUpRight01Icon, Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { deadlineEnd, type EventDetail } from "../../shared/events";
import { PROOF_MAX_BYTES, registerSchema, registrationProblem, type MyTeam, type ProofStatus } from "../../shared/registrations";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { GoogleG } from "../components/GoogleG";
import { Icon } from "../components/Icon";
import { ApiError, safeErrorMessage } from "../lib/api";
import {
  useCreateTeam,
  useCurrentEvent,
  useInvite,
  useJoinTeam,
  useLeaveTeam,
  useMyRegistration,
  useRegister,
  useReplaceProof,
} from "../lib/events";
import { prepareImageUpload } from "../lib/image";
import { tapGuard } from "../lib/tapGuard";
import { useMe, type Me } from "../lib/session";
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

function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="mt-3 text-bad">
      {safeErrorMessage(error)}
    </p>
  );
}

/**
 * The label fills its grid cell so paired fields line up. Its error sits inside it: an error placed after a
 * full-height label overflows the cell and lands on the next row.
 */
function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: ReactNode }) {
  return (
    <label className="flex h-full flex-col justify-between">
      <span>
        <span className="block text-[13px] font-medium sm:text-base">{label}</span>
        {hint ? <span className="mt-0.5 block text-[11px] text-ink-muted sm:text-sm">{hint}</span> : null}
      </span>
      <span className="mt-2 block">{children}</span>
      {error ? (
        <span role="alert" className="mt-2 block text-[13px] text-bad sm:text-base">
          {error}
        </span>
      ) : null}
    </label>
  );
}

/** Validates PNG/JPG and compresses under 1 MB on-device before upload. */
async function prepareProof(file: File): Promise<Blob | string> {
  return prepareImageUpload(file, PROOF_MAX_BYTES);
}

function DetailsForm({ event, me, joinCode }: { event: EventDetail; me: Me; joinCode: string }) {
  const register = useRegister(event.slug);
  const join = useJoinTeam(event.slug);
  const partner = event.partnerSignup;
  const [openedPartner, setOpenedPartner] = useState(false);
  const [proofError, setProofError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  // Busy from the tap: shrinking a screenshot takes seconds on a low-end phone, and a second tap must not send twice.
  const [preparing, setPreparing] = useState(false);
  const [guard] = useState(tapGuard);
  const busy = preparing || register.isPending || join.isPending;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setProofError(null);
    setFormError(null);
    const form = new FormData(e.currentTarget);
    // Same check as the server, so the message names the field before anything is uploaded.
    const checked = registerSchema.safeParse(Object.fromEntries(form));
    if (!checked.success) {
      setFormError(registrationProblem(checked.error).message);
      return;
    }
    if (!guard.start()) return;
    setPreparing(true);
    try {
      const file = form.get("proof");
      if (partner) {
        const prepared = file instanceof File && file.size > 0 ? await prepareProof(file) : null;
        if (typeof prepared === "string" || !prepared) {
          setProofError(prepared ?? "Add a screenshot of your account.");
          guard.end();
          return;
        }
        form.set("proof", prepared, "proof.jpg");
      } else {
        form.delete("proof");
      }
    } finally {
      setPreparing(false);
    }
    register.mutate(form, {
      onSuccess: () => {
        if (joinCode) join.mutate({ code: joinCode });
      },
      onSettled: () => guard.end(),
    });
  }

  return (
    <div className="space-y-6">
      {partner ? (
        <Card title={`Create your ${partner.name} account`}>
          <p className="text-[13px] sm:text-lg">
            Every team member needs one. Sign up with this link so it counts for the hackathon.
          </p>
          <a
            href={partner.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpenedPartner(true)}
            className="btn-amber mt-5"
          >
            Sign up on {partner.name}
            <Icon icon={ArrowUpRight01Icon} />
          </a>
          {openedPartner ? <p className="mt-3 text-sm text-ink-muted">Opened in a new tab. Come back here when you&apos;re done.</p> : null}
        </Card>
      ) : null}

      <Card title="Your details">
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2 sm:gap-5">
          <Field label="Full name">
            <input name="fullName" required minLength={3} maxLength={80} defaultValue={me.name} autoComplete="name" className={input} />
          </Field>
          <Field label="Phone number" hint="WhatsApp number preferred.">
            <input name="phone" required type="tel" inputMode="tel" placeholder="0803 123 4567" autoComplete="tel" className={input} />
          </Field>
          {partner ? (
            <>
              <div className="sm:col-span-2">
                <Field label={`Email you used on ${partner.name}`} hint="Organizers use this to match your signup.">
                  <input name="partnerEmail" required type="email" defaultValue={me.email} autoComplete="email" className={input} />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label={`Screenshot of your ${partner.name} account`} hint="Show your account email." error={proofError}>
                  <input
                    name="proof"
                    type="file"
                    required
                    accept="image/png,image/jpeg"
                    className="block w-full text-xs text-ink-muted file:mr-3 file:cursor-pointer file:rounded-full file:border-2 file:border-ink file:bg-white file:px-3 file:py-1 file:text-xs file:font-bold file:text-ink sm:text-sm sm:file:py-1.5 sm:file:text-sm"
                  />
                </Field>
              </div>
              <label className="flex items-center gap-2 sm:col-span-2 sm:items-start sm:gap-3">
                <input type="checkbox" name="confirmedPartnerSignup" value="true" required className="size-4 shrink-0 accent-gdg-blue sm:mt-1 sm:size-5" />
                <span className="text-xs sm:text-base">I signed up with the link above.</span>
              </label>
            </>
          ) : (
            <input type="hidden" name="partnerEmail" value={me.email} />
          )}
          <div className="sm:col-span-2">
            <button type="submit" disabled={busy} className="btn-primary">
              {busy ? "Saving…" : joinCode ? "Register and join team" : "Register"}
            </button>
            {formError ? (
              <p role="alert" className="mt-3 text-bad">
                {formError}
              </p>
            ) : (
              <ErrorText error={register.error ?? join.error} />
            )}
          </div>
        </form>
      </Card>
    </div>
  );
}

/**
 * Shown when an organizer rejected the person's signup screenshot: sign up with the link, then one button picks
 * a new screenshot and sends it straight away. Until then the team's final submission waits.
 */
function FixProof({ event, status, inTeam }: { event: EventDetail; status: ProofStatus | null; inTeam: boolean }) {
  const replace = useReplaceProof(event.slug);
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [guard] = useState(tapGuard);
  // After the deadline a new screenshot can't be sent (the server refuses), so don't offer it. Text only.
  const [ended] = useState(() => event.endsAt !== null && Date.now() > deadlineEnd(new Date(event.endsAt)));
  const partner = event.partnerSignup;

  if (!partner) return null;
  if (status !== "rejected") {
    return sent ? (
      <p role="status" className="text-sm font-medium text-ok">
        New screenshot sent. We&apos;ll check it again.
      </p>
    ) : null;
  }

  async function upload(file: File | undefined) {
    setFileError(null);
    if (!file || !guard.start()) return;
    setPreparing(true);
    const prepared = await prepareProof(file).finally(() => setPreparing(false));
    if (typeof prepared === "string") {
      setFileError(prepared);
      guard.end();
      return;
    }
    const form = new FormData();
    form.set("proof", prepared, "proof.jpg");
    replace.mutate(form, { onSuccess: () => setSent(true), onSettled: () => guard.end() });
  }

  if (ended) {
    return (
      <section>
        <p className="text-sm font-bold text-bad sm:text-lg">We couldn&apos;t verify your {partner.name} screenshot</p>
        <p className="mt-1 text-[13px] sm:text-base">The deadline has passed, so it can&apos;t be changed now.</p>
      </section>
    );
  }

  return (
    <section>
      <p className="text-sm font-bold text-bad sm:text-lg">We couldn&apos;t verify your {partner.name} screenshot</p>
      <p className="mt-1 text-[13px] sm:text-base">
        Sign up with the link, then upload a screenshot that shows your account email.
        {inTeam ? " Your team can submit once it's fixed." : ""}
      </p>
      <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:gap-3">
        <a href={partner.url} target="_blank" rel="noopener noreferrer" className="btn-amber w-full sm:w-auto">
          Sign up on {partner.name}
          <Icon icon={ArrowUpRight01Icon} />
        </a>
        <button type="button" disabled={preparing || replace.isPending} onClick={() => fileRef.current?.click()} className="btn-primary w-full sm:w-auto">
          {preparing || replace.isPending ? "Sending…" : "Upload new screenshot"}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg"
          className="hidden"
          onChange={(e) => {
            void upload(e.currentTarget.files?.[0]);
            e.currentTarget.value = "";
          }}
        />
      </div>
      {fileError ? (
        <p role="alert" className="mt-3 text-sm text-bad">
          {fileError}
        </p>
      ) : null}
      <ErrorText error={replace.error} />
    </section>
  );
}

/** The event's official chat group, for everyone who has registered. */
function CommunityLink({ event }: { event: EventDetail }) {
  const community = event.content.community ?? null;
  if (!community) return null;
  return (
    <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-5">
      <p className="text-[13px] sm:text-base">Join the {community.name} for updates and help.</p>
      <a href={community.url} target="_blank" rel="noopener noreferrer" className="btn-quiet w-full shrink-0 sm:w-auto">
        Join the group
        <Icon icon={ArrowUpRight01Icon} />
      </a>
    </section>
  );
}

/** Auto-joins when arriving via an invite URL after registering, otherwise lets the user start a team. */
function StartTeam({ event, joinCode }: { event: EventDetail; joinCode: string }) {
  const create = useCreateTeam(event.slug);
  const join = useJoinTeam(event.slug);
  const triedJoin = useRef(false);

  useEffect(() => {
    if (!joinCode || triedJoin.current) return;
    triedJoin.current = true;
    join.mutate({ code: joinCode });
  }, [joinCode, join]);

  if (joinCode && join.isPending) {
    return (
      <Card title="Joining your team…">
        <p className="text-ink-muted">Adding you to your leader&apos;s team now.</p>
      </Card>
    );
  }

  return (
    <Card title="Start a team">
      {joinCode && join.error ? (
        <div className="mb-5 border-2 border-bad bg-bad-bg p-4 text-sm font-medium text-bad">
          {join.error instanceof ApiError ? join.error.message : "That invite link didn't work."} You can start your own team below.
        </div>
      ) : null}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate({ name: String(new FormData(e.currentTarget).get("name") ?? "") });
        }}
      >
        <Field label="Team name" hint={`Next, you'll get an invite link to add ${event.teamSize - 1} teammates.`}>
          <input name="name" required minLength={2} maxLength={40} placeholder="e.g. Team Oduduwa" className={input} />
        </Field>
        <button type="submit" disabled={create.isPending} className="btn-primary mt-5 w-full sm:w-auto">
          {create.isPending ? "Creating…" : "Create team"}
          <Icon icon={ArrowRight01Icon} size={18} />
        </button>
        <ErrorText error={create.error} />
      </form>
      <p className="mt-4 text-sm text-ink-muted">
        Joining a friend&apos;s team? Open the invite link they sent you.
      </p>
    </Card>
  );
}

function TeamCard({ event, team }: { event: EventDetail; team: MyTeam }) {
  const leave = useLeaveTeam(event.slug);
  const [copied, setCopied] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const link = `${window.location.origin}/join/${team.inviteCode}`;
  const empty = Math.max(0, event.teamSize - team.members.length);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Card title="Members">
      <p className={`text-sm font-medium ${team.isFull ? "text-ok" : "text-ink-muted"}`}>
        {team.isFull ? `All ${event.teamSize} members joined.` : `${team.members.length} of ${event.teamSize} joined`}
      </p>

      <ul className="mt-2 sm:mt-4">
        {team.members.map((m, i) => (
          // Two teammates can share a name, so the position keeps each row distinct.
          <li key={`${i}-${m.name}`} className="flex items-center gap-2.5 py-1.5 sm:gap-3 sm:py-2">
            {m.image ? (
              <img src={m.image} alt="" referrerPolicy="no-referrer" className="size-8 shrink-0 rounded-full border-2 border-ink sm:size-10" />
            ) : (
              <span className="grid size-8 shrink-0 place-items-center rounded-full border-2 border-ink bg-pastel-blue text-sm font-bold sm:size-10 sm:text-base">
                {m.name.slice(0, 1).toUpperCase()}
              </span>
            )}
            <span className="min-w-0 truncate text-sm font-bold sm:text-base">{m.name}</span>
            {m.isLeader ? <span className="shrink-0 font-mono text-[10px] font-bold text-ink-muted uppercase sm:text-xs">leader</span> : null}
            {m.proofStatus === "rejected" && !m.isYou ? (
              <span className="ml-auto shrink-0 text-[11px] font-medium whitespace-nowrap text-bad sm:text-sm">Needs new screenshot</span>
            ) : null}
          </li>
        ))}
        {Array.from({ length: empty }, (_, i) => (
          <li key={`empty-${i}`} className="flex items-center gap-2.5 py-1.5 text-sm text-ink-muted sm:gap-3 sm:py-2 sm:text-base">
            <span className="size-8 shrink-0 rounded-full border-2 border-dashed border-ink/40 sm:size-10" />
            Open spot
          </li>
        ))}
      </ul>

      {team.isFull ? (
        <div className="mt-4 sm:mt-6">
          <Link to="/submit" className="btn-primary w-full sm:w-auto">
            Submit your project
            <Icon icon={ArrowRight01Icon} size={18} />
          </Link>
        </div>
      ) : (
        <div className="mt-5 sm:mt-6">
          <p className="text-sm font-bold text-ink sm:text-base">Invite link</p>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row">
            <code className="flex min-h-10 min-w-0 flex-1 items-center truncate border-2 border-ink bg-white px-3 py-2 font-mono text-xs sm:min-h-12 sm:px-4 sm:py-2.5 sm:text-sm">
              {link}
            </code>
            <button type="button" onClick={() => void copy()} className="btn-quiet w-full sm:w-auto">
              <Icon icon={copied ? Tick02Icon : Copy01Icon} />
              {copied ? "Copied!" : "Copy link"}
            </button>
          </div>
          <p className="mt-2.5 text-xs text-ink-muted sm:text-sm">
            They open it, sign in and join. It stops working once the team is full.
          </p>
        </div>
      )}

      {!team.isLeader || team.members.length === 1 ? (
        <div className="mt-8 border-t border-ink/15 pt-4">
          <button
            type="button"
            disabled={leave.isPending}
            onClick={() => setConfirmLeave(true)}
            className="cursor-pointer text-sm font-medium text-bad hover:underline"
          >
            {team.isLeader ? "Delete team" : "Leave team"}
          </button>
          <ErrorText error={leave.error} />
          <ConfirmDialog
            open={confirmLeave}
            title={team.isLeader ? "Delete team?" : "Leave team?"}
            description={team.isLeader ? "Your invite link will stop working." : undefined}
            confirmLabel={team.isLeader ? "Yes, delete team" : "Yes, leave team"}
            busyLabel={team.isLeader ? "Deleting…" : "Leaving…"}
            busy={leave.isPending}
            tone="danger"
            onClose={() => setConfirmLeave(false)}
            onConfirm={async () => {
              try {
                await leave.mutateAsync({});
              } catch {
                // Surfaced via leave.error
              }
            }}
          />
        </div>
      ) : null}
    </Card>
  );
}

function Flow({ event, joinCode }: { event: EventDetail; joinCode: string }) {
  const { data: me, isPending: meLoading } = useMe();
  const { data: reg, isPending: regLoading, error } = useMyRegistration(event.slug, Boolean(me));
  const requestSignIn = useRequestSignIn();

  if (meLoading) return <p className="text-ink-muted">Loading…</p>;
  if (!me) {
    return (
      <Card>
        <p className="text-[13px] sm:text-lg">Sign in first so nobody can register in your name.</p>
        <button type="button" onClick={requestSignIn} className="btn-primary mt-4 sm:mt-5">
          <GoogleG className="size-4 shrink-0" />
          Continue with Google
        </button>
      </Card>
    );
  }
  if (regLoading) return <p className="text-ink-muted">Loading…</p>;
  if (error || !reg) return <ErrorText error={error} />;
  const fixProof = <FixProof event={event} status={reg.proofStatus} inTeam={Boolean(reg.team)} />;
  if (reg.team) {
    return (
      <>
        {fixProof}
        <CommunityLink event={event} />
        <TeamCard event={event} team={reg.team} />
      </>
    );
  }
  if (!event.registrationOpen) return <Card title="Registration is closed">Check the event page for what&apos;s next.</Card>;
  if (!reg.registered) return <DetailsForm event={event} me={me} joinCode={joinCode} />;
  return (
    <>
      {fixProof}
      <CommunityLink event={event} />
      <div className="mt-6">
        <StartTeam event={event} joinCode={joinCode} />
      </div>
    </>
  );
}

export function Register() {
  const { data: event, isPending, error } = useCurrentEvent();
  const { data: me } = useMe();
  const [params] = useSearchParams();
  const joinCode = (params.get("join") ?? "").trim().toUpperCase();
  const { data: reg } = useMyRegistration(event?.slug ?? "", Boolean(me) && Boolean(event));
  const { data: invite } = useInvite(event?.slug ?? "", joinCode, Boolean(me) && Boolean(event) && joinCode !== "" && !reg?.team);

  if (isPending) return <p className="wrap py-10 text-ink-muted">Loading…</p>;
  if (error instanceof ApiError && error.status === 404) return <NotFound />;
  if (error || !event) return <p className="wrap py-10 text-bad">{safeErrorMessage(error)}</p>;

  return (
    <div className="min-h-screen bg-surface py-5 sm:py-14">
      <div className="mx-auto max-w-3xl px-4 sm:px-6">
        <div className="space-y-5 border-2 border-ink bg-white p-4 shadow-gdg sm:space-y-7 sm:p-10">
          <div>
            <h1 className="text-xl font-bold tracking-tight sm:text-3xl">{reg?.team ? reg.team.name : "Your registration"}</h1>
            {!reg?.team && invite ? <p className="mt-1 text-sm text-ink-muted">Joining {invite.teamName}</p> : null}
          </div>
          <Flow event={event} joinCode={joinCode} />
        </div>
      </div>
    </div>
  );
}
