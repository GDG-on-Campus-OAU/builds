import { deadlineEnd } from "../../shared/events";
import { ApiError } from "./api";
import { formatTime } from "./format";

/**
 * What to say when an upload got no answer at all (connection dropped or the phone gave up) near the deadline.
 * A retry after the deadline would be refused, so say both things. Phone clocks can be off, so it starts 10 minutes
 * before and is worded to be right either way. The deadline minute counts in full (SEC-16).
 */
export function uploadNearDeadline(error: unknown, endsAt: string | null, now = Date.now()): string | null {
  if (!(error instanceof ApiError) || (error.code !== "timeout" && error.code !== "network") || !endsAt) return null;
  if (now < deadlineEnd(new Date(endsAt)) - 10 * 60_000) return null;
  const at = formatTime(endsAt);
  return `Your upload didn't get through. If it's still ${at} or earlier, try again now. If the deadline has passed and you pressed the button in time, tell the organizers in the WhatsApp group.`;
}
