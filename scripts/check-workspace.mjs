import { fileURLToPath } from "node:url";
import { checkWorkspace, parseInstalls, workspaceTargets } from "./lib/workspace.mjs";

try {
  const installs = parseInstalls(process.argv.slice(2));
  const root = fileURLToPath(new URL("../", import.meta.url));
  const { disks, capacity } = checkWorkspace(workspaceTargets(root));
  for (const { names, free, bytes } of disks) {
    console.log(`${names.join(", ")} — ${(free / 2 ** 30).toFixed(2)} GiB free, ${bytes / 2 ** 30} GiB/install estimated`);
  }
  console.log(`Estimated parallel capacity: ${capacity} installs (2 GiB reserve per device). Requested: ${installs}.`);
  if (installs > capacity) throw new Error("Insufficient disk space. Free space or reduce --installs.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
