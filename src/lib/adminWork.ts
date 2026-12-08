// "Admin pracuje": while an admin works on someone's server, its owner (and
// friends let in) see a window in the middle of the panel asking them to wait,
// and the panel's own actions refuse them. The admin's open panel keeps the
// mark alive with a heartbeat, so a closed tab or a forgotten "Skończyłem"
// frees the server by itself a few minutes later.

/** How long one heartbeat keeps the mark. */
export const ADMIN_WORK_TTL_MS = 5 * 60_000;
/** How often the admin's panel renews it: well inside the TTL, so one missed beat doesn't drop it. */
export const ADMIN_WORK_BEAT_MS = 60_000;
/** How often the owner's panel asks whether the admin is still at it. */
export const ADMIN_WORK_POLL_MS = 8_000;

export const adminWorking = (server: { adminWorkUntil: Date | null }, now = Date.now()) =>
  !!server.adminWorkUntil && server.adminWorkUntil.getTime() > now;
