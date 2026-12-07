import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LOCAL_JOB_TYPES, LOCAL_STATUSES, type createLocalTrackerStorage,
  type LocalApplication, type LocalApplicationInput, type LocalSettings,
} from "../storage";
import ApplicationEditor from "./ApplicationEditor";
import CsvPanel from "./CsvPanel";
import FollowUps, { groupFollowUps } from "./FollowUps";
import { ApplicationBoard, ApplicationCalendar, ApplicationList, VIEWS, type View } from "./ApplicationViews";
import { Icon } from "./icons";
import { BackupPanel, ResumePanel } from "./SettingsPanels";
import { filterApplications, sortApplications } from "./model";

export type TrackerStorage = ReturnType<typeof createLocalTrackerStorage>;
type Section = "Applications" | "Résumé" | "Backup";
type Notice = { id: number; text: string; sticky?: boolean };

const NAV: ReadonlyArray<{ section: Section; href: string }> = [
  { section: "Applications", href: "#applications" },
  { section: "Résumé", href: "#resume" },
  { section: "Backup", href: "#backup" },
];
const VIEW_KEY = "jobtracker.view";

function sectionFromHash(hash: string): Section {
  if (hash === "#resume") return "Résumé";
  if (hash === "#backup") return "Backup";
  return "Applications";
}

function readStoredView(): View {
  try {
    const stored = window.localStorage.getItem(VIEW_KEY);
    return VIEWS.find(({ id }) => id === stored)?.id ?? "list";
  } catch {
    return "list";
  }
}

function Toast({ notice, onDismiss }: { notice: Notice; onDismiss: () => void }) {
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (notice.sticky || paused) return;
    const timer = window.setTimeout(onDismiss, Math.max(5000, 60 * notice.text.length));
    return () => window.clearTimeout(timer);
  }, [notice, paused, onDismiss]);

  return (
    <div className="bl-toast" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false); }}>
      <span>{notice.text}</span>
      <button type="button" className="bl-icon-button" aria-label="Dismiss" onClick={onDismiss}><Icon name="x" size={16} /></button>
    </div>
  );
}

export default function BrowserLocalApp({ storage }: { storage: TrackerStorage }) {
  const [applications, setApplications] = useState<LocalApplication[]>([]);
  const [settings, setSettings] = useState<LocalSettings | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [section, setSection] = useState<Section>(() => sectionFromHash(window.location.hash));
  const [view, setView] = useState<View>(readStoredView);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [jobTypeFilter, setJobTypeFilter] = useState("");
  const [editor, setEditor] = useState<LocalApplication | null | undefined>(undefined);
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeId = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusRecordsAfterClose = useRef(false);
  const focusAgendaAfterView = useRef(false);

  const showNotice = useCallback((text: string, sticky = false) => {
    noticeId.current += 1;
    setNotice({ id: noticeId.current, text, sticky });
  }, []);
  const dismissNotice = useCallback(() => setNotice(null), []);

  useEffect(() => {
    const onHashChange = () => {
      setSection(sectionFromHash(window.location.hash));
      heading.current?.focus();
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    document.title = `${section} · JobTracker`;
  }, [section]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([storage.listApplications(), storage.getSettings()]).then(([records, savedSettings]) => {
      if (cancelled) return;
      setApplications(records);
      setSettings(savedSettings);
      setLoadError(false);
    }).catch(() => {
      if (!cancelled) setLoadError(true);
    });
    return () => { cancelled = true; };
  }, [storage, loadAttempt]);

  useEffect(() => {
    if (editor !== undefined || !focusRecordsAfterClose.current) return;
    focusRecordsAfterClose.current = false;
    (document.getElementById("bl-records-title") ?? document.getElementById("bl-welcome-title"))?.focus();
  }, [editor]);

  useEffect(() => {
    if (view !== "list" || !focusAgendaAfterView.current) return;
    focusAgendaAfterView.current = false;
    document.getElementById("bl-agenda-title")?.focus();
  }, [view]);

  const statuses = [...new Set([...LOCAL_STATUSES, ...applications.map(({ status }) => status)])];
  const jobTypes = [...new Set<string>([...LOCAL_JOB_TYPES, ...applications.flatMap(({ jobType }) => jobType ? [jobType] : [])])];
  const scoped = useMemo(() => {
    const records = jobTypeFilter ? applications.filter(({ jobType }) => jobType === jobTypeFilter) : applications;
    return filterApplications(records, search, "");
  }, [applications, jobTypeFilter, search]);
  const filtered = useMemo(
    () => sortApplications(statusFilter ? scoped.filter(({ status }) => status === statusFilter) : scoped),
    [scoped, statusFilter],
  );
  const filtersActive = Boolean(search.trim() || statusFilter || jobTypeFilter);

  const followUps = groupFollowUps(applications);
  const overdue = followUps[0].applications.length;
  const hasAgenda = followUps.some((group) => group.applications.length > 0);
  const appliedCount = applications.filter(({ status }) => status !== "Saved").length;
  const showAgenda = hasAgenda && view === "list";
  const firstRun = settings !== null && applications.length === 0;

  function changeView(next: View) {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_KEY, next);
    } catch {
      // The view preference is optional.
    }
  }

  function clearFilters() {
    setSearch("");
    setStatusFilter("");
    setJobTypeFilter("");
  }

  async function saveApplication(input: LocalApplicationInput) {
    if (editor) {
      const updated = await storage.updateApplication(editor.id, input, editor.updatedAt);
      setApplications((records) => records.map((record) => record.id === updated.id ? updated : record));
      showNotice("Application updated.");
    } else {
      const created = await storage.createApplication(input);
      setApplications((records) => [created, ...records]);
      showNotice("Application added.");
    }
  }

  async function deleteApplication() {
    if (!editor) return;
    await storage.deleteApplication(editor.id, editor.updatedAt);
    setApplications((records) => records.filter((record) => record.id !== editor.id));
    focusRecordsAfterClose.current = true;
    showNotice("Application deleted.");
  }

  const records = (
    <section className="bl-panel bl-records" aria-label="Application records">
      <h2 id="bl-records-title" className="bl-visually-hidden" tabIndex={-1}>Applications list</h2>
      <div className="bl-toolbar">
        <div role="group" aria-label="Filter by status" className="bl-pipeline">
          {["", ...statuses].map((status) => {
            const count = status ? scoped.filter((record) => record.status === status).length : scoped.length;
            const active = statusFilter === status;
            return (
              <button type="button" key={status || "all"} aria-pressed={active} data-status={status || undefined}
                onClick={() => setStatusFilter(active ? "" : status)}>
                <i className={status ? "bl-dot" : "bl-dot bl-dot-all"} aria-hidden="true" />
                {status || "All"}
                <span className="bl-count">{count}</span>
              </button>
            );
          })}
        </div>
        <div className="bl-toolbar-row">
          <label className="bl-search">
            <span className="bl-visually-hidden">Search applications</span>
            <Icon name="search" size={16} className="bl-search-icon" />
            <input type="search" placeholder="Search applications" value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
          <label className="bl-job-type">
            <span className="bl-visually-hidden">Filter by job type</span>
            <select value={jobTypeFilter} onChange={(event) => setJobTypeFilter(event.target.value)}>
              <option value="">All job types</option>
              {jobTypes.map((jobType) => <option key={jobType}>{jobType}</option>)}
            </select>
          </label>
          <div className="bl-view-switch" role="group" aria-label="Application view">
            {VIEWS.map(({ id, label }) => <button type="button" key={id} aria-pressed={view === id} onClick={() => changeView(id)}>{label}</button>)}
          </div>
        </div>
        <p className="bl-visually-hidden" role="status" aria-live="polite">
          {filtersActive ? `Showing ${filtered.length} of ${applications.length} applications` : ""}
        </p>
      </div>
      {filtersActive && (
        <p className="bl-filter-line">
          {filtered.length} of {applications.length} shown · <button type="button" className="bl-link-button" onClick={clearFilters}>Clear filters</button>
        </p>
      )}
      {view === "list" && (filtered.length ? (
        <ApplicationList applications={filtered} onEdit={setEditor} />
      ) : (
        <div className="bl-empty">
          <h2>{applications.length ? "No matching applications" : "No applications yet"}</h2>
          {applications.length ? <>
            <p>Try a different search or status.</p>
            <button type="button" className="bl-button" onClick={clearFilters}>Clear filters</button>
          </> : <p>Use Add application to log your first role.</p>}
        </div>
      ))}
      {view === "board" && <ApplicationBoard applications={filtered} onEdit={setEditor} statuses={statusFilter ? [statusFilter] : statuses} />}
      {view === "calendar" && <ApplicationCalendar applications={filtered} onEdit={setEditor} />}
    </section>
  );

  return (
    <div className="bl-app">
      <header className="bl-top">
        <div className="bl-top-inner">
          <div className="bl-brand"><span className="bl-brand-icon" aria-hidden="true">J/</span>JobTracker</div>
          <nav className="bl-nav" aria-label="Main">
            {NAV.map(({ section: item, href }) => (
              <a key={item} href={href} aria-current={section === item ? "page" : undefined}>{item}</a>
            ))}
          </nav>
          <a className="bl-privacy" href="#backup"><Icon name="lock" size={14} />Stored in this browser</a>
        </div>
      </header>
      <main className="bl-main">
        <div className="bl-page-head">
          <div>
            <h1 ref={heading} tabIndex={-1}>{section}</h1>
            {section === "Applications" && settings && (applications.length ? (
              <p className="bl-summary">
                {applications.length} tracked · {appliedCount} applied
                {overdue > 0
                  ? (view === "list"
                    ? <span className="bl-summary-alert"> · {overdue} overdue follow-up{overdue === 1 ? "" : "s"}</span>
                    : <> · <button type="button" className="bl-summary-alert bl-summary-link" onClick={() => {
                      focusAgendaAfterView.current = true;
                      changeView("list");
                    }}>{overdue} overdue follow-up{overdue === 1 ? "" : "s"}</button></>)
                  : !hasAgenda && " · Nothing due this week"}
              </p>
            ) : <p className="bl-summary">Nothing tracked yet.</p>)}
            {section === "Résumé" && <p className="bl-summary">Save résumé text to compare against the skills in a job description.</p>}
            {section === "Backup" && <p className="bl-summary">Download a copy of your tracker or restore it on another browser.</p>}
          </div>
          {section === "Applications" && settings && !firstRun && (
            <button className="bl-button bl-primary bl-add" type="button" onClick={() => setEditor(null)}><Icon name="plus" size={16} />Add application</button>
          )}
        </div>
        {loadError ? (
          <div className="bl-panel bl-settings">
            <p className="bl-error" role="alert">Could not read this browser’s data. Check that browser storage is available and try again.</p>
            <button className="bl-button" type="button" onClick={() => { setLoadError(false); setLoadAttempt((attempt) => attempt + 1); }}>Retry loading</button>
          </div>
        ) : !settings ? (
          <div className="bl-skeleton" role="status">
            <span className="bl-visually-hidden">Loading your tracker…</span>
            <div className="bl-skeleton-line" />
            <div className="bl-skeleton-block" />
            <div className="bl-skeleton-block" />
          </div>
        ) : (
          <>
            {section === "Applications" && (firstRun ? (
              <section className="bl-welcome" aria-labelledby="bl-welcome-title">
                <h2 id="bl-welcome-title" tabIndex={-1}>Start your tracker</h2>
                <p>Log each role as you find it, then move it through Saved, Applied, Interview and Offer. Everything stays in this browser — no account, no server.</p>
                <ol>
                  <li>Add a role you&apos;re interested in — company and title are enough.</li>
                  <li>Mark it as applied when you submit, and set a next step with a date.</li>
                  <li>Check your follow-ups here each day.</li>
                </ol>
                <div className="bl-actions">
                  <button type="button" className="bl-button bl-primary" onClick={() => setEditor(null)}>Add your first application</button>
                  <a className="bl-button" href="#backup">Import or restore data</a>
                </div>
              </section>
            ) : (
              <div className="bl-workspace" data-agenda={showAgenda}>
                {showAgenda && <aside className="bl-agenda-wrap"><FollowUps applications={applications} onEdit={setEditor} /></aside>}
                {records}
              </div>
            ))}
            {section === "Résumé" && <ResumePanel settings={settings} onSave={async (resumeText) => {
              const next = { ...settings, resumeText };
              await storage.saveSettings(next, settings);
              setSettings(next);
              showNotice("Résumé saved in this browser.");
            }} />}
            {section === "Backup" && <div className="bl-backup-grid"><BackupPanel storage={storage} onRestore={() => {
              setStatusFilter("");
              setJobTypeFilter("");
              setSearch("");
              showNotice("Backup restored.", true);
              setSettings(null);
              setLoadAttempt((attempt) => attempt + 1);
            }} />
              <CsvPanel storage={storage} onImported={(count) => {
                setLoadAttempt((attempt) => attempt + 1);
                showNotice(`Added ${count} ${count === 1 ? "application" : "applications"} from CSV. Records already in this browser were skipped.`, true);
              }} />
            </div>}
            {editor !== undefined && <ApplicationEditor
              application={editor} resumeText={settings.resumeText}
              onSave={saveApplication} onDelete={deleteApplication} onClose={() => setEditor(undefined)}
            />}
          </>
        )}
        <footer className="bl-footer">Data stays in this browser profile. Clearing site data removes your tracker, so keep a backup.</footer>
      </main>
      <div className="bl-toast-region" role="status" aria-live="polite">
        {notice && <Toast key={notice.id} notice={notice} onDismiss={dismissNotice} />}
      </div>
    </div>
  );
}
