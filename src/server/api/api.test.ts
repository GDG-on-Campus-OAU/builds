import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { makeEvent } from "../../../test/helpers";
import { isPublicRoute } from ".";

const ORIGIN = "http://localhost:5173";

describe("api", () => {
  it("answers health checks", async () => {
    const res = await SELF.fetch(`${ORIGIN}/api/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true });
  });

  it("keeps routes private unless listed", () => {
    expect(isPublicRoute("GET", "/api/events")).toBe(true);
    expect(isPublicRoute("GET", "/api/events/builder-jam")).toBe(true);
    expect(isPublicRoute("GET", "/api/events/builder-jam/registration/stats")).toBe(true);
    expect(isPublicRoute("GET", "/api/events/builder-jam/judging/leaderboard")).toBe(true);
    expect(isPublicRoute("GET", "/api/events/builder-jam/judging/results")).toBe(false);
    expect(isPublicRoute("GET", "/api/events/builder-jam/registration")).toBe(false);
    expect(isPublicRoute("GET", "/api/events/builder-jam/registration/export.csv")).toBe(false);
    expect(isPublicRoute("GET", "/api/events/builder-jam/registration/participants")).toBe(false);
    expect(isPublicRoute("GET", "/api/events/builder-jam/submission")).toBe(false);
    expect(isPublicRoute("POST", "/api/events/builder-jam/submission")).toBe(false);
    expect(isPublicRoute("GET", "/api/events/builder-jam/staff")).toBe(false);
    expect(isPublicRoute("POST", "/api/events")).toBe(false);
  });

  it("asks for sign-in on private routes", async () => {
    const event = await makeEvent();
    const res = await SELF.fetch(`${ORIGIN}/api/events/${event.slug}/registration`);
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ ok: false, error: "unauthorized" });
  });

  it("refuses writes from another site", async () => {
    const res = await SELF.fetch(`${ORIGIN}/api/events`, {
      method: "POST",
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      body: "{}",
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "bad_origin" });
  });

  it("hides draft events and shows live ones with public counts", async () => {
    const draft = await makeEvent({ status: "draft" });
    const live = await makeEvent();
    expect((await SELF.fetch(`${ORIGIN}/api/events/${draft.slug}`)).status).toBe(404);
    const res = await SELF.fetch(`${ORIGIN}/api/events/${live.slug}/registration/stats`);
    expect(await res.json()).toMatchObject({ ok: true, stats: { participants: 0, teams: 0, fullTeams: 0 } });
  });

  it("answers unknown API paths with JSON, not the web app", async () => {
    // Deny by default: a signed-out caller can't tell a private route from a missing one.
    const res = await SELF.fetch(`${ORIGIN}/api/nope`);
    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).toContain("application/json");
  });
});
