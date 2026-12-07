import { groupFollowUps } from "@/lib/follow-ups";

// Monday 2026-12-07 through Sunday 2026-12-13.
const today = new Date(2026, 11, 9, 10, 30);

function app(id: string, nextStepDate: string | null | undefined, extra: { company?: string; status?: string } = {}) {
  return { id, company: extra.company ?? "Acme", status: extra.status ?? "Applied", nextStepDate };
}

function ids(groups: ReturnType<typeof groupFollowUps<ReturnType<typeof app>>>, key: string) {
  return groups.find((group) => group.key === key)?.applications.map(({ id }) => id);
}

it("always returns the three labelled groups in order", () => {
  const groups = groupFollowUps([], today);
  expect(groups.map(({ key, label }) => [key, label])).toEqual([
    ["overdue", "Overdue"],
    ["today", "Today"],
    ["later", "Later this week"],
  ]);
  expect(groups.every((group) => group.applications.length === 0)).toBe(true);
});

it("buckets yesterday, today, the last day of the week and the first day of next week", () => {
  const groups = groupFollowUps([
    app("yesterday", "2026-12-08"),
    app("today", "2026-12-09"),
    app("sunday", "2026-12-13"),
    app("next-monday", "2026-12-14"),
  ], today);
  expect(ids(groups, "overdue")).toEqual(["yesterday"]);
  expect(ids(groups, "today")).toEqual(["today"]);
  expect(ids(groups, "later")).toEqual(["sunday"]);
});

it("treats earlier days in the current week as overdue", () => {
  expect(ids(groupFollowUps([app("monday", "2026-12-07")], today), "overdue")).toEqual(["monday"]);
});

it("skips rejected records and records without a date", () => {
  const groups = groupFollowUps([
    app("rejected", "2026-12-09", { status: "Rejected" }),
    app("null", null),
    app("missing", undefined),
    app("empty", ""),
    app("kept", "2026-12-10"),
  ], today);
  expect(groups.flatMap((group) => group.applications.map(({ id }) => id))).toEqual(["kept"]);
});

it("sorts by date, then company, then id", () => {
  const groups = groupFollowUps([
    app("b2", "2026-12-12", { company: "Beta" }),
    app("a-late", "2026-12-12", { company: "Alpha" }),
    app("b1", "2026-12-12", { company: "Beta" }),
    app("a-early", "2026-12-10", { company: "Zeta" }),
  ], today);
  expect(ids(groups, "later")).toEqual(["a-early", "a-late", "b1", "b2"]);
});

it("uses the local calendar day of the supplied date", () => {
  const lateEvening = new Date(2026, 11, 9, 23, 59);
  expect(ids(groupFollowUps([app("today", "2026-12-09")], lateEvening), "today")).toEqual(["today"]);
});
