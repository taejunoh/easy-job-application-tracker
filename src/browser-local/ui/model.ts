type SearchableApplication = {
  company: string;
  jobTitle: string;
  status: string;
  notes: string | null;
  location: string | null;
  salary: string | null;
  nextStep: string | null;
  jobType: string | null;
  url: string;
  description: string | null;
};

export function filterApplications<T extends SearchableApplication>(
  applications: readonly T[],
  search: string,
  status: string,
): T[] {
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return applications.filter((application) => {
    if (status && application.status !== status) return false;
    if (!terms.length) return true;

    const haystack = [
      application.company, application.jobTitle, application.status, application.notes,
      application.location, application.salary, application.nextStep, application.jobType,
      application.url, application.description,
    ].join(" ").toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}

type DatedApplication = {
  id: string;
  appliedDate: string | null;
  createdAt: string;
  updatedAt?: string;
  company?: string;
  nextStepDate?: string | null;
};

export const SORTS = [
  { id: "applied", label: "Newest applied" },
  { id: "next", label: "Next step date" },
  { id: "updated", label: "Recently updated" },
  { id: "company", label: "Company A–Z" },
] as const;
export type SortKey = (typeof SORTS)[number]["id"];

export function isSortKey(value: unknown): value is SortKey {
  return SORTS.some(({ id }) => id === value);
}

const byNewestApplied = (left: DatedApplication, right: DatedApplication) =>
  (right.appliedDate ?? "").localeCompare(left.appliedDate ?? "")
  || right.createdAt.localeCompare(left.createdAt)
  || left.id.localeCompare(right.id);

export function sortApplications<T extends DatedApplication>(
  applications: readonly T[],
  sort: SortKey = "applied",
): T[] {
  const compare = (left: T, right: T): number => {
    switch (sort) {
      case "next": {
        // Dated next steps first, soonest first; undated ones keep the default order.
        const a = left.nextStepDate ?? "";
        const b = right.nextStepDate ?? "";
        if (a && b) return a.localeCompare(b) || byNewestApplied(left, right);
        if (a || b) return a ? -1 : 1;
        return byNewestApplied(left, right);
      }
      case "updated":
        return (right.updatedAt ?? right.createdAt).localeCompare(left.updatedAt ?? left.createdAt)
          || byNewestApplied(left, right);
      case "company":
        return (left.company ?? "").localeCompare(right.company ?? "", undefined, { sensitivity: "base" })
          || byNewestApplied(left, right);
      default:
        return byNewestApplied(left, right);
    }
  };
  return [...applications].sort(compare);
}

export type ListState = { status: string; jobType: string; sort: SortKey };

/** Reads the list filters kept after `#applications?` in the URL hash. Search text is never kept. */
export function readListState(hash: string): ListState {
  const query = hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "";
  const params = new URLSearchParams(query);
  const sort = params.get("sort");
  return {
    status: params.get("status") ?? "",
    jobType: params.get("type") ?? "",
    sort: isSortKey(sort) ? sort : "applied",
  };
}

/** Builds the Applications hash for the given filters, leaving defaults out. */
export function listStateHash({ status, jobType, sort }: ListState): string {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (jobType) params.set("type", jobType);
  if (sort !== "applied") params.set("sort", sort);
  const query = params.toString();
  return query ? `#applications?${query}` : "#applications";
}

/** Shared overdue/today styling rule. Rejected applications never count as due. */
export function dueState(
  application: { nextStepDate: string | null; status: string },
  todayKey: string,
): "overdue" | "today" | undefined {
  const due = application.nextStepDate;
  if (!due || application.status === "Rejected") return undefined;
  if (due < todayKey) return "overdue";
  return due === todayKey ? "today" : undefined;
}
