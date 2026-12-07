/** @jest-environment jsdom */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import FollowUps from "../../src/browser-local/ui/FollowUps";
import { dueState } from "../../src/browser-local/ui/model";
import { donePatch, doneUndoPatch, NOTES_MAX_LENGTH, snoozeDate, snoozeUndoPatch, statusUndoPatch } from "../../src/browser-local/ui/quick-actions";
import type { LocalApplication } from "../../src/browser-local/storage";

function application(id: string, nextStepDate: string | null, overrides: Partial<LocalApplication> = {}): LocalApplication {
  return {
    id,
    url: `https://example.com/${id}`,
    jobTitle: "Engineer",
    company: id,
    status: "Applied",
    appliedDate: "2026-11-01T00:00:00.000Z",
    description: null,
    notes: null,
    salary: null,
    location: null,
    jobType: null,
    nextStep: "Send thank-you note",
    nextStepDate,
    createdAt: "2026-11-01T12:00:00.000Z",
    updatedAt: "2026-11-01T12:00:00.000Z",
    identityKey: null,
    canonicalUrl: null,
    duplicateOfId: null,
    identityState: "canonical",
    ...overrides,
  };
}

describe("donePatch", () => {
  test("clears the step and starts the notes when they are empty", () => {
    expect(donePatch({ nextStep: "Email recruiter", notes: null }, "2026-11-24")).toEqual({
      nextStep: null,
      nextStepDate: null,
      notes: "2026-11-24 Done: Email recruiter",
    });
    expect(donePatch({ nextStep: "Email recruiter", notes: "" }, "2026-11-24").notes).toBe("2026-11-24 Done: Email recruiter");
  });

  test("appends to existing notes on a new line", () => {
    expect(donePatch({ nextStep: "Call", notes: "Met Sam" }, "2026-11-24").notes).toBe("Met Sam\n2026-11-24 Done: Call");
  });

  test("falls back to a generic label when there is no next step", () => {
    expect(donePatch({ nextStep: null, notes: null }, "2026-11-24").notes).toBe("2026-11-24 Done: next step");
  });

  test("leaves the notes alone when the entry would pass the 20,000 character limit", () => {
    const entry = "2026-11-24 Done: Call";
    const fits = "x".repeat(NOTES_MAX_LENGTH - entry.length - 1);
    expect(donePatch({ nextStep: "Call", notes: fits }, "2026-11-24").notes).toBe(`${fits}\n${entry}`);

    const patch = donePatch({ nextStep: "Call", notes: fits + "y" }, "2026-11-24");
    expect(patch).toEqual({ nextStep: null, nextStepDate: null });
    expect("notes" in patch).toBe(false);
  });

  test("undo restores the step, date and notes verbatim", () => {
    const record = { nextStep: "Call", nextStepDate: "2026-11-20", notes: "Met Sam" };
    expect(doneUndoPatch(record)).toEqual(record);
    expect(doneUndoPatch({ nextStep: null, nextStepDate: null, notes: null })).toEqual({ nextStep: null, nextStepDate: null, notes: null });
  });
});

describe("snoozeDate", () => {
  test("counts from today, so an overdue item lands in the future", () => {
    const today = "2026-11-24";
    const overdueDue = "2026-11-02";
    expect(snoozeDate(today, 1)).toBe("2026-11-25");
    expect(snoozeDate(today, 7)).toBe("2026-12-01");
    expect(snoozeDate(today, 1) > overdueDue).toBe(true);
  });

  test("rolls over month and year ends", () => {
    expect(snoozeDate("2026-12-31", 1)).toBe("2027-01-01");
    expect(snoozeDate("2028-02-28", 1)).toBe("2028-02-29");
  });

  test("undo restores the previous date, including none", () => {
    expect(snoozeUndoPatch({ nextStepDate: "2026-11-02" })).toEqual({ nextStepDate: "2026-11-02" });
    expect(snoozeUndoPatch({ nextStepDate: null })).toEqual({ nextStepDate: null });
  });
});

test("statusUndoPatch restores the previous status and applied date", () => {
  expect(statusUndoPatch({ status: "Saved", appliedDate: null })).toEqual({ status: "Saved", appliedDate: null });
  expect(statusUndoPatch({ status: "Applied", appliedDate: "2026-11-01T00:00:00.000Z" })).toEqual({
    status: "Applied",
    appliedDate: "2026-11-01T00:00:00.000Z",
  });
});

test("dueState flags overdue and today, and ignores rejected or undated applications", () => {
  expect(dueState(application("a", "2026-11-23"), "2026-11-24")).toBe("overdue");
  expect(dueState(application("a", "2026-11-24"), "2026-11-24")).toBe("today");
  expect(dueState(application("a", "2026-11-25"), "2026-11-24")).toBeUndefined();
  expect(dueState(application("a", "2026-11-01", { status: "Rejected" }), "2026-11-24")).toBeUndefined();
  expect(dueState(application("a", null), "2026-11-24")).toBeUndefined();
});

describe("FollowUps actions", () => {
  const today = new Date(2026, 10, 24, 12);

  test("Done and Snooze call back with the matching record", () => {
    const onDone = jest.fn();
    const onSnooze = jest.fn();
    const overdue = application("Acme", "2026-11-20");
    const later = application("Globex", "2026-11-26", { nextStep: null });
    render(createElement(FollowUps, { applications: [overdue, later], onEdit: jest.fn(), onDone, onSnooze, today }));

    fireEvent.click(screen.getByRole("button", { name: 'Mark "Send thank-you note" done for Acme' }));
    expect(onDone).toHaveBeenCalledWith(overdue);
    expect(screen.getByRole("button", { name: 'Mark "next step" done for Globex' })).toBeTruthy();

    const toggle = screen.getAllByRole("button", { name: "Snooze Globex" })[0];
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Snooze Globex until tomorrow" }));
    expect(onSnooze).toHaveBeenCalledWith(later, 1);
    expect(screen.queryByRole("button", { name: "Snooze Globex until next week" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Snooze Acme" }));
    fireEvent.click(screen.getByRole("button", { name: "Snooze Acme until next week" }));
    expect(onSnooze).toHaveBeenLastCalledWith(overdue, 7);
  });

  test("action buttons are siblings of the item button and disabled while a record is busy", () => {
    const record = application("Acme", "2026-11-20");
    render(createElement(FollowUps, {
      applications: [record], onEdit: jest.fn(), onDone: jest.fn(), onSnooze: jest.fn(), busyIds: new Set(["Acme"]), today,
    }));
    const group = within(screen.getByRole("region", { name: "Overdue" }));
    const item = group.getByText("Acme", { selector: "strong" }).closest("button")!;
    expect(item.textContent).toBe("AcmeEngineerSend thank-you noteNov 20");
    expect(item.querySelector("button")).toBeNull();
    expect((group.getByRole("button", { name: 'Mark "Send thank-you note" done for Acme' }) as HTMLButtonElement).disabled).toBe(true);
    expect((group.getByRole("button", { name: "Snooze Acme" }) as HTMLButtonElement).disabled).toBe(true);
  });

  test("renders no action buttons without callbacks", () => {
    render(createElement(FollowUps, { applications: [application("Acme", "2026-11-20")], onEdit: jest.fn(), today }));
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  test("collapsible mode summarises counts and expands to the groups", () => {
    const records = [application("A", "2026-11-20"), application("B", "2026-11-24"), application("C", "2026-11-25"), application("D", "2026-11-26")];
    render(createElement(FollowUps, { applications: records, onEdit: jest.fn(), today, collapsible: true }));
    const toggle = screen.getByRole("button", { name: /^Up next/ });
    expect(toggle.textContent).toContain("1 overdue · 1 today · 2 this week");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(toggle.getAttribute("aria-controls")!)?.hidden).toBe(false);
  });
});
