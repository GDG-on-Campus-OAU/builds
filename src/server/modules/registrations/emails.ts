import { escapeHtml, type EmailMessage } from "../../lib/email";

/** Emails people get about their registration: the welcome email, the rejected-screenshot email and the deadline countdown. */

type Person = { name: string; email: string };

/** What every email needs to know about the site and the event. */
export type EmailEvent = {
  /** The site's own address (BETTER_AUTH_URL), never a request header (SEC-5). */
  siteUrl: string;
  eventName: string;
  hostName: string;
  /** Absolute URL of the event's link-preview image, used as the email header. */
  imageUrl: string | null;
};

export type ProofRejectedInput = EmailEvent & {
  partner: { name: string; url: string } | null;
  teamName: string | null;
  rejected: Person;
  teammates: Person[];
  /** The team had already made its final submission; the rejection moved it back to a draft. */
  reopened?: boolean;
};

const INK = "#202124";
const MUTED = "#5f6368";
const LINK = "#1a73e8";
const FONT = "Arial, Helvetica, sans-serif";

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/**
 * A paragraph is plain text with an optional link or bold phrase, or a short bullet list, so every user value
 * is escaped in one place.
 */
type Para = { text: string; link?: { label: string; href: string }; bold?: string; items?: string[] };

function paraHtml(p: Para): string {
  let body = escapeHtml(p.text);
  if (p.bold) body = body.replace(escapeHtml(p.bold), `<strong>${escapeHtml(p.bold)}</strong>`);
  if (!p.link) return body;
  const label = escapeHtml(p.link.label);
  const anchor = `<a href="${escapeHtml(p.link.href)}" style="color:${LINK};font-weight:bold;">${label}</a>`;
  return body.includes(label) ? body.replace(label, anchor) : `${body} ${anchor}`;
}

function paraText(p: Para): string {
  const items = p.items ? p.items.map((i) => `\n- ${i}`).join("") : "";
  return (p.link ? `${p.text} (${p.link.href})` : p.text) + items;
}

function paraBlock(p: Para): string {
  const list = p.items?.length
    ? `<ul style="margin:0 0 16px;padding-left:20px;">${p.items.map((i) => `<li style="margin:0 0 4px;">${escapeHtml(i)}</li>`).join("")}</ul>`
    : "";
  return `<p style="margin:0 0 ${list ? 8 : 16}px;">${paraHtml(p)}</p>${list}`;
}

function render(o: {
  subject: string;
  imageUrl: string | null;
  imageAlt: string;
  paras: Para[];
  /** A picture shown right after the first paragraph (the greeting), with a short line under it. */
  figure?: { src: string; alt: string; width: number; caption: string };
  button: { label: string; href: string };
  footer: string;
}): { html: string; text: string } {
  const image = o.imageUrl
    ? `<tr><td><img src="${escapeHtml(o.imageUrl)}" width="560" alt="${escapeHtml(o.imageAlt)}" style="display:block;width:100%;max-width:560px;height:auto;border:0;border-bottom:2px solid ${INK};"></td></tr>`
    : "";
  const figure = o.figure
    ? `<p style="margin:0 0 6px;"><img src="${escapeHtml(o.figure.src)}" width="${o.figure.width}" alt="${escapeHtml(o.figure.alt)}" style="display:block;width:100%;max-width:${o.figure.width}px;height:auto;border:0;"></p>` +
      `<p style="margin:0 0 20px;font-size:13px;color:${MUTED};">${escapeHtml(o.figure.caption)}</p>`
    : "";
  const paras = o.paras.map((p, i) => `${paraBlock(p)}${i === 0 ? figure : ""}`).join("");
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(o.subject)}</title></head>
<body style="margin:0;padding:0;background:#f0f0f0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f0f0f0;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:2px solid ${INK};">
${image}
<tr><td style="padding:28px 28px 8px;font-family:${FONT};font-size:15px;line-height:1.6;color:${INK};">
${paras}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;"><tr><td style="background:${INK};">
<a href="${escapeHtml(o.button.href)}" style="display:inline-block;padding:12px 22px;font-family:${FONT};font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;">${escapeHtml(o.button.label)}</a>
</td></tr></table>
</td></tr>
<tr><td style="padding:16px 28px 24px;border-top:1px solid #e3e3e3;font-family:${FONT};font-size:12px;line-height:1.5;color:${MUTED};">${escapeHtml(o.footer)}</td></tr>
</table>
</td></tr></table>
</body></html>`;
  const lines = o.paras.map(paraText);
  if (o.figure) lines.splice(1, 0, `${o.figure.alt}. ${o.figure.caption}`);
  const text = [...lines, `${o.button.label}: ${o.button.href}`, "", o.footer].join("\n\n");
  return { html, text };
}

export type RegisteredInput = EmailEvent & {
  /** The event's official chat group, if it has one. */
  community: { name: string; url: string } | null;
  person: Person;
};

/** One key per person per event, shared with scripts/email-registered.ts, so nobody gets the welcome email twice in a day. */
export const registeredEmailKey = (eventId: string, userId: string) => `registered/${eventId}/${userId}`;

/** Sent once when someone registers: confirms it and points them to the chat group. */
export function registeredEmail(input: RegisteredInput): EmailMessage {
  const site = input.siteUrl.replace(/\/+$/, "");
  const teamPage = `${site}/register`;
  const subject = `You're registered for ${input.eventName}`;
  const { html, text } = render({
    subject,
    imageUrl: input.imageUrl,
    imageAlt: input.eventName,
    footer: `${input.hostName} · ${input.eventName}`,
    paras: [
      { text: `Hi ${firstName(input.person.name)},` },
      {
        text: input.community
          ? `You're registered for ${input.eventName}. Join the ${input.community.name} for updates, session links and help from the organizers.`
          : `You're registered for ${input.eventName}.`,
      },
      { text: "Next, start a team or join one with your team lead's invite link on your team page.", link: { label: "your team page", href: teamPage } },
    ],
    button: input.community ? { label: "Join the group", href: input.community.url } : { label: "Open your team page", href: teamPage },
  });
  return { to: input.person.email, subject, html, text };
}

export function proofRejectedEmails(input: ProofRejectedInput): EmailMessage[] {
  const site = input.siteUrl.replace(/\/+$/, "");
  const teamPage = `${site}/register`;
  const partner = input.partner?.name ?? "signup";
  const footer = `${input.hostName} · ${input.eventName}`;
  const base = { imageUrl: input.imageUrl, imageAlt: input.eventName, footer };
  const signupLink = input.partner ? { label: "the hackathon link", href: input.partner.url } : undefined;

  const subject = input.teamName ? `${input.teamName}: final submission on hold` : `${input.eventName}: send a new ${partner} screenshot`;

  const forRejected = render({
    ...base,
    subject,
    paras: [
      { text: `Hi ${firstName(input.rejected.name)},` },
      {
        text: `We couldn't verify the ${partner} screenshot you sent for ${input.eventName}. Either the account wasn't made with the hackathon link, or the screenshot doesn't show your account email.`,
      },
      ...(input.teamName
        ? [
            {
              text: input.reopened
                ? `${input.teamName}'s final submission is a draft again. Nothing was lost. Once you send a new one, your team can submit again before the deadline.`
                : `Until you send a new one, ${input.teamName} can't make its final submission. Drafts still save.`,
            },
          ]
        : []),
      { text: `Sign up on ${partner} with the hackathon link if you haven't yet, then upload a screenshot that shows your account email.`, link: signupLink },
    ],
    button: { label: "Upload a new screenshot", href: teamPage },
  });

  const messages: EmailMessage[] = [{ to: input.rejected.email, subject, ...forRejected }];
  if (!input.teamName) return messages;

  for (const mate of input.teammates) {
    const forMate = render({
      ...base,
      subject,
      paras: [
        { text: `Hi ${firstName(mate.name)},` },
        {
          text: `${input.teamName}'s final submission is ${input.reopened ? "a draft again" : "on hold"}. We couldn't verify ${input.rejected.name}'s ${partner} screenshot: the account wasn't made with the hackathon link, or the screenshot doesn't show their email.`,
        },
        {
          text: input.reopened
            ? `Nothing was lost. Once ${firstName(input.rejected.name)} uploads a new one from the team page, your team can submit again before the deadline.`
            : `Once ${firstName(input.rejected.name)} uploads a new one from the team page, your team can submit. Drafts still save.`,
        },
      ],
      button: { label: "Open your team", href: teamPage },
    });
    messages.push({ to: mate.email, subject, ...forMate });
  }
  return messages;
}

export type DeadlineInput = EmailEvent & {
  slug: string;
  /** When submissions close. */
  deadline: Date;
  /** When the email is sent, for the subject line and the text version. */
  now: Date;
  person: Person;
};

/** Width the countdown is drawn at: the email's 560px card minus its 28px side padding. */
export const COUNTDOWN_EMAIL_WIDTH = 500;
const DEADLINE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Lagos",
  weekday: "long",
  day: "numeric",
  month: "long",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

/** "33 hours", "1 hour", "less than an hour": the time left when the email goes out. */
function hoursLeft(deadline: Date, now: Date): string {
  const hours = Math.floor((deadline.getTime() - now.getTime()) / 3_600_000);
  if (hours < 1) return "Less than an hour";
  return hours === 1 ? "1 hour" : `${hours} hours`;
}

/** The countdown picture and its caption, shared by the deadline and keep-building emails. */
function countdownFigure(input: DeadlineInput, site: string, left: string) {
  return {
    src: `${site}/api/events/${encodeURIComponent(input.slug)}/countdown.gif?w=${COUNTDOWN_EMAIL_WIDTH}`,
    alt: `${left} left to submit`,
    width: COUNTDOWN_EMAIL_WIDTH,
    caption: `Submissions close ${deadlineText(input.deadline)} (Lagos time).`,
  };
}

const deadlineText = (d: Date) => DEADLINE_FORMAT.format(d).replace(" at ", ", ");

/** The deadline reminder: a live countdown image, then a nudge to submit before the clock runs out. */
export function deadlineEmail(input: DeadlineInput): EmailMessage {
  const site = input.siteUrl.replace(/\/+$/, "");
  const left = hoursLeft(input.deadline, input.now);
  const subject = `${left} left to submit to ${input.eventName}`;
  const { html, text } = render({
    subject,
    imageUrl: input.imageUrl,
    imageAlt: input.eventName,
    footer: `${input.hostName} · ${input.eventName}`,
    figure: countdownFigure(input, site, left),
    paras: [
      { text: `Hello ${firstName(input.person.name)},` },
      { text: `That's how much time is left to submit your project for ${input.eventName}. Submit before it runs out so you stand a chance to win the cash prizes.` },
      { text: "There won't be a grace period. When the clock hits zero, submissions close." },
      { text: `Much love from ${input.hostName} 🥹` },
    ],
    button: { label: "Submit your project", href: `${site}/submit` },
  });
  return { to: input.person.email, subject, html, text };
}

export type CheerInput = DeadlineInput & {
  /** The payment or sign-up partner, for the demo tip. */
  partnerName: string | null;
  /** The schedule item where winners are announced, if the event has one. */
  winners: { title: string; at: Date; url: string | null } | null;
};

const DAY_FORMAT = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", weekday: "long", day: "numeric", month: "long" });

/**
 * "Winners will be announced at the Community Hangout on Saturday 19 December." from a schedule item called
 * "Winners Announced at the Community Hangout", plus its link when it has one.
 */
function winnersPara(w: NonNullable<CheerInput["winners"]>): Para {
  const day = DAY_FORMAT.format(w.at);
  const place = /^winners announced at (.+)$/i.exec(w.title)?.[1];
  const first = place ? `Winners will be announced at ${place} on ${day}.` : `${w.title}: ${day}.`;
  if (!w.url) return { text: `${first} Come celebrate with us, whether you win or not.` };
  const label = new URL(w.url).host;
  return { text: `${first} Win or not, let's get ready for ${place ?? "it"} and celebrate together: ${label}`, link: { label, href: w.url } };
}

/** The keep-building email: the countdown, the deadline in bold, quick tips, and where winners are announced. */
export function cheerEmail(input: CheerInput): EmailMessage {
  const site = input.siteUrl.replace(/\/+$/, "");
  const left = hoursLeft(input.deadline, input.now);
  const subject = `${left} left. Keep building!`;
  const when = deadlineText(input.deadline);
  const { html, text } = render({
    subject,
    imageUrl: input.imageUrl,
    imageAlt: input.eventName,
    footer: `${input.hostName} · ${input.eventName}`,
    figure: countdownFigure(input, site, left),
    paras: [
      { text: `Hello ${firstName(input.person.name)},` },
      { text: `Good news: the deadline is now ${when}. That's extra time to polish what you've built.`, bold: when },
      { text: "We've seen teams pull late nights for this, and it shows. A working demo beats a perfect idea, so ship what works and tidy up after." },
      {
        text: "A few quick wins before you submit:",
        items: [
          "Test your live link on your phone.",
          input.partnerName ? `Run one ${input.partnerName} sandbox payment in your demo.` : "Show one real use of your project in your demo.",
          "Keep your slides short: problem, solution, demo.",
        ],
      },
      ...(input.winners ? [winnersPara(input.winners)] : []),
      { text: `You've got this. Much love from ${input.hostName} 🥹` },
    ],
    button: { label: "Submit your project", href: `${site}/submit` },
  });
  return { to: input.person.email, subject, html, text };
}

/** "See you at the Community Hangout on Saturday 19 December: hangout.gdgoau.com", from the winners schedule item. */
function hangoutPara(w: NonNullable<CheerInput["winners"]>): Para {
  const place = /^winners announced at (.+)$/i.exec(w.title)?.[1] ?? w.title;
  const first = `See you at ${place} on ${DAY_FORMAT.format(w.at)}`;
  if (!w.url) return { text: `${first}.` };
  const label = new URL(w.url).host;
  return { text: `${first}: ${label}`, link: { label, href: w.url } };
}

/** The last-day email, in Pidgin: a draft does not submit itself, so finish and press Submit before the countdown ends. */
export function lastDayEmail(input: CheerInput): EmailMessage {
  const site = input.siteUrl.replace(/\/+$/, "");
  const left = hoursLeft(input.deadline, input.now);
  const subject = `${left} left. Your draft won't submit itself`;
  const { html, text } = render({
    subject,
    imageUrl: input.imageUrl,
    imageAlt: input.eventName,
    footer: `${input.hostName} · ${input.eventName}`,
    figure: countdownFigure(input, site, left),
    paras: [
      { text: `Hello ${firstName(input.person.name)},` },
      { text: "Omo, all my baddest devs! Na today be the day." },
      { text: "Quick reminder: your draft will not submit itself. When time reach, any project wey still dey draft go just stay there, and the judges no go see am." },
      { text: "So start wrapping up now. Fill in everything, then press Submit. Once your team submits, you're in.", bold: "Submit" },
      { text: "No wait till 11:58 pm o. Network fit do anyhow." },
      ...(input.winners ? [hangoutPara(input.winners)] : []),
      { text: `Much love from ${input.hostName} 🥹` },
    ],
    button: { label: "Submit your project", href: `${site}/submit` },
  });
  return { to: input.person.email, subject, html, text };
}
