/** @jest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import {
  DuplicateJobUrlError, LocalBackupCapacityError, LocalDataChangedError,
  type DeletedApplication, type LocalApplication,
} from "../../src/browser-local/storage";
import BrowserLocalApp, { type TrackerStorage } from "../../src/browser-local/ui/BrowserLocalApp";

jest.mock("../../browser-local/resume-file.mjs", () => ({}));

const record: LocalApplication = {
  id: "acme-1",
  url: "https://example.com/jobs/1",
  jobTitle: "Engineer",
  company: "Acme",
  status: "Applied",
  appliedDate: "2026-11-01T00:00:00.000Z",
  description: null,
  notes: null,
  salary: null,
  location: null,
  jobType: null,
  nextStep: null,
  nextStepDate: null,
  createdAt: "2026-11-01T12:00:00.000Z",
  updatedAt: "2026-11-01T12:00:00.000Z",
  identityKey: null,
  canonicalUrl: null,
  duplicateOfId: null,
  identityState: "legacy_unresolved",
};
const other: LocalApplication = { ...record, id: "globex-1", company: "Globex", url: "https://example.com/jobs/2" };
const handle: DeletedApplication = Object.freeze({ id: record.id });

type FakeStorage = {
  listApplications: jest.Mock;
  getSettings: jest.Mock;
  deleteApplication: jest.Mock;
  restoreApplication: jest.Mock;
};

function fakeStorage(deleted: DeletedApplication | null = handle): FakeStorage {
  return {
    listApplications: jest.fn().mockResolvedValue([record, other]),
    getSettings: jest.fn().mockResolvedValue({ linkedinUrl: "", githubUrl: "", resumeText: "" }),
    deleteApplication: jest.fn().mockResolvedValue(deleted),
    restoreApplication: jest.fn().mockResolvedValue(record),
  };
}

const flush = () => act(async () => {});
const row = () => screen.queryByRole("button", { name: /^Acme\s*Engineer$/ });
const toast = () => document.querySelector(".bl-toast")?.textContent ?? null;

async function renderApp(storage: FakeStorage) {
  render(createElement(BrowserLocalApp, { storage: storage as unknown as TrackerStorage }));
  await flush();
}

async function openConfirm() {
  fireEvent.click(row()!);
  fireEvent.click(screen.getByRole("button", { name: "Delete…" }));
}

async function deleteRecord(storage: FakeStorage) {
  await renderApp(storage);
  await openConfirm();
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Delete application" }));
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  window.history.replaceState(null, "", "#applications");
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value() { this.open = true; } },
    close: { configurable: true, value() { this.open = false; } },
  });
  Element.prototype.scrollIntoView = jest.fn();
  if (!("CSS" in globalThis)) Object.defineProperty(globalThis, "CSS", { configurable: true, value: { escape: (value: string) => value } });
});

afterEach(() => {
  cleanup();
  jest.useRealTimers();
});

test("deleting needs the confirm step, removes the row and offers Undo", async () => {
  const storage = fakeStorage();
  await renderApp(storage);
  await openConfirm();
  expect(storage.deleteApplication).not.toHaveBeenCalled();

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Delete application" }));
  });

  expect(storage.deleteApplication).toHaveBeenCalledWith(record.id, record.updatedAt);
  expect(row()).toBeNull();
  expect(toast()).toContain("Acme deleted.");
  expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
});

test("Keep application makes no delete call", async () => {
  const storage = fakeStorage();
  await renderApp(storage);
  await openConfirm();
  fireEvent.click(screen.getByRole("button", { name: "Keep application" }));

  expect(storage.deleteApplication).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Delete…" })).toBeTruthy();
  expect(toast()).toBeNull();
});

test("Undo restores the record with the handle, focuses its row and confirms", async () => {
  const storage = fakeStorage();
  await deleteRecord(storage);

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  });

  expect(storage.restoreApplication).toHaveBeenCalledTimes(1);
  expect(storage.restoreApplication).toHaveBeenCalledWith(handle);
  expect(row()).toBeTruthy();
  expect(document.activeElement).toBe(row());
  expect(toast()).toContain("Acme restored.");
  expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
});

test("two Undo clicks in one tick restore once", async () => {
  const storage = fakeStorage();
  await deleteRecord(storage);
  const undo = screen.getByRole("button", { name: "Undo" });

  await act(async () => {
    undo.click();
    undo.click();
  });

  expect(storage.restoreApplication).toHaveBeenCalledTimes(1);
});

test.each([
  ["another tab changed the data", new LocalDataChangedError(), "Not restored: the tracker changed in another tab. Reload to see the latest.", false],
  ["the URL is taken", new DuplicateJobUrlError(), "Not restored: another application now uses this posting URL.", true],
  ["the tracker is full", new LocalBackupCapacityError(), "Not restored: the tracker is at its 32 MiB limit.", true],
  ["something else fails", new Error("boom"), "Could not restore. Try again.", true],
])("a failed Undo explains why and stays on screen when %s", async (_reason, failure, text, retry) => {
  const storage = fakeStorage();
  storage.restoreApplication.mockRejectedValueOnce(failure);
  await deleteRecord(storage);

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  });

  expect(row()).toBeNull();
  expect(toast()).toContain(text);
  const tryAgain = screen.queryByRole("button", { name: "Try again" });
  expect(Boolean(tryAgain)).toBe(retry);
  expect(document.activeElement).toBe(tryAgain ?? screen.getByRole("button", { name: "Dismiss" }));

  await act(async () => { jest.advanceTimersByTime(60_000); });
  expect(toast()).toContain(text);
  if (!tryAgain) return;

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  });
  expect(storage.restoreApplication).toHaveBeenCalledTimes(2);
  expect(storage.restoreApplication).toHaveBeenNthCalledWith(2, handle);
  expect(row()).toBeTruthy();
  expect(toast()).toContain("Acme restored.");
});

test("two Try again activations in one tick restore once and keep the success toast", async () => {
  const storage = fakeStorage();
  storage.restoreApplication.mockRejectedValueOnce(new DuplicateJobUrlError());
  await deleteRecord(storage);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  });
  const tryAgain = screen.getByRole("button", { name: "Try again" });

  await act(async () => {
    tryAgain.click();
    tryAgain.click();
  });

  expect(storage.restoreApplication).toHaveBeenCalledTimes(2);
  expect(row()).toBeTruthy();
  expect(toast()).toContain("Acme restored.");
  expect(toast()).not.toContain("Not restored");
});

test("Undo while the row is filtered out still restores it and moves focus to the page heading", async () => {
  const storage = fakeStorage();
  await deleteRecord(storage);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Globex" } });

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  });

  expect(storage.restoreApplication).toHaveBeenCalledWith(handle);
  expect(toast()).toContain("Acme restored.");
  expect(row()).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(row()).toBeTruthy();
});

test("Undo while another section is open restores the record and focuses the page heading", async () => {
  const storage = fakeStorage();
  await deleteRecord(storage);
  window.location.hash = "#resume";
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  (document.activeElement as HTMLElement | null)?.blur();

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  });

  expect(storage.restoreApplication).toHaveBeenCalledTimes(1);
  expect(toast()).toContain("Acme restored.");
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  window.location.hash = "#applications";
  await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
  expect(row()).toBeTruthy();
});

test("a delete that finds nothing to delete shows no Undo", async () => {
  const storage = fakeStorage(null);
  await deleteRecord(storage);

  expect(toast()).toContain("Application deleted.");
  expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
});

test("the Undo toast expires after 10 seconds without touching storage", async () => {
  const storage = fakeStorage();
  await deleteRecord(storage);
  expect(toast()).toContain("Acme deleted.");

  await act(async () => { jest.advanceTimersByTime(9_999); });
  expect(toast()).toContain("Acme deleted.");
  await act(async () => { jest.advanceTimersByTime(1); });

  expect(toast()).toBeNull();
  expect(storage.restoreApplication).not.toHaveBeenCalled();
  expect(storage.deleteApplication).toHaveBeenCalledTimes(1);
  expect(row()).toBeNull();
});
