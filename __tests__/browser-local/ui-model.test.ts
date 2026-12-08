import { filterApplications, listStateHash, readListState, sortApplications } from "../../src/browser-local/ui/model";

const sample = [
  { company: "Maple", jobTitle: "Front End", status: "Applied", notes: "Remote in Canada", location: null, salary: null, nextStep: null, jobType: null, url: "", description: null },
  { company: "Oak", jobTitle: "Design", status: "Interview", notes: null, location: "Canada", salary: null, nextStep: null, jobType: null, url: "", description: null },
];

test("requires every search term and the selected status", () => {
  expect(filterApplications(sample, "   front CANADA ", "Applied")).toEqual([sample[0]]);
  expect(filterApplications(sample, "Canada", "Interview")).toEqual([sample[1]]);
  expect(filterApplications(sample, "remote design", "")).toEqual([]);
});

test("orders applications by applied date and then by creation date", () => {
  const earlier = { appliedDate: "2026-11-12", createdAt: "2026-11-13", id: "a" };
  const later = { appliedDate: "2026-11-13", createdAt: "2026-11-13", id: "b" };
  const newest = { appliedDate: "2026-11-13", createdAt: "2026-11-14", id: "c" };
  const records = [earlier, newest, later];

  expect(sortApplications(records)).toEqual([newest, later, earlier]);
  expect(records).toEqual([earlier, newest, later]);
});

describe("sort options", () => {
  const rows = [
    { id: "a", company: "beta", appliedDate: "2026-11-01", createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", nextStepDate: null },
    { id: "b", company: "Alpha", appliedDate: "2026-11-20", createdAt: "2026-11-20T00:00:00Z", updatedAt: "2026-11-20T00:00:00Z", nextStepDate: "2026-12-10" },
    { id: "c", company: "gamma", appliedDate: null, createdAt: "2026-11-25T00:00:00Z", updatedAt: "2026-11-25T00:00:00Z", nextStepDate: "2026-12-03" },
  ];
  const ids = (sorted: readonly { id: string }[]) => sorted.map(({ id }) => id);

  test("default keeps newest applied first", () => {
    expect(ids(sortApplications(rows))).toEqual(["b", "a", "c"]);
  });
  test("next step puts dated steps first, soonest first", () => {
    expect(ids(sortApplications(rows, "next"))).toEqual(["c", "b", "a"]);
  });
  test("recently updated uses updatedAt", () => {
    expect(ids(sortApplications(rows, "updated"))).toEqual(["a", "c", "b"]);
  });
  test("company sorts A–Z ignoring case", () => {
    expect(ids(sortApplications(rows, "company"))).toEqual(["b", "a", "c"]);
  });
});

describe("list state in the URL", () => {
  test("round-trips status, job type and sort, leaving defaults out", () => {
    expect(listStateHash({ status: "", jobType: "", sort: "applied" })).toBe("#applications");
    const hash = listStateHash({ status: "Interview", jobType: "Remote", sort: "company" });
    expect(hash).toBe("#applications?status=Interview&type=Remote&sort=company");
    expect(readListState(hash)).toEqual({ status: "Interview", jobType: "Remote", sort: "company" });
  });
  test("ignores unknown sorts and other sections", () => {
    expect(readListState("#applications?sort=evil")).toEqual({ status: "", jobType: "", sort: "applied" });
    expect(readListState("#resume")).toEqual({ status: "", jobType: "", sort: "applied" });
  });
});
