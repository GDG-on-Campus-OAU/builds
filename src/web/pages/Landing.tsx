import { useState, type ReactNode } from "react";
import {
  ApiIcon,
  ArrowDown01Icon,
  ArrowRight01Icon,
  ArrowUpRight01Icon,
  Award01Icon,
  Calendar03Icon,
  ChampionIcon,
  GiftIcon,
  Presentation01Icon,
  Target01Icon,
} from "@hugeicons/core-free-icons";
import { Link } from "react-router";
import type { EventDetail } from "../../shared/events";
import { Icon } from "../components/Icon";
import { ApiError, safeErrorMessage } from "../lib/api";
import { useCurrentEvent, useMyRegistration } from "../lib/events";
import { formatDay, formatRange, formatTime } from "../lib/format";
import { hasPermission, useMe } from "../lib/session";
import { NotFound } from "./NotFound";

/** Shadow colours rotate across a row: blue, red, yellow, green (GDG design kit). */
const SHADOWS = ["shadow-gdg-blue", "shadow-gdg-red", "shadow-gdg-yellow", "shadow-gdg-green"] as const;
const DOTS = ["bg-gdg-blue", "bg-gdg-red", "bg-gdg-yellow", "bg-gdg-green"] as const;
const PINS = ["/brand/pin-blue.svg", "/brand/pin-red.svg", "/brand/pin-yellow.svg", "/brand/pin-green.svg"] as const;

const NUMBER_WORDS: Record<number, string> = {
  1: "one",
  2: "two",
  3: "three",
  4: "four",
  5: "five",
};

function countWord(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

/** Mono kicker pill above a section title, as on gdgoau.com. */
/** Section eyebrow: plain small caps above a heading. No pill, border or background. */
function Kicker({ children }: { children: ReactNode }) {
  return (
    <span className="eyebrow">
      {children}
    </span>
  );
}

function SectionHead({
  kicker,
  title,
  highlight,
}: {
  kicker: string;
  title: string;
  highlight: string;
}) {
  return (
    <header className="mx-auto max-w-2xl text-center">
      <Kicker>{kicker}</Kicker>
      <h2 className="mt-2.5 text-xl font-bold tracking-tight text-balance sm:mt-4 sm:text-4xl lg:text-5xl">
        {title} <span className="text-link">{highlight}</span>
      </h2>
    </header>
  );
}

function RegisterButton({ event, variant = "primary" }: { event: EventDetail; variant?: "primary" | "green" }) {
  const { data: me } = useMe();
  const { data: reg } = useMyRegistration(event.slug, Boolean(me));

  if (!event.registrationOpen) {
    const cls = variant === "green" ? "btn-green w-full px-6 sm:w-auto sm:px-7" : "btn-primary w-full px-6 sm:w-auto sm:px-7";
    return (
      <Link to="/leaderboard" className={cls}>
        View leaderboard
        <Icon icon={ArrowRight01Icon} size={18} />
      </Link>
    );
  }
  const label = reg?.team ? "Go to your team" : reg?.registered ? "Finish your team" : "Register your team";
  const cls = variant === "green" ? "btn-green w-full px-6 sm:w-auto sm:px-7" : "btn-primary w-full px-6 sm:w-auto sm:px-7";
  return (
    <Link to="/register" className={cls}>
      {label}
      <Icon icon={ArrowRight01Icon} size={18} />
    </Link>
  );
}

/** Splits the last word so trailing years render in GDG 4-colour letters (red, blue, green, yellow). */
function splitLast(name: string): [string, string] {
  const i = name.lastIndexOf(" ");
  return i > 0 ? [name.slice(0, i), name.slice(i + 1)] : ["", name];
}

const GDG_DIGIT_COLORS = ["text-gdg-red", "text-gdg-blue", "text-gdg-green", "text-gdg-yellow"] as const;

function HeroAccentWord({ word }: { word: string }) {
  if (/^\d{2,4}$/.test(word)) {
    return (
      <span className="inline-flex tracking-tight">
        {[...word].map((ch, idx) => (
          <span
            key={`${idx}-${ch}`}
            className={`${GDG_DIGIT_COLORS[idx % 4]} [-webkit-text-stroke:1.5px_#202124] [text-shadow:2px_2px_0_#202124]`}
          >
            {ch}
          </span>
        ))}
      </span>
    );
  }
  return <span className="text-link">{word}</span>;
}

function isEventStaff(me: ReturnType<typeof useMe>["data"], event: EventDetail): boolean {
  return Boolean(
    event.canManage || hasPermission(me, "registration:read", event.slug) || hasPermission(me, "project:score", event.slug),
  );
}

function Hero({ event }: { event: EventDetail }) {
  const { data: me } = useMe();
  const staff = isEventStaff(me, event);
  const [lead, last] = splitLast(event.name);
  const host = event.content.hostName || "GDG on Campus OAU";
  const meta = event.partnerSignup ? `${host} • with ${event.partnerSignup.name}` : host;
  const theme = event.content.theme || event.tagline;

  return (
    <section className="relative overflow-hidden border-b-2 border-ink bg-pastel-yellow py-8 sm:py-20 lg:py-28">
      <img
        src="/brand/star.svg"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute top-7 right-7 hidden size-10 opacity-80 select-none sm:block"
      />
      <img
        src="/brand/oau-hall.webp"
        alt=""
        aria-hidden="true"
        width={640}
        height={436}
        className="hero-hall pointer-events-none absolute right-2 bottom-0 w-32 opacity-20 select-none sm:right-6 sm:w-64 sm:opacity-30 lg:right-10 lg:w-80"
      />

      <div className="relative z-10 mx-auto max-w-3xl space-y-3.5 px-4 text-center sm:space-y-6 sm:px-6">
        <p className="font-mono text-[10px] font-bold tracking-wider text-ink/80 uppercase sm:text-sm">{meta}</p>

        <h1 className="text-[2rem] leading-[1.05] font-bold tracking-tight sm:text-6xl lg:text-7xl">
          {lead ? `${lead} ` : ""}
          <HeroAccentWord word={last} />
        </h1>

        {theme ? <p className="mx-auto max-w-xl text-[13px] leading-relaxed font-medium text-ink/90 sm:text-xl">{theme}</p> : null}

        <div className="flex flex-col items-center justify-center gap-2.5 pt-1 sm:flex-row sm:gap-3.5 sm:pt-3">
          <Link to="/leaderboard" className="btn-primary w-full px-6 sm:w-auto sm:px-7">
            View leaderboard
            <Icon icon={ArrowRight01Icon} size={18} />
          </Link>
          {staff ? (
            <Link to="/admin" className="btn-quiet w-full px-6 sm:w-auto sm:px-7">
              Open Admin Dashboard
            </Link>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function AboutSection({ event }: { event: EventDetail }) {
  const image = event.content.ogImagePath ?? "/og-home.jpg";
  const start = event.startsAt ? new Date(event.startsAt) : null;
  const status = event.status === "closed" ? "Finished" : event.registrationOpen ? "Registration open" : "Registration closed";
  const dates = formatRange(event.startsAt, event.endsAt) ?? "Dates to be announced";
  const partnerName = event.partnerSignup?.name;

  const pillars = [
    {
      icon: Target01Icon,
      title: "Real campus problem",
      copy: "Something OAU students deal with every day.",
    },
    {
      icon: ApiIcon,
      title: partnerName ? `Built with the ${partnerName} API` : "Working software product",
      copy: partnerName ? `Working ${partnerName} payments are required.` : "Ship a working build, not just slides.",
    },
    {
      icon: Presentation01Icon,
      title: `Teams of ${event.teamSize}`,
      copy: "Split the code and design, then demo it live.",
    },
  ];

  return (
    <section id="about" className="relative overflow-hidden border-b-2 border-ink bg-white py-8 sm:py-16 lg:py-20">
      <img
        src="/brand/arches.svg"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute top-7 right-7 hidden h-auto w-20 opacity-80 select-none md:block"
      />

      <div className="wrap">
        <SectionHead
          kicker="About the challenge"
          title="From learning to"
          highlight="building."
        />

        <article className="card-gdg mx-auto mt-5 max-w-5xl overflow-hidden shadow-gdg-blue sm:mt-10">
          <div className="grid grid-cols-1 lg:grid-cols-12">
            {/* Poster + Live Window */}
            <div className="flex flex-col border-b-2 border-ink bg-pastel-yellow/30 lg:col-span-5 lg:border-r-2 lg:border-b-0">
              <div className="relative aspect-[1200/630] border-b-2 border-ink bg-pastel-yellow">
                <img src={image} alt={`${event.name} poster`} width={1200} height={630} className="size-full object-cover" />
                <span
                  className="absolute top-3 right-3 grid min-w-14 place-items-center rounded-xl border-2 border-ink bg-gdg-yellow px-2.5 py-1.5 font-mono text-[11px] leading-tight font-bold text-ink shadow-gdg-sm sm:min-w-16 sm:rounded-2xl sm:px-3 sm:py-2 sm:text-xs"
                  aria-hidden="true"
                >
                  {start ? (
                    <>
                      <b className="font-sans text-xl font-bold sm:text-2xl">
                        {new Intl.DateTimeFormat("en-NG", { day: "numeric", timeZone: "Africa/Lagos" }).format(start)}
                      </b>
                      {new Intl.DateTimeFormat("en-NG", { month: "short", timeZone: "Africa/Lagos" }).format(start).toUpperCase()}
                    </>
                  ) : (
                    <>
                      <b className="font-sans text-base font-bold">TBA</b>
                      <span>DATE</span>
                    </>
                  )}
                </span>
              </div>

              <div className="flex flex-1 flex-col justify-between gap-2 p-3.5 sm:gap-3 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`rounded-full border-2 border-ink px-3 py-0.5 text-xs font-bold ${
                      event.registrationOpen ? "bg-pastel-green" : "bg-surface"
                    }`}
                  >
                    {status}
                  </span>
                  <span className="font-mono text-[11px] font-bold text-ink uppercase sm:text-xs">{dates}</span>
                </div>

                {event.registrationOpen ? (
                  <Link
                    to="/register"
                    className="inline-flex min-h-9 self-start items-center gap-1.5 text-sm font-bold text-link underline underline-offset-4 hover:text-ink sm:text-base"
                  >
                    Register your team
                    <Icon icon={ArrowRight01Icon} size={17} />
                  </Link>
                ) : null}
              </div>
            </div>

            {/* Challenge Brief + What Counts */}
            <div className="flex flex-col justify-between gap-4 p-3.5 sm:gap-5 sm:p-7 lg:col-span-7">
              <div>
                <p className="font-mono text-[11px] font-bold tracking-wider text-link uppercase sm:text-xs">What we are building</p>
                <p className="mt-1.5 text-[13px] leading-relaxed font-medium whitespace-pre-line text-ink/90 sm:mt-2 sm:text-base">
                  {event.content.about || event.content.theme}
                </p>
              </div>

              <ul className="divide-y-2 divide-ink/10 border-t-2 border-ink/10 pt-3">
                {pillars.map((pillar) => (
                  <li key={pillar.title} className="flex items-start gap-2.5 py-2 first:pt-1 last:pb-0 sm:gap-3.5 sm:py-3">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg border-2 border-ink bg-pastel-yellow/60 text-ink sm:size-10 sm:rounded-xl">
                      <Icon icon={pillar.icon} size={16} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13px] font-bold text-ink sm:text-base">{pillar.title}</p>
                      <p className="text-xs leading-snug font-medium text-ink-muted sm:text-sm">{pillar.copy}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </article>
      </div>
    </section>
  );
}

function HowToEnter({ event }: { event: EventDetail }) {
  const steps = [
    "Sign in with your Google account.",
    ...(event.partnerSignup
      ? [`Create your ${event.partnerSignup.name} account with our link, then take a screenshot of it. Every team member needs one.`]
      : []),
    "Fill in your details and upload the screenshot.",
    `Start a team and send the invite link to ${event.teamSize - 1} teammates, or join with a link you got.`,
  ];

  return (
    <section id="how-to-enter" className="relative scroll-mt-20 overflow-hidden border-b-2 border-ink bg-pastel-blue py-8 sm:py-16 lg:py-20">
      <img
        src="/brand/slashes-outline.svg"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute top-7 right-7 hidden w-12 opacity-80 select-none sm:block"
      />

      <div className="wrap">
        <SectionHead
          kicker="How to enter"
          title={`${countWord(steps.length).replace(/^./, (c) => c.toUpperCase())} steps and`}
          highlight="you're in."
        />

        <ol className="mx-auto mt-5 grid max-w-5xl grid-cols-1 gap-2.5 sm:mt-10 sm:grid-cols-2 sm:gap-5">
          {steps.map((step, i) => (
            <li key={step} className={`card-gdg flex items-start gap-3 px-3.5 py-3 sm:gap-4 sm:p-6 ${SHADOWS[i % 4]}`}>
              <span
                className={`grid size-7 shrink-0 place-items-center rounded-full border-2 border-ink text-sm font-bold text-ink sm:size-10 sm:text-xl ${DOTS[i % 4]}`}
              >
                {i + 1}
              </span>
              <p className="pt-0.5 text-[13px] leading-snug font-medium text-ink sm:pt-1 sm:text-base sm:leading-relaxed">{step}</p>
            </li>
          ))}
        </ol>

        {event.partnerSignup ? (
          <div className="mt-5 text-center sm:mt-9">
            <a
              href={event.partnerSignup.url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-quiet w-full px-6 sm:w-auto sm:px-7"
            >
              Create your {event.partnerSignup.name} account
              <Icon icon={ArrowUpRight01Icon} size={18} />
            </a>
          </div>
        ) : null}
      </div>
    </section>
  );
}

const JUDGING_CRITERIA = [
  {
    weight: "40%",
    title: "Technical implementation",
    copy: "Code quality, reliability and real Novac payment integration.",
    bar: "w-full bg-gdg-blue",
    dot: "bg-gdg-blue",
  },
  {
    weight: "20%",
    title: "Creativity & innovation",
    copy: "Original approach and smart use of technology.",
    bar: "w-1/2 bg-gdg-red",
    dot: "bg-gdg-red",
  },
  {
    weight: "20%",
    title: "Campus impact",
    copy: "How directly it solves a real OAU student problem.",
    bar: "w-1/2 bg-gdg-yellow",
    dot: "bg-gdg-yellow",
  },
  {
    weight: "20%",
    title: "Presentation & demo",
    copy: "Clear walkthrough and working live demonstration.",
    bar: "w-1/2 bg-gdg-green",
    dot: "bg-gdg-green",
  },
] as const;

function Details({ event }: { event: EventDetail }) {
  const { content } = event;
  const schedule = content.schedule;
  const rules = content.rules.length > 0 ? content.rules : [`Teams of ${event.teamSize}. No solo entries.`];
  const fullWindow =
    schedule.length >= 2
      ? formatRange(schedule[0]!.at, schedule[schedule.length - 1]!.endsAt ?? schedule[schedule.length - 1]!.at)
      : formatRange(event.startsAt, event.endsAt);

  return (
    <section id="details" className="relative scroll-mt-20 overflow-hidden border-b-2 border-ink bg-pastel-green py-8 sm:py-16 lg:py-20">
      <img
        src="/brand/star.svg"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute right-7 bottom-7 hidden size-10 opacity-80 select-none sm:block"
      />

      <div className="wrap">
        <SectionHead
          kicker="Details"
          title="Schedule, judging and"
          highlight="rules."
        />

        <div className="mx-auto mt-5 max-w-5xl space-y-4 sm:mt-10 sm:space-y-6">
          {/* 1. Official Schedule */}
          {schedule.length > 0 ? (
            <article className="card-gdg overflow-hidden shadow-gdg-blue">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-ink bg-surface/60 px-3.5 py-2.5 sm:px-7 sm:py-4">
                <div className="flex items-center gap-2">
                  <Icon icon={Calendar03Icon} size={17} className="text-ink" />
                  <h3 className="text-base font-bold tracking-tight sm:text-xl">Official schedule</h3>
                </div>
                {fullWindow ? (
                  <span className="rounded-full border-2 border-ink bg-pastel-yellow px-2.5 py-0.5 font-mono text-[10px] font-bold tracking-wider text-ink uppercase sm:px-3 sm:text-xs">
                    {fullWindow}
                  </span>
                ) : null}
              </div>

              <ol className="grid grid-cols-1 divide-y-2 divide-ink/10 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4">
                {schedule.map((item, i) => {
                  const dateLabel = item.endsAt ? (formatRange(item.at, item.endsAt) ?? formatDay(item.at)) : formatDay(item.at);
                  return (
                    <li
                      key={`${item.title}-${item.at}`}
                      className="flex flex-col gap-0.5 px-3.5 py-2.5 sm:gap-1 sm:border-r-2 sm:border-b-2 sm:border-ink/10 sm:p-5 lg:[&:nth-child(4n)]:border-r-0 lg:[&:nth-last-child(-n+4)]:border-b-0 sm:[&:nth-child(2n)]:border-r-0 sm:lg:[&:nth-child(2n)]:border-r-2"
                    >
                      <div className="flex items-center gap-1.5">
                        <img src={PINS[i % 4]} alt="" aria-hidden="true" width={24} height={24} className="-ml-1 size-5 shrink-0 select-none sm:size-6" />
                        <p className="font-mono text-[10px] font-bold tracking-wider text-link uppercase sm:text-[11px]">{dateLabel}</p>
                      </div>
                      <p className="text-[13px] font-bold text-ink sm:mt-0.5 sm:text-base">{item.title}</p>
                      {item.description ? <p className="text-xs leading-snug font-medium text-ink-muted sm:text-sm">{item.description}</p> : null}
                    </li>
                  );
                })}
              </ol>
            </article>
          ) : null}

          {/* 2. Judging Criteria (40 / 20 / 20 / 20) */}
          <article className="card-gdg p-3 shadow-gdg-red sm:p-7">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-base font-bold tracking-tight sm:text-xl">Judging criteria</h3>
              <span className="font-mono text-[10px] font-bold tracking-wider text-ink-muted uppercase sm:text-xs">Total 100%</span>
            </div>

            <ul className="mt-2.5 grid grid-cols-2 gap-1.5 sm:mt-4 sm:gap-4 lg:grid-cols-4">
              {JUDGING_CRITERIA.map((item) => (
                <li key={item.title} className="flex flex-col justify-between rounded-lg border-2 border-ink/15 bg-surface/40 p-2 sm:rounded-2xl sm:p-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-mono text-base font-bold tabular-nums text-ink sm:text-3xl">{item.weight}</p>
                      <span className={`size-2.5 rounded-full border-2 border-ink sm:size-3 ${item.dot}`} aria-hidden="true" />
                    </div>
                    <p className="mt-0.5 text-[11px] leading-tight font-bold text-ink sm:mt-1.5 sm:text-sm">{item.title}</p>
                    <p className="mt-0.5 text-[10px] leading-snug font-medium text-ink-muted sm:mt-1 sm:text-xs">{item.copy}</p>
                  </div>
                  <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full border border-ink bg-white sm:mt-3 sm:h-2" aria-hidden="true">
                    <div className={`h-full ${item.bar}`} />
                  </div>
                </li>
              ))}
            </ul>
          </article>

          {/* 3. Rules */}
          <article className="card-gdg p-3.5 shadow-gdg-yellow sm:p-7">
            <h3 className="text-base font-bold tracking-tight sm:text-xl">Rules</h3>

            <ol className="mt-3 grid grid-cols-1 gap-2 sm:mt-4 sm:grid-cols-2 sm:gap-3.5">
              {rules.map((rule, i) => (
                <li key={rule} className="flex items-start gap-2.5 rounded-lg border-2 border-ink/15 bg-surface/40 px-3 py-2.5 sm:gap-3 sm:rounded-2xl sm:p-4">
                  <span className="shrink-0 rounded-md border-2 border-ink bg-pastel-yellow px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink sm:rounded-lg sm:px-2 sm:text-[11px]">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <p className="text-xs leading-snug font-medium text-ink sm:text-sm sm:leading-relaxed">{rule}</p>
                </li>
              ))}
            </ol>
          </article>
        </div>
      </div>
    </section>
  );
}

/** Metallic Olympic Podium: 2nd (Silver) left, 1st (Gold) tallest center, 3rd (Bronze) shortest right. */
function PrizesSection({ event }: { event: EventDetail }) {
  const prizes = event.content.prizes;
  if (prizes.length === 0) return null;

  const first = prizes[0];
  const second = prizes[1];
  const third = prizes[2];
  const bonusPrizes = prizes.slice(3);
  const partnerName = event.partnerSignup?.name;

  return (
    <section id="prizes" className="relative scroll-mt-20 overflow-hidden border-b-2 border-ink bg-white py-8 sm:py-16 lg:py-20">
      <img
        src="/brand/arches.svg"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute bottom-7 left-7 hidden h-auto w-20 opacity-80 select-none md:block"
      />

      <div className="wrap">
        <SectionHead
          kicker="Prizes & Merch"
          title="What the top teams"
          highlight="take home."
        />

        {/* 3-Step Metallic Podium: always 3-across (2nd Silver left, 1st Gold tallest center, 3rd Bronze right) */}
        <div className="mx-auto mt-5 grid max-w-4xl grid-cols-[1fr_1.16fr_1fr] items-end gap-2 sm:mt-12 sm:grid-cols-3 sm:gap-5">
          {/* 2nd Place: Silver (Left) */}
          {second ? (
            <article className="podium-metal podium-silver flex min-h-[136px] flex-col justify-between p-2.5 sm:min-h-[255px] sm:p-6">
              <div className="relative z-10 flex items-center justify-between gap-1">
                <span className="rounded-full border-2 border-ink bg-white px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider uppercase sm:px-3 sm:text-xs">
                  2nd
                </span>
                <span className="hidden font-mono text-[10px] font-bold tracking-wider text-ink/75 uppercase sm:inline sm:text-xs">Silver</span>
              </div>

              <div className="relative z-10 my-2 sm:my-4">
                <p className="font-sans text-[15px] leading-none font-extrabold tracking-tight tabular-nums text-ink sm:font-mono sm:text-4xl sm:font-bold">
                  {second.amount}
                </p>
                <p className="mt-1 text-[11px] font-bold text-ink sm:mt-2 sm:text-sm">{second.label}</p>
              </div>
            </article>
          ) : null}

          {/* 1st Place: Gold (Tallest, Center) */}
          {first ? (
            <article className="podium-metal podium-gold flex min-h-[168px] flex-col justify-between p-2.5 sm:min-h-[315px] sm:p-7">
              <div className="relative z-10 flex items-center justify-between gap-1">
                <span className="inline-flex items-center gap-1 rounded-full border-2 border-ink bg-white px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider uppercase sm:gap-1.5 sm:px-3 sm:text-xs">
                  <Icon icon={ChampionIcon} size={12} className="sm:size-3.5" />
                  1st
                </span>
                <span className="hidden font-mono text-[11px] font-bold tracking-wider text-ink/80 uppercase sm:inline sm:text-xs">Gold</span>
              </div>

              <div className="relative z-10 my-2.5 sm:my-5">
                <p className="font-sans text-[17px] leading-none font-extrabold tracking-tight tabular-nums text-ink sm:font-mono sm:text-5xl sm:font-bold">
                  {first.amount}
                </p>
                <p className="mt-1 text-xs font-bold text-ink sm:mt-2 sm:text-base">{first.label}</p>
              </div>
            </article>
          ) : null}

          {/* 3rd Place: Bronze (Shortest, Right) */}
          {third ? (
            <article className="podium-metal podium-bronze flex min-h-[120px] flex-col justify-between p-2.5 sm:min-h-[210px] sm:p-6">
              <div className="relative z-10 flex items-center justify-between gap-1">
                <span className="rounded-full border-2 border-ink bg-white px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider uppercase sm:px-3 sm:text-xs">
                  3rd
                </span>
                <span className="hidden font-mono text-[10px] font-bold tracking-wider text-ink/75 uppercase sm:inline sm:text-xs">Bronze</span>
              </div>

              <div className="relative z-10 my-2 sm:my-4">
                <p className="font-sans text-[15px] leading-none font-extrabold tracking-tight tabular-nums text-ink sm:font-mono sm:text-4xl sm:font-bold">
                  {third.amount}
                </p>
                <p className="mt-1 text-[11px] font-bold text-ink sm:mt-2 sm:text-sm">{third.label}</p>
              </div>
            </article>
          ) : null}
        </div>

        {/* Extra prizes from the event data, if any, then the merch perks. Merch fills the row when it's alone. */}
        <div
          className={`mx-auto mt-4 grid grid-cols-1 gap-3 sm:mt-6 sm:gap-5 ${bonusPrizes.length > 0 ? "max-w-4xl sm:grid-cols-2" : "max-w-2xl"}`}
        >
          {bonusPrizes.map((prize) => (
            <article key={prize.label} className="card-gdg flex items-center justify-between gap-4 p-4 shadow-gdg-blue sm:p-5">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl border-2 border-ink bg-pastel-blue text-ink">
                  <Icon icon={Award01Icon} size={20} />
                </span>
                <div>
                  <p className="font-mono text-[11px] font-bold tracking-wider text-ink-muted uppercase">{prize.label}</p>
                  <p className="mt-0.5 font-mono text-2xl font-bold tabular-nums text-ink">{prize.amount}</p>
                  {prize.note ? <p className="mt-1 text-xs leading-snug font-medium text-ink-muted">{prize.note}</p> : null}
                </div>
              </div>
            </article>
          ))}

          <article className="card-gdg flex items-start gap-3 bg-pastel-yellow/35 p-3.5 shadow-gdg-green sm:gap-3.5 sm:p-5">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg border-2 border-ink bg-white text-ink sm:size-10 sm:rounded-xl">
              <Icon icon={GiftIcon} size={18} />
            </span>
            <div>
              <p className="font-mono text-[10px] font-bold tracking-wider text-ink-muted uppercase sm:text-[11px]">Every winning team</p>
              <p className="mt-0.5 text-sm font-bold text-ink sm:text-base">Merch and a spotlight</p>
              <p className="mt-1 text-xs leading-snug font-medium text-ink-muted">
                {partnerName ? `${partnerName} merch` : "Event merch"}, plus your project shared across GDG OAU channels.
              </p>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}

function FaqSection({ event }: { event: EventDetail }) {
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  const partnerName = event.partnerSignup?.name ?? "the partner";
  const deadline = event.endsAt ? `${formatDay(event.endsAt)} at ${formatTime(event.endsAt)}` : "the published submission deadline";

  const items = [
    {
      q: "Who can join, and can I enter alone?",
      a: `Anyone can join, as long as the team lead is an OAU student. Teams have exactly ${event.teamSize} people, so no solo entries.`,
    },
    {
      q: `Is using the ${partnerName} API mandatory?`,
      a: `Yes. Use any other tools you like, but projects without working ${partnerName} payments are not judged.`,
    },
    {
      q: "What do we need to submit before the deadline?",
      a: `Your project name, what it does, the problem it solves, your code repository, a live link if you have one, and a demo. Due ${deadline}.`,
    },
    {
      q: "Who owns the code our team builds?",
      a: "Your team does, 100%. GDG OAU and our partner only show your project title, demo link and screenshots in event recaps.",
    },
    {
      q: "What happens after submissions close?",
      a: "Judges test each working build and its live payments, then winners are announced. Dates are in the schedule above.",
    },
  ];

  return (
    <section id="faq" className="relative scroll-mt-20 overflow-hidden border-b-2 border-ink bg-pastel-yellow py-8 sm:py-16 lg:py-20">
      <img
        src="/brand/slashes-outline.svg"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute top-7 right-7 hidden w-12 opacity-75 select-none sm:block"
      />

      <div className="wrap">
        <SectionHead
          kicker="FAQ"
          title="Common questions,"
          highlight="answered."
        />

        <div className="mx-auto mt-5 max-w-3xl space-y-2.5 sm:mt-10 sm:space-y-3.5">
          {items.map((item, i) => {
            const isOpen = openIndex === i;
            return (
              <div key={item.q} className={`card-gdg overflow-hidden ${SHADOWS[i % 4]}`}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenIndex(isOpen ? null : i)}
                  className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-left text-[13px] leading-snug font-bold text-ink sm:min-h-12 sm:gap-4 sm:px-6 sm:py-4 sm:text-base"
                >
                  <span>{item.q}</span>
                  <span
                    className={`grid size-6 shrink-0 place-items-center rounded-full border-2 border-ink bg-pastel-yellow transition-transform sm:size-8 duration-150 ${
                      isOpen ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  >
                    <Icon icon={ArrowDown01Icon} size={14} />
                  </span>
                </button>
                {isOpen ? (
                  <div className="border-t-2 border-ink/10 px-3.5 pt-2.5 pb-3 text-xs leading-relaxed font-medium text-ink-muted sm:px-6 sm:pt-3.5 sm:pb-5 sm:text-sm">
                    {item.a}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function Closing({ event }: { event: EventDetail }) {
  const { data: me } = useMe();
  const staff = isEventStaff(me, event);
  const friendsCount = Math.max(1, event.teamSize - 1);
  const friendsPhrase = `${countWord(friendsCount)} ${friendsCount === 1 ? "friend" : "friends"}`;

  return (
    <section className="bg-white py-8 sm:py-16 lg:py-20">
      <div className="wrap">
        <div className="card-ink mx-auto max-w-4xl space-y-3 p-5 text-center shadow-gdg-yellow sm:space-y-4 sm:p-12">
          <h2 className="text-xl font-bold tracking-tight sm:text-4xl">{staff ? "Ready to review?" : "Ready to build?"}</h2>
          <p className="mx-auto max-w-xl text-[13px] leading-relaxed font-medium text-white/85 sm:text-lg">
            {staff
              ? "Open the admin dashboard to inspect submitted projects, demos, screenshots, and download exports."
              : `Sign in, register and bring ${friendsPhrase}.`}
          </p>
          <div className="pt-1 sm:pt-2">
            {staff ? (
              <Link to="/admin" className="btn-green w-full px-6 sm:w-auto sm:px-7">
                Open Admin Dashboard
                <Icon icon={ArrowRight01Icon} size={18} />
              </Link>
            ) : (
              <RegisterButton event={event} variant="green" />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/** The home page is the current hackathon. There are no per-event URLs. */
export function Landing() {
  const { data: event, isPending, error } = useCurrentEvent();

  if (isPending) return <p className="wrap py-16 text-center text-ink-muted">Loading…</p>;
  if (error instanceof ApiError && error.status === 404) return <NotFound />;
  if (error || !event) {
    return <p className="wrap py-16 text-center text-bad">{safeErrorMessage(error)}</p>;
  }

  return (
    <>
      <Hero event={event} />
      <AboutSection event={event} />
      <HowToEnter event={event} />
      <Details event={event} />
      <PrizesSection event={event} />
      <FaqSection event={event} />
      <Closing event={event} />
    </>
  );
}
