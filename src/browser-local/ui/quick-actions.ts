import { utcDate } from "../../lib/application-calendar";
import type { LocalApplication, LocalApplicationInput } from "../storage";

export const NOTES_MAX_LENGTH = 20_000;

type Patch = Partial<LocalApplicationInput>;

/** Clear the next step and log it in the notes (unless the notes would pass the storage limit). */
export function donePatch(
  application: Pick<LocalApplication, "nextStep" | "notes">,
  today: string,
): Patch {
  const entry = `${today} Done: ${application.nextStep || "next step"}`;
  const notes = application.notes ?? "";
  const appended = `${notes}${notes ? "\n" : ""}${entry}`;
  const cleared: Patch = { nextStep: null, nextStepDate: null };
  return Array.from(appended).length > NOTES_MAX_LENGTH ? cleared : { ...cleared, notes: appended };
}

export function doneUndoPatch(
  application: Pick<LocalApplication, "nextStep" | "nextStepDate" | "notes">,
): Patch {
  return { nextStep: application.nextStep, nextStepDate: application.nextStepDate, notes: application.notes };
}

/** A civil date `days` after `todayKey`, counted from today rather than from the old due date. */
export function snoozeDate(todayKey: string, days: number): string {
  const date = utcDate(todayKey);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function snoozeUndoPatch(application: Pick<LocalApplication, "nextStepDate">): Patch {
  return { nextStepDate: application.nextStepDate };
}

export function statusUndoPatch(application: Pick<LocalApplication, "status" | "appliedDate">): Patch {
  return { status: application.status, appliedDate: application.appliedDate };
}
