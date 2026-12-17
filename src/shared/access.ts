/**
 * Roles and permissions, shared so the web app can show the right buttons.
 * The server is what enforces them (RULE.md SEC-2); hiding a button is only for looks.
 */

export const PERMISSIONS = {
  "event:create": "Create new events",
  "event:edit": "Change an event's settings, content and tracks",
  "registration:read": "See who registered and their teams",
  "registration:export": "Download registrations as a CSV file",
  "proof:review": "Look at signup screenshots and approve or reject them",
  "role:grant": "Make people judges or organizers of an event",
  "role:grant_admin": "Make people super admins",
  "project:score": "Score projects as a judge",
  "judging:results": "See every judge's scores and the final results",
  "judging:manage": "Close and reopen judging",
  "audit:read": "Read the audit log",
  "email:send": "Email everyone registered for an event",
} as const;

export type Permission = keyof typeof PERMISSIONS;

/** Global roles apply to every event. Event roles apply to one event only. */
export const GLOBAL_ROLES = ["super_admin"] as const;
export const EVENT_ROLES = ["organizer", "judge"] as const;
export type GlobalRole = (typeof GLOBAL_ROLES)[number];
export type EventRole = (typeof EVENT_ROLES)[number];
export type Role = GlobalRole | EventRole;

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  super_admin: [
    "event:create",
    "event:edit",
    "registration:read",
    "registration:export",
    "proof:review",
    "role:grant",
    "role:grant_admin",
    "audit:read",
    "email:send",
    "judging:results",
    "judging:manage",
  ],
  organizer: [
    "event:edit",
    "registration:read",
    "registration:export",
    "proof:review",
    "role:grant",
    "audit:read",
    "judging:results",
    "judging:manage",
  ],
  judge: ["project:score"],
};

export const ROLE_LABELS: Record<Role, string> = {
  super_admin: "Super admin",
  organizer: "Organizer",
  judge: "Judge",
};

export function roleHasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export const isGlobalRole = (role: Role): role is GlobalRole => (GLOBAL_ROLES as readonly string[]).includes(role);

/** One of the signed-in person's roles. `eventSlug` is null for global roles. */
export type MyRole = { role: Role; eventSlug: string | null };
