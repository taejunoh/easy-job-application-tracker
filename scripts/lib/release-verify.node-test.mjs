import assert from "node:assert/strict";
import test from "node:test";
import { canonicalHost, formatRelease, scope, verifyRelease } from "./release-verify.mjs";

const sha = "a".repeat(40);
const before = "b".repeat(40);
const project = "easy-job-application-tracker";
const workflow = file => `actions/workflows/${file}.yml/runs?branch=main&` + (file === "ci"
  ? "event=push&per_page=2" : `head_sha=${sha}&per_page=1${file === "production-monitor" ? "" : "&event=push"}`);
const first = "actions/runs/10/attempts/1/jobs?per_page=100";
const latest = "actions/runs/10/jobs?filter=latest&per_page=100";
const pages = workflow("cloudflare-browser-local");
const compare = `compare/${before}...${sha}?per_page=1`;
const deployment = "deployments?environment=Production&per_page=1";
const status = "deployments/99/statuses?per_page=1";
const commit = `commits/${sha}/status?per_page=100`;
const state = (report, name) => report.checks.find(item => item.name === name).state;

function fixture() {
  const canonical = {
    id: "dpl_abc", name: project, target: "production", readyState: "READY",
    aliases: [canonicalHost], url: `${project}-build-${scope}.vercel.app`,
  };
  const production = { environment: "Production", creator: { login: "vercel[bot]" } };
  const job = {
    id: 12, run_id: 10, name: "extension-e2e", head_sha: sha,
    status: "completed", conclusion: "success", run_attempt: 1,
  };
  const responses = {
    "git/ref/heads/main": { ref: "refs/heads/main", object: { sha } },
    [first]: { total_count: 1, jobs: [job] },
    [latest]: { total_count: 1, jobs: [{ ...job, id: 13, run_attempt: 2 }] },
    [deployment]: [{ ...production, id: 99, sha }],
    [status]: [{ ...production, state: "success", created_at: "2026-11-01T00:00:00Z",
      target_url: `https://${canonical.url}` }],
    [commit]: { sha, statuses: [{ context: "Vercel", state: "success",
      target_url: `https://vercel.com/${scope}/${project}/abc` }] },
    [compare]: {
      status: "ahead", base_commit: { sha: before }, merge_base_commit: { sha: before },
      ahead_by: 3, total_commits: 3, files: [{ filename: "browser-local/README.md", status: "modified" }],
    },
  };
  let id = 10;
  for (const file of ["ci", "browser-local", "onboarding", "production-monitor", "cloudflare-browser-local"]) {
    const run = {
      id: id++, head_branch: "main", path: `.github/workflows/${file}.yml`, head_sha: sha,
      event: file === "production-monitor" ? "schedule" : "push", run_started_at: "2026-11-01T00:03:00Z",
      status: "completed", conclusion: "success", run_attempt: 1,
    };
    const runs = file === "ci" ? [run, { ...run, id: 9, head_sha: before }] : [run];
    responses[workflow(file)] = { total_count: runs.length, workflow_runs: runs };
  }
  const run = file => responses[workflow(file)].workflow_runs[0];
  const requests = [];
  const providers = {
    github: path => {
      requests.push(path);
      if (!Object.hasOwn(responses, path)) throw new Error("private provider error");
      return structuredClone(responses[path]);
    },
    inspectCanonical: () => canonical,
  };
  return { responses, canonical, run, requests, providers, verify: () => verifyRelease(providers) };
}

test("reports sanitized links for the exact main head and a monitor after deployment", async () => {
  const f = fixture();
  const report = await f.verify();
  assert.equal(report.ok, true);
  assert.equal(report.checks.length, 9);
  assert.match(formatRelease(report), /actions\/runs\/10\/job\/12/);
  assert.deepEqual(f.requests.filter(path => path.includes("/jobs")), [first]);
  assert.equal(f.requests.at(-1), "git/ref/heads/main");
});

test("shows first failure and successful rerun separately with a warning", async () => {
  const f = fixture();
  f.run("ci").run_attempt = 2;
  f.responses[first].jobs[0].conclusion = "failure";
  const report = await f.verify();
  assert.equal(report.ok, true);
  assert.equal(state(report, "extension-e2e first"), "failure");
  assert.equal(state(report, "extension-e2e latest"), "success");
  assert.match(formatRelease(report), /attempt 2.*warning/);
  f.responses[latest].jobs[0].conclusion = "failure";
  assert.equal((await f.verify()).ok, false);
});

test("mismatched, incomplete or missing extension evidence is never green", async () => {
  for (const changes of [{ run_id: 1 }, { head_sha: before }, { run_attempt: 2 }, { name: "verify" }]) {
    const f = fixture();
    Object.assign(f.responses[first].jobs[0], changes);
    assert.equal((await f.verify()).ok, false);
  }
  const f = fixture();
  f.responses[first].total_count = 101;
  assert.equal((await f.verify()).ok, false);
});

test("workflow identity and terminal success are required even for Cloudflare", async () => {
  for (const [file, patch] of [
    ["ci", { head_sha: before }], ["browser-local", { head_branch: "other" }],
    ["onboarding", { event: "pull_request" }], ["production-monitor", { head_sha: before }],
    ["browser-local", { status: "in_progress" }], ["ci", { conclusion: "failure" }],
    ["cloudflare-browser-local", { conclusion: "skipped" }], ["onboarding", { conclusion: "cancelled" }],
  ]) {
    const f = fixture();
    Object.assign(f.run(file), patch);
    assert.equal((await f.verify()).ok, false);
  }
});

test("absent Cloudflare only qualifies as n/a for a complete non-matching push diff", async () => {
  const f = fixture();
  f.responses[pages] = { total_count: 0, workflow_runs: [] };
  const report = await f.verify();
  assert.equal(report.ok, true);
  assert.equal(state(report, "Cloudflare Pages"), "n/a");
  for (const files of [
    [{ filename: "src/lib/application-calendar.ts", status: "modified" }],
    [{ filename: "docs/note.md", previous_filename: "browser-local/src/main.ts", status: "renamed" }],
    [{ filename: "browser-local/tests/fixture.ts", status: "added" }],
  ]) {
    f.responses[compare].files = files;
    assert.equal(state(await f.verify(), "Cloudflare Pages"), "missing");
  }
  for (const files of [undefined, [], [{}], Array(300).fill({ filename: "docs/a.md", status: "added" })]) {
    f.responses[compare].files = files;
    assert.equal(state(await f.verify(), "Cloudflare Pages"), "unverified");
  }
});

test("a pre-deployment or undated monitor cannot prove production health", async () => {
  for (const started of [undefined, "2026-10-31T23:59:59Z"]) {
    const f = fixture();
    f.run("production-monitor").run_started_at = started;
    assert.equal(state(await f.verify(), "Production monitor"), "unverified");
  }
});

test("production status, SHA, deployment ID, build hostname, and alias must agree", async () => {
  for (const mutate of [
    f => { f.responses[deployment][0].sha = before; },
    f => { f.responses[status][0].state = "pending"; },
    f => { f.responses[status][0].state = "failure"; },
    f => { f.responses[commit].sha = before; },
    f => { f.responses[commit].statuses[0].state = "failure"; },
    f => { f.canonical.id = "dpl_other"; },
    f => { f.canonical.target = "preview"; },
    f => { f.canonical.readyState = "BUILDING"; },
    f => { f.canonical.aliases = []; },
    f => { f.canonical.url = "other.vercel.app"; },
  ]) {
    const f = fixture();
    mutate(f);
    assert.equal((await f.verify()).ok, false);
  }
});

test("provider errors, unsafe links, and raw status text never enter reports", async () => {
  const f = fixture();
  delete f.responses[pages];
  f.providers.inspectCanonical = () => { throw new Error("private credentials"); };
  Object.assign(f.run("onboarding"), { html_url: "https://private.example/", conclusion: "private status" });
  const report = await f.verify();
  assert.equal(report.ok, false);
  assert.equal(state(report, "CI"), "success");
  assert.equal(state(report, "Cloudflare Pages"), "unverified");
  assert.doesNotMatch(JSON.stringify(report) + formatRelease(report), /private/);
});

test("ref drift during verification invalidates the snapshot", async () => {
  const f = fixture();
  const github = f.providers.github;
  f.providers.github = path => {
    const response = github(path);
    if (path === first) f.responses["git/ref/heads/main"].object.sha = before;
    return response;
  };
  assert.equal((await f.verify()).ok, false);
});
