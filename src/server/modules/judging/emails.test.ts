import { describe, expect, it } from "vitest";
import { judgeInviteEmail } from "./emails";

const base = {
  siteUrl: "https://build.example.com/",
  eventName: "Jam <2026>",
  hostName: "GDG",
  partnerName: "Novac",
  imageUrl: null,
  rubric: { criteria: [{ id: "tech", label: "Tech & <b>code</b>", max: 50, lookFor: "", bands: [] }, { id: "demo", label: "Demo", max: 50, lookFor: "", bands: [] }] },
  projectCount: 38,
};

describe("judge invite email", () => {
  it("greets by the given name and links to the judge page", () => {
    const m = judgeInviteEmail({ ...base, judge: { email: "t@example.com", greetingName: "Team Novac" } });
    expect(m.to).toBe("t@example.com");
    expect(m.html).toContain("Hello Team Novac,");
    expect(m.html).toContain('href="https://build.example.com/judge"');
    expect(m.text).toContain("out of 100");
  });

  it("says a plain hello without a name", () => {
    const m = judgeInviteEmail({ ...base, judge: { email: "t@example.com", greetingName: null } });
    expect(m.text.startsWith("Hello,")).toBe(true);
  });

  it("escapes every value in the html", () => {
    const m = judgeInviteEmail({ ...base, judge: { email: "t@example.com", greetingName: '<img src=x onerror="1">' } });
    expect(m.html).not.toContain("<img src=x");
    expect(m.html).not.toContain("<b>code</b>");
    expect(m.html).not.toContain("Jam <2026>");
    expect(m.html).toContain("&lt;img src=x");
  });
});
