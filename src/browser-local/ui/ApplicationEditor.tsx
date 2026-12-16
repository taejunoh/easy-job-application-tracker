import { useEffect, useRef, useState, type FormEvent } from "react";
import { localCivilDate } from "../../lib/application-calendar";
import { analyzeKeywordMatch } from "../../lib/keyword-matcher";
import { DuplicateJobUrlError, LocalBackupCapacityError, LocalDataChangedError, LOCAL_JOB_TYPES, LOCAL_STATUSES, type LocalApplication, type LocalApplicationInput } from "../storage";
import GeminiExtract from "./GeminiExtract";
import { Icon } from "./icons";

type ErrorField = "company" | "jobTitle" | "url";

function withScheme(url: string): string {
  return !url.includes("://") && !/\s/.test(url) && url.includes(".") ? `https://${url}` : url;
}

export default function ApplicationEditor({ application, resumeText, onSave, onDelete, onClose, onDirtyChange, docked = false, onBusyChange, demo = false }: {
  demo?: boolean;
  docked?: boolean;
  onBusyChange?: (busy: boolean) => void;
  application: LocalApplication | null;
  resumeText: string;
  onSave: (input: LocalApplicationInput) => Promise<void>;
  onDelete: () => Promise<void>;
  onClose: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const company = useRef<HTMLInputElement>(null);
  const jobTitle = useRef<HTMLTextAreaElement>(null);
  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setErrorMessage] = useState("");
  const [errorField, setErrorField] = useState<ErrorField | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ field: ErrorField | null } | null>(null);
  const [description, setDescription] = useState(application?.description ?? "");
  const [status, setStatus] = useState(application?.status ?? "Saved");
  const [match, setMatch] = useState<ReturnType<typeof analyzeKeywordMatch> | null>(null);
  const [dirty, setDirty] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const keepEditing = useRef<HTMLButtonElement>(null);
  const keepApplication = useRef<HTMLButtonElement>(null);
  const errorText = useRef<HTMLParagraphElement>(null);
  const url = useRef<HTMLInputElement>(null);

  function setError(message: string, field: ErrorField | null = null) {
    setErrorMessage(message);
    setErrorField(message ? field : null);
    if (message) setFocusRequest({ field });
  }

  useEffect(() => {
    const panel = dialog.current;
    if (!panel) return;
    // Keep the same form (including unsaved fields) when crossing the desktop breakpoint.
    if (!docked) {
      panel.showModal();
      return () => panel.close();
    }

    panel.show();
    // Reserve space for the toolbar and any visible backup reminder above the list.
    const fitPanel = () => {
      panel.style.setProperty("--panel-top", Math.ceil(panel.getBoundingClientRect().top) + "px");
    };
    fitPanel();
    window.addEventListener("scroll", fitPanel, { passive: true });
    window.addEventListener("resize", fitPanel);
    return () => {
      window.removeEventListener("scroll", fitPanel);
      window.removeEventListener("resize", fitPanel);
      panel.close();
    };
  }, [docked]);

  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    if (deleting) keepApplication.current?.focus();
  }, [deleting]);

  // Move focus to the problem once the form is enabled again (a disabled fieldset cannot hold focus).
  useEffect(() => {
    if (!focusRequest || busy) return;
    const fields = { company, jobTitle, url };
    (focusRequest.field ? fields[focusRequest.field].current : errorText.current)?.focus();
  }, [focusRequest, busy]);

  useEffect(() => {
    if (confirmDiscard) keepEditing.current?.focus();
  }, [confirmDiscard]);

  function close() {
    setClosing(true);
    dialog.current?.close();
    onClose();
  }

  function requestClose() {
    if (dirty && !busy) setConfirmDiscard(true);
    else close();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const urlInput = form.elements.namedItem("url");
    if (urlInput instanceof HTMLInputElement && urlInput.value.trim()) {
      const prefixed = withScheme(urlInput.value.trim());
      if (prefixed !== urlInput.value.trim()) urlInput.value = prefixed;
    }
    const data = new FormData(form);
    const field = (name: string) => String(data.get(name) ?? "").trim();
    const optional = (name: string) => field(name) || null;
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const intent = submitter?.value;
    const saved = !intent && field("status") === "Saved";
    const applied = intent === "applied";
    const nextStatus = saved ? "Saved" : applied ? "Applied" : field("status");
    const appliedDate = saved
      ? null
      : applied
        ? application?.appliedDate?.slice(0, 10) ?? localCivilDate(new Date())
        : field("appliedDate") || undefined;
    const input: LocalApplicationInput = {
      company: field("company"),
      jobTitle: field("jobTitle"),
      url: field("url"),
      status: nextStatus,
      ...(appliedDate === undefined ? {} : { appliedDate }),
      description: optional("description"),
      notes: optional("notes"),
      salary: optional("salary"),
      location: optional("location"),
      jobType: optional("jobType"),
      nextStep: optional("nextStep"),
      nextStepDate: optional("nextStepDate"),
    };
    if (!input.company || !input.jobTitle) {
      setError("Enter a company and job title.", input.company ? "jobTitle" : "company");
      return;
    }
    if (input.url) {
      let parsed: URL;
      try {
        parsed = new URL(input.url);
      } catch {
        setError("Enter a valid posting URL beginning with https:// or http://.", "url");
        return;
      }
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        setError("Enter a valid posting URL beginning with https:// or http://.", "url");
        return;
      }
      if (parsed.username || parsed.password) {
        setError("Use a posting URL without credentials.", "url");
        return;
      }
    }
    setError("");
    setBusy(true);
    try {
      await onSave(input);
      close();
    } catch (failure) {
      if (failure instanceof DuplicateJobUrlError) {
        setError("An application with this posting URL is already tracked.", "url");
      } else if (failure instanceof LocalDataChangedError) {
        setError("This record changed in another tab. Copy your edits before closing this form, then reload the tracker.");
      } else if (failure instanceof LocalBackupCapacityError) {
        setError("This save would exceed the 32 MiB backup limit. Shorten the job description or notes and try again. Your changes are still in this form.");
      } else {
        setError("Could not save the application. Your changes are still in this form.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setError("");
    setBusy(true);
    try {
      await onDelete();
      close();
    } catch (failure) {
      setError(failure instanceof LocalDataChangedError
        ? "This record changed in another tab. Reload the tracker before deleting it."
        : "Could not delete the application. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const keywords = (list: { keyword: string }[]) => {
    const names = list.map(({ keyword }) => keyword);
    if (!names.length) return "None";
    return names.length > 12 ? `${names.slice(0, 12).join(", ")} +${names.length - 12} more` : names.join(", ");
  };
  const invalid = (name: ErrorField) => errorField === name && error
    ? { "aria-invalid": true as const, "aria-describedby": "bl-editor-error" }
    : {};
  const percent = match?.matchPercentage ?? 0;
  const level = percent >= 70 ? "high" : percent >= 40 ? "mid" : "low";
  const submitLabel = busy ? "Saving…" : application ? "Save changes" : status === "Saved" ? "Save for later" : "Save application";

  return (
    <dialog ref={dialog} className="bl-sheet" data-docked={docked}
      onKeyDown={(event) => {
        if (docked && event.key === "Escape" && !event.defaultPrevented) {
          event.preventDefault();
          if (!busy) requestClose();
        }
      }}
      aria-labelledby="bl-editor-title" onCancel={(event) => {
        event.preventDefault();
        if (!busy) requestClose();
      }}>
      <header className="bl-sheet-head">
        <div>
          <h2 id="bl-editor-title">{application ? "Edit application" : "Add application"}</h2>
          {demo && <p className="bl-sheet-sub">Demo only · Changes are temporary.</p>}
          {application && <p className="bl-sheet-sub">{application.company} · {application.jobTitle}</p>}
        </div>
        <button id="bl-editor-close" className="bl-icon-button" type="button" aria-label="Close" onClick={requestClose} disabled={busy}><Icon name="x" /></button>
      </header>
      <div className="bl-sheet-body">
        {!demo && !closing && !busy && !deleting && <GeminiExtract compact={application !== null} onApply={(fields) => {
          if (company.current && fields.company) company.current.value = fields.company;
          if (jobTitle.current && fields.jobTitle) jobTitle.current.value = fields.jobTitle;
          (fields.company ? company.current : jobTitle.current)?.focus();
          setDirty(true);
        }} />}
        <form className="bl-sheet-form" autoComplete={demo ? "off" : undefined} noValidate onSubmit={submit}
          onInput={(event) => {
            setDirty(true);
            if (errorField && (event.target as HTMLInputElement).name === errorField) setErrorField(null);
          }}
          onChange={() => setDirty(true)}>
          <fieldset className="bl-fields" disabled={busy || deleting}>
            <fieldset className="bl-group">
              <legend>Role</legend>
              <div className="bl-grid">
                <label className="bl-field bl-wide"><span className="bl-label-text">Company</span><input ref={company} name="company" required maxLength={256} defaultValue={application?.company} {...invalid("company")} /></label>
                <label className="bl-field bl-wide"><span className="bl-label-text">Job title</span><textarea rows={2} ref={jobTitle} name="jobTitle" required maxLength={256} defaultValue={application?.jobTitle} {...invalid("jobTitle")} /></label>
                <label className="bl-field bl-wide"><span className="bl-label-text">Posting URL <span className="bl-optional">optional</span></span><input ref={url} name="url" type="url" maxLength={2048} defaultValue={application?.url} {...invalid("url")} /></label>
              </div>
            </fieldset>
            <fieldset className="bl-group">
              <legend>Progress</legend>
              <div className="bl-grid">
                <label className="bl-field"><span className="bl-label-text">Status</span>
                  <select name="status" value={status} onChange={(event) => setStatus(event.target.value)}>
                    {application && !LOCAL_STATUSES.some((status) => status === application.status) &&
                      <option>{application.status}</option>}
                    {LOCAL_STATUSES.map((status) => <option key={status}>{status}</option>)}
                  </select>
                </label>
                {status !== "Saved" && <label className="bl-field"><span className="bl-label-text">Date applied</span><input name="appliedDate" required type="date" defaultValue={application?.appliedDate?.slice(0, 10) ?? localCivilDate(new Date())} /></label>}
                <label className="bl-field"><span className="bl-label-text">Next step</span><input name="nextStep" maxLength={120} defaultValue={application?.nextStep ?? ""} /></label>
                <label className="bl-field"><span className="bl-label-text">Next step date</span><input name="nextStepDate" type="date" defaultValue={application?.nextStepDate ?? ""} /></label>
              </div>
            </fieldset>
            <fieldset className="bl-group">
              <legend>Details</legend>
              <div className="bl-grid">
                <label className="bl-field"><span className="bl-label-text">Location</span><input name="location" maxLength={512} defaultValue={application?.location ?? ""} /></label>
                <label className="bl-field"><span className="bl-label-text">Job type</span>
                  <select name="jobType" defaultValue={application?.jobType ?? ""}>
                    <option value="">Unspecified</option>
                    {application?.jobType && !LOCAL_JOB_TYPES.some((jobType) => jobType === application.jobType) &&
                      <option>{application.jobType}</option>}
                    {LOCAL_JOB_TYPES.map((jobType) => <option key={jobType}>{jobType}</option>)}
                  </select>
                </label>
                <label className="bl-field bl-wide"><span className="bl-label-text">Salary</span><input name="salary" maxLength={512} defaultValue={application?.salary ?? ""} placeholder="e.g. $90,000–$110,000" /></label>
              </div>
            </fieldset>
            <div className="bl-group bl-text-group">
              <label className="bl-field"><span className="bl-label-text">Job description</span>
                <textarea name="description" rows={6} maxLength={100_000} value={description} onChange={(event) => {
                  setDescription(event.target.value);
                  setMatch(null);
                }} />
              </label>
              {!demo && <div className="bl-keyword-check">
                <button className="bl-button bl-small" type="button" disabled={!description.trim() || !resumeText.trim()}
                  onClick={() => setMatch(analyzeKeywordMatch(description, resumeText))}>Check résumé keywords</button>
                {!resumeText.trim() && <p className="bl-muted">Save your résumé text in the Résumé tab to check keywords.</p>}
                {match && (
                  <div className="bl-match" role="status">
                    {match.totalJobKeywords ? <>
                      <div className="bl-meter-row">
                        <strong>{match.matchedKeywords.length} of {match.totalJobKeywords} technical skills found</strong>
                        <div className="bl-meter" role="img" aria-label={`${percent}% match`}><span data-level={level} style={{ width: `${percent}%` }} /></div>
                        <span className="bl-meter-percent">{percent}%</span>
                      </div>
                      <p className="bl-muted">Checks common technical skills only — soft skills and domain terms aren&apos;t counted.</p>
                      <p><span className="bl-keyword-label">Missing:</span> {keywords(match.missingKeywords)}</p>
                      <p><span className="bl-keyword-label">Matched:</span> {keywords(match.matchedKeywords)}</p>
                    </> : <p>No known skill keywords found in this job description.</p>}
                  </div>
                )}
              </div>}
              <label className="bl-field"><span className="bl-label-text">Notes</span><textarea name="notes" rows={4} maxLength={20_000} defaultValue={application?.notes ?? ""} /></label>
            </div>
          </fieldset>
          {application && (
            <div className="bl-danger-zone">
              {deleting ? (
                <div className="bl-confirm">
                  <p>Delete this application and its notes?</p>
                  <div className="bl-actions">
                    <button ref={keepApplication} type="button" className="bl-button" disabled={busy} onClick={() => setDeleting(false)}>Keep application</button>
                    <button type="button" className="bl-button bl-danger" disabled={busy} onClick={remove}>Delete application</button>
                  </div>
                </div>
              ) : (
                <button type="button" className="bl-button bl-danger" disabled={busy} onClick={() => setDeleting(true)}>Delete…</button>
              )}
            </div>
          )}
          <div className="bl-sheet-foot">
            {error && <p id="bl-editor-error" ref={errorText} tabIndex={-1} className="bl-error" role="alert">{error}</p>}
            {confirmDiscard ? (
              <div role="group" aria-label="Unsaved changes" className="bl-discard">
                <span>Discard unsaved changes?</span>
                <button ref={keepEditing} type="button" className="bl-button" onClick={() => { setConfirmDiscard(false); company.current?.focus(); }}>Keep editing</button>
                <button type="button" className="bl-button bl-danger" onClick={close}>Discard</button>
              </div>
            ) : (
              <div className="bl-foot-actions">
                <button className="bl-button bl-primary" disabled={busy || deleting} type="submit">{submitLabel}</button>
                {(!application || application.status === "Saved") &&
                  <button className="bl-button" disabled={busy || deleting} type="submit" value="applied">{busy ? "Saving…" : "Mark as applied"}</button>}
              </div>
            )}
          </div>
        </form>
      </div>
    </dialog>
  );
}
