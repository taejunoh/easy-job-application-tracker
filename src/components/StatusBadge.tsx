const statusSlugs: Record<string, string> = {
  Applied: "applied",
  Interview: "interview",
  Offer: "offer",
  Rejected: "rejected",
};

interface StatusBadgeProps {
  status: string;
}

/** Colours come from `[data-status]` in globals.css; any other status gets the neutral default. */
export default function StatusBadge({ status }: StatusBadgeProps) {
  const slug = statusSlugs[status] ?? "other";
  return (
    <span className={`status-chip status-${slug}`} data-status={status}>
      <span data-status-label>{status}</span>
    </span>
  );
}
