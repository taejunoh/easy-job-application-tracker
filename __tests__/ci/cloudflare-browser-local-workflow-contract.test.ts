import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { parse } from "yaml";

const workflowPath = ".github/workflows/cloudflare-browser-local.yml";
const guide = "browser-local/README.md";
const workflow = parse(
  readFileSync(join(__dirname, "../..", workflowPath), "utf8"),
) as {
  on: { push: { paths: string[] } };
  jobs: { deploy: { if: string } };
};

// For each changed file, the last matching include or exclude wins.
function triggersPush(files: string[]) {
  return files.some((file) => {
    const match = workflow.on.push.paths.findLast((pattern) =>
      posix.matchesGlob(file, pattern.replace(/^!/u, "")),
    );
    return match !== undefined && !match.startsWith("!");
  });
}

describe("Cloudflare browser edition deployment", () => {
  it("allows only main pushes and manual deployment from main", () => {
    expect(workflow.on).toEqual({
      push: { branches: ["main"], paths: expect.any(Array) },
      workflow_dispatch: null,
    });
    expect(workflow.jobs.deploy.if).toBe("github.ref == 'refs/heads/main'");
  });

  it("skips the guide alone or alongside other documentation", () => {
    expect(triggersPush([guide])).toBe(false);
    expect(
      triggersPush([guide, "README.md", "docs/screenshots/README.md"]),
    ).toBe(false);
  });

  it.each([
    "browser-local/main.tsx",
    "browser-local/package-lock.json",
    "browser-local/static/icon.svg",
    "browser-local/static/README.md",
    "src/browser-local/ui/BrowserLocalApp.tsx",
    "src/lib/application-calendar.ts",
    "src/lib/keyword-matcher.ts",
    "src/app/fonts/IBM-Plex-Sans-LICENSE.txt",
    workflowPath,
  ])("deploys %s even when the guide also changes", (file) => {
    expect(triggersPush([file])).toBe(true);
    expect(triggersPush([file, guide])).toBe(true);
  });
});
