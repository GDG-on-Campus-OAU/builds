import { escapeHtml, type EmailMessage } from "../../lib/email";
import type { Rubric } from "../../../shared/judging";

/**
 * The invite a judge gets when organizers add them: the event banner, what they'll score, three steps and one
 * button to the judge page. Built from tables with inline styles so it holds up in Gmail, Outlook and phone apps.
 */

export type JudgeInviteInput = {
  /** The site's own address (BETTER_AUTH_URL), never a request header (SEC-5). */
  siteUrl: string;
  eventName: string;
  hostName: string;
  partnerName: string | null;
  /** Absolute URL of the event banner. */
  imageUrl: string | null;
  rubric: Rubric;
  projectCount: number;
  /** Who the greeting names, like "Treasure" or "Team Novac". Plain "Hello," without one. */
  judge: { email: string; greetingName: string | null };
};

const INK = "#202124";
const NIGHT = "#0b0b0c";
const MUTED = "#5f6368";
const PAPER = "#f0f0f0";
const FONT = "'Google Sans', Arial, Helvetica, sans-serif";
const MONO = "'Roboto Mono', 'Courier New', monospace";
/** GDG blue, red, yellow, green: one per rubric part, in order. */
const COLOURS = ["#4285f4", "#ea4335", "#fbbc04", "#34a853"];

const e = escapeHtml;

function rubricRows(rubric: Rubric, total: number): string {
  return rubric.criteria
    .map((c, i) => {
      const colour = COLOURS[i % COLOURS.length];
      const pct = Math.max(4, Math.round((c.max / total) * 100));
      return `<tr><td style="padding:0 0 14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="font-family:${FONT};font-size:15px;font-weight:bold;color:${INK};">${e(c.label)}</td>
<td align="right" style="font-family:${MONO};font-size:14px;font-weight:bold;color:${INK};white-space:nowrap;">${c.max}<span style="color:${MUTED};font-weight:normal;">/${total}</span></td>
</tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px;border:2px solid ${INK};background:#ffffff;"><tr>
<td width="${pct}%" style="height:10px;line-height:10px;font-size:0;background:${colour};">&nbsp;</td><td style="height:10px;line-height:10px;font-size:0;">&nbsp;</td>
</tr></table>
</td></tr>`;
    })
    .join("");
}

function step(n: number, colour: string, title: string, body: string): string {
  return `<tr><td valign="top" width="44" style="padding:0 0 16px;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center" width="32" height="32" style="width:32px;height:32px;border:2px solid ${INK};background:${colour};font-family:${MONO};font-size:14px;font-weight:bold;color:${INK};">${n}</td></tr></table>
</td><td valign="top" style="padding:4px 0 16px;font-family:${FONT};font-size:15px;line-height:1.55;color:${INK};">
<strong>${title}</strong><br><span style="color:${MUTED};">${body}</span></td></tr>`;
}

export function judgeInviteEmail(input: JudgeInviteInput): EmailMessage {
  const site = input.siteUrl.replace(/\/+$/, "");
  const judgeUrl = `${site}/judge`;
  const total = input.rubric.criteria.reduce((sum, c) => sum + c.max, 0);
  const subject = `You're judging ${input.eventName}`;
  const greeting = input.judge.greetingName ? `Hello ${input.judge.greetingName},` : "Hello,";
  const partner = input.partnerName ?? "our payment partner";
  const intro = `${input.projectCount} teams of OAU students built apps for problems they face on campus, and every app takes payments with ${partner}.`;
  const thanks = `Thank you for saying yes. Every project is on the site with its live link and demo, waiting for your score out of ${total}.`;
  const withPartner = input.partnerName ? ` with ${e(input.partnerName)}` : "";

  const banner = input.imageUrl
    ? `<tr><td style="background:${NIGHT};"><img src="${e(input.imageUrl)}" width="600" alt="${e(input.eventName)}" style="display:block;width:100%;max-width:600px;height:auto;border:0;"></td></tr>`
    : "";

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${e(subject)}</title></head>
<body style="margin:0;padding:0;background:${PAPER};">
<div style="display:none;max-height:0;overflow:hidden;">${input.projectCount} projects are ready for you to score.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAPER};"><tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:2px solid ${INK};box-shadow:6px 6px 0 ${INK};">
${banner}
<tr><td style="background:${NIGHT};padding:30px 32px 34px;">
<p style="margin:0 0 14px;font-family:${MONO};font-size:12px;font-weight:bold;letter-spacing:2px;color:#fbbc04;text-transform:uppercase;">Judge invite</p>
<h1 style="margin:0;font-family:${FONT};font-size:34px;line-height:1.15;font-weight:bold;color:#ffffff;">Welcome to the judging panel.</h1>
<p style="margin:14px 0 0;font-family:${FONT};font-size:16px;line-height:1.6;color:#c9cbcf;">${e(intro)}</p>
</td></tr>
<tr><td style="font-size:0;line-height:0;border-top:2px solid ${INK};border-bottom:2px solid ${INK};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${COLOURS.map((c) => `<td width="25%" style="height:8px;background:${c};font-size:0;line-height:0;">&nbsp;</td>`).join("")}</tr></table>
</td></tr>

<tr><td style="padding:30px 32px 6px;font-family:${FONT};font-size:16px;line-height:1.6;color:${INK};">
<p style="margin:0 0 14px;">${e(greeting)}</p>
<p style="margin:0;">${e(thanks)}</p>
</td></tr>

<tr><td style="padding:24px 32px 4px;">
<p style="margin:0 0 16px;font-family:${MONO};font-size:12px;font-weight:bold;letter-spacing:2px;color:${MUTED};text-transform:uppercase;">What you'll score</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rubricRows(input.rubric, total)}</table>
<p style="margin:2px 0 0;font-family:${FONT};font-size:13px;line-height:1.5;color:${MUTED};">Each part has a short guide on the site. Half points are fine, like 7.5.</p>
</td></tr>

<tr><td style="padding:28px 32px 8px;">
<p style="margin:0 0 16px;font-family:${MONO};font-size:12px;font-weight:bold;letter-spacing:2px;color:${MUTED};text-transform:uppercase;">How it works</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${step(1, "#c4ecf6", "Sign in with Google", `Use this email: <span style="color:${INK};font-weight:bold;">${e(input.judge.email)}</span>`)}
${step(2, "#ffe7a5", "Open Judging", "You'll see a yellow Judging button at the top of the site.")}
${step(3, "#ccf6c5", "Score each project", "Open the project and the demo, then save your score. You can change it until judging closes.")}
</table>
</td></tr>

<tr><td align="left" style="padding:28px 32px 34px;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:${INK};border:2px solid ${INK};box-shadow:4px 4px 0 #4285f4;">
<a href="${e(judgeUrl)}" style="display:inline-block;padding:15px 28px;font-family:${FONT};font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;">Start judging</a>
</td></tr></table>
<p style="margin:14px 0 0;font-family:${FONT};font-size:13px;color:${MUTED};">Or open <a href="${e(judgeUrl)}" style="color:${INK};font-weight:bold;">${e(judgeUrl.replace(/^https?:\/\//, ""))}</a></p>
</td></tr>

<tr><td style="padding:18px 32px 22px;border-top:2px solid ${INK};background:${PAPER};font-family:${FONT};font-size:12px;line-height:1.6;color:${MUTED};">
${e(input.hostName)}${withPartner} &middot; ${e(input.eventName)}<br>You're getting this because the organizers added you as a judge.
</td></tr>
</table>
</td></tr></table>
</body></html>`;

  const text = [
    greeting,
    `Welcome to the judging panel for ${input.eventName}. ${intro}`,
    thanks,
    `What you'll score (out of ${total}):\n${input.rubric.criteria.map((c) => `- ${c.label}: ${c.max}`).join("\n")}`,
    `How it works:\n1. Sign in with Google using ${input.judge.email}.\n2. Open Judging (the yellow button at the top).\n3. Open each project and its demo, then save your score. You can change it until judging closes.`,
    `Start judging: ${judgeUrl}`,
    `${input.hostName} · ${input.eventName}`,
  ].join("\n\n");

  return { to: input.judge.email, subject, html, text };
}
