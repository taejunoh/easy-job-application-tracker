import { calendarWeek, localCivilDate } from "@/lib/application-calendar";

export type FollowUpKey = "overdue" | "today" | "later";

export interface FollowUpGroup<T> {
  key: FollowUpKey;
  label: string;
  applications: T[];
}

interface FollowUpCandidate {
  id: string;
  company: string;
  status: string;
  nextStepDate?: string | null;
}

/** Bucket dated next steps into overdue, today and the rest of this Monday-to-Sunday week. */
export function groupFollowUps<T extends FollowUpCandidate>(
  applications: readonly T[],
  today: Date,
): FollowUpGroup<T>[] {
  const todayKey = localCivilDate(today);
  const weekEnd = calendarWeek(todayKey)[6];
  const groups: FollowUpGroup<T>[] = [
    { key: "overdue", label: "Overdue", applications: [] },
    { key: "today", label: "Today", applications: [] },
    { key: "later", label: "Later this week", applications: [] },
  ];

  for (const application of applications) {
    const due = application.nextStepDate;
    if (!due || application.status === "Rejected") continue;
    if (due < todayKey) groups[0].applications.push(application);
    else if (due === todayKey) groups[1].applications.push(application);
    else if (due <= weekEnd) groups[2].applications.push(application);
  }

  for (const group of groups) {
    group.applications.sort((left, right) =>
      (left.nextStepDate ?? "").localeCompare(right.nextStepDate ?? "")
      || left.company.localeCompare(right.company)
      || left.id.localeCompare(right.id));
  }
  return groups;
}
