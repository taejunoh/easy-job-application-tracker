// Synthetic data used by scripts/screenshots.mjs to render the app
// without touching the real Postgres database. All names and values
// are fictional placeholders.

export const statsFixture = {
  total: 6,
  applied: 3,
  interview: 1,
  offer: 1,
  rejected: 1,
  weeklyCount: 1,
  monthlyCount: 4,
  recentApplications: [
    { id: "3", jobTitle: "Staff Engineer",           company: "Initech",       status: "Applied",   appliedDate: "2026-12-02T00:00:00.000Z" },
    { id: "2", jobTitle: "Full Stack Developer",     company: "Globex Inc",    status: "Applied",   appliedDate: "2026-11-27T00:00:00.000Z" },
    { id: "1", jobTitle: "Senior Frontend Engineer", company: "Acme Corp",     status: "Interview", appliedDate: "2026-11-24T00:00:00.000Z" },
    { id: "4", jobTitle: "Platform Engineer",        company: "Hooli",         status: "Offer",     appliedDate: "2026-11-10T00:00:00.000Z" },
    { id: "5", jobTitle: "Backend Engineer",         company: "Umbrella Corp", status: "Applied",   appliedDate: "2026-11-05T00:00:00.000Z" },
    { id: "6", jobTitle: "ML Engineer",              company: "Pied Piper",    status: "Rejected",  appliedDate: "2026-10-28T00:00:00.000Z" },
  ],
};

// Fictional application records for the Applications workspace and the
// dashboard's follow-up count. Dates sit around the capture date so the
// Up next agenda shows overdue, today and this-week items.
const applicationRecord = (record) => ({
  url: `https://jobs.example.com/${record.id}`,
  description: null,
  notes: null,
  salary: null,
  updatedAt: record.appliedDate,
  nextStep: null,
  nextStepDate: null,
  ...record,
});

export const applicationsFixture = [
  applicationRecord({ id: "1", jobTitle: "Senior Frontend Engineer", company: "Acme Corp",     status: "Interview", appliedDate: "2026-11-24T00:00:00.000Z", location: "Seattle, WA",   jobType: "Hybrid", nextStep: "Portfolio review",     nextStepDate: "2026-12-08" }),
  applicationRecord({ id: "2", jobTitle: "Full Stack Developer",     company: "Globex Inc",    status: "Applied",   appliedDate: "2026-11-27T00:00:00.000Z", location: "Remote (US)",   jobType: "Remote", nextStep: "Send follow-up email", nextStepDate: "2026-12-05" }),
  applicationRecord({ id: "3", jobTitle: "Staff Engineer",           company: "Initech",       status: "Applied",   appliedDate: "2026-12-02T00:00:00.000Z", location: "Austin, TX",    jobType: "Onsite" }),
  applicationRecord({ id: "4", jobTitle: "Platform Engineer",        company: "Hooli",         status: "Offer",     appliedDate: "2026-11-10T00:00:00.000Z", location: "Palo Alto, CA", jobType: "Hybrid", nextStep: "Reply to offer",       nextStepDate: "2026-12-11" }),
  applicationRecord({ id: "5", jobTitle: "Backend Engineer",         company: "Umbrella Corp", status: "Applied",   appliedDate: "2026-11-05T00:00:00.000Z", location: "Chicago, IL",   jobType: "Onsite" }),
  applicationRecord({ id: "6", jobTitle: "ML Engineer",              company: "Pied Piper",    status: "Rejected",  appliedDate: "2026-10-28T00:00:00.000Z", location: "Remote",        jobType: "Remote" }),
];

export const appliedApplicationsFixture = applicationsFixture.filter(
  ({ status }) => status === "Applied",
);

export const settingsFixture = {
  llmProvider: "anthropic",
  hasApiKey: true,
  linkedinUrl: "https://linkedin.com/in/jane-doe",
  githubUrl: "https://github.com/jane-doe",
  resumeText:
    "Jordan Example\nSoftware Engineer\n\n" +
    "Frontend Engineer at Sample Co\n\n" +
    "React, TypeScript, Node.js, PostgreSQL",
};

export const extensionInstallationsFixture = {
  installations: [],
  configuredOrigins: [],
};

export const popupFormFixture = {
  jobTitle: "Senior Frontend Engineer",
  company: "Acme Corp",
  location: "San Francisco, CA (Remote)",
};

export const keywordAnalysisFixture = {
  percentage: 67,
  badgeClass: "badge-yellow",
  fillClass: "fill-yellow",
  matched: ["React", "TypeScript", "Node.js", "REST", "Git", "PostgreSQL"],
  missing: ["Kubernetes", "GraphQL", "Rust"],
};

export const popupConnectionFixture = {
  serverUrl: "http://localhost:3000",
  maskedToken: "••••••••••••••••••••••••••••••••",
  disconnectedStatus: "Disconnected — enter a pairing code to connect.",
  connectedStatus: "Connected to http://localhost:3000",
};
