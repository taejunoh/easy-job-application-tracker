import { useId, useState } from "react";
import { calendarWeek, localCivilDate, utcDate } from "../../lib/application-calendar";
import type { LocalApplication } from "../storage";
import { Icon } from "./icons";

type FollowUpsProps = {
  applications: readonly LocalApplication[];
  onEdit: (application: LocalApplication) => void;
  today?: Date;
  onDone?: (application: LocalApplication) => void;
  onSnooze?: (application: LocalApplication, days: number) => void;
  busyIds?: ReadonlySet<string>;
  /** Render as a collapsed "Up next" summary bar that expands to the full list. */
  collapsible?: boolean;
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

const SNOOZE_CHOICES = [
  { label: "Tomorrow", days: 1, name: "until tomorrow" },
  { label: "Next week", days: 7, name: "until next week" },
] as const;

function AgendaItem({ application, onEdit, onDone, onSnooze, busy }: {
  application: LocalApplication;
  onEdit: FollowUpsProps["onEdit"];
  onDone: FollowUpsProps["onDone"];
  onSnooze: FollowUpsProps["onSnooze"];
  busy: boolean;
}) {
  const [snoozing, setSnoozing] = useState(false);
  const hasActions = Boolean(onDone || onSnooze);

  return (
    <div className="bl-agenda-row" data-actions={hasActions || undefined}>
      <button className="bl-agenda-item" type="button" onClick={() => onEdit(application)}>
        <strong>{application.company}</strong>
        <span>{application.jobTitle}</span>
        {application.nextStep && <small>{application.nextStep}</small>}
        <time dateTime={application.nextStepDate ?? undefined}>
          {application.nextStepDate && dateLabel.format(utcDate(application.nextStepDate))}
        </time>
      </button>
      {hasActions && (
        <div className="bl-agenda-actions" data-open={snoozing || undefined}
          onKeyDown={(event) => { if (event.key === "Escape" && snoozing) { event.stopPropagation(); setSnoozing(false); } }}>
          {onDone && (
            <button type="button" className="bl-agenda-action" disabled={busy}
              aria-label={`Mark "${application.nextStep || "next step"}" done for ${application.company}`}
              onClick={() => onDone(application)}>Done</button>
          )}
          {onSnooze && (
            <>
              <button type="button" className="bl-agenda-action" disabled={busy} aria-expanded={snoozing}
                aria-label={`Snooze ${application.company}`} onClick={() => setSnoozing(!snoozing)}>Snooze</button>
              {snoozing && (
                <span className="bl-snooze-choices">
                  {SNOOZE_CHOICES.map(({ label, days, name }) => (
                    <button key={days} type="button" className="bl-agenda-action" disabled={busy}
                      aria-label={`Snooze ${application.company} ${name}`}
                      onClick={() => { setSnoozing(false); onSnooze(application, days); }}>{label}</button>
                  ))}
                </span>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default function FollowUps({ applications, onEdit, today = new Date(), onDone, onSnooze, busyIds, collapsible }: FollowUpsProps) {
  const bodyId = useId();
  const [expanded, setExpanded] = useState(false);
  const all = groupFollowUps(applications, today);
  const groups = all.filter((group) => group.applications.length > 0);
  if (!groups.length) return null;

  const body = (
    <div className="bl-agenda-body" id={collapsible ? bodyId : undefined} hidden={collapsible && !expanded}>
      {groups.map(({ key, label, applications: items }) => (
        <section className="bl-agenda-group" data-group={key} aria-label={label} key={key}>
          <h3>{label} <span className="bl-count">{items.length}</span></h3>
          <div className="bl-agenda-items">
            {items.map((application) => (
              <AgendaItem key={application.id} application={application} onEdit={onEdit} onDone={onDone} onSnooze={onSnooze}
                busy={busyIds?.has(application.id) ?? false} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );

  if (!collapsible) {
    return (
      <section className="bl-agenda" aria-labelledby="bl-agenda-title">
        <h2 id="bl-agenda-title" tabIndex={-1}>Up next</h2>
        {body}
      </section>
    );
  }

  const counts = [
    { key: "overdue", count: all[0].applications.length, text: "overdue" },
    { key: "today", count: all[1].applications.length, text: "today" },
    { key: "later", count: all[2].applications.length, text: "this week" },
  ].filter(({ count }) => count > 0);

  return (
    <section className="bl-agenda bl-agenda-bar" aria-labelledby="bl-agenda-title" data-expanded={expanded}>
      <h2 id="bl-agenda-title" tabIndex={-1}>
        <button type="button" className="bl-agenda-toggle" aria-expanded={expanded} aria-controls={bodyId}
          onClick={() => setExpanded(!expanded)}>
          <span className="bl-agenda-toggle-title">Up next</span>
          <span className="bl-agenda-counts">
            {counts.map(({ key, count, text }, index) => (
              <span key={key} data-group={key}>{index > 0 && <span className="bl-agenda-sep"> · </span>}{count} {text}</span>
            ))}
          </span>
          <Icon name="chevron-down" size={16} className="bl-agenda-chevron" />
        </button>
      </h2>
      {body}
    </section>
  );
}
