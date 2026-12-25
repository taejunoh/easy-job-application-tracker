import { lstatSync, realpathSync, statSync, statfsSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

const GiB = 2 ** 30;
const reserve = 2 * GiB;

export function parseInstalls(args) {
  if (!args.length) return 1;
  const [flag, count] = args;
  if (args.length !== 2 || flag !== "--installs" || !/^[1-9]\d*$/.test(count) ||
      !Number.isSafeInteger(Number(count))) {
    throw new Error("Usage: node scripts/check-workspace.mjs [--installs N] (positive integer)");
  }
  return Number(count);
}

// Resolve the nearest existing directory. A dangling link must fail closed.
export function inspectDirectory(path) {
  let parent = resolve(path);
  const suffix = [];
  while (!lstatSync(parent, { throwIfNoEntry: false })) {
    suffix.push(basename(parent));
    parent = dirname(parent);
  }
  const actual = realpathSync(parent);
  const info = statSync(actual);
  if (!info.isDirectory()) throw new Error("Expected directory");
  const { bavail, bsize } = statfsSync(actual);
  return { actual: join(actual, ...suffix.reverse()), device: info.dev, free: bavail * bsize };
}

export function isUnsafe(path, platform = process.platform) {
  const parts = path.toLowerCase().split(/[\\/]/);
  return parts.some(part => ["mobile documents", "icloud drive", "iclouddrive", "com~apple~clouddocs"].includes(part) ||
    (platform === "darwin" && ["documents", "desktop"].includes(part)));
}

export function workspaceTargets(root, env = process.env) {
  const cache = env.npm_config_cache || env.NPM_CONFIG_CACHE ||
    (process.platform === "win32" ? join(env.LOCALAPPDATA || homedir(), "npm-cache") : join(homedir(), ".npm"));
  // Planning estimates in GiB for a cold install and build, including native tools.
  const targets = [
    [".", 0], ["src/generated/prisma", 0], [".artifacts", 0], ["node_modules", 3], ["browser-local/node_modules", 0.5],
    [".next", 1.5], ["browser-local/dist", 0.25], ["browser-local/.static-assets", 0.125],
    ["build", 0.125], ["out", 0.125], ["coverage", 0.125], ["work", 0.125], ["outputs", 0.125],
  ].map(([name, size]) => [name, join(root, name), size]);
  const browsers = env.PLAYWRIGHT_BROWSERS_PATH;
  if (browsers && browsers !== "0") targets.push(["Playwright cache", browsers, 0]);
  return [...targets, ["npm cache", cache, 1], ["temporary directory", tmpdir(), 1]];
}

export function checkWorkspace(targets, inspect = inspectDirectory) {
  const devices = new Map();
  for (const [name, path, size] of targets) {
    let directory;
    try {
      directory = inspect(path);
    } catch {
      throw new Error(`Cannot inspect ${name}. Check directory permissions and symbolic links.`);
    }
    const { actual, device, free } = directory;
    if (isUnsafe(actual)) {
      throw new Error(`Unsafe location for ${name}. Use a local directory outside iCloud, Documents and Desktop.`);
    }
    const disk = devices.get(device) ?? { free, bytes: 0, names: [] };
    disk.free = Math.min(disk.free, free);
    disk.bytes += size * GiB;
    disk.names.push(name);
    devices.set(device, disk);
  }
  const disks = [...devices.values()];
  const capacity = Math.min(...disks.filter(disk => disk.bytes).map(disk =>
    Math.max(0, Math.floor((disk.free - reserve) / disk.bytes))));
  return { disks, capacity };
}
