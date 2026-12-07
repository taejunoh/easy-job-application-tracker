import { calendarWeek, localCivilDate, utcDate } from "../../lib/application-calendar";
import type { LocalApplication } from "../storage";

type FollowUpsProps = {
  applications: readonly LocalApplication[];
  onEdit: (application: LocalApplication) => void;
  today?: Date;
};

export type FollowUpGroup = {
  key: "overdue" | "today" | "later";
  label: string;
  applications: LocalApplication[];
};

const dateLabel = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function groupFollowUps(applications: readonly LocalApplication[], today = new Date()): FollowUpGroup[] {
  const todayKey = localCivilDate(today);
  const weekEnd = calendarWeek(todayKey)[6];
  const groups: FollowUpGroup[] = [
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

export default function FollowUps({ applications, onEdit, today = new Date() }: FollowUpsProps) {
  const groups = groupFollowUps(applications, today).filter((group) => group.applications.length > 0);
  if (!groups.length) return null;

  return (
    <section className="bl-agenda" aria-labelledby="bl-agenda-title">
      <h2 id="bl-agenda-title" tabIndex={-1}>Up next</h2>
      <div className="bl-agenda-body">
        {groups.map(({ key, label, applications: items }) => (
          <section className="bl-agenda-group" data-group={key} aria-label={label} key={key}>
            <h3>{label} <span className="bl-count">{items.length}</span></h3>
            <div className="bl-agenda-items">
            {items.map((application) => (
              <button className="bl-agenda-item" key={application.id} type="button" onClick={() => onEdit(application)}>
                <strong>{application.company}</strong>
                <span>{application.jobTitle}</span>
                {application.nextStep && <small>{application.nextStep}</small>}
                <time dateTime={application.nextStepDate ?? undefined}>
                  {application.nextStepDate && dateLabel.format(utcDate(application.nextStepDate))}
                </time>
              </button>
            ))}
            </div>
          </section>
        ))}
      </div>
    </section>
  );
}
