import { sql } from "drizzle-orm";
import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { EventContent, EventStatus, PartnerSignup, Scoring } from "../../../shared/events";
import type { Rubric } from "../../../shared/judging";

const now = sql`(unixepoch() * 1000)`;

export const events = sqliteTable("events", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  tagline: text("tagline").notNull().default(""),
  status: text("status").$type<EventStatus>().notNull().default("draft"),
  votingOpen: integer("voting_open", { mode: "boolean" }).notNull().default(false),
  registrationOpen: integer("registration_open", { mode: "boolean" }).notNull().default(false),
  teamSize: integer("team_size").notNull().default(3),
  partnerSignup: text("partner_signup", { mode: "json" }).$type<PartnerSignup | null>(),
  content: text("content", { mode: "json" }).$type<EventContent>().notNull(),
  scoring: text("scoring", { mode: "json" }).$type<Scoring>().notNull(),
  startsAt: integer("starts_at", { mode: "timestamp_ms" }),
  endsAt: integer("ends_at", { mode: "timestamp_ms" }),
  /** What judges score against. Null until organizers set it; judging stays closed without it. */
  rubric: text("rubric", { mode: "json" }).$type<Rubric | null>(),
  /** Set when organizers close judging. Scores can't change after that. */
  judgingClosedAt: integer("judging_closed_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(now),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().default(now),
});

export const eventTracks = sqliteTable(
  "event_tracks",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    color: text("color").notNull(),
    sortOrder: integer("sort_order").notNull(),
  },
  (t) => [uniqueIndex("event_tracks_event_slug").on(t.eventId, t.slug)],
);
