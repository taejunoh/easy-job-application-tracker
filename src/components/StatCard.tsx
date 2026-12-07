import Link from "next/link";

interface StatCardProps {
  label: string;
  /** `null` renders a dash for a value that could not be loaded. */
  value: number | null;
  /** Status whose dot colour marks the label, for example "Interview". */
  status?: string;
  hint?: string;
  href?: string;
}

/** One cell of the dashboard attention panel; the panel supplies the surface and hairlines. */
export default function StatCard({ label, value, status, hint, href }: StatCardProps) {
  const content = (
    <>
      <div className="stat-head" data-status={status}>
        <i className="stat-dot" aria-hidden="true" />
        <span className="stat-label">{label}</span>
      </div>
      <div className="stat-value">{value ?? "–"}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </>
  );

  if (href) {
    return (
      <Link href={href} className="stat-card stat-card-link">
        {content}
      </Link>
    );
  }
  return <div className="stat-card">{content}</div>;
}
