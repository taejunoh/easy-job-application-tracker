// Advisory only. Keep actual publishing separate from proposed optimizations.
export const cloudflarePaths = [
  "browser-local/**",
  "!browser-local/README.md",
  "src/browser-local/**",
  "src/lib/application-calendar.ts",
  "src/lib/keyword-matcher.ts",
  "src/app/fonts/IBM-Plex-Sans-LICENSE.txt",
  ".github/workflows/cloudflare-browser-local.yml",
];

export function cloudflareApplies(paths) {
  return paths.some(path => {
    const rule = cloudflarePaths.findLast(pattern => {
      const glob = pattern.replace(/^!/u, "");
      return glob.endsWith("/**") ? path.startsWith(glob.slice(0, -2)) : path === glob;
    });
    return rule !== undefined && !rule.startsWith("!");
  });
}

function area(path) {
  if (/(?:^|\/)(?:package(?:-lock)?\.json|\.npmrc|\.env.*|security|auth|credentials?)(?:[./_-]|$)/iu.test(path)) return "full";
  if (/^(?:README\.md|LICENSE|CONTRIBUTING\.md|browser-local\/README\.md|\.github\/(?:FUNDING\.yml|pull_request_template\.md|ISSUE_TEMPLATE\/[\w-]+\.ya?ml))$/u.test(path) ||
      /^docs\/.+\.(?:md|png|svg|csv)$/u.test(path)) return "docs";
  if (/^(?:__tests__\/docs\/)/u.test(path)) return "docs-tests";
  if (/^(?:src\/browser-local\/|browser-local\/|__tests__\/browser-local\/|scripts\/browser-workspace\.mjs$)/u.test(path)) return "browser";
  if (/^(?:extension\/|__tests__\/extension\/|(?:__tests__\/)?scripts\/extension-e2e|scripts\/lib\/(?:pair-from-popup\.js|e2e-diagnostics\.mjs)$)/u.test(path)) return "extension";
  if (/^(?:src\/components\/|src\/app\/|__tests__\/components\/)/u.test(path) &&
      !cloudflareApplies([path]) && !/(?:api\/|auth|security|extension|connect)/iu.test(path)) return "server";
  return "full";
}

export function changeScope(paths) {
  const areas = new Set(paths.map(area));
  if (!paths.length) areas.add("full");
  const full = areas.has("full");
  const browser = full || areas.has("browser");
  const server = full || areas.has("server");
  const extension = full || areas.has("extension");
  const code = browser || server || extension;
  return {
    areas: [...areas].sort(), browser, server, extension, full, code,
    cloudflare: cloudflareApplies(paths),
    // Test files still require tests but don't change the published bundle.
    proposedCloudflare: full || paths.some(p => area(p) === "browser" &&
      /^(?:src\/browser-local\/|browser-local\/(?!tests\/))/u.test(p)),
    proposedVercel: server || paths.some(p => p.startsWith("extension/")),
  };
}
