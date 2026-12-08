import { spawn } from "node:child_process";
import { once } from "node:events";
import { cp, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(import.meta.dirname, "..");
const directory = await mkdtemp(path.join(tmpdir(), "pixel-globe-rush-browser-"));
const files = ["app", "components", "data", "lib", "public", "middleware.ts", "next.config.ts",
  "next-env.d.ts", "package.json", "package-lock.json", "tsconfig.json"];

try {
  // Next writes both build artifacts and TypeScript declarations during development.
  await Promise.all(files.map((file) => cp(path.join(root, file), path.join(directory, file), { recursive: true })));
  await symlink(path.join(root, "node_modules"), path.join(directory, "node_modules"), "dir");

  const next = fileURLToPath(import.meta.resolve("next/dist/bin/next"));
  const server = spawn(process.execPath, [next, "dev", ...process.argv.slice(2)], { cwd: directory, stdio: "inherit" });
  const stop = () => server.kill("SIGTERM");
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  const [code] = await once(server, "exit");
  process.exitCode = code ?? 0;
} finally {
  await rm(directory, { recursive: true, force: true });
}
