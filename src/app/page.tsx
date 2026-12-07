"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useApplicationChanges } from "@/components/ApplicationChanges";
import PageHeader from "@/components/PageHeader";
import StatCard from "@/components/StatCard";
import StatusBadge from "@/components/StatusBadge";
import { useClientApi } from "@/hooks/use-client-api";
import { buildAttentionItems, countStaleApplications } from "@/lib/attention";

interface Stats {
  total: number;
  applied: number;
  interview: number;
  offer: number;
  rejected: number;
  weeklyCount: number;
  monthlyCount: number;
  recentApplications: Array<{
    id: string;
    jobTitle: string;
    company: string;
    status: string;
    appliedDate: string;
  }>;
}

const ATTENTION_STATUS = {
  stale: "Applied",
  interview: "Interview",
  offer: "Offer",
} as const;

export default function DashboardPage() {
  const api = useClientApi();
  const { revision } = useApplicationChanges();
  const [stats, setStats] = useState<Stats | null>(null);
  const [staleCount, setStaleCount] = useState<number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api<Stats>("/api/stats")
      .then((data) => {
        if (!active) return;
        setStats(data);
        setError("");
      })
      .catch((failure: unknown) => {
        if (active) setError(errorMessage(failure, "Failed to load dashboard."));
      });
    return () => { active = false; };
  }, [api, revision]);

  useEffect(() => {
    let active = true;
    // /api/stats has a fixed shape, so stale applications are counted from the list.
    api<Array<{ status: string; appliedDate: string }>>("/api/applications?status=Applied")
      .then((applications) => {
        if (!active) return;
        setStaleCount(
          Array.isArray(applications)
            ? countStaleApplications(applications, new Date())
            : null,
        );
      })
      .catch(() => { if (active) setStaleCount(null); });
    return () => { active = false; };
  }, [api, revision]);

  if (!stats) {
    return (
      <div className="dashboard-page" data-testid="dashboard-content" aria-busy="true">
        <DashboardHeader />
        {error ? <div role="alert" className="inline-alert">{error}</div> : <div className="loading-state">Loading...</div>}
      </div>
    );
  }

  return (
    <div className="dashboard-page" data-testid="dashboard-content" aria-busy="false">
      <DashboardHeader />

      <section className="pipeline-section" aria-labelledby="pipeline-heading">
        <h2 id="pipeline-heading" className="section-title">What needs your attention</h2>
        <div className="attention-panel card">
          {buildAttentionItems({
            stale: staleCount,
            interview: stats.interview,
            offer: stats.offer,
          }).map((item) => (
            <StatCard
              key={item.key}
              label={item.label}
              hint={item.hint}
              value={item.count}
              status={ATTENTION_STATUS[item.key]}
              href={item.count === null ? undefined : item.href}
            />
          ))}
        </div>
      </section>

      <section aria-label="Supporting statistics" className="supporting-stats">
        <div className="supporting-row">
          <div className="pipeline-strip">
            <PipelineLink href="/applications" label="Total" value={stats.total} />
            <PipelineLink href="/applications?status=Applied" label="Applied" value={stats.applied} status="Applied" />
            <PipelineLink href="/applications?status=Rejected" label="Rejected" value={stats.rejected} status="Rejected" />
          </div>
          <p className="supporting-period">
            <span className="period-item"><span className="stat-label">This Week</span> <span className="stat-value">{stats.weeklyCount}</span></span>
            <span aria-hidden="true">·</span>
            <span className="period-item"><span className="stat-label">This Month</span> <span className="stat-value">{stats.monthlyCount}</span></span>
          </p>
        </div>
      </section>

      <section className="recent-section" aria-labelledby="recent-heading">
        <h2 id="recent-heading" className="section-title">Recent Applications</h2>
        <div className="recent-list card" role="list">
          {stats.recentApplications.length === 0 ? (
            <div className="empty-state">
              <strong>No applications yet.</strong>
              <span>Use the Add application card above to record your first one.</span>
            </div>
          ) : (
            stats.recentApplications.map((application) => (
              <div key={application.id} className="recent-row" role="listitem">
                <div className="recent-identity">
                  <div className="recent-title">{application.jobTitle}</div>
                  <div className="recent-company">{application.company}</div>
                </div>
                <time dateTime={application.appliedDate} className="recent-date">
                  {new Date(application.appliedDate).toLocaleDateString()}
                </time>
                <StatusBadge status={application.status} />
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

function PipelineLink({
  href,
  label,
  value,
  status,
}: {
  href: string;
  label: string;
  value: number;
  status?: string;
}) {
  return (
    <Link href={href} className="pipeline-item" data-status={status}>
      <i className={`stat-dot${status ? "" : " stat-dot-all"}`} aria-hidden="true" />
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
    </Link>
  );
}

function DashboardHeader() {
  return (
    <PageHeader
      title="Dashboard"
      subtitle="Keep a clear record of every opportunity."
    />
  );
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
