const LAST_BACKUP_KEY = "jobtracker.lastBackupAt";
const NUDGE_SNOOZE_KEY = "jobtracker.backupNudgeSnoozedUntil";
const DAY_MS = 86_400_000;

export const NUDGE_AFTER_DAYS = 7;
export const NUDGE_SNOOZE_DAYS = 7;

/** Ask the browser to keep this site's storage. Call only after the user has saved something. */
export async function requestPersistentStorage(): Promise<boolean | undefined> {
  try {
    const storage = typeof navigator === "undefined" ? undefined : navigator.storage;
    if (!storage || typeof storage.persist !== "function") return undefined;
    if (typeof storage.persisted === "function" && await storage.persisted()) return true;
    return await storage.persist();
  } catch {
    return undefined;
  }
}

function readDate(key: string): string | null {
  try {
    const value = window.localStorage.getItem(key);
    return value && Number.isFinite(Date.parse(value)) ? value : null;
  } catch {
    return null;
  }
}

function writeDate(key: string, date: Date): void {
  try {
    window.localStorage.setItem(key, date.toISOString());
  } catch {
    // These reminders are optional; storage may be blocked.
  }
}

export function getLastBackupAt(): string | null {
  return readDate(LAST_BACKUP_KEY);
}

export function setLastBackupAt(date = new Date()): void {
  writeDate(LAST_BACKUP_KEY, date);
}

export function getBackupNudgeSnoozedUntil(): string | null {
  return readDate(NUDGE_SNOOZE_KEY);
}

export function setBackupNudgeSnoozedUntil(date: Date): void {
  writeDate(NUDGE_SNOOZE_KEY, date);
}

export function snoozeBackupNudge(now = new Date()): Date {
  const until = new Date(now.getTime() + NUDGE_SNOOZE_DAYS * DAY_MS);
  setBackupNudgeSnoozedUntil(until);
  return until;
}

/** Whole local calendar days between a timestamp and now (never negative). */
export function daysSince(iso: string, now = new Date()): number {
  const then = new Date(iso);
  const civil = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.max(0, Math.round((civil(now) - civil(then)) / DAY_MS));
}

export function relativeDay(iso: string, now = new Date()): string {
  const days = daysSince(iso, now);
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

export function shouldShowBackupNudge(options: {
  applicationUpdates: readonly string[];
  lastBackupAt: string | null;
  snoozedUntil: string | null;
  now?: Date;
}): boolean {
  const { applicationUpdates, lastBackupAt, snoozedUntil, now = new Date() } = options;
  if (!applicationUpdates.length) return false;
  if (snoozedUntil && Date.parse(snoozedUntil) > now.getTime()) return false;
  if (!lastBackupAt) return true;
  const backedUp = Date.parse(lastBackupAt);
  const changed = applicationUpdates.some((updatedAt) => Date.parse(updatedAt) > backedUp);
  return changed && daysSince(lastBackupAt, now) >= NUDGE_AFTER_DAYS;
}
