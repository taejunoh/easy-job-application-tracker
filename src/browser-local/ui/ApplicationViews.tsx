import { useState } from "react";
import { calendarWeek, groupScheduledApplications, localCivilDate, utcDate } from "../../lib/application-calendar";
import type { LocalApplication } from "../storage";
import { Icon } from "./icons";

export type View = "list" | "board" | "calendar";
export const VIEWS: ReadonlyArray<{ id: View; label: string }> = [
  { id: "list", label: "List" },
  { id: "board", label: "Board" },
  { id: "calendar", label: "Calendar" },
];

type ViewProps = {
  applications: readonly LocalApplication[];
  onEdit: (application: LocalApplication) => void;
};

const dateLabel = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const weekdayLabel = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });

export function Status({ status }: { status: string }) {
  return <span className="bl-status" data-status={status}>{status}</span>;
}

function EmptyCell() {
  return <span className="bl-empty-cell" aria-label="None">—</span>;
}

function dueState(application: LocalApplication, today: string): "overdue" | "today" | undefined {
  const due = application.nextStepDate;
  if (!due || application.status === "Rejected") return undefined;
  if (due < today) return "overdue";
  return due === today ? "today" : undefined;
}

export function ApplicationList({ applications, onEdit }: ViewProps) {
  const today = localCivilDate(new Date());
  return (
    <div className="bl-table-wrap">
      <table className="bl-table" role="table">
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
            <tr role="row" key={application.id} data-status={application.status}>
              <th scope="row" role="rowheader">
                <button type="button" className="bl-record-link" onClick={() => onEdit(application)}>
                  <strong>{application.company}</strong><span>{application.jobTitle}</span>
                </button>
              </th>
              <td role="cell"><Status status={application.status} /></td>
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

export function ApplicationBoard({ applications, onEdit, statuses }: ViewProps & { statuses: readonly string[] }) {
  return (
    <div className="bl-board">
      {statuses.map((status) => {
        const records = applications.filter((record) => record.status === status);
        return (
          <section className="bl-lane" aria-label={status} key={status}>
            <div className="bl-lane-title" data-status={status}>
              <i className="bl-dot" aria-hidden="true" />
              <span className="bl-lane-name">{status}</span>
              <span className="bl-count">{records.length}</span>
            </div>
            {records.length === 0 && <p className="bl-lane-empty">No applications</p>}
            {records.map((application) => <Ticket key={application.id} application={application} onEdit={onEdit} showStep showDate />)}
          </section>
        );
      })}
    </div>
  );
}

function Ticket({ application, onEdit, showStep, showDate }: {
  application: LocalApplication;
  onEdit: ViewProps["onEdit"];
  showStep?: boolean;
  showDate?: boolean;
}) {
  return (
    <button type="button" className="bl-ticket" onClick={() => onEdit(application)}>
      <strong>{application.company}</strong><span>{application.jobTitle}</span>
      {showStep && application.nextStep && <small>{showDate ? "Next: " : ""}{application.nextStep}</small>}
      {showDate && application.nextStepDate && (
        <time className="bl-ticket-date" dateTime={application.nextStepDate}>{dateLabel.format(utcDate(application.nextStepDate))}</time>
      )}
    </button>
  );
}

export function ApplicationCalendar({ applications, onEdit }: ViewProps) {
  const [offset, setOffset] = useState(0);
  const today = localCivilDate(new Date());
  const days = calendarWeek(today, offset);
  const scheduled = groupScheduledApplications(applications, days);

  return (
    <div className="bl-calendar" data-empty={!scheduled.size}>
      <div className="bl-section-head">
        <div><h3>Next steps</h3><p className="bl-muted" aria-live="polite">{dateLabel.format(utcDate(days[0]))} – {dateLabel.format(utcDate(days[6]))}</p></div>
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
                  ? items.map((application) => <Ticket key={application.id} application={application} onEdit={onEdit} showStep />)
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
