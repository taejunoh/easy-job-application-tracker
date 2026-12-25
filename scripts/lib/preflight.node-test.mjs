import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "yaml";
import { changeScope, cloudflarePaths, cloudflareApplies } from "./change-scope.mjs";
import { planChecks } from "./preflight.mjs";

test("path model follows the deployed workflow including exclusions", () => {
  const workflow = parse(readFileSync(".github/workflows/cloudflare-browser-local.yml", "utf8"));
  assert.deepEqual(cloudflarePaths, workflow.on.push.paths);
  assert.equal(cloudflareApplies(["browser-local/README.md"]), false);
  assert.equal(cloudflareApplies(["browser-local/README.md", "browser-local/tests/csv.test.mjs"]), true);
  assert.equal(cloudflareApplies(["src/lib/keyword-matcher.ts"]), true);
  assert.equal(cloudflareApplies(["browser-local-other/index.ts"]), false);
});

test("replay samples distinguish current publish paths from proposed work", () => {
  const samples = [
    ["docs/operations/design-workflow.md", false],
    [".github/workflows/cloudflare-browser-local.yml", true],
    [".github/workflows/ci.yml", false],
    ["scripts/extension-e2e.mjs", false],
    ["package-lock.json", false],
    [".github/FUNDING.yml", false],
    ["browser-local/tests/csv.test.mjs", true],
    ["src/browser-local/ui/demo.ts", true],
  ];
  for (const [path, expected] of samples) assert.equal(changeScope([path]).cloudflare, expected);
  const scope = changeScope(["README.md", "browser-local/tests/csv.test.mjs"]);
  assert.ok(scope.browser && !scope.proposedCloudflare);
});

test("always include audit, docs and CI contracts, then union affected checks", () => {
  const names = paths => planChecks(paths).map(([name]) => name);
  const docs = names([".github/FUNDING.yml"]);
  for (const check of ["audit", "README and docs", "CI contracts"]) assert.ok(docs.includes(check));
  assert.ok(!docs.includes("browser workspace"));
  const mixed = names(["src/app/page.tsx", "extension/background.js", "browser-local/index.html"]);
  for (const check of ["extension tests", "browser workspace", "server UI"]) assert.ok(mixed.includes(check));
  for (const paths of [[], ["unknown"], ["extension/auth.js"], ["browser-local/security/config.ts"], ["src/lib/security.ts"], ["browser-local/package-lock.json"]]) {
    assert.ok(changeScope(paths).full);
  }
});
