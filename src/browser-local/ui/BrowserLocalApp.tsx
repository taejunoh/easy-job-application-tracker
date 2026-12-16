import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { localCivilDate, utcDate } from "../../lib/application-calendar";
import {
  DuplicateJobUrlError, LOCAL_JOB_TYPES, LOCAL_STATUSES, LocalBackupCapacityError, LocalDataChangedError,
  type createLocalTrackerStorage, type DeletedApplication, type LocalApplication, type LocalApplicationInput, type LocalSettings,
} from "../storage";
import type { createDemoStorage } from "../storage/demo";
import { EMPTY_SETTINGS } from "../storage/schema";
import ApplicationEditor from "./ApplicationEditor";
import { BackupNudge, PrivacyLink } from "./BackupStatus";
import CsvPanel from "./CsvPanel";
import FollowUps, { groupFollowUps } from "./FollowUps";
import { ApplicationBoard, ApplicationCalendar, ApplicationList, VIEWS, type View } from "./ApplicationViews";
import { Icon } from "./icons";
import { BackupPanel, ResumePanel } from "./SettingsPanels";
import { filterApplications, isSortKey, listStateHash, readListState, SORTS, sortApplications, type SortKey } from "./model";
import {
  getBackupNudgeSnoozedUntil, getLastBackupAt, requestPersistentStorage, setLastBackupAt,
  shouldShowBackupNudge, snoozeBackupNudge,
} from "./persistence";
import { donePatch, doneUndoPatch, snoozeDate, snoozeUndoPatch, statusUndoPatch } from "./quick-actions";
import { useMediaQuery } from "./use-media-query";

export type TrackerStorage = ReturnType<typeof createLocalTrackerStorage>;
type Section = "Applications" | "Résumé" | "Backup";
type NoticeAction = { label: string; onAction: () => void };
type Notice = { id: number; text: string; sticky?: boolean; action?: NoticeAction; focus?: boolean };
type Patch = Partial<LocalApplicationInput>;

const NAV: ReadonlyArray<{ section: Section; href: string }> = [
  { section: "Applications", href: "#applications" },
  { section: "Résumé", href: "#resume" },
  { section: "Backup", href: "#backup" },
];
const VIEW_KEY = "jobtracker.view";
const SLOW_LOAD_MS = 8000;
const AGENDA_FOCUS = ["bl-agenda-title", "bl-records-title"] as const;
const monthDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

function sectionFromHash(hash: string): Section {
  const path = hash.split("?")[0];
  if (path === "#resume") return "Résumé";
  if (path === "#backup") return "Backup";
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
  const action = useRef<HTMLButtonElement>(null);
  const dismiss = useRef<HTMLButtonElement>(null);

  // A toast that replaces the control the user just used takes focus, so keyboard users land on its action.
  useEffect(() => {
    if (notice.focus) (action.current ?? dismiss.current)?.focus();
  }, [notice.focus]);

  useEffect(() => {
    if (notice.sticky || paused) return;
    const timer = window.setTimeout(onDismiss, Math.max(notice.action ? 10_000 : 5000, 60 * notice.text.length));
    return () => window.clearTimeout(timer);
  }, [notice, paused, onDismiss]);

  return (
    <div className="bl-toast" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false); }}>
      <span>{notice.text}</span>
      {notice.action && <button ref={action} type="button" className="bl-toast-action" onClick={notice.action.onAction}>{notice.action.label}</button>}
      <button ref={dismiss} type="button" className="bl-icon-button" aria-label="Dismiss" onClick={onDismiss}><Icon name="x" size={16} /></button>
    </div>
  );
}

function quickActionError(failure: unknown): { text: string; sticky: boolean } {
  if (failure instanceof LocalDataChangedError) {
    return { text: "This application changed in another tab. Reload to see the latest.", sticky: true };
  }
  if (failure instanceof LocalBackupCapacityError) {
    return { text: "Not saved: the tracker is at its 32 MiB limit. Download a backup and remove old records.", sticky: false };
  }
  return { text: "Could not save. Try again.", sticky: false };
}

/** Every failed Undo stays on screen: the deleted record is only recoverable while the toast is. */
function restoreError(failure: unknown): { text: string; retry: boolean } {
  if (failure instanceof LocalDataChangedError) {
    return { text: "Not restored: the tracker changed in another tab. Reload to see the latest.", retry: false };
  }
  if (failure instanceof DuplicateJobUrlError) {
    return { text: "Not restored: another application now uses this posting URL.", retry: true };
  }
  if (failure instanceof LocalBackupCapacityError) {
    return { text: "Not restored: the tracker is at its 32 MiB limit.", retry: true };
  }
  return { text: "Could not restore. Try again.", retry: true };
}

export default function BrowserLocalApp({ storage }: { storage: TrackerStorage | ReturnType<typeof createDemoStorage> }) {
  const demo = "demo" in storage;
  const [applications, setApplications] = useState<LocalApplication[]>([]);
  const [settings, setSettings] = useState<LocalSettings | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [slowLoad, setSlowLoad] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [section, setSection] = useState<Section>(() => demo ? "Applications" : sectionFromHash(window.location.hash));
  const [view, setView] = useState<View>(demo ? "list" : readStoredView);
  const [search, setSearch] = useState("");
  const [initialList] = useState(() => readListState(demo ? "" : window.location.hash));
  const [statusFilter, setStatusFilter] = useState(initialList.status);
  const [jobTypeFilter, setJobTypeFilter] = useState(initialList.jobType);
  const [sort, setSort] = useState<SortKey>(initialList.sort);
  const [editor, setEditor] = useState<LocalApplication | null | undefined>(undefined);
  const [editorDirty, setEditorDirty] = useState(false);
  const [agendaHidden, setAgendaHidden] = useState(false);
  const [editorBusy, setEditorBusy] = useState(false);
  const [resumeDraft, setResumeDraft] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(() => new Set());
  const [lastBackupAt, setLastBackupState] = useState(demo ? null : getLastBackupAt);
  const [snoozedUntil, setSnoozedUntil] = useState(demo ? null : getBackupNudgeSnoozedUntil);
  const noticeId = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusRecordsAfterClose = useRef(false);
  const revealId = useRef<string | null>(null);
  const revealFallbackToPage = useRef(false);
  const flashTimer = useRef<number | undefined>(undefined);
  const busyRef = useRef(new Set<string>());
  const fallbackFocus = useRef<readonly string[] | null>(null);
  const persistRequested = useRef(false);
  // The agenda sidebar only fits beside the list; board lanes and calendar days
  // need the full width, so those views use the collapsible bar at every size.
  const wideViewport = useMediaQuery("(min-width: 1100px)");
  const wide = wideViewport && view === "list";

  const docked = wide && !!editor;
  const showAgenda = wide && !docked && !agendaHidden;

  const canLeaveEditor = useCallback(() => !editorBusy && (
    !editorDirty || window.confirm("Discard unsaved changes to this application?")
  ), [editorBusy, editorDirty]);

  function openEditor(next: LocalApplication | null) {
    if (next && next.id === editor?.id) {
      document.getElementById("bl-editor-close")?.focus();
      return;
    }
    if (!canLeaveEditor()) return;
    setEditorDirty(false);
    setEditor(next);
  }

  const showNotice = useCallback((text: string, options: { sticky?: boolean; action?: NoticeAction; focus?: boolean } = {}) => {
    noticeId.current += 1;
    setNotice({ id: noticeId.current, text, ...options });
  }, []);
  const dismissNotice = useCallback(() => setNotice(null), []);

  /** Ask for durable storage once, after the first successful write of the session. */
  function keepStorageAfterFirstSave() {
    if (demo || persistRequested.current) return;
    persistRequested.current = true;
    void requestPersistentStorage();
  }

  useEffect(() => {
    if (demo) return;
    const onHashChange = () => {
      const next = sectionFromHash(window.location.hash);
      if (editor !== undefined && next !== section) {
        if (!canLeaveEditor()) {
          window.history.replaceState(window.history.state, "", listStateHash({ status: statusFilter, jobType: jobTypeFilter, sort }));
          return;
        }
        setEditor(undefined);
        setEditorDirty(false);
      }
      setSection(next);
      heading.current?.focus();
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [demo, canLeaveEditor, editor, section, statusFilter, jobTypeFilter, sort]);

  // Keep status, job type and sort in the URL (never the search text) so a
  // reload or a bookmark restores the same list. replaceState does not fire
  // hashchange, so this never moves focus or adds history entries.
  useEffect(() => {
    if (demo || section !== "Applications") return;
    const next = listStateHash({ status: statusFilter, jobType: jobTypeFilter, sort });
    if (window.location.hash !== next) window.history.replaceState(window.history.state, "", next);
  }, [demo, section, statusFilter, jobTypeFilter, sort]);

  useEffect(() => {
    document.title = `${demo ? "Demo" : section} · JobTracker`;
  }, [demo, section]);

  const unsaved = resumeDraft !== null || editorDirty;
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([storage.listApplications(), demo ? EMPTY_SETTINGS : storage.getSettings()]).then(([records, savedSettings]) => {
      if (cancelled) return;
      setApplications(records);
      setSettings(savedSettings);
      setLoadError(false);
      setSlowLoad(false);
    }).catch(() => {
      if (!cancelled) setLoadError(true);
    });
    return () => { cancelled = true; };
  }, [demo, storage, loadAttempt]);

  useEffect(() => {
    if (settings || loadError) return;
    const timer = window.setTimeout(() => setSlowLoad(true), SLOW_LOAD_MS);
    return () => window.clearTimeout(timer);
  }, [settings, loadError, loadAttempt]);

  useEffect(() => () => window.clearTimeout(flashTimer.current), []);

  // After the editor closes: put focus back on the saved record (and bring it into view), or on the list heading.
  useEffect(() => {
    if (editor !== undefined) return;
    const focusHeading = () => (document.getElementById("bl-records-title") ?? document.getElementById("bl-welcome-title"))?.focus();
    const id = revealId.current;
    if (id) {
      if (!applications.some((record) => record.id === id)) return;
      revealId.current = null;
      const row = document.querySelector<HTMLElement>(`[data-record-id="${CSS.escape(id)}"]`);
      const open = row?.querySelector<HTMLElement>(".bl-record-link, .bl-ticket-open");
      if (!row || !open) {
        if (revealFallbackToPage.current) heading.current?.focus();
        else focusHeading();
        revealFallbackToPage.current = false;
        return;
      }
      revealFallbackToPage.current = false;
      open.focus({ preventScroll: true });
      const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      row.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
      row.setAttribute("data-highlight", "");
      window.clearTimeout(flashTimer.current);
      flashTimer.current = window.setTimeout(() => row.removeAttribute("data-highlight"), 1600);
      return;
    }
    if (!focusRecordsAfterClose.current) return;
    focusRecordsAfterClose.current = false;
    focusHeading();
  }, [editor, applications]);

  // A quick action can remove the control that had focus (filtered-out row, finished agenda item): keep focus on the page.
  useEffect(() => {
    const targets = fallbackFocus.current;
    if (!targets) return;
    fallbackFocus.current = null;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    targets.map((id) => document.getElementById(id)).find(Boolean)?.focus();
  }, [applications]);

  const statuses = [...new Set([...LOCAL_STATUSES, ...applications.map(({ status }) => status)])];
  const jobTypes = [...new Set<string>([...LOCAL_JOB_TYPES, ...applications.flatMap(({ jobType }) => jobType ? [jobType] : [])])];
  const scoped = useMemo(() => {
    const records = jobTypeFilter ? applications.filter(({ jobType }) => jobType === jobTypeFilter) : applications;
    return filterApplications(records, search, "");
  }, [applications, jobTypeFilter, search]);
  const filtered = useMemo(
    () => sortApplications(statusFilter ? scoped.filter(({ status }) => status === statusFilter) : scoped, sort),
    [scoped, statusFilter, sort],
  );
  const filtersActive = Boolean(search.trim() || statusFilter || jobTypeFilter);

  const followUps = groupFollowUps(applications);
  const overdue = followUps[0].applications.length;
  const hasAgenda = followUps.some((group) => group.applications.length > 0);
  const appliedCount = applications.filter(({ status }) => status !== "Saved").length;
  const firstRun = !demo && settings !== null && applications.length === 0;
  const showNudge = !demo && section === "Applications" && !firstRun && shouldShowBackupNudge({
    applicationUpdates: applications.map(({ updatedAt }) => updatedAt),
    lastBackupAt,
    snoozedUntil,
  });

  function changeView(next: View) {
    if (view === next) return;
    if (docked) {
      if (!canLeaveEditor()) return;
      setEditor(undefined);
      setEditorDirty(false);
    }
    setView(next);
    if (demo) return;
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

  function markBackedUp() {
    setLastBackupAt();
    setLastBackupState(getLastBackupAt());
  }

  async function saveApplication(input: LocalApplicationInput) {
    if (editor) {
      const updated = await storage.updateApplication(editor.id, input, editor.updatedAt);
      setApplications((records) => records.map((record) => record.id === updated.id ? updated : record));
      revealId.current = updated.id;
      keepStorageAfterFirstSave();
      showNotice("Application updated.");
    } else {
      const created = await storage.createApplication(input);
      setApplications((records) => [created, ...records]);
      revealId.current = created.id;
      keepStorageAfterFirstSave();
      showNotice("Application added.");
    }
  }

  /** Show the Undo toast for a committed delete. The handle only lives in this closure, so reload or timeout ends the chance. */
  function offerUndoDelete(deleted: DeletedApplication, company: string) {
    let used = false;
    const undo = () => {
      if (used) return;
      used = true;
      dismissNotice();
      storage.restoreApplication(deleted).then((record) => {
        setApplications((records) => [record, ...records.filter(({ id }) => id !== record.id)]);
        revealId.current = record.id;
        revealFallbackToPage.current = true;
        keepStorageAfterFirstSave();
        showNotice(`${company} restored.`);
      }, (failure) => {
        used = false;
        const { text, retry } = restoreError(failure);
        showNotice(text, { sticky: true, focus: true, action: retry ? { label: "Try again", onAction: undo } : undefined });
      });
    };
    showNotice(`${company} deleted.`, { action: { label: "Undo", onAction: undo } });
  }

  async function deleteApplication() {
    if (!editor) return;
    const { id, company } = editor;
    const deleted = await storage.deleteApplication(id, editor.updatedAt);
    setApplications((records) => records.filter((record) => record.id !== id));
    focusRecordsAfterClose.current = true;
    keepStorageAfterFirstSave();
    if (deleted) offerUndoDelete(deleted, company);
    else showNotice("Application deleted.");
  }

  /** Write a small change to one record. Returns the saved record, or null when it failed (a toast explains why). */
  async function updateQuickly(
    record: LocalApplication,
    patch: Patch,
    focusFallback: readonly string[],
  ): Promise<LocalApplication | null> {
    if (busyRef.current.has(record.id)) return null;
    busyRef.current.add(record.id);
    setBusyIds(new Set(busyRef.current));
    try {
      const updated = await storage.updateApplication(record.id, patch, record.updatedAt);
      fallbackFocus.current = focusFallback;
      setApplications((records) => records.map((item) => item.id === updated.id ? updated : item));
      keepStorageAfterFirstSave();
      return updated;
    } catch (failure) {
      const { text, sticky } = quickActionError(failure);
      showNotice(text, { sticky });
      return null;
    } finally {
      busyRef.current.delete(record.id);
      setBusyIds(new Set(busyRef.current));
    }
  }

  async function runQuickAction(
    record: LocalApplication,
    patch: Patch,
    undoPatch: Patch,
    message: string,
    focusFallback: readonly string[],
  ) {
    const updated = await updateQuickly(record, patch, focusFallback);
    if (!updated) return;
    showNotice(message, {
      action: {
        label: "Undo",
        onAction: () => {
          dismissNotice();
          void updateQuickly(updated, undoPatch, focusFallback).then((restored) => { if (restored) showNotice("Undone."); });
        },
      },
    });
  }

  function changeStatus(record: LocalApplication, status: string) {
    if (status === record.status) return;
    void runQuickAction(record, { status }, statusUndoPatch(record), `${record.company} moved to ${status}.`, ["bl-records-title"]);
  }

  function finishFollowUp(record: LocalApplication) {
    void runQuickAction(record, donePatch(record, localCivilDate(new Date())), doneUndoPatch(record),
      `Done: ${record.nextStep || "next step"}.`, AGENDA_FOCUS);
  }

  function snoozeFollowUp(record: LocalApplication, days: number) {
    const date = snoozeDate(localCivilDate(new Date()), days);
    void runQuickAction(record, { nextStepDate: date }, snoozeUndoPatch(record), `Snoozed until ${monthDay.format(utcDate(date))}.`, AGENDA_FOCUS);
  }

  const agenda = hasAgenda && (
    <FollowUps applications={applications} onEdit={openEditor} onDone={finishFollowUp} onSnooze={snoozeFollowUp}
      busyIds={busyIds} collapsible={!wide} />
  );

  const editorPanel = editor !== undefined && settings && (
    <ApplicationEditor key={editor?.id ?? "new"} docked={docked} demo={demo}
      application={editor} resumeText={settings.resumeText}
      onSave={saveApplication} onDelete={deleteApplication} onDirtyChange={setEditorDirty}
      onBusyChange={setEditorBusy}
      onClose={() => {
        if (docked && editor && !focusRecordsAfterClose.current) revealId.current = editor.id;
        setEditor(undefined);
        setEditorDirty(false);
        setEditorBusy(false);
      }}
    />
  );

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
          <label className="bl-sort">
            <span className="bl-visually-hidden">Sort applications</span>
            <select value={sort} onChange={(event) => { if (isSortKey(event.target.value)) setSort(event.target.value); }}>
              {SORTS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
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
        <ApplicationList selectedId={docked ? editor?.id : undefined} applications={filtered} onEdit={openEditor} onStatusChange={changeStatus} busyIds={busyIds} />
      ) : (
        <div className="bl-empty">
          <h2>{applications.length ? "No matching applications" : "No applications yet"}</h2>
          {applications.length ? <>
            <p>Try a different search or status.</p>
            <button type="button" className="bl-button" onClick={clearFilters}>Clear filters</button>
          </> : <p>Use Add application to log your first role.</p>}
        </div>
      ))}
      {view === "board" && <ApplicationBoard applications={filtered} onEdit={openEditor} statuses={statusFilter ? [statusFilter] : statuses}
        onStatusChange={changeStatus} busyIds={busyIds} />}
      {view === "calendar" && <ApplicationCalendar applications={filtered} onEdit={openEditor} onShowList={() => changeView("list")} />}
    </section>
  );

  return (
    <div className="bl-app" data-demo={demo || undefined}>
      <header className="bl-top">
        <div className="bl-top-inner">
          <div className="bl-brand"><span className="bl-brand-icon" aria-hidden="true">J/</span>JobTracker</div>
          {demo ? <>
            <strong className="bl-demo-badge">Demo mode</strong>
            <div className="bl-actions bl-demo-actions">
              <button className="bl-button" type="button" onClick={() => window.location.reload()}>Reset demo</button>
              <a className="bl-button bl-primary" href={window.location.pathname}>Exit demo</a>
            </div>
          </> : <>
            <nav className="bl-nav" aria-label="Main">
              {NAV.map(({ section: item, href }) => (
                <a key={item} href={href} aria-current={section === item ? "page" : undefined}>{item}</a>
              ))}
            </nav>
            <PrivacyLink lastBackupAt={lastBackupAt} hasApplications={applications.length > 0} />
          </>}
        </div>
      </header>
      <main className="bl-main">
        <div className="bl-page-head">
          <div>
            <h1 ref={heading} tabIndex={-1}>{section}</h1>
            {demo && <p className="bl-demo-hint">Try changing a status or editing a sample role. Changes disappear when you reload or exit.</p>}
            {section === "Applications" && !settings && !loadError && <p className="bl-summary" aria-hidden="true">&nbsp;</p>}
            {section === "Applications" && settings && (applications.length ? (
              <p className="bl-summary">
                {applications.length} tracked · {appliedCount} applied
                {overdue > 0
                  ? <span className="bl-summary-alert"> · {overdue} overdue follow-up{overdue === 1 ? "" : "s"}</span>
                  : !hasAgenda && " · Nothing due this week"}
              </p>
            ) : <p className="bl-summary">Nothing tracked yet.</p>)}
            {section === "Résumé" && <p className="bl-summary">Save résumé text to compare against the skills in a job description.</p>}
            {section === "Backup" && <p className="bl-summary">Download a copy of your tracker or restore it on another browser.</p>}
          </div>
          {section === "Applications" && settings && !firstRun && (
            <div className="bl-workspace-actions">
              {wide && hasAgenda && !docked && (
                <button type="button" className="bl-button" aria-expanded={showAgenda}
                  onClick={() => setAgendaHidden(!agendaHidden)}>
                  {agendaHidden ? "Show agenda" : "Hide agenda"}
                </button>
              )}
              <button className="bl-button bl-primary bl-add" type="button" onClick={() => openEditor(null)}><Icon name="plus" size={16} />Add application</button>
            </div>
          )}
        </div>
        {loadError || (slowLoad && !settings) ? (
          <div className="bl-panel bl-settings">
            <p className="bl-error" role="alert">{loadError
              ? "Could not read this browser’s data. Check that browser storage is available and try again."
              : "Still loading your tracker… Browser storage may be blocked or busy."}</p>
            <button className="bl-button" type="button" onClick={() => {
              setLoadError(false);
              setSlowLoad(false);
              setLoadAttempt((attempt) => attempt + 1);
            }}>Retry loading</button>
          </div>
        ) : !settings ? (
          <div className="bl-skeleton" role="status">
            <span className="bl-visually-hidden">Loading your tracker…</span>
            <div className="bl-skeleton-block bl-skeleton-toolbar" />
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
                  <button type="button" className="bl-button bl-primary" onClick={() => openEditor(null)}>Add your first application</button>
                  <a className="bl-button" href="?demo=1">Try demo</a>
                  <a className="bl-button" href="#backup">Import or restore data</a>
                </div>
              </section>
            ) : (
              <>
                {showNudge && <BackupNudge lastBackupAt={lastBackupAt} onSnooze={() => setSnoozedUntil(snoozeBackupNudge().toISOString())} />}
                <div className="bl-workspace" data-agenda={hasAgenda && showAgenda} data-wide={wide} data-editing={docked}>
                  {!wide && agenda}
                  {records}
                  {showAgenda && hasAgenda && <aside className="bl-agenda-wrap">{agenda}</aside>}
                  {editorPanel}
                </div>
              </>
            ))}
            {firstRun && editorPanel}
            {!demo && section === "Résumé" && <ResumePanel settings={settings} draft={resumeDraft} onDraftChange={setResumeDraft} onSave={async (resumeText) => {
              const next = { ...settings, resumeText };
              await storage.saveSettings(next, settings);
              setSettings(next);
              setResumeDraft(null);
              keepStorageAfterFirstSave();
              showNotice("Résumé saved in this browser.");
            }} />}
            {!demo && section === "Backup" && <div className="bl-backup-grid"><BackupPanel storage={storage} onBackedUp={markBackedUp} onRestore={() => {
              setStatusFilter("");
              setJobTypeFilter("");
              setSearch("");
              setResumeDraft(null);
              markBackedUp();
              keepStorageAfterFirstSave();
              showNotice("Backup restored.", { sticky: true });
              setSettings(null);
              setLoadAttempt((attempt) => attempt + 1);
            }} />
              <CsvPanel storage={storage} onImported={(_count, message) => {
                setLoadAttempt((attempt) => attempt + 1);
                keepStorageAfterFirstSave();
                showNotice(message, { sticky: true });
              }} />
            </div>}

          </>
        )}
        {!demo && <footer className="bl-footer">Data stays in this browser profile. Clearing site data removes your tracker, so keep a backup.</footer>}
      </main>
      <div className="bl-toast-region" role="status" aria-live="polite">
        {notice && <Toast key={notice.id} notice={notice} onDismiss={dismissNotice} />}
      </div>
    </div>
  );
}
