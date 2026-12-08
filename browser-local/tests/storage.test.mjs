import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { createServer } from "vite";

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: "custom",
});
const { createLocalTrackerStorage, DuplicateJobUrlError, LocalBackupCapacityError, LocalDataChangedError, MAX_BACKUP_BYTES } =
  await vite.ssrLoadModule("../src/browser-local/storage/index.ts");

after(() => vite.close());
beforeEach(() => {
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: new IDBFactory() });
});

const job = { url: "https://example.com/jobs/42", jobTitle: "Engineer", company: "Example" };
const settings = { linkedinUrl: "", githubUrl: "", resumeText: "Example résumé" };

test("persists applications, date edits, and settings across storage instances", async () => {
  const storage = createLocalTrackerStorage();
  const created = await storage.createApplication({ ...job, appliedDate: "2026-11-13" });
  assert.equal(created.appliedDate, "2026-11-13T00:00:00.000Z");
  const updated = await storage.updateApplication(created.id, { notes: "Follow up" }, created.updatedAt);
  await storage.saveSettings(settings);

  const reopened = createLocalTrackerStorage();
  assert.deepEqual(await reopened.listApplications(), [updated]);
  assert.deepEqual(await reopened.getSettings(), settings);
  await reopened.deleteApplication(updated.id, updated.updatedAt);
  assert.deepEqual(await storage.listApplications(), []);
});

test("quick saves without a URL have no applied date and can be marked applied once", async () => {
  const storage = createLocalTrackerStorage();
  const saved = await storage.createApplication({ company: "Example", jobTitle: "Engineer", status: "Saved" });
  assert.equal(saved.url, "");
  assert.equal(saved.appliedDate, null);

  const applied = await storage.updateApplication(saved.id, { status: "Applied" }, saved.updatedAt);
  assert.match(applied.appliedDate, /^\d{4}-\d{2}-\d{2}T00:00:00\.000Z$/);
  const markedAgain = await storage.updateApplication(applied.id, { status: "Applied" }, applied.updatedAt);
  assert.equal(markedAgain.appliedDate, applied.appliedDate);

  const backup = await storage.exportBackup();
  const other = createLocalTrackerStorage();
  await other.restoreBackup(await other.previewBackup(backup));
  assert.deepEqual(await other.listApplications(), [markedAgain]);
});

test("allows multiple URL-less records but still rejects duplicate actual URLs", async () => {
  const storage = createLocalTrackerStorage();
  await storage.createApplication({ company: "Example", jobTitle: "Engineer", status: "Saved" });
  await storage.createApplication({ company: "Example", jobTitle: "Designer", status: "Saved" });
  await storage.createApplication({ ...job, status: "Saved" });
  await assert.rejects(storage.createApplication({ ...job, status: "Saved" }), DuplicateJobUrlError);
});

test("rejects concurrent duplicate URLs and stale application and settings writes", async () => {
  const first = createLocalTrackerStorage();
  const second = createLocalTrackerStorage();
  const results = await Promise.allSettled([
    first.createApplication(job),
    second.createApplication({ ...job, url: job.url + "/?utm_source=example" }),
  ]);
  assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
  assert.ok(results.find(({ status }) => status === "rejected").reason instanceof DuplicateJobUrlError);

  const [created] = await first.listApplications();
  const initialSettings = await first.getSettings();
  const updated = await second.updateApplication(created.id, { status: "Offer" }, created.updatedAt);
  await second.saveSettings(settings, initialSettings);
  await assert.rejects(first.updateApplication(created.id, { status: "Interview" }, created.updatedAt), LocalDataChangedError);
  await assert.rejects(first.deleteApplication(created.id, created.updatedAt), LocalDataChangedError);
  await assert.rejects(first.saveSettings({ ...settings, resumeText: "stale" }, initialSettings), LocalDataChangedError);
  assert.deepEqual(await first.listApplications(), [updated]);
  assert.deepEqual(await first.getSettings(), settings);
});

test("previews without writes and atomically replaces applications and settings only after confirmation", async () => {
  const first = createLocalTrackerStorage();
  const second = createLocalTrackerStorage();
  const original = await first.createApplication(job);
  await first.saveSettings(settings);
  const backup = await first.exportBackup();
  const stalePreview = await first.previewBackup(backup);

  await second.deleteApplication(original.id, original.updatedAt);
  const replacement = await second.createApplication({ ...job, url: job.url + "/replacement" });
  const newSettings = { ...settings, resumeText: "Updated résumé" };
  await second.saveSettings(newSettings, settings);
  await assert.rejects(first.restoreBackup(stalePreview), LocalDataChangedError);

  const preview = await first.previewBackup(backup);
  assert.deepEqual(await first.listApplications(), [replacement]);
  assert.deepEqual(await first.getSettings(), newSettings);
  await first.restoreBackup(preview);
  assert.deepEqual(await second.listApplications(), [original]);
  assert.deepEqual(await second.getSettings(), settings);
  await assert.rejects(first.restoreBackup(preview), /Preview a valid backup/);
});

test("rolls back pending application replacement when writing restored settings fails", async (context) => {
  const storage = createLocalTrackerStorage();
  const original = await storage.createApplication(job);
  const backup = await storage.exportBackup();
  const changed = await storage.updateApplication(original.id, { notes: "Keep this edit" }, original.updatedAt);
  await storage.saveSettings(settings);
  const preview = await storage.previewBackup(backup);

  const put = context.mock.method(IDBObjectStore.prototype, "put", () => {
    throw new Error("Synthetic IndexedDB write failure");
  });
  await assert.rejects(storage.restoreBackup(preview), /Synthetic IndexedDB write failure/);
  put.mock.restore();
  assert.deepEqual(await storage.listApplications(), [changed]);
  assert.deepEqual(await storage.getSettings(), settings);

  await storage.restoreBackup(preview);
  assert.deepEqual(await storage.listApplications(), [original]);
  assert.equal((await storage.getSettings()).resumeText, "");
});

test("rolls back a settings write that would make existing data exceed the backup limit", async () => {
  const storage = createLocalTrackerStorage();
  const original = await storage.createApplication(job);
  const backup = JSON.parse(await storage.exportBackup());
  const description = "\0".repeat(100_000);
  backup.applications = Array.from({ length: 55 }, (_, index) => ({
    ...original, id: String(index), url: job.url + "/" + index, description,
  }));
  const json = JSON.stringify(backup);
  const available = MAX_BACKUP_BYTES - new Blob([json]).size;
  assert.ok(available > 0 && available < 1_000_000);
  await storage.restoreBackup(await storage.previewBackup(json));

  const maximum = { ...settings, resumeText: "a".repeat(available) };
  await storage.saveSettings(maximum);
  const largest = await storage.exportBackup();
  assert.equal(new Blob([largest]).size, MAX_BACKUP_BYTES);
  await assert.rejects(storage.saveSettings({ ...maximum, resumeText: maximum.resumeText + "é" }), LocalBackupCapacityError);
  assert.deepEqual(await storage.getSettings(), maximum);
  assert.equal((await storage.previewBackup(largest)).applicationCount, 55);
});

async function exportedApplications(storage) {
  return JSON.parse(await storage.exportBackup()).applications;
}

/** Replace the stored records with `records`, built from an existing record so they stay valid. */
async function seedRecords(storage, records) {
  const backup = JSON.parse(await storage.exportBackup());
  backup.applications = records;
  await storage.restoreBackup(await storage.previewBackup(JSON.stringify(backup)));
}

test("undoing a delete restores the identical record", async () => {
  const storage = createLocalTrackerStorage();
  const created = await storage.createApplication(job);
  const updated = await storage.updateApplication(created.id, { notes: "Follow up", status: "Interview" }, created.updatedAt);
  const listed = await storage.listApplications();
  const exported = await exportedApplications(storage);

  const deleted = await storage.deleteApplication(updated.id, updated.updatedAt);
  assert.ok(deleted);
  assert.deepEqual(await storage.listApplications(), []);

  const restored = await storage.restoreApplication(deleted);
  assert.deepEqual(restored, updated);
  assert.deepEqual(await storage.listApplications(), listed);
  assert.deepEqual(await exportedApplications(storage), exported);
});

test("an undo handle works once, and deleting a missing record gives no handle", async () => {
  const storage = createLocalTrackerStorage();
  const created = await storage.createApplication(job);
  const deleted = await storage.deleteApplication(created.id, created.updatedAt);
  await storage.restoreApplication(deleted);
  const afterRestore = await storage.listApplications();

  await assert.rejects(storage.restoreApplication(deleted), /Nothing to restore/);
  assert.deepEqual(await storage.listApplications(), afterRestore);
  await assert.rejects(storage.restoreApplication({ id: created.id }), /Nothing to restore/);

  await storage.deleteApplication(created.id, created.updatedAt);
  assert.equal(await storage.deleteApplication(created.id), null);
  await assert.rejects(storage.deleteApplication(created.id, created.updatedAt), LocalDataChangedError);
});

test("undo works for legacy records that share a posting URL", async () => {
  const storage = createLocalTrackerStorage();
  const original = await storage.createApplication(job);
  const twins = [{ ...original, id: "a" }, { ...original, id: "b" }];
  await seedRecords(storage, twins);

  const deleted = await storage.deleteApplication("b", original.updatedAt);
  await storage.restoreApplication(deleted);
  assert.deepEqual(await storage.listApplications(), twins);
});

test("undo refuses a URL that another tab took, and works again once it is free", async () => {
  const first = createLocalTrackerStorage();
  const second = createLocalTrackerStorage();
  const original = await first.createApplication(job);
  const deleted = await first.deleteApplication(original.id, original.updatedAt);

  const variant = await second.createApplication({ ...job, url: job.url + "?utm_source=example" });
  await assert.rejects(first.restoreApplication(deleted), DuplicateJobUrlError);
  assert.deepEqual(await first.listApplications(), [variant]);

  await second.deleteApplication(variant.id, variant.updatedAt);
  assert.deepEqual(await first.restoreApplication(deleted), original);
  assert.deepEqual(await first.listApplications(), [original]);
});

test("undo still works after another tab adds an unrelated record", async () => {
  const first = createLocalTrackerStorage();
  const second = createLocalTrackerStorage();
  const original = await first.createApplication(job);
  const deleted = await first.deleteApplication(original.id, original.updatedAt);

  const other = await second.createApplication({ ...job, url: job.url + "/other" });
  assert.deepEqual(await first.restoreApplication(deleted), original);
  assert.deepEqual((await first.listApplications()).map(({ id }) => id).sort(), [original.id, other.id].sort());
});

test("undo refuses when the record ID came back through a backup restore", async () => {
  const first = createLocalTrackerStorage();
  const second = createLocalTrackerStorage();
  const original = await first.createApplication(job);
  const backup = await first.exportBackup();
  const deleted = await first.deleteApplication(original.id, original.updatedAt);

  await second.restoreBackup(await second.previewBackup(backup));
  await assert.rejects(first.restoreApplication(deleted), LocalDataChangedError);
  assert.deepEqual(await first.listApplications(), [original]);
});

test("undo refuses when the freed space was used, and works again after space is freed", async () => {
  const first = createLocalTrackerStorage();
  const second = createLocalTrackerStorage();
  const original = await first.createApplication(job);
  const description = "\0".repeat(100_000);
  const records = Array.from({ length: 55 }, (_, index) => ({
    ...original, id: String(index).padStart(2, "0"), url: job.url + "/" + index, description,
  }));
  await seedRecords(first, records);

  const deleted = await first.deleteApplication("00", original.updatedAt);
  const free = MAX_BACKUP_BYTES - new Blob([await first.exportBackup()]).size;
  assert.ok(free > 100_000);
  // The résumé is capped at 1,000,000 characters; whatever is left over is smaller than one record.
  const grown = { ...settings, resumeText: "a".repeat(Math.min(free - 10, 1_000_000)) };
  assert.ok(free - grown.resumeText.length < new Blob([JSON.stringify(records[0])]).size);
  await second.saveSettings(grown);

  await assert.rejects(first.restoreApplication(deleted), LocalBackupCapacityError);
  assert.equal((await first.listApplications()).length, 54);
  assert.deepEqual(await first.getSettings(), grown);

  await second.saveSettings(settings);
  assert.deepEqual(await first.restoreApplication(deleted), records[0]);
  assert.equal((await first.listApplications()).length, 55);
});

test("deleting an application leaves records that point at it alone, and undo reconnects them", async () => {
  const storage = createLocalTrackerStorage();
  const original = await storage.createApplication(job);
  const records = [
    { ...original, id: "a", url: job.url + "/a" },
    { ...original, id: "b", url: job.url + "/b", duplicateOfId: "a", identityState: "duplicate" },
  ];
  await seedRecords(storage, records);

  const deleted = await storage.deleteApplication("a", original.updatedAt);
  assert.deepEqual(await storage.listApplications(), [records[1]]);
  await storage.restoreApplication(deleted);
  assert.deepEqual(await storage.listApplications(), records);
});

function rawApplications(mode, operation) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("job-application-tracker-local", 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const database = open.result;
      const transaction = database.transaction("applications", mode);
      const request = operation(transaction.objectStore("applications"));
      transaction.oncomplete = () => { database.close(); resolve(request.result); };
      transaction.onerror = () => { database.close(); reject(transaction.error); };
    };
  });
}

test("two undos of one handle in flight restore exactly one record", async () => {
  const storage = createLocalTrackerStorage();
  const created = await storage.createApplication(job);
  const deleted = await storage.deleteApplication(created.id, created.updatedAt);

  const results = await Promise.allSettled([storage.restoreApplication(deleted), storage.restoreApplication(deleted)]);
  assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
  assert.ok(results.find(({ status }) => status === "rejected").reason instanceof LocalDataChangedError);
  assert.deepEqual(await storage.listApplications(), [created]);
});

test("a refused undo leaves the revision alone, and a successful one invalidates earlier backup previews", async () => {
  const first = createLocalTrackerStorage();
  const second = createLocalTrackerStorage();
  const original = await first.createApplication(job);
  const backup = await first.exportBackup();
  const deleted = await first.deleteApplication(original.id, original.updatedAt);
  await second.createApplication({ ...job, url: job.url + "?utm_source=example" });

  await assert.rejects(first.restoreApplication(deleted), DuplicateJobUrlError);
  const afterRefusal = await first.previewBackup(backup);
  await first.restoreBackup(afterRefusal);
  assert.deepEqual(await first.listApplications(), [original]);

  const third = createLocalTrackerStorage();
  const toRestore = await third.createApplication({ ...job, url: job.url + "/third" });
  const removed = await third.deleteApplication(toRestore.id, toRestore.updatedAt);
  const stale = await third.previewBackup(backup);
  await third.restoreApplication(removed);
  await assert.rejects(third.restoreBackup(stale), LocalDataChangedError);
});

test("undo writes the stored bytes back, not a re-normalized copy", async () => {
  const storage = createLocalTrackerStorage();
  await storage.listApplications();
  const original = await storage.createApplication(job);
  const raw = { ...original, id: "raw-record", url: job.url + "/raw", appliedDate: "2026-11-13" };
  await rawApplications("readwrite", (store) => store.put(raw));
  assert.equal((await storage.listApplications()).find(({ id }) => id === raw.id).appliedDate, "2026-11-13T00:00:00.000Z");

  const deleted = await storage.deleteApplication(raw.id);
  assert.equal(await rawApplications("readonly", (store) => store.get(raw.id)), undefined);
  const restored = await storage.restoreApplication(deleted);
  assert.equal(restored.appliedDate, "2026-11-13T00:00:00.000Z");
  assert.deepEqual(await rawApplications("readonly", (store) => store.get(raw.id)), raw);
});

test("deleting again after an undo needs the new handle", async () => {
  const storage = createLocalTrackerStorage();
  const created = await storage.createApplication(job);
  const first = await storage.deleteApplication(created.id);
  await storage.restoreApplication(first);
  const second = await storage.deleteApplication(created.id);
  assert.deepEqual(await storage.listApplications(), []);

  await assert.rejects(storage.restoreApplication(first), /Nothing to restore/);
  assert.deepEqual(await storage.listApplications(), []);
  assert.deepEqual(await storage.restoreApplication(second), created);
  assert.deepEqual(await storage.listApplications(), [created]);
});
