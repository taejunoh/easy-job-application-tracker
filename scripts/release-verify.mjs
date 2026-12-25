import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  canonicalHost,
  formatRelease,
  repository,
  scope,
  verifyRelease,
} from "./lib/release-verify.mjs";

const execute = promisify(execFile);

async function readJson(command, args) {
  // Never pass credentials on the command line or forward provider output/errors.
  const { stdout } = await execute(command, args, {
    timeout: 30_000,
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, GH_PROMPT_DISABLED: "1", VERCEL_TELEMETRY_DISABLED: "1", CI: "1" },
  });
  return JSON.parse(stdout);
}

if (process.argv.length !== 2) {
  console.error("Usage: node scripts/release-verify.mjs");
  process.exitCode = 1;
} else {
  try {
    const report = await verifyRelease({
      github: path => readJson("gh", [
        "api", "--hostname", "github.com", "--method", "GET", `repos/${repository}/${path}`,
      ]),
      inspectCanonical: () => readJson("vercel", [
        "inspect", `https://${canonicalHost}`, "--scope", scope, "--format=json", "--no-color",
      ]),
    });
    console.log(formatRelease(report));
    if (!report.ok) process.exitCode = 1;
  } catch {
    console.error("Release unverified. Check GitHub CLI access to main and retry.");
    process.exitCode = 1;
  }
}
