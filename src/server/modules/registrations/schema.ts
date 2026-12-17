import { sql } from "drizzle-orm";
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { user } from "../auth/schema";
import { events } from "../events/schema";
import type { ProofStatus } from "../../../shared/registrations";

const now = sql`(unixepoch() * 1000)`;

export const participants = sqliteTable(
  "participants",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    fullName: text("full_name").notNull(),
    phone: text("phone").notNull(),
    partnerEmail: text("partner_email").notNull(),
    /** R2 key of the screenshot proving the partner signup. Private: only organizers can read it. Null when the event has no partner. */
    proofKey: text("proof_key"),
    proofStatus: text("proof_status").$type<ProofStatus>().notNull().default("pending"),
    proofReviewedBy: text("proof_reviewed_by").references(() => user.id, { onDelete: "set null" }),
    proofReviewedAt: integer("proof_reviewed_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(now),
  },
  (t) => [
    uniqueIndex("participants_event_user").on(t.eventId, t.userId),
    uniqueIndex("participants_event_partner_email").on(t.eventId, t.partnerEmail),
  ],
);

export const teams = sqliteTable(
  "teams",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Stored lowercased so "Team Ada" and "team ada" can't both exist. */
    nameKey: text("name_key").notNull(),
    inviteCode: text("invite_code").notNull().unique(),
    leaderUserId: text("leader_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Organizers' own test team: left out of judging and results. */
    isDemo: integer("is_demo", { mode: "boolean" }).notNull().default(false),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(now),
  },
  (t) => [uniqueIndex("teams_event_name").on(t.eventId, t.nameKey)],
);

/** The primary key (event, user) means one team per person per event, enforced by the database. */
export const teamMembers = sqliteTable(
  "team_members",
  {
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    teamId: text("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    joinedAt: integer("joined_at", { mode: "timestamp_ms" }).notNull().default(now),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.userId] }), index("team_members_team").on(t.teamId)],
);
