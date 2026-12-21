import { sql } from "drizzle-orm";
import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { user } from "../auth/schema";
import { events } from "../events/schema";
import { teams } from "../registrations/schema";

const now = sql`(unixepoch() * 1000)`;

/** One project submission per team per event, enforced by the unique index. */
export const submissions = sqliteTable(
  "submissions",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    teamId: text("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    submittedByUserId: text("submitted_by_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    projectName: text("project_name").notNull(),
    about: text("about").notNull(),
    why: text("why").notNull(),
    partnerIntegration: text("partner_integration").notNull(),
    liveUrl: text("live_url").notNull(),
    presentationUrl: text("presentation_url").notNull(),
    githubUrl: text("github_url"),
    /** R2 key of the project screenshot, stored in the private bucket and served via the API. */
    screenshotKey: text("screenshot_key").notNull(),
    /** Null while the submission is an editable draft; set once the team locks their final submission. */
    finalizedAt: integer("finalized_at", { mode: "timestamp_ms" }),
    /** Set when organizers screen a final submission out of judging. Judges see and score every final one that isn't. */
    screenedOutAt: integer("screened_out_at", { mode: "timestamp_ms" }),
    /** Where this project sits in the judges' list, set by organizers. Projects without one come after, by team name. */
    judgingOrder: integer("judging_order"),
    /** One word organizers give a project for the judges' list, such as "Housing". */
    judgingTopic: text("judging_topic"),
    /** A note organizers attach to a project, shown in red on the public leaderboard. Set by organizers only. */
    organizerNote: text("organizer_note"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(now),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().default(now),
  },
  (t) => [uniqueIndex("submissions_event_team").on(t.eventId, t.teamId)],
);
