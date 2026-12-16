import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import "../browser-local/prepare-assets.mjs";

const root = fileURLToPath(new URL("../browser-local/", import.meta.url));
const requireBrowser = createRequire(new URL("../browser-local/package.json", import.meta.url));
const { createServer, normalizePath } = requireBrowser("vite");
const source = normalizePath(fileURLToPath(new URL("../src/browser-local/", import.meta.url)));
const widths = [1440, 1280, 1152, 1100, 1099, 800, 390];
const samples = [
  ["Northstar", "Senior Product Designer", "Interview", "New York, NY", "Hybrid", 11, "Portfolio review", 14],
  ["Initech", "Staff Engineer", "Applied", "Austin, TX", "Onsite", 10],
  ["Globex", "Full Stack Developer", "Applied", "Remote (US)", "Remote", 9, "Send follow-up email", 12],
  ["Acme Labs", "Design Systems Lead", "Offer", "Seattle, WA", "Hybrid", 8, "Review offer", 16],
  ["Meridian", "UX Researcher", "Applied", "Chicago, IL", "Remote", 7],
  ["Hooli", "Platform Engineer", "Interview", "Palo Alto, CA", "Hybrid", 4, "Meet the team", 18],
  ["Pied Piper", "Frontend Engineer", "Rejected", "Boston, MA", "Onsite", 2],
  ["Vandelay Industries", "Product Designer", "Saved", "New York, NY", "Hybrid", null],
];

async function seed(page, count, useSamples = false) {
  await page.evaluate(async ({ source, samples, count, useSamples }) => {
    const { createLocalTrackerStorage } = await import(`/@fs/${source}storage/index.ts`);
    const { setLastBackupAt } = await import(`/@fs/${source}ui/persistence.ts`);
    const db = createLocalTrackerStorage();
    const date = day => day ? "2026-12-" + String(day).padStart(2, "0") : null;
    for (let i = 0; i < count; i++) {
      const [company, jobTitle, status, location, jobType, applied, nextStep, due] =
        useSamples ? samples[i] : [
          i ? `Company ${i}` : "W".repeat(256), i ? "Designer" : "T".repeat(256),
          "Interview", "New York, NY", "Hybrid", 11, "Review portfolio", 14,
        ];
      await db.createApplication({
        company, jobTitle, status, location, jobType, url: "",
        appliedDate: date(applied), nextStep: nextStep ?? null, nextStepDate: date(due),
      });
    }
    setLastBackupAt(new Date("2026-12-12T14:00:00Z"));
  }, { source, samples, count, useSamples });
  await page.reload();
  await page.locator(".bl-record-link").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.locator(".bl-record-link").count(), count);
}

async function capture(page) {
  await seed(page, samples.length, true);
  await page.getByRole("button", { name: "Hide agenda" }).waitFor();
  const save = name => page.screenshot({
    path: `docs/screenshots/browser-edition-${name}.png`, animations: "disabled",
  });
  await save("applications");
  await page.getByRole("button", { name: "Northstar Senior Product Designer", exact: true }).click();
  await page.getByRole("button", { name: "Save changes" }).waitFor();
  await page.mouse.move(5, 5);
  await save("editor");
  await page.goto(new URL("/?demo=1", page.url()).href);
  await page.locator(".bl-record-link").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  await save("demo");
}

async function checkLayout(page, count) {
  await seed(page, count);
  const search = page.getByRole("searchbox");
  const link = page.locator(".bl-record-link").filter({ hasText: "W".repeat(256) });
  for (const width of widths) {
    console.log(`Checking ${count} records at ${width}px`);
    await page.setViewportSize({ width, height: 940 });
    const wide = width >= 1100;
    await page.locator(`.bl-workspace[data-wide="${wide}"]`).waitFor();
    if (!wide) await page.locator(".bl-agenda-toggle").click();
    await page.locator(".bl-agenda-item").first().waitFor();
    assert.equal(await page.locator(".bl-agenda-item").count(), count);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (!wide) await page.locator(".bl-agenda-toggle").click();

    const row = page.getByRole("row").filter({ has: link });
    assert.ok(await row.evaluate(element => {
      const status = element.querySelector(".bl-chip-select");
      const box = status.getBoundingClientRect();
      const cell = status.closest("td").getBoundingClientRect();
      return box.left >= cell.left - 1 && box.right <= cell.right + 1 &&
        [...element.querySelectorAll(".bl-record-link strong, .bl-record-link span")].every(
          text => text.scrollWidth <= text.clientWidth + 1 && text.scrollHeight <= text.clientHeight + 1
        );
    }), "Long names or status overflow their cells");
    await search.fill("no-such-record");
    await page.getByText("No matching applications").waitFor();
    await search.clear();
    await link.focus();
    await link.press("Enter");
    await page.locator(`dialog[open][data-docked="${wide}"]`).waitFor();
    if (wide) {
      const table = await page.locator(".bl-table-wrap").boundingBox();
      const editor = await page.getByRole("dialog").boundingBox();
      assert.ok(table.x + table.width <= editor.x + 1, "Editor overlaps the list");
    }
    const save = page.getByRole("button", { name: "Save changes" });
    await save.click({ trial: true });
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement.matches(".bl-record-link"));
  }
}

async function checkDraft(page) {
  await page.locator(".bl-record-link").click();
  const title = page.getByRole("textbox", { name: "Job title" });
  await title.fill("Unsaved design lead");
  for (const width of [1100, 1099, 1440]) {
    await page.setViewportSize({ width, height: 940 });
    await page.locator(`dialog[open][data-docked="${width >= 1100}"]`).waitFor();
    assert.equal(await title.inputValue(), "Unsaved design lead");
  }
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.reload();
  await page.locator(".bl-record-link").getByText("Unsaved design lead").waitFor();
}

async function checkDemo(page, origin) {
  const sample = page.locator(".bl-record-link").filter({ hasText: "Juniper Harbor" });
  const button = name => page.getByRole("button", { name, exact: true });
  const trackerSnapshot = () => page.evaluate(async source => {
    const { createLocalTrackerStorage } = await import(`/@fs/${source}storage/index.ts`);
    const storage = createLocalTrackerStorage();
    return {
      records: await storage.listApplications(),
      settings: await storage.getSettings(),
      preferences: { ...localStorage },
    };
  }, source);
  const before = await trackerSnapshot();
  await page.goto(origin + "/?demo=1#backup");
  await sample.waitFor();
  assert.equal(await page.locator(".bl-record-link").count(), 8);
  assert.equal(await page.getByRole("link", { name: "Backup" }).count(), 0);
  await button("Board").click();
  await page.locator(".bl-board").waitFor();
  await button("Calendar").click();
  await page.locator(".bl-calendar").waitFor();
  await button("List").click();
  const status = page.getByLabel("Status for Juniper Harbor, Product Designer");
  await status.selectOption("Interview");
  await page.locator('tr[data-status="Interview"]').filter({ has: sample }).waitFor();
  await sample.click();
  const title = page.getByRole("textbox", { name: "Job title" });
  await title.fill("Only in demo");
  await button("Save changes").click();
  await sample.getByText("Only in demo").waitFor();
  await button("Reset demo").click();
  await sample.getByText("Product Designer", { exact: true }).waitFor();
  assert.equal(await status.inputValue(), "Applied");
  await page.getByRole("link", { name: "Exit demo" }).click();
  await page.locator(".bl-record-link").getByText("Unsaved design lead").waitFor();
  assert.equal(await page.locator(".bl-record-link").count(), 1);
  assert.deepEqual(await trackerSnapshot(), before);
}

const screenshots = process.argv.includes("--screenshots");
const server = await createServer({ root, server: { host: "127.0.0.1", port: 0, hmr: false } });
let browser;
try {
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch(process.argv.includes("--chrome") ? { channel: "chrome" } : {});
  for (const count of screenshots ? [samples.length] : [1, 153]) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 940 }, deviceScaleFactor: screenshots ? 2 : 1,
      timezoneId: "America/New_York", reducedMotion: "reduce", locale: "en-US", serviceWorkers: "block",
    });
    await context.route("**/*", route =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    await page.clock.setFixedTime(new Date("2026-12-14T15:00:00Z"));
    await page.goto(origin);
    await page.getByText("Start your tracker").waitFor();
    assert.equal(await page.locator(".bl-record-link").count(), 0);
    if (screenshots) await capture(page);
    else {
      await checkLayout(page, count);
      if (count === 1) {
        await checkDraft(page);
        await checkDemo(page, origin);
      }
    }
    await context.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
