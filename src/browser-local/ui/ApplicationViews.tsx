import { useState } from "react";
import { calendarWeek, groupScheduledApplications, localCivilDate, utcDate } from "../../lib/application-calendar";
import { LOCAL_STATUSES, type LocalApplication } from "../storage";
import { Icon } from "./icons";
import { dueState } from "./model";

export type View = "list" | "board" | "calendar";
export const VIEWS: ReadonlyArray<{ id: View; label: string }> = [
  { id: "list", label: "List" },
  { id: "board", label: "Board" },
  { id: "calendar", label: "Calendar" },
];

type ViewProps = {
  applications: readonly LocalApplication[];
  onEdit: (application: LocalApplication) => void;
  onStatusChange?: (application: LocalApplication, status: string) => void;
  busyIds?: ReadonlySet<string>;
};

const dateLabel = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const weekdayLabel = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });

export function Status({ status }: { status: string }) {
  return <span className="bl-status" data-status={status}>{status}</span>;
}

function EmptyCell() {
  return <span className="bl-empty-cell" aria-label="None">—</span>;
}

function StatusSelect({ application, onChange, busy }: {
  application: LocalApplication;
  onChange?: ViewProps["onStatusChange"];
  busy?: boolean;
}) {
  // Legacy statuses cannot be written back by storage, so those rows keep the static chip.
  if (!onChange || !LOCAL_STATUSES.some((status) => status === application.status)) {
    return <Status status={application.status} />;
  }
  return (
    <span className="bl-chip-select" data-status={application.status}>
      <span className="bl-chip-label" aria-hidden="true">{application.status}</span>
      <select aria-label={`Status for ${application.company}, ${application.jobTitle}`} value={application.status}
        disabled={busy} onChange={(event) => onChange(application, event.target.value)}>
        {LOCAL_STATUSES.map((status) => <option key={status}>{status}</option>)}
      </select>
      <Icon name="chevron-down" size={14} className="bl-chip-chevron" />
    </span>
  );
}

export function ApplicationList({ applications, onEdit, onStatusChange, busyIds, selectedId }: ViewProps & { selectedId?: string }) {
  const today = localCivilDate(new Date());
  return (
    <div className="bl-table-wrap">
      <table className="bl-table" role="table" aria-label="Applications">
        <thead role="rowgroup"><tr role="row">
          <th scope="col" role="columnheader">Role</th>
          <th scope="col" role="columnheader">Status</th>
          <th scope="col" role="columnheader">Location</th>
          <th scope="col" role="columnheader">Applied</th>
          <th scope="col" role="columnheader">Next step</th>
        </tr></thead>
        <tbody role="rowgroup">{applications.map((application) => {
          const due = dueState(application, today);
          const where = [application.location, application.jobType].filter((part): part is string => Boolean(part));
          const [place, kind] = where.length === 2 && where[0].toLowerCase() === where[1].toLowerCase() ? [where[0]] : where;
          return (
            <tr role="row" aria-selected={selectedId === application.id || undefined} key={application.id} data-status={application.status} data-record-id={application.id}>
              <th scope="row" role="rowheader">
                <button type="button" className="bl-record-link" onClick={() => onEdit(application)}>
                  <i className="bl-initial" aria-hidden="true">{Array.from(application.company)[0]}</i>
                  <strong>{application.company}</strong><span>{application.jobTitle}</span>
                </button>
              </th>
              <td role="cell"><StatusSelect application={application} onChange={selectedId === application.id ? undefined : onStatusChange} busy={busyIds?.has(application.id)} /></td>
              <td role="cell">{place
                ? <><span className="bl-place">{place}</span>{kind && <span className="bl-sub">{kind}</span>}</>
                : <EmptyCell />}</td>
              <td role="cell" data-label="Applied">{application.appliedDate
                ? <time className="bl-tabular" dateTime={application.appliedDate}>{dateLabel.format(new Date(application.appliedDate))}</time>
                : <EmptyCell />}</td>
              <td role="cell" data-label="Next:">
                {application.nextStep && <span className="bl-next-text">{application.nextStep}</span>}
                {application.nextStepDate && (
                  <span className="bl-date-line" data-due={due}>
                    {due === "overdue" && <span className="bl-visually-hidden">Overdue, </span>}
                    <time className="bl-tabular" dateTime={application.nextStepDate}>{dateLabel.format(utcDate(application.nextStepDate))}</time>
                    {due === "today" && " · Today"}
                  </span>
                )}
                {!application.nextStep && !application.nextStepDate && <EmptyCell />}
              </td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}

export function ApplicationBoard({ applications, onEdit, statuses, onStatusChange, busyIds }: ViewProps & { statuses: readonly string[] }) {
  const today = localCivilDate(new Date());
  return (
    <div className="bl-board">
      {statuses.map((status) => {
        const records = applications.filter((record) => record.status === status);
        return (
          <section className="bl-lane" aria-label={status} key={status}>
            <h3 className="bl-lane-title" data-status={status}>
              <i className="bl-dot" aria-hidden="true" />
              <span className="bl-lane-name">{status}</span>
              <span className="bl-count">{records.length}</span>
            </h3>
            {records.length === 0 && <p className="bl-lane-empty">No applications</p>}
            {records.map((application) => (
              <Ticket key={application.id} application={application} onEdit={onEdit} today={today} showStep showDate
                onStatusChange={onStatusChange} busy={busyIds?.has(application.id)} />
            ))}
          </section>
        );
      })}
    </div>
  );
}

function Ticket({ application, onEdit, today, showStep, showDate, onStatusChange, busy }: {
  application: LocalApplication;
  onEdit: ViewProps["onEdit"];
  today: string;
  showStep?: boolean;
  showDate?: boolean;
  onStatusChange?: ViewProps["onStatusChange"];
  busy?: boolean;
}) {
  const due = dueState(application, today);
  // Calendar tickets omit dates (the day heading has it), except when a past date needs flagging.
  const dated = application.nextStepDate && (showDate || due === "overdue");
  return (
    <div className="bl-ticket" data-record-id={application.id}>
      <button type="button" className="bl-ticket-open" onClick={() => onEdit(application)}>
        <strong>{application.company}</strong><span>{application.jobTitle}</span>
        {showStep && application.nextStep && <small>{showDate ? "Next: " : ""}{application.nextStep}</small>}
        {dated && application.nextStepDate && (
          <time className="bl-ticket-date" data-due={due} dateTime={application.nextStepDate}>
            {due === "overdue" && <span className="bl-visually-hidden">Overdue, </span>}
            {dateLabel.format(utcDate(application.nextStepDate))}
          </time>
        )}
      </button>
      {onStatusChange && <StatusSelect application={application} onChange={onStatusChange} busy={busy} />}
    </div>
  );
}

export function ApplicationCalendar({ applications, onEdit, onShowList }: ViewProps & { onShowList?: () => void }) {
  const [offset, setOffset] = useState(0);
  const today = localCivilDate(new Date());
  const days = calendarWeek(today, offset);
  const scheduled = groupScheduledApplications(applications, days);
  const overdueHidden = applications.filter((application) =>
    dueState(application, today) === "overdue" && !days.includes(application.nextStepDate ?? "")).length;

  return (
    <div className="bl-calendar" data-empty={!scheduled.size}>
      <div className="bl-section-head">
        <div><h3>Next steps</h3><p className="bl-muted" aria-live="polite">
          {dateLabel.format(utcDate(days[0]))} – {dateLabel.format(utcDate(days[6]))}
          {overdueHidden > 0 && <> · {onShowList
            ? <button type="button" className="bl-link-button bl-overdue-link" onClick={onShowList}>{overdueHidden} overdue not shown</button>
            : <>{overdueHidden} overdue not shown</>}</>}
        </p></div>
        <div className="bl-segmented-nav">
          <button className="bl-icon-button" type="button" aria-label="Previous week" onClick={() => setOffset(offset - 1)}><Icon name="chevron-left" /></button>
          <button type="button" onClick={() => setOffset(0)}>This week</button>
          <button className="bl-icon-button" type="button" aria-label="Next week" onClick={() => setOffset(offset + 1)}><Icon name="chevron-right" /></button>
        </div>
      </div>
      <div className="bl-days">
        {days.map((day) => {
          const date = utcDate(day);
          const weekday = date.getUTCDay();
          const items = scheduled.get(day);
          return (
            <section className="bl-day" data-today={day === today} data-weekend={weekday === 0 || weekday === 6} key={day} aria-label={dateLabel.format(date)}>
              <h4><time dateTime={day}><span className="bl-weekday">{weekdayLabel.format(date)}</span> <strong>{date.getUTCDate()}</strong></time></h4>
              <div className="bl-day-items">
                {items?.length
                  ? items.map((application) => <Ticket key={application.id} application={application} onEdit={onEdit} today={today} showStep />)
                  : <p className="bl-day-empty">Nothing scheduled</p>}
              </div>
            </section>
          );
        })}
      </div>
      {!scheduled.size && <p className="bl-muted bl-week-empty">No next steps scheduled for this week.</p>}
    </div>
  );
}
