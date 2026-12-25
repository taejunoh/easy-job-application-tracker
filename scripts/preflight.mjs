import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { changeScope } from "./lib/change-scope.mjs";
import { changeSet, planChecks, replay } from "./lib/preflight.mjs";

function describe(scope) {
  const yn = flag => flag ? "yes" : "no";
  console.log(scope.areas.join("+"), "Cloudflare path match", yn(scope.cloudflare),
    "| suggested Cloudflare", yn(scope.proposedCloudflare), "Vercel", yn(scope.proposedVercel),
    "extension E2E", yn(scope.extension), "Docker", yn(scope.server));
}

function run([name, command, ...args]) {
  let state;
  if ((command === "npm" && name !== "audit" && !existsSync("node_modules/.bin/jest")) ||
      (name.startsWith("browser") && !existsSync("browser-local/node_modules/.bin/vite"))) {
    state = "NOT RUN (dependencies missing)";
  } else if (name === "typecheck" && !existsSync("node_modules/.prisma/client/index.d.ts")) {
    state = "NOT RUN (generate Prisma Client first)";
  } else {
    console.log("Running", name);
    // Do not forward provider output, environment values or test fixture data.
    const result = spawnSync(command, args, { stdio: "ignore", timeout: 300000 });
    state = result.error?.code === "ENOENT" ? "NOT RUN (command missing)" :
      result.error?.code === "ETIMEDOUT" ? "FAIL (timeout)" :
      result.status === 0 ? "PASS" : "FAIL";
  }
  console.log(state, name, ...(state === "PASS" ? [] : [command, ...args].join(" ")));
  if (state !== "PASS") process.exitCode = 1;
  return state === "PASS";
}

function main(args) {
  if (args.some(arg => !["--chrome", "--plan", "--replay"].includes(arg))) {
    throw new Error("Unsupported flag");
  }
  console.log("Advisory only. No CI or deployment settings change.");
  if (args.includes("--replay")) {
    for (const row of replay()) {
      process.stdout.write("#" + row.pr + " ");
      describe(row);
    }
    return;
  }
  const { paths, ancestor } = changeSet();
  console.log(paths.length, "changed paths since", ancestor.slice(0, 10));
  describe(changeScope(paths));
  const checks = planChecks(paths, args.includes("--chrome"));
  const workspace = ["workspace", "node", "scripts/check-workspace.mjs"];
  const format = [
    ["branch whitespace", "git", "diff", "--check", ancestor, "HEAD"],
    ["staged whitespace", "git", "diff", "--check", "--cached"],
    ["working whitespace", "git", "diff", "--check"],
  ];
  if (args.includes("--plan")) {
    for (const [name] of [workspace, ...format, ...checks]) console.log("PLANNED", name);
    return;
  }
  if (!run(workspace)) {
    console.error("Remaining checks NOT RUN. Verify local paths and disk capacity first.");
    return;
  }
  for (const check of [...format, ...checks]) run(check);
}

try {
  main(process.argv.slice(2));
} catch {
  console.error("Preflight incomplete. Check flags and local origin/main history.");
  process.exitCode = 1;
}
