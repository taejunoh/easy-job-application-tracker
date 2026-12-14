/** @jest-environment jsdom */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import type { LocalApplication } from "../../src/browser-local/storage";
import BrowserLocalApp, { type TrackerStorage } from "../../src/browser-local/ui/BrowserLocalApp";

jest.mock("../../browser-local/resume-file.mjs", () => ({}));

const acme: LocalApplication = {
  id: "acme", company: "Acme", jobTitle: "Engineer", status: "Applied",
  nextStep: "Call recruiter", nextStepDate: "2025-01-02",
  appliedDate: "2025-01-01T00:00:00.000Z",
  createdAt: "2025-01-01T12:00:00.000Z", updatedAt: "2025-01-01T12:00:00.000Z",
  url: "", description: null, notes: null, salary: null, location: null, jobType: null,
  identityKey: null, canonicalUrl: null, duplicateOfId: null, identityState: "legacy_unresolved",
};
const globex: LocalApplication = {
  ...acme, id: "globex", company: "Globex", jobTitle: "Designer", nextStep: null, nextStepDate: null,
};

const show = jest.fn(function (this: HTMLDialogElement) { this.open = true; });
const showModal = jest.fn(function (this: HTMLDialogElement) { this.open = true; });
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const agenda = () => screen.queryByRole("heading", { name: "Up next" });
const company = () => screen.getByLabelText<HTMLInputElement>("Company");

async function renderWorkspace(wide = true) {
  window.history.replaceState(null, "", "#applications");
  window.localStorage.setItem("jobtracker.view", "list");
  const viewport = Object.assign(new EventTarget(), { matches: wide });
  window.matchMedia = jest.fn().mockImplementation((query: string) =>
    query === "(min-width: 1100px)" ? viewport : Object.assign(new EventTarget(), { matches: false }));
  Object.defineProperties(HTMLDialogElement.prototype, {
    show: { configurable: true, value: show },
    showModal: { configurable: true, value: showModal },
    close: { configurable: true, value() { this.open = false; } },
  });
  Element.prototype.scrollIntoView = jest.fn();
  if (!("CSS" in globalThis)) Object.defineProperty(globalThis, "CSS", { configurable: true, value: { escape: (value: string) => value } });
  const storage = {
    listApplications: async () => [acme, globex],
    getSettings: async () => ({ linkedinUrl: "", githubUrl: "", resumeText: "" }),
  } as unknown as TrackerStorage;
  render(createElement(BrowserLocalApp, { storage }));
  await screen.findByRole("button", { name: "Acme Engineer" });
  return (matches: boolean) => act(() => {
    viewport.matches = matches;
    viewport.dispatchEvent(new Event("change"));
  });
}

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

test("desktop list swaps the agenda for a nonmodal editor and restores it on close", async () => {
  await renderWorkspace();
  expect(agenda()).toBeTruthy();
  click("Acme Engineer");
  expect(show).toHaveBeenCalled();
  expect(showModal).not.toHaveBeenCalled();
  expect(agenda()).toBeNull();
  expect(company().value).toBe("Acme");
  click("Globex Designer");
  expect(company().value).toBe("Globex");
  expect(screen.getByDisplayValue("Designer")).toBeTruthy();
  click("Close");
  expect(agenda()).toBeTruthy();
});

test("closing a record preserves a deliberately collapsed agenda", async () => {
  await renderWorkspace();
  click("Hide agenda");
  expect(agenda()).toBeNull();
  click("Globex Designer");
  click("Close");
  expect(agenda()).toBeNull();
  click("Show agenda");
  expect(agenda()).toBeTruthy();
});

test("canceling a record switch keeps the unsaved draft, confirming opens the new record", async () => {
  await renderWorkspace();
  const confirm = jest.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  click("Acme Engineer");
  fireEvent.change(company(), { target: { value: "Acme draft" } });
  click("Globex Designer");
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(company().value).toBe("Acme draft");
  click("Globex Designer");
  expect(company().value).toBe("Globex");
});

test("an unsaved edit survives switching between the desktop panel and the narrow modal", async () => {
  const resize = await renderWorkspace();
  click("Acme Engineer");
  fireEvent.change(company(), { target: { value: "Acme draft" } });
  resize(false);
  expect(showModal).toHaveBeenCalled();
  expect(company().value).toBe("Acme draft");
  show.mockClear();
  resize(true);
  expect(show).toHaveBeenCalled();
  expect(company().value).toBe("Acme draft");
});

test.each([
  [true, "Add application"],
  [false, "Acme Engineer"],
] as const)("keeps the modal editor for wide=%s and %s", async (wide, name) => {
  await renderWorkspace(wide);
  click(name);
  expect(showModal).toHaveBeenCalled();
  expect(show).not.toHaveBeenCalled();
});
