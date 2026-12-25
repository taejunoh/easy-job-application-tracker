import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { checkWorkspace, isUnsafe, parseInstalls, workspaceTargets } from "./workspace.mjs";

test("parallel count defaults to one and requires a positive integer", () => {
  assert.equal(parseInstalls([]), 1);
  assert.equal(parseInstalls(["--installs", "3"]), 3);
  for (const value of ["0", "-1", "1.5", "1e3", "Infinity", "9007199254740992"]) {
    assert.throws(() => parseInstalls(["--installs", value]), /Usage/);
  }
});

test("macOS ambiguous folders and iCloud roots are detected by path component", () => {
  assert.ok(isUnsafe("/Users/example/Documents/repo", "darwin"));
  assert.ok(isUnsafe("/Users/example/desktop", "darwin"));
  assert.ok(isUnsafe("/Library/Mobile Documents/com~apple~CloudDocs/repo"));
  assert.ok(!isUnsafe("/Users/example/Documents-local", "darwin"));
  assert.ok(!isUnsafe("/home/example/Documents", "linux"));
});

test("unsafe symlink ancestors and broken targets fail before creating descendants", t => {
  const root = mkdtempSync(join(tmpdir(), "workspace-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cloud = join(root, "iCloud Drive");
  mkdirSync(cloud);
  symlinkSync(cloud, join(root, "browser-local"), "junction");
  assert.throws(() => checkWorkspace(workspaceTargets(root)), /Unsafe location for browser-local\/node_modules/);
  symlinkSync(join(root, "missing"), join(root, "work"), "junction");
  assert.throws(() => checkWorkspace([["work", join(root, "work", "child"), 1]]), /Cannot inspect work/);
});

test("capacity sums shared paths and uses the tightest device after reserve", () => {
  const targets = workspaceTargets("/repo", { npm_config_cache: "/cache" });
  const inspect = path => ({
    actual: path, device: path === "/cache" ? 2 : 1,
    free: (path === "/cache" ? 3 : 16) * 2 ** 30,
  });
  const { disks, capacity } = checkWorkspace(targets, inspect);
  assert.deepEqual(disks.map(disk => disk.bytes / 2 ** 30), [7, 1]);
  assert.equal(capacity, 1);
  assert.equal(checkWorkspace(targets, path => ({ ...inspect(path), free: 0 })).capacity, 0);
});
