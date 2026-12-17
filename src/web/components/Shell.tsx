import { Globe02Icon, Logout01Icon } from "@hugeicons/core-free-icons";
import { useState } from "react";
import { Link, Outlet } from "react-router";
import { useCurrentEvent, useMyRegistration } from "../lib/events";
import { hasPermission, useMe, useSignOut } from "../lib/session";
import { ConfirmDialog } from "./ConfirmDialog";
import { GoogleG } from "./GoogleG";
import { Icon } from "./Icon";
import { useRequestSignIn } from "../lib/signInContext";
import { SignInProvider } from "./SignInModal";

function Account() {
  const { data: me, isPending } = useMe();
  const { data: event } = useCurrentEvent();
  const isAdmin = hasPermission(me, "registration:read", event?.slug);
  const isJudge = hasPermission(me, "project:score", event?.slug);
  const { data: reg } = useMyRegistration(event?.slug ?? "", Boolean(me) && Boolean(event) && !isAdmin);
  const signOut = useSignOut();
  const requestSignIn = useRequestSignIn();
  const [confirmOut, setConfirmOut] = useState(false);

  if (isPending) return <div className="h-8 w-20 sm:h-11 sm:w-32" aria-hidden />;
  if (!me) {
    return (
      <button
        type="button"
        onClick={requestSignIn}
        className="btn-quiet min-h-8 shrink-0 gap-1 px-2 text-[11px] whitespace-nowrap shadow-gdg-sm sm:min-h-11 sm:gap-2 sm:px-4 sm:text-sm sm:shadow-gdg"
      >
        <GoogleG className="size-3.5 shrink-0 sm:size-4" />
        <span>
          Sign in<span className="hidden min-[400px]:inline"> with Google</span>
        </span>
      </button>
    );
  }
  return (
    <>
      <div className="flex shrink-0 items-center gap-1 sm:gap-2">
        {isJudge ? (
          <Link
            to="/judge"
            className="inline-flex min-h-8 items-center border-2 border-ink bg-pastel-yellow px-2 text-[11px] sm:min-h-9 font-bold text-ink shadow-gdg-sm sm:px-4 sm:text-sm"
          >
            Judging
          </Link>
        ) : null}
        {isAdmin ? (
          <Link
            to="/admin"
            className="inline-flex min-h-8 items-center border-2 border-ink bg-pastel-green px-2 text-[11px] sm:min-h-9 font-bold text-ink shadow-gdg-sm sm:px-4 sm:text-sm"
          >
            Admin
          </Link>
        ) : isJudge ? null : reg?.team ? (
          <Link
            to="/register"
            className="inline-flex min-h-8 max-w-[120px] items-center truncate border-2 border-ink bg-pastel-yellow px-2 text-[11px] sm:min-h-9 font-bold text-ink shadow-gdg-sm sm:max-w-[220px] sm:px-4 sm:text-sm"
            title={`Go to team ${reg.team.name}`}
          >
            <span className="truncate">{reg.team.name}</span>
          </Link>
        ) : (
          <Link
            to="/register"
            className="inline-flex min-h-8 items-center border-2 border-ink bg-pastel-blue px-2 text-[11px] whitespace-nowrap sm:min-h-9 font-bold text-ink shadow-gdg-sm sm:px-4 sm:text-sm"
          >
            My registration
          </Link>
        )}
        <button
          type="button"
          onClick={() => setConfirmOut(true)}
          className="grid size-8 cursor-pointer place-items-center border-2 border-transparent sm:size-11 text-ink-muted transition-colors hover:border-ink hover:bg-pastel-pink hover:text-ink"
          aria-label="Sign out"
          title="Sign out"
        >
          <Icon icon={Logout01Icon} size={16} />
        </button>
      </div>
      <ConfirmDialog
        open={confirmOut}
        title="Sign out?"
        confirmLabel="Yes, sign out"
        busyLabel="Signing out…"
        onClose={() => setConfirmOut(false)}
        onConfirm={signOut}
      />
    </>
  );
}

/** The current event's partner, shown next to the GDG logo. Uses its wordmark when the event has one. */
function Partner() {
  const { data: event } = useCurrentEvent();
  const name = event?.partnerSignup?.name;
  if (!name) return null;
  const logo = event.content.sponsors.find((s) => s.name === name)?.logoPath;

  return (
    <>
      <span className="text-sm font-bold text-ink-muted sm:text-lg" aria-hidden>
        ×
      </span>
      {logo ? (
        <img src={logo} alt={name} className="h-3 w-auto shrink-0 sm:h-5" />
      ) : (
        <span className="border-2 border-ink bg-pastel-yellow px-2 py-0.5 text-xs font-bold sm:text-sm">{name}</span>
      )}
    </>
  );
}

function Lockup() {
  const { data: event } = useCurrentEvent();
  const withPartner = Boolean(event?.partnerSignup);
  return (
    <div className="flex min-w-0 items-center gap-1 sm:gap-3">
      <Link
        to="/"
        className="inline-flex min-h-8 min-w-8 items-center justify-center gap-2 sm:min-h-11 sm:min-w-11 sm:gap-2.5"
        aria-label="Google Developer Group on Campus OAU home"
      >
        <img src="/brand/gdg-mark.png" alt="GDG logo" width={44} height={25} className="h-auto w-6 shrink-0 sm:w-11" />
        {!withPartner ? (
          <span className="min-w-0 leading-tight">
            <span className="block truncate text-sm font-bold tracking-tight sm:text-base">Google Developer Group</span>
            <span className="block truncate text-[11px] font-medium text-link sm:text-xs">on Campus OAU</span>
          </span>
        ) : null}
      </Link>
      <Partner />
    </div>
  );
}

/** Footer border: GDG shapes in the four colours along the bottom edge. */
function FooterShapes() {
  return (
    <div className="w-full overflow-hidden leading-none select-none" aria-hidden="true">
      <svg viewBox="0 0 1200 96" preserveAspectRatio="none" className="block h-6 w-full sm:h-14 md:h-16">
        <polygon points="0,82 44,24 88,82" fill="#EA4335" stroke="#202124" strokeWidth="4" strokeLinejoin="round" />
        <polygon points="88,82 132,24 176,82" fill="#EA4335" stroke="#202124" strokeWidth="4" strokeLinejoin="round" />
        <path d="M190,82 V52 H232 V24 H304 V52 H346 V24 H418 V52 H458 V82 Z" fill="#FBBC04" stroke="#202124" strokeWidth="4" strokeLinejoin="round" />
        <polygon points="480,82 512,18 576,18 544,82" fill="#4285F4" stroke="#202124" strokeWidth="4" strokeLinejoin="round" />
        <polygon points="584,82 616,18 680,18 648,82" fill="#4285F4" stroke="#202124" strokeWidth="4" strokeLinejoin="round" />
        <path d="M700,82 V52 H742 V24 H816 V52 H858 V24 H932 V52 H972 V82 Z" fill="#34A853" stroke="#202124" strokeWidth="4" strokeLinejoin="round" />
        <polygon points="992,82 1044,20 1096,82" fill="#FBBC04" stroke="#202124" strokeWidth="4" strokeLinejoin="round" />
        <polygon points="1096,82 1148,20 1200,82" fill="#EA4335" stroke="#202124" strokeWidth="4" strokeLinejoin="round" />
        <rect x="0" y="78" width="1200" height="18" fill="#4285F4" />
      </svg>
    </div>
  );
}

export function Shell() {
  return (
    <SignInProvider>
      <div className="flex min-h-dvh flex-col overflow-x-clip bg-white">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:border-2 focus:border-ink focus:bg-pastel-yellow focus:px-4 focus:py-2 focus:font-bold focus:text-ink focus:shadow-gdg"
      >
        Skip to main content
      </a>
      <header className="sticky top-0 z-40 border-b-2 border-ink bg-white">
        <div className="mx-auto flex h-12 w-full max-w-6xl items-center justify-between gap-2 px-4 sm:h-20 sm:gap-3 sm:px-6">
          <Lockup />
          <Account />
        </div>
      </header>
      <main id="main-content" className="flex-1">
        <Outlet />
      </main>
      <footer className="border-t-2 border-ink bg-white pt-4 sm:pt-7">
        {/* Phones: just the name and the privacy link. */}
        <div className="flex items-center justify-between px-4 pb-3 sm:hidden">
          <span className="flex items-center gap-2 text-[13px] font-bold">
            <img src="/brand/gdg-mark.png" alt="" width={40} height={23} className="h-auto w-6 shrink-0" />
            GDG OAU
          </span>
          <Link to="/privacy" className="inline-flex min-h-9 items-center text-xs font-bold hover:text-link">
            Privacy
          </Link>
        </div>
        <div className="mx-auto hidden w-full max-w-6xl items-center justify-between gap-4 px-6 pb-6 sm:flex">
          <div className="flex items-center gap-2">
            <img src="/brand/gdg-mark.png" alt="GDG logo" width={40} height={23} className="h-auto w-7 shrink-0 sm:w-9" />
            <div className="leading-tight">
              <div className="text-[13px] font-bold sm:text-sm">Google Developer Group,</div>
              <div className="text-[11px] font-medium text-link sm:text-xs">on Campus OAU</div>
            </div>
          </div>
          <div className="inline-flex min-h-8 flex-wrap items-center gap-x-2 rounded-full border-2 border-ink bg-white px-3 text-[11px] font-bold whitespace-nowrap shadow-gdg-sm sm:min-h-10 sm:gap-x-3 sm:px-3.5 sm:text-sm sm:shadow-gdg">
            <a
              href="https://gdgoau.com"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-8 items-center gap-1 hover:text-link sm:min-h-11 sm:gap-1.5"
            >
              <Icon icon={Globe02Icon} size={13} />
              gdgoau.com
            </a>
            <span className="size-1 rounded-full bg-ink/30 sm:size-1.5" aria-hidden />
            <span className="font-medium text-ink-muted">OAU, Ile-Ife</span>
            <span className="size-1 rounded-full bg-ink/30 sm:size-1.5" aria-hidden />
            <Link to="/privacy" className="inline-flex min-h-8 items-center hover:text-link sm:min-h-11">
              Privacy
            </Link>
          </div>
        </div>
        <FooterShapes />
      </footer>
    </div>
    </SignInProvider>
  );
}
