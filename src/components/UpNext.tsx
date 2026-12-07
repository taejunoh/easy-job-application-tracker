"use client";

import type { OpenApplication } from "@/components/ApplicationViews";
import { utcDate } from "@/lib/application-calendar";
import type { ApplicationSummary } from "@/lib/application-record";
import { groupFollowUps } from "@/lib/follow-ups";

const dateLabel = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

interface UpNextProps {
  applications: readonly ApplicationSummary[];
  today: Date;
  onOpen: OpenApplication;
}

/** Follow-ups due now or later this week; each item opens its record. */
export default function UpNext({ applications, today, onOpen }: UpNextProps) {
  const groups = groupFollowUps(applications, today).filter((group) => group.applications.length > 0);
  if (!groups.length) return null;

  return (
    <section className="up-next" aria-labelledby="up-next-title">
      <h2 id="up-next-title">Up next</h2>
      <div className="up-next-body">
        {groups.map(({ key, label, applications: items }) => (
          <section className="up-next-group" data-group={key} aria-label={label} key={key}>
            <h3>{label} <span className="up-next-count">{items.length}</span></h3>
            <div className="up-next-items">
              {items.map((application) => (
                <button
                  type="button"
                  className="up-next-item"
                  key={application.id}
                  onClick={(event) => onOpen(application.id, event.currentTarget)}
                >
                  <strong>{application.company}</strong>
                  <span className="sr-only">, </span>
                  <span>{application.jobTitle}</span>
                  {application.nextStep && (
                    <>
                      <span className="sr-only">, </span>
                      <small>{application.nextStep}</small>
                    </>
                  )}
                  {application.nextStepDate && (
                    <>
                      <span className="sr-only">, </span>
                      <time dateTime={application.nextStepDate}>
                        {dateLabel.format(utcDate(application.nextStepDate))}
                      </time>
                    </>
                  )}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </section>
  );
}
