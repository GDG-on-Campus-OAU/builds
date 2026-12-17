import { sql } from "drizzle-orm";
import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { user } from "../auth/schema";
import { events } from "../events/schema";
import { submissions } from "../projects/schema";

const now = sql`(unixepoch() * 1000)`;

/**
 * One row per judge per project. The unique index means a judge has one score for a project, which they can
 * change until judging closes. A judge's row is never read by another judge (SEC-2: checked in the service).
 */
export const scores = sqliteTable(
  "scores",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    submissionId: text("submission_id")
      .notNull()
      .references(() => submissions.id, { onDelete: "cascade" }),
    judgeUserId: text("judge_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Points per rubric criterion id, e.g. { technical: 42.5, creativity: 16 }. */
    marks: text("marks", { mode: "json" }).$type<Record<string, number>>().notNull(),
    total: real("total").notNull(),
    notes: text("notes").notNull().default(""),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(now),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().default(now),
  },
  (t) => [uniqueIndex("scores_submission_judge").on(t.submissionId, t.judgeUserId), index("scores_event").on(t.eventId)],
);
