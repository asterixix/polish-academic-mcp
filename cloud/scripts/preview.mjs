import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = mkdtempSync(join(tmpdir(), "pamcp-preview-"));
const secrets = join(directory, "secrets.json");

try {
  writeFileSync(secrets, JSON.stringify({ SESSION_SECRET: randomBytes(32).toString("base64url") }), {
    mode: 0o600,
  });
  const result = spawnSync(process.execPath, [
    "node_modules/wrangler/bin/wrangler.js",
    "preview",
    "--ignore-base-config",
    "--secrets-file",
    secrets,
  ], { stdio: "inherit" });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  try {
    unlinkSync(secrets);
  } finally {
    rmdirSync(directory);
  }
}
