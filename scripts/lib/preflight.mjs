import { execFileSync } from "node:child_process";
import { changeScope } from "./change-scope.mjs";

function git(args) {
  return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trimEnd();
}

export function changeSet(base = "origin/main") {
  const ref = git(["rev-parse", "--verify", "--end-of-options", base + "^{commit}"]);
  const ancestor = git(["merge-base", ref, "HEAD"]);
  const list = args => git(args).split("\0").filter(Boolean);
  // Both sides of renames matter. Include staged changes even if undone in the worktree.
  const names = ["diff", "--name-only", "--no-renames", "-z"];
  const paths = [...new Set([
    ...list([...names, ancestor, "HEAD"]),
    ...list([...names, "--cached", "HEAD"]),
    ...list(names),
    ...list(["ls-files", "-z", "--others", "--exclude-standard"]),
  ])];
  return { ancestor, paths };
}

export function planChecks(paths, chrome = false) {
  const scope = changeScope(paths);
  const checks = [
    ["audit", "npm", "run", "check:audit"],
    ["README and docs", "npm", "run", "test:ci", "--", "__tests__/docs"],
    ["CI contracts", "npm", "run", "test:ci", "--", "__tests__/ci"],
    ["audit policy", "npm", "run", "test:ci", "--", "__tests__/scripts/check-audit.test.ts"],
    ["local tools", "npm", "run", "test:local-tools"],
  ];
  if (scope.code) checks.push(["lint", "npm", "run", "lint"], ["typecheck", "npm", "run", "typecheck"]);
  if (scope.browser) checks.push(
    ["browser types", "npm", "--prefix", "browser-local", "run", "typecheck"],
    ["browser tests", "npm", "--prefix", "browser-local", "test"],
    ["browser UI", "npm", "run", "test:ci", "--", "__tests__/browser-local"],
    ["browser workspace", "npm", "run", "test:browser:workspace", ...(chrome ? ["--", "--chrome"] : [])],
  );
  if (scope.extension) checks.push(
    ["extension assets", "npm", "run", "check:extension"],
    ["extension tests", "npm", "run", "test:ci", "--", "__tests__/extension/", "__tests__/scripts/extension-e2e-support.test.ts"],
  );
  if (scope.server) checks.push(["server UI", "npm", "run", "test:ci", "--", "__tests__/components/"]);
  if (scope.full) checks.push(["diagnostic safety", "npm", "run", "test:diagnostic-safety"]);
  return checks;
}

export function replay() {
  const history = git(["log", "--first-parent", "--merges", "--format=%H %s", "origin/main"]);
  const rows = [];
  for (const line of history.split("\n")) {
    const match = /^([a-f0-9]{40}) Merge pull request #(5[5-9]|6[0-2]) /u.exec(line);
    if (!match) continue;
    const [, sha, pr] = match;
    const paths = git(["diff", "--name-only", "--no-renames", "-z", sha + "^1", sha]).split("\0").filter(Boolean);
    rows.push({ pr, ...changeScope(paths) });
  }
  if (rows.length !== 8) throw new Error("Incomplete merge history");
  return rows.reverse();
}
