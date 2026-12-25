import { cloudflareApplies } from "./change-scope.mjs";

const project = "easy-job-application-tracker";
export const repository = `taejunoh/${project}`;
export const canonicalHost = `${project}.vercel.app`;
export const scope = "taejunohs-projects";
const root = `https://github.com/${repository}`;
const validSha = value => typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
const validId = value => Number.isSafeInteger(value) && value > 0;
const check = (name, state, url, detail) => ({ name, state, url, detail });

// Keep independent evidence available when a provider is down. Only known labels,
// validated identifiers and constructed links may leave this module.
async function read(request) {
  try {
    return await request();
  } catch {
    return null;
  }
}

async function mainSha(github) {
  const ref = await github("git/ref/heads/main");
  if (ref?.ref !== "refs/heads/main" || !validSha(ref.object?.sha)) throw new Error("main unavailable");
  return ref.object.sha;
}

function actionState(item) {
  if (["queued", "in_progress", "waiting", "pending", "requested"].includes(item.status)) return "pending";
  if (item.status !== "completed") return "unverified";
  return ["success", "failure", "cancelled", "skipped", "timed_out", "action_required", "neutral", "stale"]
    .includes(item.conclusion) ? item.conclusion : "unverified";
}

async function workflow(github, sha, name, file, monitor = false) {
  // CI also supplies the previous push boundary for multi-commit path filtering.
  const query = file === "ci" ? "event=push&per_page=2"
    : `head_sha=${sha}&per_page=1${monitor ? "" : "&event=push"}`;
  const path = `actions/workflows/${file}.yml`;
  const data = await read(() => github(`${path}/runs?branch=main&${query}`));
  const runs = data?.workflow_runs;
  const result = check(name, "unverified", `${root}/${path}`);
  if (!Array.isArray(runs)) return { result };
  if (!runs.length) return { result: { ...result, state: data.total_count === 0 ? "missing" : "unverified" } };
  const matches = run => run?.head_branch === "main" && run.path === `.github/workflows/${file}.yml`
    && (monitor ? ["schedule", "workflow_dispatch"].includes(run.event) : run.event === "push")
    && validId(run.id) && validId(run.run_attempt);
  const [run, previous] = runs;
  if (!matches(run) || run.head_sha !== sha) return { result: { ...result, state: "mismatch" } };
  return {
    result: check(name, actionState(run), `${root}/actions/runs/${run.id}`),
    run,
    before: matches(previous) ? previous.head_sha : null,
  };
}

async function extensionJobs(github, run) {
  const firstName = "extension-e2e first";
  const latestName = "extension-e2e latest";
  if (!run) return [check(firstName, "unverified"), check(latestName, "unverified")];
  const base = `actions/runs/${run.id}`;
  const job = async (name, path, first) => {
    const data = await read(() => github(`${base}/${path}`));
    const jobs = data?.jobs;
    const matches = Array.isArray(jobs) && jobs.filter(item => item?.name === "extension-e2e");
    if (!matches || matches.length !== 1 || jobs.length !== data.total_count) {
      return check(name, "unverified", `${root}/${base}`);
    }
    const item = matches[0];
    if (item.run_id !== run.id || item.head_sha !== run.head_sha || !validId(item.id)
        || !validId(item.run_attempt) || item.run_attempt > (first ? 1 : run.run_attempt)) {
      return check(name, "mismatch");
    }
    return { ...check(name, actionState(item), `${root}/${base}/job/${item.id}`), attempt: item.run_attempt };
  };
  const first = await job(firstName, "attempts/1/jobs?per_page=100", true);
  // A failed-jobs-only rerun can leave a successful earlier job as the latest.
  const latest = run.run_attempt === 1 ? { ...first, name: latestName }
    : await job(latestName, "jobs?filter=latest&per_page=100", false);
  if (latest.state === "success" && first.state !== "success") {
    if (latest.attempt === 1) latest.state = "mismatch";
    else latest.detail = "(warning: first attempt did not pass)";
  }
  return [first, latest];
}

async function cloudflareCheck(github, sha, before, result) {
  // An actual push run always counts, including skipped or failed runs.
  if (result.state !== "missing") return result;
  const unknown = { ...result, state: "unverified", detail: "incomplete push diff" };
  if (!validSha(before) || before === sha) return unknown;
  const diff = await read(() => github(`compare/${before}...${sha}?per_page=1`));
  if (diff?.status !== "ahead" || diff.base_commit?.sha !== before || diff.merge_base_commit?.sha !== before
      || !validId(diff.total_commits) || diff.total_commits !== diff.ahead_by || diff.total_commits > 1000
      || !Array.isArray(diff.files)
      || !diff.files.length || diff.files.length >= 300) return unknown;
  const paths = [];
  for (const file of diff.files) {
    if (!file?.filename || typeof file.filename !== "string"
        || !["added", "removed", "modified", "renamed", "copied", "changed"].includes(file.status)) return unknown;
    paths.push(file.filename);
    if (file.status === "renamed") {
      if (!file.previous_filename || typeof file.previous_filename !== "string") return unknown;
      paths.push(file.previous_filename);
    }
  }
  return cloudflareApplies(paths) ? result : { ...result, state: "n/a", detail: "no matching paths" };
}

async function production(github, sha, inspectCanonical) {
  const [deployments, commit, canonical] = await Promise.all([
    read(() => github("deployments?environment=Production&per_page=1")),
    read(() => github(`commits/${sha}/status?per_page=100`)),
    read(inspectCanonical),
  ]);
  const deployment = check("Vercel Production", "unverified", `${root}/deployments`);
  const alias = check("Vercel canonical", "unverified", `https://${canonicalHost}`);
  const result = { deployment, alias };
  if (!Array.isArray(deployments)) return result;
  const [entry] = deployments;
  if (!entry) return { ...result, deployment: { ...deployment, state: "missing" } };
  if (entry.sha !== sha || entry.environment !== "Production" || entry.creator?.login !== "vercel[bot]"
      || !validId(entry.id)) return { ...result, deployment: { ...deployment, state: "mismatch" } };
  const statuses = await read(() => github(`deployments/${entry.id}/statuses?per_page=1`));
  const status = statuses?.[0];
  if (status?.creator?.login !== "vercel[bot]" || status.environment !== "Production") return result;
  if (status.state !== "success") {
    if (["failure", "error", "inactive"].includes(status.state)) deployment.state = status.state;
    if (["pending", "queued", "in_progress"].includes(status.state)) deployment.state = "pending";
    return result;
  }
  deployment.state = "success";
  result.readyAt = Date.parse(status.created_at);
  const context = Array.isArray(commit?.statuses) && commit.statuses.find(item => item?.context === "Vercel");
  if (!context || commit.sha !== sha || !canonical) return result;
  const id = canonical.id;
  if (typeof id !== "string" || !/^dpl_[a-zA-Z0-9]+$/.test(id)) return result;
  const dashboard = `https://vercel.com/${scope}/${project}/${id.slice(4)}`;
  if (canonical.target !== "production" || canonical.readyState !== "READY" || canonical.name !== project
      || !Array.isArray(canonical.aliases) || !canonical.aliases.includes(canonicalHost)
      || typeof canonical.url !== "string" || !canonical.url.endsWith(`-${scope}.vercel.app`)
      || ![`https://${canonical.url}`, `https://${canonical.url}/`].includes(status.target_url)
      || context.state !== "success" || context.target_url !== dashboard) {
    alias.state = "mismatch";
    return result;
  }
  deployment.url = dashboard;
  alias.state = "success";
  return result;
}

export async function verifyRelease({ github, inspectCanonical }) {
  const sha = await mainSha(github);
  const [ci, browser, docker, monitor, cloudflare, vercel] = await Promise.all([
    workflow(github, sha, "CI", "ci"),
    workflow(github, sha, "Browser-local tracker", "browser-local"),
    workflow(github, sha, "Fresh Docker onboarding", "onboarding"),
    workflow(github, sha, "Production monitor", "production-monitor", true),
    workflow(github, sha, "Cloudflare Pages", "cloudflare-browser-local"),
    production(github, sha, inspectCanonical),
  ]);
  const [[first, latest], pages] = await Promise.all([
    extensionJobs(github, ci.run),
    cloudflareCheck(github, sha, ci.before, cloudflare.result),
  ]);
  const finalSha = await read(() => mainSha(github));
  if (monitor.result.state === "success" && !(Date.parse(monitor.run.run_started_at) > vercel.readyAt)) {
    monitor.result.state = "unverified";
    monitor.result.detail = "requires a run after Vercel success";
  }
  const checks = [
    ci.result, first, latest, browser.result, docker.result, pages,
    vercel.deployment, vercel.alias, monitor.result,
  ];
  if (sha !== finalSha) checks.push(check("main", "unverified", undefined, "head changed or unavailable"));
  const ok = checks.every(item => item.state === "success" || item.state === "n/a"
    || (item === first && ["failure", "cancelled", "timed_out"].includes(first.state)));
  return { sha, checks, ok };
}

export function formatRelease({ sha, checks, ok }) {
  return [
    `main ${sha}  ${root}/commit/${sha}`,
    ...checks.map(({ name, state, attempt, url, detail }) =>
      [name, state, attempt && `attempt ${attempt}`, detail, url].filter(Boolean).join("  ")),
    ok ? "Release checks passed." : "Release checks incomplete or failed.",
  ].join("\n");
}
