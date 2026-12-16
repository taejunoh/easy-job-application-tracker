import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: "custom" });
const { createDemoStorage } = await vite.ssrLoadModule("../src/browser-local/storage/demo.ts");
const { LOCAL_STATUSES, LocalDataChangedError } = await vite.ssrLoadModule("../src/browser-local/storage/index.ts");
after(() => vite.close());

test("demo dates follow the local day across month and year boundaries", async () => {
  const records = await createDemoStorage("2027-01-01").listApplications();
  assert.deepEqual(new Set(records.map(({ status }) => status)), new Set(LOCAL_STATUSES));
  assert.ok(records.some(({ nextStepDate }) => nextStepDate === "2026-12-31"));
  assert.ok(records.some(({ nextStepDate }) => nextStepDate === "2027-01-01"));
  assert.ok(records.some(({ nextStepDate }) => nextStepDate === "2027-01-02"));
  assert.ok(records.every(({ status, appliedDate }) => (status === "Saved") === (appliedDate === null)));
});

test("each demo has its own editable records and single-use undo handles", async () => {
  const first = createDemoStorage();
  const second = createDemoStorage();
  const original = await second.listApplications();
  const [record] = await first.listApplications();
  const updated = await first.updateApplication(record.id, { status: "Saved", notes: "Temporary" }, record.updatedAt);
  assert.equal(updated.appliedDate, null);
  assert.equal(updated.notes, "Temporary");
  await assert.rejects(first.updateApplication(record.id, { status: "Offer" }, record.updatedAt), LocalDataChangedError);

  const created = await first.createApplication({ company: "Sample", jobTitle: "Designer", status: "Saved" });
  const deleted = await first.deleteApplication(created.id, created.updatedAt);
  assert.ok(!(await first.listApplications()).some(({ id }) => id === created.id));
  await assert.rejects(second.restoreApplication(deleted), LocalDataChangedError);
  assert.deepEqual(await first.restoreApplication(deleted), created);
  await assert.rejects(first.restoreApplication(deleted), LocalDataChangedError);
  assert.deepEqual(await second.listApplications(), original);
  assert.ok(!(await createDemoStorage().listApplications()).some(({ notes, id }) => notes === "Temporary" || id === created.id));
});
