import { daysSince, relativeDay } from "./persistence";
import { Icon } from "./icons";

export function PrivacyLink({ lastBackupAt, hasApplications }: { lastBackupAt: string | null; hasApplications: boolean }) {
  const backup = lastBackupAt
    ? `Backed up ${relativeDay(lastBackupAt)}`
    : hasApplications ? "Not backed up yet" : null;

  return (
    <a className="bl-privacy" href="#backup" data-backup={backup ? "" : undefined}>
      <Icon name="lock" size={14} />
      <span className="bl-privacy-main">Stored in this browser</span>
      {backup && <span className="bl-privacy-backup">{backup}</span>}
    </a>
  );
}

export function BackupNudge({ lastBackupAt, onSnooze }: { lastBackupAt: string | null; onSnooze: () => void }) {
  return (
    <div className="bl-nudge" role="region" aria-label="Backup reminder">
      <Icon name="lock" size={14} />
      <p>Your tracker only lives in this browser. Last backup: {lastBackupAt ? `${daysSince(lastBackupAt)} days ago` : "never"}.</p>
      <div className="bl-nudge-actions">
        <a href="#backup">Back up now</a>
        <button type="button" className="bl-link-button" onClick={onSnooze}>Remind me in a week</button>
      </div>
    </div>
  );
}
