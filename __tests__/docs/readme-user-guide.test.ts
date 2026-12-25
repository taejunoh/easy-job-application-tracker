import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const root = join(__dirname, "../..");

const setupImages = [
  "06-chrome-load-unpacked.png",
  "07-extension-connect.png",
  "08-extension-connected.png",
];

const setupImageDimensions = new Map([
  ["06-chrome-load-unpacked.png", { width: 1280, height: 720 }],
  ["07-extension-connect.png", { width: 320, height: 210 }],
  ["08-extension-connected.png", { width: 320, height: 210 }],
]);

const setupCaptureFunctions = [
  "captureChromeLoadUnpacked",
  "captureExtensionConnect",
  "captureExtensionConnected",
];

const documentedPlaceholderTokens = new Set([
  "<second-generated-secret>",
  "<access-token>",
  "REPLACE_WITH_GENERATED_TOKEN",
  "YOUR_ACCESS_TOKEN",
  "TEST_ONLY_ACCESS_TOKEN",
  "ci-access-token-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
]);

function isAllowedDocumentedTokenLiteral(value: string) {
  return (
    value.length === 0 ||
    documentedPlaceholderTokens.has(value) ||
    /^<[a-z0-9]+(?:-[a-z0-9]+)*>$/iu.test(value) ||
    /^(?:test-only|test_only)(?:[-_][a-z0-9]+)*[-_]token(?:[-_][a-z0-9]+)*$/iu.test(
      value,
    )
  );
}

function isSafeDocumentedTokenExpression(expression: string) {
  const normalizedExpression = expression.trim();

  if (normalizedExpression.length === 0) {
    return true;
  }

  const literal = normalizedExpression.match(
    /^(?:"([^"\r\n]*)"|'([^'\r\n]*)'|([^\s`#;$()\r\n]+))$/u,
  );
  const literalValue =
    literal?.[1] ?? literal?.[2] ?? literal?.[3];

  return (
    literalValue !== undefined &&
    isAllowedDocumentedTokenLiteral(literalValue)
  );
}

function readDocumentedTokenAssignments(markdown: string) {
  return markdown.split(/\r?\n/u).flatMap((line) => {
    const assignment = line.match(/\bAPP_ACCESS_TOKEN\s*=\s*(.*)$/u);

    if (!assignment) {
      return [];
    }

    return [
      {
        assignment: assignment[0],
        expression: (assignment[1] ?? "").trim(),
      },
    ];
  });
}

function readRequiredSetupSource(relativePath: string) {
  const sourcePath = join(root, relativePath);

  if (!existsSync(sourcePath)) {
    throw new Error(`Missing required setup visual source: ${relativePath}`);
  }

  return readFileSync(sourcePath, "utf8");
}

function readRequiredTopLevelFunction(source: string, functionName: string) {
  const signature = `async function ${functionName}(`;
  const functionStart = source.indexOf(signature);

  if (functionStart === -1) {
    throw new Error(`Missing required setup capture function: ${functionName}`);
  }

  const remainingSource = source.slice(functionStart + signature.length);
  const nextFunctionOffset = remainingSource.search(/^async function \w+\(/mu);
  const functionEnd =
    nextFunctionOffset === -1
      ? source.length
      : functionStart + signature.length + nextFunctionOffset;

  return source.slice(functionStart, functionEnd);
}

function missingGuideFiles(guide: string, markdown: string) {
  const missing = [];
  const links = /\]\(<?([^\s)>]+)>?|(?:src|href)=["']([^"']+)["']/gu;
  for (const match of markdown.matchAll(links)) {
    const path = (match[1] ?? match[2]).split(/[?#]/u)[0];
    if (!path || /^(?:[a-z]+:|\/\/)/iu.test(path)) continue;
    const target = resolve(root, dirname(guide), decodeURIComponent(path));
    if (relative(root, target).startsWith("..") || !existsSync(target)) missing.push(path);
  }
  return missing;
}

test.each(["README.md", "browser-local/README.md"])("%s links to existing local files", guide => {
  expect(missingGuideFiles(guide, readFileSync(join(root, guide), "utf8"))).toEqual([]);
});

test("detects broken Markdown and HTML destinations without fetching external links", () => {
  expect(missingGuideFiles("README.md", '[a](missing.md#intro) <img src="missing.png"> [b](https://example.org)'))
    .toEqual(["missing.md", "missing.png"]);
});

describe("task-first README user guide", () => {
  test("keeps repository actions linked to their buttons, forms and guides", () => {
    const guide = readFileSync(join(root, "README.md"), "utf8");
    for (const [button, destination] of Object.entries({
      open: "https://easy-job-application-tracker.pages.dev/",
      guide: "browser-local/README.md",
      demo: "https://easy-job-application-tracker.pages.dev/?demo=1",
      sponsor: "https://github.com/sponsors/taejunoh",
    })) {
      const image = `docs/buttons/${button}.svg`;
      expect(guide).toContain(`<a href="${destination}"><img src="${image}" alt="`);
      expect(existsSync(join(root, image))).toBe(true);
    }
    for (const name of ["bug.yml", "feature.yml"]) {
      expect(guide).toContain(`/issues/new?template=${name}`);
      expect(existsSync(join(root, ".github/ISSUE_TEMPLATE", name))).toBe(true);
    }
    for (const path of ["docs/privacy.md", "docs/templates/applications.csv", "CONTRIBUTING.md"]) {
      expect(guide).toContain(`](${path})`);
      expect(existsSync(join(root, path))).toBe(true);
    }
  });

  const browserScreenshots = [
    "browser-edition-applications.png",
    "browser-edition-editor.png",
  ];

  test.each([
    {
      guide: "README.md",
      prefix: "docs/screenshots/",
      required: [...browserScreenshots, "02-applications-workspace.png"],
    },
    {
      guide: "browser-local/README.md",
      prefix: "../docs/screenshots/",
      required: [...browserScreenshots, "browser-edition-demo.png"],
    },
  ])("$guide embeds the expected screenshots and resolves every image", ({
    guide,
    prefix,
    required,
  }) => {
    const markdown = readFileSync(join(root, guide), "utf8");
    const images = Array.from(
      markdown.matchAll(/!\[([^\]\n]*)\]\(([^)\n]*)\)/gu),
      ([, alt, path]) => ({ alt, path }),
    );

    expect(images.map(({ path }) => path)).toEqual(
      expect.arrayContaining(required.map((name) => prefix + name)),
    );
    for (const { alt, path } of images) {
      expect(alt.trim()).not.toBe("");
      expect(path.startsWith(prefix)).toBe(true);
      expect(path.slice(prefix.length)).toMatch(/^[a-zA-Z0-9_-]+[.]png$/u);
      expect(readFileSync(join(root, dirname(guide), path)).length).toBeGreaterThan(0);
    }
  });

  test("provides reproducible privacy-safe setup visuals", () => {
    const scripts = (JSON.parse(
      readFileSync(join(root, "package.json"), "utf8"),
    ) as { scripts: Record<string, string> }).scripts;
    const generator = readFileSync(
      join(root, "scripts/screenshots.mjs"),
      "utf8",
    );
    const workflow = readFileSync(
      join(root, "scripts/screenshot-workflow.mjs"),
      "utf8",
    );
    const screenshotDocs = readFileSync(
      join(root, "docs/screenshots/README.md"),
      "utf8",
    );
    const popupSource = readFileSync(
      join(root, "extension/popup.html"),
      "utf8",
    );

    expect(scripts["screenshots:setup"]).toBe(
      "node scripts/screenshots.mjs --setup-only",
    );
    expect(generator).toContain('process.argv.includes("--setup-only")');
    expect(generator).toMatch(
      /const\s+SETUP_ONLY\s*=\s*process\.argv\.includes\("--setup-only"\);?/u,
    );
    for (const captureFunction of setupCaptureFunctions) {
      expect(generator).toContain(`await ${captureFunction}(context);`);
    }

    const chromeExtensionsSetup = readRequiredSetupSource(
      "scripts/chrome-extensions-setup.html",
    );
    const fixtureSource = readRequiredSetupSource(
      "scripts/screenshot-fixtures.mjs",
    );
    const popupConnectionFixture = fixtureSource.match(
      /export\s+const\s+popupConnectionFixture\s*=\s*\{[\s\S]*?^\s*\};/mu,
    );
    expect(popupConnectionFixture).not.toBeNull();
    expect(popupConnectionFixture?.[0]).toContain(
      'maskedToken: "••••••••••••••••••••••••••••••••"',
    );
    expect(popupConnectionFixture?.[0]).toContain(
      'disconnectedStatus: "Disconnected — enter a pairing code to connect."',
    );
    expect(generator).toContain("connectBtn.disabled = false;");
    expect(chromeExtensionsSetup).toMatch(
      /<p class="description">\s*Extract job posting data and send it to JobTracker\s*<\/p>/u,
    );

    const setupGeneratorSource = setupCaptureFunctions
      .map((functionName) =>
        readRequiredTopLevelFunction(generator, functionName),
      )
      .join("\n");
    const setupPrivacySources = [
      chromeExtensionsSetup,
      popupConnectionFixture?.[0] ?? "",
      setupGeneratorSource,
    ].join("\n");
    const broaderSources = [
      generator,
      workflow,
      chromeExtensionsSetup,
      fixtureSource,
      popupSource,
    ].join("\n");
    const localOrigin = "http://localhost:3000";
    const syntheticExtensionId = "abcdefghijklmnopabcdefghijklmnop";

    expect(chromeExtensionsSetup).toContain(
      "Instructional view — synthetic data",
    );
    expect(setupPrivacySources).toContain(localOrigin);
    expect(setupPrivacySources).toContain(syntheticExtensionId);

    const setupOrigins =
      setupPrivacySources.match(/https?:\/\/[^/\s"'`<>),;]+/gu) ?? [];
    expect([...new Set(setupOrigins)]).toEqual([localOrigin]);

    const extensionIds = setupPrivacySources.match(/\b[a-p]{32}\b/gu) ?? [];
    expect([...new Set(extensionIds)]).toEqual([syntheticExtensionId]);

    for (const forbiddenText of [
      "easy-job-application-tracker.vercel.app",
      "gihbagcjnmkhkekjkbfjhcbddnamaiap",
      "Bearer ",
      "/Users/",
    ]) {
      expect(broaderSources).not.toContain(forbiddenText);
    }
    expect(setupPrivacySources).not.toMatch(
      /\b(?:browser|avatar|profile)[-_ ]?(?:id|name|path|token|url)\b/iu,
    );

    for (const setupImage of setupImages) {
      const setupImagePath = join(root, "docs/screenshots", setupImage);

      expect(existsSync(setupImagePath)).toBe(true);
      const setupImageBytes = readFileSync(setupImagePath);
      expect(setupImageBytes.subarray(0, 8).toString("hex")).toBe(
        "89504e470d0a1a0a",
      );
      expect(setupImageBytes.length).toBeGreaterThan(5_000);
      expect(setupImageBytes.readUInt32BE(8)).toBe(13);
      expect(setupImageBytes.subarray(12, 16).toString("ascii")).toBe(
        "IHDR",
      );
      const expectedDimensions = setupImageDimensions.get(setupImage);
      expect(setupImageBytes.readUInt32BE(16)).toBe(
        expectedDimensions?.width,
      );
      expect(setupImageBytes.readUInt32BE(20)).toBe(
        expectedDimensions?.height,
      );
      expect(setupImageBytes.subarray(-12).toString("hex")).toBe(
        "0000000049454e44ae426082",
      );
      expect(generator).toContain(setupImage);
      expect(screenshotDocs).toContain(setupImage);
    }

    expect(screenshotDocs).toContain("npm run screenshots:setup");
    expect(screenshotDocs).toContain("synthetic");
    expect(screenshotDocs).toMatch(/authenticates? (?:its |the )?local browser session/iu);
    expect(screenshotDocs).toContain("separate network-blocked browser context");
    expect(generator).not.toContain(
      "easy-job-application-tracker.vercel.app",
    );
  });

  test("allows only synthetic access-token assignments", () => {
    const cases = [
      { expression: '"<second-generated-secret>"', safe: true },
      { expression: '"<access-token>"', safe: true },
      { expression: "REPLACE_WITH_GENERATED_TOKEN", safe: true },
      { expression: '"YOUR_ACCESS_TOKEN"', safe: true },
      { expression: "TEST_ONLY_ACCESS_TOKEN", safe: true },
      { expression: '"test-only-access-token-fixture"', safe: true },
      { expression: '"test_only_access_token_fixture"', safe: true },
      {
        expression:
          '"ci-access-token-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"',
        safe: true,
      },
      { expression: '""', safe: true },
      {
        expression:
          '"$(node -e \'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64url"))\')"',
        safe: false,
      },
      {
        expression:
          '"generated-prod-token-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"',
        safe: false,
      },
      { expression: '"prod-secret-test-only-abc123"', safe: false },
      { expression: '"prod_secret_test_only_abc123"', safe: false },
      { expression: '"fixed-test-only-access-token"', safe: false },
      {
        expression: '"GENERATE_WITH_OPENSSL_RAND_BASE64_32"',
        safe: false,
      },
      { expression: '"$(openssl rand -base64 32)"', safe: false },
      { expression: '"$(curl https://example.com/token)"', safe: false },
    ];

    for (const { expression, safe } of cases) {
      expect({
        expression,
        safe: isSafeDocumentedTokenExpression(expression),
      }).toEqual({ expression, safe });
    }
  });

  test("guides a new user from local server setup to the first saved job", () => {
    const readme = readFileSync(join(root, "README.md"), "utf8");
    const manual = readFileSync(join(root, "docs/setup/manual.md"), "utf8");
    const requiredText = [
      "private, self-hosted web app",
      "one person",
      "Git",
      ">=22.23.4 <23",
      "Docker Compose",
      "daemon running",
      "npm run setup",
      "applies migrations",
      "does not require `npm ci`",
      "http://127.0.0.1:3000",
      "npm run local:token",
      "local `/connect` page",
      "Never put it in the extension",
      "Title, company, and job URL are required",
      "Save Application",
      "Applications",
      "Drafts survive navigation",
      "not a browser refresh",
      ".jobtracker/local.env",
      "Docker-managed PostgreSQL volume",
      "npm run local:stop",
      "npm run local:start",
      "ENCRYPTION_SECRET",
      "without that exact secret",
      "Do not delete either",
      "web app works without Chrome or the extension",
      "chrome://extensions",
      "Load unpacked",
      "npm run local:extension",
      "Settings → Chrome extension installations",
      "ten minutes",
      "can be used once",
      "OpenAI, Google Gemini, or Anthropic",
      "metadata extraction does not require an AI key",
      "Paste Text",
      "saved provider API key",
      "PDF or TXT resume",
      "off by default",
      "768px",
      "docs/setup/manual.md",
      "docs/setup/deployment.md",
      "docs/operations/production-runbook.md",
      "MIT",
    ];

    expect(readme).not.toContain("GENERATE_WITH_OPENSSL_RAND_BASE64_32");
    expect(readme).not.toContain(
      "Paste the value of `APP_ACCESS_TOKEN` into **Access Token**",
    );

    const unsafeTokenAssignments = readDocumentedTokenAssignments(
      `${readme}\n${manual}`,
    ).filter(
      ({ expression }) => !isSafeDocumentedTokenExpression(expression),
    );

    expect(unsafeTokenAssignments).toEqual([]);

    expect(requiredText.filter((text) => !readme.includes(text))).toEqual([]);
    const signIn = readme.indexOf("local `/connect` page");
    const firstSave = readme.indexOf("## Save your first application");
    const optionalExtension = readme.indexOf("## Optional: Chrome extension");
    expect(signIn).toBeGreaterThan(readme.indexOf("npm run setup"));
    expect(firstSave).toBeGreaterThan(signIn);
    expect(optionalExtension).toBeGreaterThan(firstSave);
    expect(readme).toContain("Approve Chrome's server-origin permission prompt");
    expect(readme).not.toContain(
      "Site Access permission request for the current job site",
    );
    expect(readme).toContain("does not overwrite existing credentials");
    expect(manual).toContain("fs.constants.COPYFILE_EXCL");
    expect(manual).toContain("placeholder values copied from `.env.example` are intentionally rejected");
    expect(manual).toContain(
      "npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code",
    );
    for (const command of ["createdb jobtracker", "npx prisma validate", "npx prisma generate", "npx prisma migrate deploy"]) {
      expect(manual).toContain(command);
    }
    expect(manual).not.toContain("createdb <db-name>");
    expect(manual).toContain("../screenshots/README.md");
  });

  test("documents final-review operational accuracy corrections", () => {
    const manual = readFileSync(join(root, "docs/setup/manual.md"), "utf8");

    expect(manual).not.toContain("API key and model settings");
    expect(manual).toContain("Provider models are selected internally");
    expect(manual).toMatch(/Percent-encode reserved characters in database URL components/iu);
    expect(manual).toContain(
      "Some Chrome versions may retain a previously requested server origin",
    );
    expect(manual).toContain(
      "The popup cleanup warning and the server-origin permission toggle are authoritative",
    );
    expect(manual).toContain("npm run check:audit");
    expect(manual).toContain(
      "CI enforces the dependency-audit policy",
    );
  });

  test("summarizes the staged two-gate Production rollout", () => {
    const deployment = readFileSync(join(root, "docs/setup/deployment.md"), "utf8").replace(
      /\s+/gu,
      " ",
    );

    for (const requiredText of [
      "APPLICATION_IDENTITY_WRITES_ENABLED",
      "APPLICATION_WRITES_ENABLED",
      "server-only",
      "missing value defaults closed",
      "invalid value",
      "Production must set both gates explicitly",
      "identity=0,writes=1",
      "identity=1,writes=0",
      "identity=1,writes=1",
      "Production candidate",
      "Ready",
      "exact intended Git SHA",
      "no canonical alias",
      "while unpaused",
      "2 × maxDuration",
      "at least 60 seconds",
      "authenticated negative probe",
      "503 DEPLOYMENT_PAUSED",
      "without redeploying",
      "all eight persistent mutations",
      "Settings GET does not create a row",
      "lastUsedAt/updatedAt",
      "smoke",
      "bounded cleanup",
      "external writers are resumed last",
      "rollback target",
    ]) {
      expect(deployment).toContain(requiredText);
    }
    expect(deployment).not.toMatch(
      /(?:build|deploy|deployment|promotion)[^.]{0,100}(?:while|remains) Vercel (?:was|remains) paused/iu,
    );
  });

  test("keeps the Production identity summary factual and requirement-scoped", () => {
    const deployment = readFileSync(join(root, "docs/setup/deployment.md"), "utf8");
    const start = deployment.indexOf("## Production identity maintenance overview");
    const end = deployment.indexOf("\n## ", start + 1);
    const section = deployment
      .slice(start, end === -1 ? deployment.length : end)
      .replace(/\s+/gu, " ");
    const sentences = section.split(/(?<=[.!?])\s+/u);

    expect(start).toBeGreaterThanOrEqual(0);
    expect(section).toMatch(
      /design and operator-state summary; it does not assert that the\s+production rollout has occurred/iu,
    );
    expect(section).toContain(
      "owns the real procedure and evidence",
    );

    for (const requiredPhrase of [
      "identity=0,writes=1",
      "identity=1,writes=0",
      "identity=1,writes=1",
      "exact intended Git SHA",
      "no canonical alias",
      "all eight persistent mutations",
      "Settings GET does not create a row",
      "lastUsedAt/updatedAt",
      "503 DEPLOYMENT_PAUSED",
      "numeric `PREPARE_RUN_ID`",
      "external writers are resumed last",
      "rollback target",
    ]) {
      const sentence = sentences.find((candidate) =>
        candidate.includes(requiredPhrase),
      );
      expect(sentence).toBeDefined();
      expect(sentence).toMatch(
        /\b(?:requires|required|must|may|permitted|acceptance|forbidden|allowed)\b/iu,
      );
    }

    for (const forbiddenCompletionClaim of [
      /\bhistorical evidence began\b/iu,
      /\brecorded Stage [12] evidence showed\b/iu,
      /\b(?:the )?(?:exact )?fixtures proved\b/iu,
      /\b(?:the )?(?:identity )?backfill (?:was )?prepared,[^.]{0,120}\bapplied\b/iu,
      /\bthe promotion occurred\b/iu,
      /\bcleanup (?:deleted|consumed|revoked)\b/iu,
      /\b(?:prepare and apply|workflows?) were dispatched\b/iu,
      /\b(?:shortcut|shortcuts) was used\b/iu,
    ]) {
      expect(section).not.toMatch(forbiddenCompletionClaim);
    }
  });

  test("keeps the Stage 1 promotion, drain, and probe order explicit", () => {
    const deployment = readFileSync(join(root, "docs/setup/deployment.md"), "utf8");
    const start = deployment.indexOf("## Production identity maintenance overview");
    const end = deployment.indexOf("\n## ", start + 1);
    const section = deployment
      .slice(start, end === -1 ? deployment.length : end)
      .replace(/\s+/gu, " ");
    const promotion = section.indexOf("promote only while unpaused");
    const drain = section.indexOf("post-promotion acceptance gate");
    const probe = section.indexOf("post-drain authenticated negative probe");

    expect(promotion).toBeGreaterThanOrEqual(0);
    expect(drain).toBeGreaterThan(promotion);
    expect(probe).toBeGreaterThan(drain);
    expect(section.slice(drain, probe)).toContain("bounded drain");
    expect(section.slice(probe)).toContain("all eight persistent mutations");
    expect(section.slice(probe)).toContain("503 writes_stopped");
  });
});
