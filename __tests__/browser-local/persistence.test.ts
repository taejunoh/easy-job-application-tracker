/** @jest-environment jsdom */
import {
  getBackupNudgeSnoozedUntil, getLastBackupAt, relativeDay, requestPersistentStorage, setLastBackupAt,
  shouldShowBackupNudge, snoozeBackupNudge,
} from "../../src/browser-local/ui/persistence";

const now = new Date(2026, 10, 24, 12);

beforeEach(() => window.localStorage.clear());

test("remembers the last backup and snooze time, ignoring invalid values", () => {
  expect(getLastBackupAt()).toBeNull();
  setLastBackupAt(new Date("2026-11-20T10:00:00.000Z"));
  expect(getLastBackupAt()).toBe("2026-11-20T10:00:00.000Z");
  window.localStorage.setItem("jobtracker.lastBackupAt", "not a date");
  expect(getLastBackupAt()).toBeNull();

  const until = snoozeBackupNudge(now);
  expect(until.getTime() - now.getTime()).toBe(7 * 86_400_000);
  expect(getBackupNudgeSnoozedUntil()).toBe(until.toISOString());
});

test("describes backup age by calendar day", () => {
  expect(relativeDay(new Date(2026, 10, 24, 1).toISOString(), now)).toBe("today");
  expect(relativeDay(new Date(2026, 10, 23, 23).toISOString(), now)).toBe("yesterday");
  expect(relativeDay(new Date(2026, 10, 14, 9).toISOString(), now)).toBe("10 days ago");
});

describe("shouldShowBackupNudge", () => {
  const changed = [new Date(2026, 10, 23).toISOString()];
  const base = { applicationUpdates: changed, lastBackupAt: null, snoozedUntil: null, now };

  test("needs at least one application", () => {
    expect(shouldShowBackupNudge({ ...base, applicationUpdates: [] })).toBe(false);
  });

  test("shows when there has never been a backup", () => {
    expect(shouldShowBackupNudge(base)).toBe(true);
  });

  test("waits seven days after a backup, and only when something changed since", () => {
    const week = new Date(2026, 10, 17, 9).toISOString();
    const recent = new Date(2026, 10, 18, 9).toISOString();
    expect(shouldShowBackupNudge({ ...base, lastBackupAt: week, applicationUpdates: [new Date(2026, 10, 20).toISOString()] })).toBe(true);
    expect(shouldShowBackupNudge({ ...base, lastBackupAt: recent, applicationUpdates: [new Date(2026, 10, 20).toISOString()] })).toBe(false);
    expect(shouldShowBackupNudge({ ...base, lastBackupAt: week, applicationUpdates: [new Date(2026, 10, 16).toISOString()] })).toBe(false);
  });

  test("stays quiet while snoozed", () => {
    expect(shouldShowBackupNudge({ ...base, snoozedUntil: new Date(2026, 10, 30).toISOString() })).toBe(false);
    expect(shouldShowBackupNudge({ ...base, snoozedUntil: new Date(2026, 10, 20).toISOString() })).toBe(true);
  });
});

describe("requestPersistentStorage", () => {
  const original = Object.getOwnPropertyDescriptor(navigator, "storage");
  afterEach(() => {
    if (original) Object.defineProperty(navigator, "storage", original);
    else delete (navigator as unknown as Record<string, unknown>).storage;
  });
  const setStorage = (value: unknown) => Object.defineProperty(navigator, "storage", { configurable: true, value });

  test("does nothing when the API is missing", async () => {
    setStorage(undefined);
    expect(await requestPersistentStorage()).toBeUndefined();
  });

  test("asks once and skips the request when storage is already persisted", async () => {
    const persist = jest.fn().mockResolvedValue(true);
    setStorage({ persist, persisted: jest.fn().mockResolvedValue(false) });
    expect(await requestPersistentStorage()).toBe(true);
    expect(persist).toHaveBeenCalledTimes(1);

    const again = jest.fn();
    setStorage({ persist: again, persisted: jest.fn().mockResolvedValue(true) });
    expect(await requestPersistentStorage()).toBe(true);
    expect(again).not.toHaveBeenCalled();
  });

  test("swallows errors", async () => {
    setStorage({ persist: jest.fn().mockRejectedValue(new Error("blocked")), persisted: jest.fn().mockResolvedValue(false) });
    expect(await requestPersistentStorage()).toBeUndefined();
  });
});
